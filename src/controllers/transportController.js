import { TransportLoad } from '../models/TransportLoad.js'
import { TransportVehicleAvailability } from '../models/TransportVehicleAvailability.js'
import { TransportQuotation } from '../models/TransportQuotation.js'
import { TransportBooking } from '../models/TransportBooking.js'
import { Listing } from '../models/Listing.js'
import { Owner } from '../models/Owner.js'
import { Customer } from '../models/Customer.js'
import { DeviceToken } from '../models/DeviceToken.js'
import { Notification } from '../models/Notification.js'
import { sendPushNotification } from '../utils/fcmService.js'
import { successResponse, errorResponse } from '../utils/apiResponse.js'

const normalizePhone = (raw = '') =>
  raw.toString().replace(/^\+91/, '').replace(/\s+/g, '').replace(/-/g, '').trim()

const maskPhone = (allowed) => (allowed ? null : 'Contact via Admin')

const extractCityKeyword = (loc = '') => {
  const firstPart = loc.toString().split(',')[0].split('(')[0].trim().toLowerCase()
  return firstPart.length >= 3 ? firstPart : loc.toString().trim().toLowerCase()
}

export const suggestVehicleForLoad = ({ category = '', machineName = '', weight = '' }) => {
  const lowerCat = category.toLowerCase()
  const lowerName = machineName.toLowerCase()
  const numericWeight = parseFloat((weight || '').toString().replace(/[^\d.]/g, '')) || 0

  if (lowerCat.includes('material') && (lowerName.includes('sand') || lowerName.includes('gitti') || lowerName.includes('aggregate') || lowerName.includes('soil'))) {
    return 'Hyva / Dumper'
  }
  if (numericWeight >= 22 || lowerName.includes('excavator') || lowerName.includes('poclain') || lowerName.includes('roller') || lowerName.includes('grader') || lowerName.includes('jcb')) {
    return 'Low Bed Trailer'
  }
  if (numericWeight >= 12 || lowerName.includes('crane') || lowerName.includes('loader')) {
    return 'Semi Low Bed Trailer'
  }
  if (numericWeight > 0 && numericWeight <= 5) {
    return 'Pickup / Mini Truck'
  }
  if (lowerName.includes('container') || lowerName.includes('generator') || lowerName.includes('pipe')) {
    return 'Flat Bed Trailer'
  }
  return 'Truck'
}

const sendTransportPush = async ({
  phones = [],
  role = 'owner', // 'owner' | 'customer'
  title,
  body,
  data = {},
  broadcastIfNoTokens = false,
}) => {
  try {
    const cleanPhones = [...new Set((phones || []).map(normalizePhone).filter(Boolean))]
    const phoneRegexes = cleanPhones.map((p) => new RegExp(p, 'i'))

    await Notification.create({
      title,
      message: body,
      type: 'Push',
      targetAudience: role === 'customer' ? 'Customers' : 'Owners',
      status: 'Delivered',
      recipientCount: cleanPhones.length || 1,
      isRead: false,
    })

    const tokens = new Set()

    if (phoneRegexes.length > 0) {
      if (role === 'owner') {
        const owners = await Owner.find({ phone: { $in: phoneRegexes } }, 'fcmTokens').lean()
        owners.forEach((o) => (o.fcmTokens || []).forEach((t) => t && tokens.add(t)))
      } else {
        const customers = await Customer.find({ phone: { $in: phoneRegexes } }, 'fcmTokens fcmToken').lean()
        customers.forEach((c) => {
          if (c.fcmToken) tokens.add(c.fcmToken)
          ;(c.fcmTokens || []).forEach((t) => t && tokens.add(t))
        })
      }

      const dTokens = await DeviceToken.find({ phone: { $in: phoneRegexes } }, 'token').lean()
      dTokens.forEach((d) => d.token && tokens.add(d.token))
    }

    if (tokens.size === 0 && broadcastIfNoTokens) {
      if (role === 'owner') {
        const allOwners = await Owner.find({}, 'fcmTokens').lean()
        allOwners.forEach((o) => (o.fcmTokens || []).forEach((t) => t && tokens.add(t)))
      } else {
        const allCustomers = await Customer.find({}, 'fcmTokens fcmToken').lean()
        allCustomers.forEach((c) => {
          if (c.fcmToken) tokens.add(c.fcmToken)
          ;(c.fcmTokens || []).forEach((t) => t && tokens.add(t))
        })
      }
      const fallbackDevices = await DeviceToken.find(
        { role: { $in: [role, 'all'] } },
        'token'
      ).lean()
      fallbackDevices.forEach((d) => d.token && tokens.add(d.token))
    }

    const tokenList = Array.from(tokens).filter((t) => typeof t === 'string' && t.trim().length > 10)
    if (tokenList.length > 0) {
      await sendPushNotification({
        tokens: tokenList,
        title,
        body,
        data,
      })
    }
    return tokenList.length
  } catch (err) {
    console.error('[Transport Push] Error:', err.message)
    return 0
  }
}

const notifyOwnersForLoad = async (load, specificPhones = null) => {
  try {
    const targetVehicle =
      load.vehicleType === 'Suggest Me Vehicle'
        ? load.suggestedVehicleType || 'Low Bed Trailer'
        : load.vehicleType

    const pickupKey = extractCityKeyword(load.pickupLocation)
    const dropKey = extractCityKeyword(load.dropLocation)

    const matchedPhones = new Set(Array.isArray(specificPhones) ? specificPhones.map(normalizePhone).filter(Boolean) : [])

    if (!specificPhones) {
      const [availVehicles, transportListings] = await Promise.all([
        TransportVehicleAvailability.find({
          status: 'Active',
          verificationStatus: { $ne: 'Rejected' },
        }).lean(),
        Listing.find({
          type: 'Transport',
          status: 'Active',
          approvalStatus: 'Approved',
        }).lean(),
      ])

      for (const v of availVehicles) {
        const typeMatch = v.vehicleType.toLowerCase() === targetVehicle.toLowerCase()
        const curLoc = (v.currentLocation || '').toLowerCase()
        const retDest = (v.returnDestination || '').toLowerCase()
        const routeMatch =
          (pickupKey && curLoc.includes(pickupKey)) ||
          (dropKey && retDest.includes(dropKey)) ||
          (pickupKey && retDest.includes(pickupKey))
        if (typeMatch || routeMatch) {
          const p = normalizePhone(v.ownerPhone)
          if (p) matchedPhones.add(p)
        }
      }

      for (const l of transportListings) {
        const vType = (l.specifications?.vehicleType || l.title || '').toLowerCase()
        const city = (l.location?.city || l.location?.address || '').toLowerCase()
        if (
          vType.includes(targetVehicle.toLowerCase().split(' ')[0]) ||
          (pickupKey && city.includes(pickupKey))
        ) {
          const p = normalizePhone(l.ownerPhone)
          if (p) matchedPhones.add(p)
        }
      }
    }

    const title = `🚛 New Matching Load: ${load.machineName}`
    const message = `${load.pickupLocation} → ${load.dropLocation} • ${targetVehicle}${load.weight ? ` (${load.weight})` : ''} • ${load.tripType} on ${load.transportDate}. Tap Find Load to send your quotation!`

    await sendTransportPush({
      phones: Array.from(matchedPhones),
      role: 'owner',
      title,
      body: message,
      broadcastIfNoTokens: !specificPhones,
      data: {
        type: 'transport_load_match',
        loadId: load._id.toString(),
        targetScreen: 'owner_find_load',
      },
    })

    return matchedPhones.size
  } catch (err) {
    console.error('[Transport Notification] Error notifying owners:', err.message)
    return 0
  }
}

// ==================== CUSTOMER ENDPOINTS ====================

// 1. Customer: Post Load Requirement
export const createTransportLoad = async (req, res) => {
  try {
    const {
      customerName = 'Customer',
      customerPhone,
      customerEmail = '',
      category = 'Construction Machine',
      pickupLocation,
      dropLocation,
      extraStops = [],
      vehicleType = 'Low Bed Trailer',
      machineName,
      weight = '',
      quantity = '1',
      dimensions = '',
      photoUrl = '',
      specialInstructions = '',
      transportDate,
      tripType = 'One Way',
      expectedBudget = '',
    } = req.body

    if (!customerPhone || !pickupLocation || !dropLocation || !machineName || !transportDate) {
      return errorResponse(
        res,
        'customerPhone, pickupLocation, dropLocation, machineName, and transportDate are required',
        400
      )
    }

    const suggestedVehicleType =
      vehicleType === 'Suggest Me Vehicle'
        ? suggestVehicleForLoad({ category, machineName, weight })
        : vehicleType

    const load = await TransportLoad.create({
      customerName: customerName.trim() || 'Customer',
      customerPhone: normalizePhone(customerPhone),
      customerEmail: customerEmail.trim(),
      category,
      pickupLocation: pickupLocation.trim(),
      dropLocation: dropLocation.trim(),
      extraStops: Array.isArray(extraStops) ? extraStops.filter(Boolean) : [],
      vehicleType,
      suggestedVehicleType,
      machineName: machineName.trim(),
      weight: weight.toString().trim(),
      quantity: quantity.toString().trim() || '1',
      dimensions: dimensions.toString().trim(),
      photoUrl: photoUrl.toString().trim(),
      specialInstructions: specialInstructions.toString().trim(),
      transportDate: transportDate.toString().trim(),
      tripType: tripType === 'Round Trip' ? 'Round Trip' : 'One Way',
      expectedBudget: expectedBudget.toString().trim(),
      status: 'Open',
    })

    const matchedOwnersCount = await notifyOwnersForLoad(load)

    return successResponse(
      res,
      'Transport load requirement posted successfully',
      { load, matchedOwnersNotified: matchedOwnersCount },
      201
    )
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 2. Customer: My Transport Load Requests (with quotes count)
export const getMyTransportLoads = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.phone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No phone provided', { loads: [] })
    }

    const loads = await TransportLoad.find({
      customerPhone: { $regex: new RegExp(cleanPhone, 'i') },
    })
      .sort({ createdAt: -1 })
      .lean()

    const loadIds = loads.map((l) => l._id)
    const quotesAgg = await TransportQuotation.aggregate([
      { $match: { loadId: { $in: loadIds }, status: { $in: ['Pending', 'Forwarded', 'Accepted'] } } },
      { $group: { _id: '$loadId', count: { $sum: 1 } } },
    ])

    const countMap = {}
    for (const row of quotesAgg) {
      countMap[row._id.toString()] = row.count
    }

    const enriched = loads.map((l) => ({
      ...l,
      quotesCount: countMap[l._id.toString()] || 0,
    }))

    return successResponse(res, 'Customer transport loads fetched', { loads: enriched })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 3. Customer: Find Available Vehicles (Return Load + Verified Vehicles, Owner Phone Masked)
export const getAvailableVehicles = async (req, res) => {
  try {
    const { vehicleType, location } = req.query
    const filter = {
      status: 'Active',
      verificationStatus: { $ne: 'Rejected' },
    }
    if (vehicleType && vehicleType !== 'All' && vehicleType !== 'Suggest Me Vehicle') {
      filter.vehicleType = vehicleType
    }

    const [availPosts, verifiedListings] = await Promise.all([
      TransportVehicleAvailability.find(filter).sort({ createdAt: -1 }).lean(),
      Listing.find({
        type: 'Transport',
        status: 'Active',
        approvalStatus: 'Approved',
      })
        .sort({ createdAt: -1 })
        .lean(),
    ])

    const locLower = (location || '').trim().toLowerCase()

    const mappedPosts = availPosts
      .filter((v) => {
        if (!locLower) return true
        return (
          (v.currentLocation || '').toLowerCase().includes(locLower) ||
          (v.returnDestination || '').toLowerCase().includes(locLower)
        )
      })
      .map((v) => ({
        _id: v._id,
        source: 'availability',
        code: v.availabilityCode,
        ownerName: v.ownerName,
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        vehicleType: v.vehicleType,
        vehicleNumber: v.vehicleNumber,
        loadingCapacity: v.loadingCapacity,
        currentLocation: v.currentLocation,
        availableDate: v.availableDate,
        returnDestination: v.returnDestination,
        isReturnLoad: v.isReturnLoad,
        verificationStatus: v.verificationStatus,
        image: '',
      }))

    const mappedListings = verifiedListings
      .filter((l) => {
        if (vehicleType && vehicleType !== 'All' && vehicleType !== 'Suggest Me Vehicle') {
          const vt = (l.specifications?.vehicleType || '').toLowerCase()
          if (!vt.includes(vehicleType.toLowerCase().split(' ')[0])) return false
        }
        if (locLower) {
          const locStr = `${l.location?.city || ''} ${l.location?.address || ''}`.toLowerCase()
          if (!locStr.includes(locLower)) return false
        }
        return true
      })
      .map((l) => ({
        _id: l._id,
        source: 'listing',
        code: l.listingCode || '',
        ownerName: l.ownerName || 'Verified Transporter',
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        vehicleType: l.specifications?.vehicleType || l.title || 'Truck',
        vehicleNumber: l.rcNumber || '',
        loadingCapacity: l.specifications?.capacity || 'Standard',
        currentLocation: l.location?.address || l.location?.city || '',
        availableDate: l.minDuration || 'Immediate',
        returnDestination: l.specifications?.routes || '',
        isReturnLoad: false,
        verificationStatus: 'Verified',
        rateOrPrice: l.rateOrPrice || 'On Request',
        image: l.image || (Array.isArray(l.images) && l.images[0]) || '',
      }))

    return successResponse(res, 'Available transport vehicles fetched', {
      vehicles: [...mappedPosts, ...mappedListings],
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 4. Customer: View Quotations for a Load (Owner Phone Masked unless Admin allowed)
export const getLoadQuotations = async (req, res) => {
  try {
    const { loadId } = req.params
    const load = await TransportLoad.findById(loadId).lean()
    if (!load) {
      return errorResponse(res, 'Transport load not found', 404)
    }

    const quotes = await TransportQuotation.find({
      loadId,
      status: { $in: ['Forwarded', 'Accepted', 'Pending'] },
    })
      .sort({ quotedPrice: 1, createdAt: -1 })
      .lean()

    const sanitizedQuotes = quotes.map((q) => ({
      ...q,
      ownerPhone: load.adminContactAllowed ? q.ownerPhone : 'Contact via Admin',
      phoneHidden: !load.adminContactAllowed,
    }))

    return successResponse(res, 'Quotations retrieved', {
      load: {
        ...load,
        customerPhone: load.customerPhone,
      },
      quotations: sanitizedQuotes,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 4B. Customer: All Quotations Across Customer Loads (Owner Phone Masked unless Admin allowed)
export const getCustomerQuotations = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.phone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No phone provided', { quotations: [] })
    }

    const loads = await TransportLoad.find({
      customerPhone: { $regex: new RegExp(cleanPhone, 'i') },
    }).lean()

    if (loads.length === 0) {
      return successResponse(res, 'No quotations found', { quotations: [] })
    }

    const loadMap = new Map(loads.map((l) => [l._id.toString(), l]))
    const quotes = await TransportQuotation.find({
      loadId: { $in: loads.map((l) => l._id) },
      status: { $in: ['Forwarded', 'Accepted', 'Pending'] },
    })
      .sort({ createdAt: -1 })
      .lean()

    const sanitized = quotes.map((q) => {
      const parentLoad = loadMap.get(q.loadId?.toString()) || {}
      return {
        ...q,
        ownerPhone: parentLoad.adminContactAllowed ? q.ownerPhone : 'Contact via Admin',
        phoneHidden: !parentLoad.adminContactAllowed,
        load: parentLoad,
      }
    })

    return successResponse(res, 'Customer quotations fetched', { quotations: sanitized })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 5. Customer: Confirm Booking by Accepting a Quotation
export const confirmTransportBooking = async (req, res) => {
  try {
    const { loadId, quotationId } = req.body
    if (!loadId || !quotationId) {
      return errorResponse(res, 'loadId and quotationId are required', 400)
    }

    const [load, quotation] = await Promise.all([
      TransportLoad.findById(loadId),
      TransportQuotation.findById(quotationId),
    ])

    if (!load) return errorResponse(res, 'Load not found', 404)
    if (!quotation) return errorResponse(res, 'Quotation not found', 404)

    quotation.status = 'Accepted'
    await quotation.save()

    await TransportQuotation.updateMany(
      { loadId: load._id, _id: { $ne: quotation._id }, status: { $in: ['Pending', 'Forwarded'] } },
      { $set: { status: 'Rejected' } }
    )

    load.status = 'Booked'
    await load.save()

    const booking = await TransportBooking.create({
      loadId: load._id,
      quotationId: quotation._id,
      customerName: load.customerName,
      customerPhone: load.customerPhone,
      ownerName: quotation.ownerName,
      ownerPhone: quotation.ownerPhone,
      pickupLocation: load.pickupLocation,
      dropLocation: load.dropLocation,
      vehicleType: quotation.vehicleType,
      machineName: load.machineName,
      tripType: load.tripType,
      transportDate: load.transportDate,
      agreedAmount: quotation.quotedPrice,
      bookingStatus: 'Confirmed',
      paymentStatus: 'Pending',
      adminContactAllowed: load.adminContactAllowed || false,
    })

    await sendTransportPush({
      phones: [quotation.ownerPhone],
      role: 'owner',
      title: `✅ Transport Booking Confirmed (${booking.bookingCode})`,
      body: `Customer accepted your quotation ₹${quotation.quotedPrice} for ${load.machineName} (${load.pickupLocation} → ${load.dropLocation}). Contact via Admin.`,
      data: {
        type: 'transport_booking_confirmed',
        bookingId: booking._id.toString(),
        targetScreen: 'transport_bookings',
      },
    })

    await sendTransportPush({
      phones: [load.customerPhone],
      role: 'customer',
      title: `🎉 Booking Confirmed (${booking.bookingCode})`,
      body: `Your transport booking with ${quotation.ownerName} (${quotation.vehicleType}) for ₹${quotation.quotedPrice} is confirmed.`,
      data: {
        type: 'transport_booking_confirmed',
        bookingId: booking._id.toString(),
        targetScreen: 'transport_bookings',
      },
    })

    const sanitizedBooking = {
      ...booking.toObject(),
      ownerPhone: booking.adminContactAllowed ? booking.ownerPhone : 'Contact via Admin',
      phoneHidden: !booking.adminContactAllowed,
    }

    return successResponse(res, 'Booking confirmed successfully', { booking: sanitizedBooking }, 201)
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 6. Customer / Owner: My Bookings (Phone Numbers Masked unless Admin allowed)
export const getMyBookings = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.phone || req.user?.phone || '')
    const role = (req.query.role || 'customer').toLowerCase()

    if (!cleanPhone) {
      return successResponse(res, 'No phone provided', { bookings: [] })
    }

    const query =
      role === 'owner'
        ? { ownerPhone: { $regex: new RegExp(cleanPhone, 'i') } }
        : { customerPhone: { $regex: new RegExp(cleanPhone, 'i') } }

    const bookings = await TransportBooking.find(query).sort({ createdAt: -1 }).lean()

    const sanitized = bookings.map((b) => ({
      ...b,
      customerPhone: role === 'customer' || b.adminContactAllowed ? b.customerPhone : maskPhone(false),
      ownerPhone: role === 'owner' || b.adminContactAllowed ? b.ownerPhone : maskPhone(false),
      contactViaAdmin: !b.adminContactAllowed,
    }))

    return successResponse(res, 'Bookings fetched', { bookings: sanitized })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// ==================== OWNER / TRANSPORTER ENDPOINTS ====================

// 7. Owner: Find Loads (Matches against owner's active vehicles/return loads; Customer Phone Masked)
export const getOpenLoadsForOwner = async (req, res) => {
  try {
    const cleanOwnerPhone = normalizePhone(req.query.ownerPhone || req.user?.phone || '')
    const { vehicleType, origin, destination } = req.query

    const filter = { status: { $in: ['Open', 'Quoted', 'Matched'] } }
    if (vehicleType && vehicleType !== 'All') {
      filter.$or = [{ vehicleType }, { suggestedVehicleType: vehicleType }]
    }

    const loads = await TransportLoad.find(filter).sort({ createdAt: -1 }).lean()

    let ownerAvailabilities = []
    let ownerSentQuotes = []
    if (cleanOwnerPhone) {
      ;[ownerAvailabilities, ownerSentQuotes] = await Promise.all([
        TransportVehicleAvailability.find({
          ownerPhone: { $regex: new RegExp(cleanOwnerPhone, 'i') },
          status: 'Active',
        }).lean(),
        TransportQuotation.find({
          ownerPhone: { $regex: new RegExp(cleanOwnerPhone, 'i') },
        }).lean(),
      ])
    }

    const quotedLoadIds = new Set(ownerSentQuotes.map((q) => q.loadId.toString()))

    const originLower = (origin || '').trim().toLowerCase()
    const destLower = (destination || '').trim().toLowerCase()

    const filteredLoads = loads
      .filter((l) => {
        if (originLower && !(l.pickupLocation || '').toLowerCase().includes(originLower)) return false
        if (destLower && !(l.dropLocation || '').toLowerCase().includes(destLower)) return false
        return true
      })
      .map((l) => {
        const effVehicle =
          l.vehicleType === 'Suggest Me Vehicle' ? l.suggestedVehicleType : l.vehicleType
        const pickupKey = extractCityKeyword(l.pickupLocation)
        const dropKey = extractCityKeyword(l.dropLocation)

        const isMatched = ownerAvailabilities.some((av) => {
          const typeMatches = av.vehicleType.toLowerCase() === (effVehicle || '').toLowerCase()
          const curLoc = (av.currentLocation || '').toLowerCase()
          const retDest = (av.returnDestination || '').toLowerCase()
          const routeMatches =
            (pickupKey && curLoc.includes(pickupKey)) ||
            (dropKey && retDest.includes(dropKey)) ||
            (pickupKey && retDest.includes(pickupKey))
          return typeMatches || routeMatches
        })

        return {
          ...l,
          customerPhone: l.adminContactAllowed ? l.customerPhone : 'Contact via Admin',
          customerEmail: '',
          phoneHidden: !l.adminContactAllowed,
          isMatchedForOwner: isMatched,
          alreadyQuoted: quotedLoadIds.has(l._id.toString()),
        }
      })

    return successResponse(res, 'Open transport loads retrieved', { loads: filteredLoads })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 8. Owner: Post Empty Vehicle / Return Load Availability
export const postVehicleAvailability = async (req, res) => {
  try {
    const {
      ownerName = 'Transporter',
      ownerPhone,
      listingId = null,
      vehicleType = 'Low Bed Trailer',
      vehicleNumber = '',
      loadingCapacity,
      currentLocation,
      availableDate,
      returnDestination = '',
      notes = '',
    } = req.body

    if (!ownerPhone || !loadingCapacity || !currentLocation || !availableDate) {
      return errorResponse(
        res,
        'ownerPhone, loadingCapacity, currentLocation, and availableDate are required',
        400
      )
    }

    const doc = await TransportVehicleAvailability.create({
      ownerName: ownerName.trim() || 'Transporter',
      ownerPhone: normalizePhone(ownerPhone),
      listingId: listingId || null,
      vehicleType,
      vehicleNumber: vehicleNumber.trim(),
      loadingCapacity: loadingCapacity.toString().trim(),
      currentLocation: currentLocation.trim(),
      availableDate: availableDate.toString().trim(),
      returnDestination: returnDestination.toString().trim(),
      isReturnLoad: Boolean(returnDestination && returnDestination.trim()),
      notes: notes.toString().trim(),
      verificationStatus: 'Pending',
      status: 'Active',
    })

    // Find immediately matching open loads to show owner right away
    const pickupKey = extractCityKeyword(currentLocation)
    const destKey = extractCityKeyword(returnDestination)
    const openLoads = await TransportLoad.find({ status: { $in: ['Open', 'Quoted'] } })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean()

    const matchingLoads = openLoads
      .filter((l) => {
        const effVehicle =
          l.vehicleType === 'Suggest Me Vehicle' ? l.suggestedVehicleType : l.vehicleType
        const typeMatch = (effVehicle || '').toLowerCase() === vehicleType.toLowerCase()
        const routeMatch =
          (pickupKey && (l.pickupLocation || '').toLowerCase().includes(pickupKey)) ||
          (destKey && (l.dropLocation || '').toLowerCase().includes(destKey))
        return typeMatch || routeMatch
      })
      .map((l) => ({
        ...l,
        customerPhone: 'Contact via Admin',
        customerEmail: '',
        phoneHidden: true,
      }))

    if (matchingLoads.length > 0) {
      const custPhones = matchingLoads.map((m) => {
        const orig = openLoads.find((o) => o._id.toString() === m._id.toString())
        return orig?.customerPhone
      })
      await sendTransportPush({
        phones: custPhones,
        role: 'customer',
        title: `🚛 Matching ${vehicleType} Available Nearby`,
        body: `${doc.ownerName} posted ${doc.isReturnLoad ? `Return Load (${currentLocation} → ${returnDestination})` : `empty vehicle at ${currentLocation}`}. Check Find Vehicle in Transport Hub.`,
        data: {
          type: 'transport_vehicle_match',
          availabilityId: doc._id.toString(),
          targetScreen: 'customer_find_vehicle',
        },
      })
    }

    return successResponse(
      res,
      doc.isReturnLoad
        ? 'Return Load vehicle availability posted successfully'
        : 'Empty vehicle availability posted successfully',
      { availability: doc, matchingLoads },
      201
    )
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 9. Owner: My Posted Empty Vehicles / Return Loads
export const getMyVehicleAvailabilities = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.ownerPhone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No owner phone provided', { availabilities: [] })
    }

    const availabilities = await TransportVehicleAvailability.find({
      ownerPhone: { $regex: new RegExp(cleanPhone, 'i') },
    })
      .sort({ createdAt: -1 })
      .lean()

    return successResponse(res, 'Owner vehicle availabilities fetched', { availabilities })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 10. Owner: Send Quotation for a Customer Load
export const sendTransportQuotation = async (req, res) => {
  try {
    const {
      loadId,
      ownerName = 'Transporter',
      ownerPhone,
      vehicleType,
      vehicleNumber = '',
      quotedPrice,
      estimatedDelivery = '1 - 2 Days',
      notes = '',
    } = req.body

    if (!loadId || !ownerPhone || !quotedPrice) {
      return errorResponse(res, 'loadId, ownerPhone, and quotedPrice are required', 400)
    }

    const load = await TransportLoad.findById(loadId)
    if (!load) return errorResponse(res, 'Transport load not found', 404)

    const numericPrice = Number(quotedPrice.toString().replace(/[^\d.]/g, ''))
    if (!numericPrice || isNaN(numericPrice)) {
      return errorResponse(res, 'Please enter a valid numeric quotedPrice', 400)
    }

    const quotation = await TransportQuotation.create({
      loadId: load._id,
      ownerName: ownerName.trim() || 'Transporter',
      ownerPhone: normalizePhone(ownerPhone),
      vehicleType:
        vehicleType ||
        (load.vehicleType === 'Suggest Me Vehicle'
          ? load.suggestedVehicleType || 'Low Bed Trailer'
          : load.vehicleType),
      vehicleNumber: vehicleNumber.trim(),
      quotedPrice: numericPrice,
      estimatedDelivery: estimatedDelivery.trim(),
      notes: notes.trim(),
      status: 'Forwarded',
    })

    if (load.status === 'Open') {
      load.status = 'Quoted'
      await load.save()
    }

    const notifTitle = `💬 New Quotation: ₹${numericPrice}`
    const notifBody = `${quotation.ownerName} quoted ₹${numericPrice} (${quotation.vehicleType}) for ${load.machineName} (${load.pickupLocation} → ${load.dropLocation}). Tap to view.`

    await sendTransportPush({
      phones: [load.customerPhone],
      role: 'customer',
      title: notifTitle,
      body: notifBody,
      data: {
        type: 'transport_quotation_received',
        loadId: load._id.toString(),
        quotationId: quotation._id.toString(),
        targetScreen: 'transport_quotations',
      },
    })

    return successResponse(res, 'Quotation sent to customer via Admin', { quotation }, 201)
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 11. Owner: My Records (Bookings, Quotations, Earnings Summary)
export const getOwnerTransportRecords = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.ownerPhone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No owner phone provided', {
        bookings: [],
        quotations: [],
        summary: { totalEarnings: 0, paidAmount: 0, pendingAmount: 0, totalTrips: 0 },
      })
    }

    const [bookings, quotations] = await Promise.all([
      TransportBooking.find({ ownerPhone: { $regex: new RegExp(cleanPhone, 'i') } })
        .sort({ createdAt: -1 })
        .lean(),
      TransportQuotation.find({ ownerPhone: { $regex: new RegExp(cleanPhone, 'i') } })
        .populate('loadId', 'loadCode machineName pickupLocation dropLocation transportDate status')
        .sort({ createdAt: -1 })
        .lean(),
    ])

    const sanitizedBookings = bookings.map((b) => ({
      ...b,
      customerPhone: b.adminContactAllowed ? b.customerPhone : 'Contact via Admin',
      phoneHidden: !b.adminContactAllowed,
    }))

    const totalEarnings = bookings.reduce((sum, b) => sum + (Number(b.agreedAmount) || 0), 0)
    const paidAmount = bookings.reduce((sum, b) => sum + (Number(b.paidAmount) || 0), 0)

    return successResponse(res, 'Owner transport records fetched', {
      bookings: sanitizedBookings,
      quotations,
      summary: {
        totalEarnings,
        paidAmount,
        pendingAmount: Math.max(0, totalEarnings - paidAmount),
        totalTrips: bookings.length,
      },
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// ==================== ADMIN PANEL ENDPOINTS ====================

// 12. Admin: Full Transport Division Overview (Loads, Vehicles, Quotations, Bookings, Unmasked Contacts)
export const getAdminTransportOverview = async (req, res) => {
  try {
    const [loads, availabilities, transportListings, quotations, bookings] = await Promise.all([
      TransportLoad.find().sort({ createdAt: -1 }).lean(),
      TransportVehicleAvailability.find().sort({ createdAt: -1 }).lean(),
      Listing.find({ type: 'Transport' }).sort({ createdAt: -1 }).lean(),
      TransportQuotation.find()
        .populate('loadId', 'loadCode machineName pickupLocation dropLocation customerName customerPhone')
        .sort({ createdAt: -1 })
        .lean(),
      TransportBooking.find().sort({ createdAt: -1 }).lean(),
    ])

    const totalRevenue = bookings.reduce((sum, b) => sum + (Number(b.agreedAmount) || 0), 0)
    const collectedPayments = bookings.reduce((sum, b) => sum + (Number(b.paidAmount) || 0), 0)

    return successResponse(res, 'Admin transport overview fetched', {
      loads,
      availabilities,
      transportListings,
      quotations,
      bookings,
      stats: {
        totalLoads: loads.length,
        openLoads: loads.filter((l) => ['Open', 'Quoted', 'Matched'].includes(l.status)).length,
        totalVehicles: availabilities.length + transportListings.length,
        returnLoads: availabilities.filter((v) => v.isReturnLoad).length,
        pendingVehicleVerifications: availabilities.filter((v) => v.verificationStatus === 'Pending').length,
        totalQuotations: quotations.length,
        totalBookings: bookings.length,
        totalRevenue,
        collectedPayments,
      },
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 13. Admin: Update Load (Status, Suggested Vehicle, Contact Sharing, Notes)
export const adminUpdateLoad = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    const allowedFields = [
      'status',
      'suggestedVehicleType',
      'vehicleType',
      'adminContactAllowed',
      'adminNotes',
    ]
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) updates[key] = req.body[key]
    }

    const updated = await TransportLoad.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Load not found', 404)

    return successResponse(res, 'Load updated successfully', { load: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 14. Admin: Verify / Reject Transporter Empty Vehicle Availability
export const adminVerifyVehicleAvailability = async (req, res) => {
  try {
    const { id } = req.params
    const { verificationStatus, status } = req.body
    const updates = {}
    if (verificationStatus) updates.verificationStatus = verificationStatus
    if (status) updates.status = status

    const updated = await TransportVehicleAvailability.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Vehicle availability not found', 404)

    await sendTransportPush({
      phones: [updated.ownerPhone],
      role: 'owner',
      title:
        updated.verificationStatus === 'Verified'
          ? `✅ Transport Vehicle Verified (${updated.availabilityCode})`
          : `⚠️ Vehicle Verification Updated (${updated.verificationStatus})`,
      body: `Your ${updated.vehicleType} (${updated.currentLocation}) status is now ${updated.verificationStatus}.`,
      data: {
        type: 'transport_vehicle_verified',
        availabilityId: updated._id.toString(),
        targetScreen: 'owner_vehicles',
      },
    })

    return successResponse(res, `Vehicle marked as ${updated.verificationStatus}`, {
      availability: updated,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 15. Admin: Match Load with Vehicle & Auto-Notify Transporter
export const adminMatchLoadAndVehicle = async (req, res) => {
  try {
    const { loadId, vehicleAvailabilityId } = req.body
    if (!loadId || !vehicleAvailabilityId) {
      return errorResponse(res, 'loadId and vehicleAvailabilityId are required', 400)
    }

    const [load, vehicle] = await Promise.all([
      TransportLoad.findById(loadId),
      TransportVehicleAvailability.findById(vehicleAvailabilityId),
    ])

    if (!load) return errorResponse(res, 'Load not found', 404)
    if (!vehicle) return errorResponse(res, 'Vehicle availability not found', 404)

    load.status = 'Matched'
    load.matchedVehicleId = vehicle._id
    await load.save()

    vehicle.status = 'Matched'
    await vehicle.save()

    await notifyOwnersForLoad(load, [vehicle.ownerPhone])

    await sendTransportPush({
      phones: [load.customerPhone],
      role: 'customer',
      title: `🔗 Transporter Matched for ${load.machineName}`,
      body: `Admin matched ${vehicle.vehicleType} (${vehicle.ownerName}) for ${load.pickupLocation} → ${load.dropLocation}.`,
      data: {
        type: 'transport_load_matched',
        loadId: load._id.toString(),
        targetScreen: 'transport_quotations',
      },
    })

    return successResponse(res, 'Load and vehicle matched & owner notified', {
      load,
      vehicle,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 16. Admin: Update Quotation Status / Price / Notes
export const adminUpdateQuotation = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    if (req.body.status !== undefined) updates.status = req.body.status
    if (req.body.quotedPrice !== undefined) updates.quotedPrice = Number(req.body.quotedPrice)
    if (req.body.adminNotes !== undefined) updates.adminNotes = req.body.adminNotes

    const updated = await TransportQuotation.findByIdAndUpdate(id, updates, { new: true }).populate('loadId')
    if (!updated) return errorResponse(res, 'Quotation not found', 404)

    if (updated.loadId?.customerPhone && updated.status === 'Forwarded') {
      await sendTransportPush({
        phones: [updated.loadId.customerPhone],
        role: 'customer',
        title: `📩 Admin Forwarded Quotation: ₹${updated.quotedPrice}`,
        body: `${updated.vehicleType} available for ${updated.loadId.machineName}. Tap to compare & book.`,
        data: {
          type: 'transport_quotation_received',
          loadId: updated.loadId._id.toString(),
          targetScreen: 'transport_quotations',
        },
      })
    }

    await sendTransportPush({
      phones: [updated.ownerPhone],
      role: 'owner',
      title: `Quotation ${updated.quoteCode}: ${updated.status}`,
      body: `Admin updated quotation ₹${updated.quotedPrice} status to ${updated.status}.`,
      data: { type: 'transport_quotation_status', targetScreen: 'owner_find_load' },
    })

    return successResponse(res, 'Quotation updated successfully', { quotation: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 17. Admin: Update Booking Status, Payment Record, or Customer/Owner Contact Sharing
export const adminUpdateBooking = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    const fields = [
      'bookingStatus',
      'paymentStatus',
      'paidAmount',
      'paymentMode',
      'paymentReference',
      'paymentNotes',
      'adminContactAllowed',
      'agreedAmount',
    ]
    for (const f of fields) {
      if (req.body[f] !== undefined) updates[f] = req.body[f]
    }

    const updated = await TransportBooking.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Booking not found', 404)

    if (updates.bookingStatus === 'Completed' && updated.loadId) {
      await TransportLoad.findByIdAndUpdate(updated.loadId, { status: 'Completed' })
    }

    await Promise.all([
      sendTransportPush({
        phones: [updated.customerPhone],
        role: 'customer',
        title: `🚛 Booking ${updated.bookingCode}: ${updated.bookingStatus}`,
        body: `Payment: ${updated.paymentStatus} (₹${updated.paidAmount || 0}/${updated.agreedAmount || 0}).`,
        data: { type: 'transport_booking_updated', targetScreen: 'transport_bookings' },
      }),
      sendTransportPush({
        phones: [updated.ownerPhone],
        role: 'owner',
        title: `💰 Booking ${updated.bookingCode}: ${updated.bookingStatus}`,
        body: `Payment ${updated.paymentStatus} • Paid ₹${updated.paidAmount || 0} of ₹${updated.agreedAmount || 0}.`,
        data: { type: 'transport_booking_updated', targetScreen: 'transport_bookings' },
      }),
    ])

    return successResponse(res, 'Booking updated successfully', { booking: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}
