import { Category } from '../models/Category.js'
import { mobile, isOwnListing } from '../middlewares/authMiddleware.js'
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

const normalizePhone = mobile

const phoneRegexFor = (raw = '') => {
  const digits = normalizePhone(raw).replace(/\D/g, '').slice(-10)
  return digits ? new RegExp(digits, 'i') : null
}

const maskPhone = (allowed) => (allowed ? null : 'Contact via Admin')

const extractCityKeyword = (loc = '') => {
  const firstPart = loc.toString().split(',')[0].split('(')[0].trim().toLowerCase()
  return firstPart.length >= 3 ? firstPart : loc.toString().trim().toLowerCase()
}

const ensureBookingForAcceptedQuotation = async (quotation, loadDoc = null) => {
  if (!quotation?._id) return null
  const load =
    loadDoc && loadDoc.machineName
      ? loadDoc
      : quotation.loadId
        ? await TransportLoad.findById(quotation.loadId).lean()
        : null
  if (!load?._id) return null

  const existing = await TransportBooking.findOne({
    $or: [{ quotationId: quotation._id }, { loadId: load._id }],
  }).lean()
  if (existing) return existing

  await TransportQuotation.updateMany(
    { loadId: load._id, _id: { $ne: quotation._id }, status: { $in: ['Pending', 'Forwarded'] } },
    { $set: { status: 'Rejected' } }
  )
  if (!['Booked', 'Completed'].includes(load.status)) {
    await TransportLoad.findByIdAndUpdate(load._id, { status: 'Booked' })
  }

  const booking = await TransportBooking.create({
    loadId: load._id,
    quotationId: quotation._id,
    customerName: load.customerName || 'Customer',
    customerPhone: load.customerPhone,
    ownerName: quotation.ownerName || 'Transporter',
    ownerPhone: quotation.ownerPhone,
    pickupLocation: load.pickupLocation,
    dropLocation: load.dropLocation,
    vehicleType: quotation.vehicleType || load.vehicleType || 'Truck',
    machineName: load.machineName || 'Load',
    tripType: load.tripType || 'One Way',
    transportDate: load.transportDate || '',
    agreedAmount: Number(quotation.quotedPrice) || 0,
    bookingStatus: load.status === 'Completed' ? 'Completed' : 'Pending Confirmation',
    paymentStatus: 'Pending',
    adminContactAllowed: load.adminContactAllowed || false,
  })
  return booking.toObject()
}

const syncMissingTransportBookings = async ({ cleanPhone, role = 'customer' }) => {
  const regex = phoneRegexFor(cleanPhone)
  if (!regex) return
  if (role === 'owner') {
    const acceptedQuotes = await TransportQuotation.find({
      ownerPhone: regex,
      status: 'Accepted',
    })
      .populate('loadId')
      .lean()
    for (const q of acceptedQuotes) {
      await ensureBookingForAcceptedQuotation(q, q.loadId)
    }
    return
  }
  const customerLoads = await TransportLoad.find({ customerPhone: regex }).select('_id').lean()
  if (customerLoads.length === 0) return
  const acceptedQuotes = await TransportQuotation.find({
    loadId: { $in: customerLoads.map((l) => l._id) },
    status: 'Accepted',
  }).lean()
  for (const q of acceptedQuotes) {
    await ensureBookingForAcceptedQuotation(q)
  }
}

const activeVehicle = name => typeof name === 'string' && Category.exists({name,categoryType:'transport',status:'Active'})

// Leave unmatched loads for manual review instead of guessing a vehicle name.
export const suggestVehicleForLoad = ({ machineName, weight }, vehicles) => {
  const quantity = String(weight).trim().match(/^(\d+(?:\.\d+)?)\s*(kg|tons?|tonnes?|t)$/i)
  const tons = quantity ? Number(quantity[1]) / (quantity[2].toLowerCase() === 'kg' ? 1000 : 1) : null
  const terms = String(machineName).toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(word => word.length >= 3)
  let best = ''
  let highest = 0
  for (const vehicle of vehicles) {
    const range = vehicle.capacity?.trim().match(/^(?:(\d+(?:\.\d+)?)\s*[-\u2013]\s*)?(\d+(?:\.\d+)?)\s*(tons?|tonnes?|t)$/i)
    if (tons && (!range || tons < Number(range[1] || 0) || tons > Number(range[2]))) continue
    const text = (vehicle.name + ' ' + vehicle.description).toLowerCase()
    const score = terms.filter(word => text.includes(word)).length
    if (score > highest) {
      highest = score
      best = vehicle.name
    } else if (score === highest) {
      best = ''
    }
  }
  return best
}

const sendTransportPush = async ({
  phones = [],
  role = 'owner', // 'owner' | 'customer'
  title,
  body,
  data = {},
}) => {
  try {
    const cleanPhones = [...new Set((phones || []).map(normalizePhone).filter(Boolean))]
    

    const notice = await Notification.create({
      targetScreen:data?.targetScreen,
      recipientPhones: cleanPhones,
      title,
      message: body,
      type: 'Push',
      targetAudience: role === 'customer' ? 'Customers' : 'Owners',
      status: 'Delivered',
      recipientCount: cleanPhones.length || 1,
      isRead: false,
    })

    data = {...data, notificationId:String(notice._id), audience:notice.targetAudience}
    const tokens = new Set()

    if (cleanPhones.length > 0) {
      const devices = await DeviceToken.find({phone:{$in:cleanPhones},verified:true,role},'token').lean()
      devices.forEach(d=>tokens.add(d.token))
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
        ? load.suggestedVehicleType
        : load.vehicleType

    if (!targetVehicle) return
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
    matchedPhones.delete(mobile(load.customerPhone))
    const message = `${load.pickupLocation} → ${load.dropLocation} • ${targetVehicle}${load.weight ? ` (${load.weight})` : ''} • ${load.tripType} on ${load.transportDate}. Tap Find Load to send your quotation!`

    await sendTransportPush({
      phones: Array.from(matchedPhones),
      role: 'owner',
      title,
      body: message,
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

async function loadOptions(category, withImages = false) {
  if (typeof category !== 'string') return null
  const group = await Category.findOne({categoryType:'transport_load',status:'Active',name:category})
    .select(withImages ? 'loadSource loadItems loadImages image' : 'loadSource loadItems').lean()
  if (!group) return null
  const types = {machines:['rent','sell'], materials:['material']}[group.loadSource]
  const custom = new Map((group.loadImages || []).map(entry => [entry.name,entry.image]))
  const rows = types
    ? await Category.find({categoryType:{$in:types},status:'Active'})
      .select(withImages ? 'name image' : 'name').sort({categoryType:1}).lean()
    : (group.loadItems || []).map(name => ({name, image:custom.get(name)}))
  const unique = new Map()
  for (const row of rows) {
    const name = row.name.trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (!unique.has(key)) unique.set(key, {name, image:row.image})
    else if (!unique.get(key).image) unique.get(key).image = row.image
  }
  const entries = [...unique.values()].sort((a,b)=>a.name.localeCompare(b.name))
  return {
    items:entries.map(row=>row.name),
    allowManual:!types,
    ...(withImages && {images:Object.fromEntries(entries.map(row=>[row.name,row.image || group.image || '']))}),
  }
}

export async function getLoadItems(req,res,next) {
  try {
    const options = await loadOptions(req.query.category,true)
    if (!options) return errorResponse(res, 'This load category is unavailable. Please refresh.', 404)
    return successResponse(res, 'Load items retrieved', options)
  } catch (error) { return next(error) }
}

// 1. Customer: Post Load Requirement
export const createTransportLoad = async (req, res) => {
  try {
    const {
      customerName = 'Customer',
      customerPhone,
      customerEmail = '',
      category,
      pickupLocation,
      dropLocation,
      extraStops = [],
      vehicleType,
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

    const [activeLoad, types] = await Promise.all([
      loadOptions(category),
      Category.find({categoryType:'transport',status:'Active'}).select('name description capacity').lean(),
    ])
    if (!activeLoad) return errorResponse(res, 'Please select an active load category.', 400)
    if (typeof machineName !== 'string' || !machineName.trim() ||
        (!activeLoad.allowManual && !activeLoad.items.includes(machineName.trim())) ||
        (activeLoad.allowManual && machineName.trim().length > 120)) {
      return errorResponse(res, 'Choose a valid item for this load category.', 400)
    }
    const suggest = vehicleType === 'Suggest Me Vehicle'
    if (!types.length || (!suggest && !types.some(item => item.name === vehicleType))) {
      return errorResponse(res, 'Please select an active vehicle type.', 400)
    }
    const suggestedVehicleType = suggest ? suggestVehicleForLoad({machineName, weight}, types) : vehicleType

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
    const { vehicleType, location, city, lat, lng, radius } = req.query
    const filter = {
      status: 'Active',
      verificationStatus: { $ne: 'Rejected' },
    }
    const activeTypes = await Category.distinct('name', {categoryType:'transport', status:'Active'})
    const names = vehicleType && vehicleType !== 'All' && vehicleType !== 'Suggest Me Vehicle'
      ? activeTypes.filter(name => name === vehicleType) : activeTypes
    filter.vehicleType = { $in: names }

    const [availPosts, verifiedListings] = await Promise.all([
      TransportVehicleAvailability.find(filter).sort({ createdAt: -1 }).lean(),
      Listing.find({
        type: 'Transport',
        $or: [
          {'specifications.vehicleType': filter.vehicleType},
          {'specifications.vehicleType': {$exists:false}, category:filter.vehicleType},
        ],
        status: 'Active',
        approvalStatus: 'Approved',
      })
        .sort({ createdAt: -1 })
        .lean(),
    ])

    const userLat = lat !== undefined && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null
    const userLng = lng !== undefined && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null
    const radiusKm = Number.isFinite(Number(radius)) && Number(radius) > 0 ? Number(radius) : 50

    const haversineKm = (lat1, lng1, lat2, lng2) => {
      if (![lat1, lng1, lat2, lng2].every((n) => typeof n === 'number' && Number.isFinite(n))) {
        return null
      }
      const toRad = (deg) => (deg * Math.PI) / 180
      const dLat = toRad(lat2 - lat1)
      const dLng = toRad(lng2 - lng1)
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
      return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10
    }

    const locRaw = (location || '').trim().toLowerCase()
    const cityRaw = (city || '').trim().toLowerCase()
    const searchParts = [
      ...(cityRaw ? [cityRaw] : []),
      ...locRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 3 && s !== 'india' && !/^\d{6}$/.test(s)),
    ]
    const matchesLocation = (haystack) => {
      if (!locRaw && !cityRaw) return true
      const h = String(haystack || '').toLowerCase()
      if (!h) return false
      if (locRaw && h.includes(locRaw)) return true
      if (cityRaw && h.includes(cityRaw)) return true
      return searchParts.some((part) => h.includes(part))
    }

    const mappedPosts = availPosts
      .map((v) => {
        const dist =
          userLat != null && userLng != null && v.lat != null && v.lng != null
            ? haversineKm(userLat, userLng, Number(v.lat), Number(v.lng))
            : null
        return { v, dist }
      })
      .filter(({ v, dist }) => {
        const hasGeo = userLat != null && userLng != null
        const hasText = Boolean(locRaw || cityRaw)
        if (!hasGeo && !hasText) return true
        if (hasGeo && dist != null && dist <= radiusKm) return true
        return hasText && matchesLocation(`${v.currentLocation || ''} ${v.locationCity || ''} ${v.returnDestination || ''}`)
      })
      .map(({ v, dist }) => ({
        _id: v._id,
        source: 'availability',
        code: v.availabilityCode,
        ownerName: v.ownerName,
        isOwnListing: isOwnListing(req, v),
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        vehicleType: v.vehicleType,
        vehicleNumber: v.vehicleNumber,
        loadingCapacity: v.loadingCapacity,
        currentLocation: v.currentLocation,
        locationCity: v.locationCity || '',
        lat: v.lat ?? null,
        lng: v.lng ?? null,
        distanceKm: dist,
        availableDate: v.availableDate,
        returnDestination: v.returnDestination,
        isReturnLoad: v.isReturnLoad,
        verificationStatus: v.verificationStatus,
        image: '',
      }))

    const mappedListings = verifiedListings
      .map((l) => {
        const dist =
          userLat != null && userLng != null && l.location?.lat != null && l.location?.lng != null
            ? haversineKm(userLat, userLng, Number(l.location.lat), Number(l.location.lng))
            : null
        return { l, dist }
      })
      .filter(({ l, dist }) => {
        const hasGeo = userLat != null && userLng != null
        const hasText = Boolean(locRaw || cityRaw)
        if (!hasGeo && !hasText) return true
        if (hasGeo && dist != null && dist <= radiusKm) return true
        return (
          hasText &&
          matchesLocation(
            `${l.location?.city || ''} ${l.location?.state || ''} ${l.location?.address || ''} ${l.specifications?.routes || ''}`
          )
        )
      })
      .map(({ l, dist }) => ({
        _id: l._id,
        source: 'listing',
        code: l.listingCode || '',
        ownerName: l.ownerName || 'Verified Transporter',
        isOwnListing: isOwnListing(req, l),
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        vehicleType: l.specifications?.vehicleType || l.category,
        vehicleNumber: l.rcNumber || '',
        loadingCapacity: l.specifications?.capacity || 'Standard',
        currentLocation: l.location?.address || l.location?.city || '',
        locationCity: l.location?.city || '',
        lat: l.location?.lat ?? null,
        lng: l.location?.lng ?? null,
        distanceKm: dist,
        availableDate: l.minDuration || 'Immediate',
        returnDestination: l.specifications?.routes || '',
        isReturnLoad: false,
        verificationStatus: 'Verified',
        rateOrPrice: l.rateOrPrice || 'On Request',
        image: l.image || (Array.isArray(l.images) && l.images[0]) || '',
      }))

    const vehicles = [...mappedPosts, ...mappedListings]
    if (userLat != null && userLng != null) {
      vehicles.sort((a, b) => {
        if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm
        if (a.distanceKm != null) return -1
        if (b.distanceKm != null) return 1
        return 0
      })
    }

    return successResponse(res, 'Available transport vehicles fetched', {
      vehicles,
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
    if (load && mobile(load.customerPhone) !== req.mobile) return errorResponse(res,'This request belongs to another account.',403)
    if (!load) {
      return errorResponse(res, 'Transport load not found', 404)
    }

    const quotes = await TransportQuotation.find({
      loadId,
      status: { $in: ['Forwarded', 'Accepted', 'Pending'] },
    })
      .sort({ quotedPrice: 1, createdAt: -1 })
      .lean()

    const sanitizedQuotes = quotes.filter(q => mobile(q.ownerPhone) !== req.mobile).map((q) => ({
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

    const sanitized = quotes.filter(q => mobile(q.ownerPhone) !== req.mobile).map((q) => {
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

    if (mobile(load.customerPhone) !== req.mobile || String(quotation.loadId) !== String(load._id))
      return errorResponse(res,'This quote does not belong to your request.',403)
    if (mobile(quotation.ownerPhone) === req.mobile)
      return errorResponse(res, 'You cannot place an order on your own listing.', 403)
    if (!['Open','Matched','Quoted'].includes(load.status) || !['Pending','Forwarded'].includes(quotation.status))
      return errorResponse(res,'This quote is no longer available.',409)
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
      bookingStatus: 'Pending Confirmation',
      paymentStatus: 'Pending',
      adminContactAllowed: load.adminContactAllowed || false,
    })

    await sendTransportPush({
      phones: [quotation.ownerPhone],
      role: 'owner',
      title: `📩 New Booking Request (${booking.bookingCode})`,
      body: `Customer requested your quotation ₹${quotation.quotedPrice} for ${load.machineName} (${load.pickupLocation} → ${load.dropLocation}). Tap My Bookings to confirm.`,
      data: {
        type: 'transport_booking_requested',
        bookingId: booking._id.toString(),
        targetScreen: 'transport_bookings',
      },
    })

    await sendTransportPush({
      phones: [load.customerPhone],
      role: 'customer',
      title: `⏳ Booking Request Sent (${booking.bookingCode})`,
      body: `Your transport booking request with ${quotation.ownerName} (${quotation.vehicleType}) for ₹${quotation.quotedPrice} was sent. Waiting for transporter confirmation.`,
      data: {
        type: 'transport_booking_requested',
        bookingId: booking._id.toString(),
        targetScreen: 'transport_bookings',
      },
    })

    const sanitizedBooking = {
      ...booking.toObject(),
      ownerPhone: booking.adminContactAllowed ? booking.ownerPhone : 'Contact via Admin',
      phoneHidden: !booking.adminContactAllowed,
    }

    return successResponse(res, 'Booking request sent. Waiting for transporter confirmation.', { booking: sanitizedBooking }, 201)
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

    await syncMissingTransportBookings({ cleanPhone, role })

    const phoneRegex = phoneRegexFor(cleanPhone)
    const query = role === 'owner' ? { ownerPhone: phoneRegex } : { customerPhone: phoneRegex }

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
    const cleanOwnerPhone = normalizePhone(req.mobile || req.query.ownerPhone || req.user?.phone || '')
    const { vehicleType, origin, destination, matchedOnly } = req.query

    const filter = { customerPhone: { $ne:req.mobile }, status: { $in: ['Open', 'Quoted', 'Matched'] } }
    if (vehicleType && vehicleType !== 'All') {
      filter.$or = [{ vehicleType }, { suggestedVehicleType: vehicleType }]
    }

    const loads = await TransportLoad.find(filter).sort({ createdAt: -1 }).lean()

    let ownerAvailabilities = []
    let ownerTransportListings = []
    let ownerSentQuotes = []
    const ownerPhoneRegex = phoneRegexFor(cleanOwnerPhone)
    if (cleanOwnerPhone && ownerPhoneRegex) {
      ;[ownerAvailabilities, ownerTransportListings, ownerSentQuotes] = await Promise.all([
        TransportVehicleAvailability.find({
          ownerPhone: { $regex: ownerPhoneRegex },
          status: 'Active',
        }).lean(),
        Listing.find({
          type: 'Transport',
          status: 'Active',
          approvalStatus: 'Approved',
          $or: [{ ownerPhone: ownerPhoneRegex }, { contactPhone: ownerPhoneRegex }],
        })
          .select('category specifications location')
          .lean(),
        TransportQuotation.find({
          ownerPhone: { $regex: ownerPhoneRegex },
        }).lean(),
      ])
    }

    const quotedLoadIds = new Set(ownerSentQuotes.map((q) => q.loadId.toString()))

    const originLower = (origin || '').trim().toLowerCase()
    const destLower = (destination || '').trim().toLowerCase()

    const mappedLoads = loads
      .filter((l) => {
        if (mobile(l.customerPhone) === req.mobile) return false
        if (originLower && !(l.pickupLocation || '').toLowerCase().includes(originLower)) return false
        if (destLower && !(l.dropLocation || '').toLowerCase().includes(destLower)) return false
        return true
      })
      .map((l) => {
        const effVehicle =
          l.vehicleType === 'Suggest Me Vehicle' ? l.suggestedVehicleType : l.vehicleType
        const pickupKey = extractCityKeyword(l.pickupLocation)
        const dropKey = extractCityKeyword(l.dropLocation)

        const matchedByAvailability = ownerAvailabilities.some((av) => {
          const typeMatches = av.vehicleType.toLowerCase() === (effVehicle || '').toLowerCase()
          const curLoc = (av.currentLocation || '').toLowerCase()
          const retDest = (av.returnDestination || '').toLowerCase()
          const routeMatches =
            (pickupKey && curLoc.includes(pickupKey)) ||
            (dropKey && retDest.includes(dropKey)) ||
            (pickupKey && retDest.includes(pickupKey))
          return typeMatches || routeMatches
        })

        const matchedByListing = ownerTransportListings.some((lst) => {
          const vType = (lst.specifications?.vehicleType || lst.category || '').toString().toLowerCase()
          const typeMatches = Boolean(vType && effVehicle && vType === effVehicle.toLowerCase())
          const lstCity = (lst.location?.city || lst.location?.address || '').toString().toLowerCase()
          const lstRoutes = (lst.specifications?.routes || '').toString().toLowerCase()
          const routeMatches =
            (pickupKey && (lstCity.includes(pickupKey) || lstRoutes.includes(pickupKey))) ||
            (dropKey && lstRoutes.includes(dropKey))
          return typeMatches || routeMatches
        })

        const isMatched = matchedByAvailability || matchedByListing

        return {
          ...l,
          customerPhone: l.adminContactAllowed ? l.customerPhone : 'Contact via Admin',
          customerEmail: '',
          phoneHidden: !l.adminContactAllowed,
          isMatchedForOwner: isMatched,
          alreadyQuoted: quotedLoadIds.has(l._id.toString()),
        }
      })

    const filteredLoads =
      matchedOnly === 'true' ? mappedLoads.filter((l) => l.isMatchedForOwner) : mappedLoads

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
      vehicleType,
      vehicleNumber = '',
      loadingCapacity,
      currentLocation,
      locationCity = '',
      lat = null,
      lng = null,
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

    if (!await activeVehicle(vehicleType)) return errorResponse(res, 'Select an active vehicle type.', 400)
    const parsedLat = lat !== null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null
    const parsedLng = lng !== null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null
    const doc = await TransportVehicleAvailability.create({
      ownerName: ownerName.trim() || 'Transporter',
      ownerPhone: normalizePhone(ownerPhone),
      listingId: listingId || null,
      vehicleType,
      vehicleNumber: vehicleNumber.trim(),
      loadingCapacity: loadingCapacity.toString().trim(),
      currentLocation: currentLocation.trim(),
      locationCity: locationCity.toString().trim(),
      lat: parsedLat,
      lng: parsedLng,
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

    if (mobile(load.customerPhone) === req.mobile)
      return errorResponse(res,'You cannot submit a quotation on your own post.',403)
    if (!['Open','Matched','Quoted'].includes(load.status))
      return errorResponse(res,'This request is closed.',409)
    const numericPrice = Number(quotedPrice)
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return errorResponse(res, 'Please enter a valid numeric quotedPrice', 400)
    }

    const quotedType = vehicleType || (load.vehicleType === 'Suggest Me Vehicle' ? load.suggestedVehicleType : load.vehicleType)
    if (!await activeVehicle(quotedType)) return errorResponse(res, 'Select an active vehicle type.', 400)
    const quotation = await TransportQuotation.create({
      loadId: load._id,
      ownerName: ownerName.trim() || 'Transporter',
      ownerPhone: normalizePhone(ownerPhone),
      vehicleType: quotedType,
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

    await syncMissingTransportBookings({ cleanPhone, role: 'owner' })
    const phoneRegex = phoneRegexFor(cleanPhone)

    const [bookings, quotations] = await Promise.all([
      TransportBooking.find({ ownerPhone: phoneRegex })
        .sort({ createdAt: -1 })
        .lean(),
      TransportQuotation.find({ ownerPhone: phoneRegex })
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

    if (mobile(load.customerPhone) === mobile(vehicle.ownerPhone)) return errorResponse(res,'Cannot match a user with their own post.',409)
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
    if (req.body.quotedPrice !== undefined) {
      const price=Number(req.body.quotedPrice)
      if(!Number.isFinite(price)||price<=0) return errorResponse(res,'Enter a quotation price greater than zero.',400)
      updates.quotedPrice=price
    }
    if (req.body.adminNotes !== undefined) updates.adminNotes = req.body.adminNotes

    const updated = await TransportQuotation.findByIdAndUpdate(id, updates, { new: true }).populate('loadId')
    if (!updated) return errorResponse(res, 'Quotation not found', 404)

    if (updated.status === 'Accepted' && updated.loadId) {
      await ensureBookingForAcceptedQuotation(updated, updated.loadId)
    }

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

// 18. Owner / Transporter: Dispatch Trip (In Transit) & Mark Delivered / Completed
export async function ownerUpdateTransportBookingStatus(req, res) {
  try {
    const { id } = req.params
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return errorResponse(res, 'Invalid booking ID.', 400)
    }

    const { bookingStatus, vehicleNumber, driverDetails } = req.body || {}
    if (!['Confirmed', 'In Transit', 'Completed', 'Cancelled'].includes(bookingStatus)) {
      return errorResponse(res, 'Invalid transporter booking status update.', 400)
    }

    const booking = await TransportBooking.findById(id)
    if (!booking) {
      return errorResponse(res, 'Booking not found.', 404)
    }

    if (mobile(booking.ownerPhone) !== req.mobile) {
      return errorResponse(res, 'You can only update your own transport bookings.', 403)
    }

    if (['Completed', 'Cancelled'].includes(booking.bookingStatus)) {
      return errorResponse(res, `Booking is already ${booking.bookingStatus} and cannot be changed.`, 409)
    }

    if (booking.bookingStatus === 'Pending Confirmation') {
      if (!['Confirmed', 'Cancelled'].includes(bookingStatus)) {
        return errorResponse(res, 'Please confirm the booking request first before dispatching.', 409)
      }
    } else if (bookingStatus === 'Confirmed' || bookingStatus === 'Cancelled') {
      return errorResponse(res, `Booking is already ${booking.bookingStatus}.`, 409)
    }

    if (bookingStatus === 'In Transit' && booking.bookingStatus !== 'Confirmed') {
      return errorResponse(res, `Booking is already ${booking.bookingStatus}.`, 409)
    }

    booking.bookingStatus = bookingStatus
    if (typeof vehicleNumber === 'string' && vehicleNumber.trim()) {
      booking.vehicleNumber = vehicleNumber.trim().slice(0, 80)
    }
    if (typeof driverDetails === 'string' && driverDetails.trim()) {
      booking.driverDetails = driverDetails.trim().slice(0, 120)
    }
    await booking.save()

    if (bookingStatus === 'Cancelled') {
      if (booking.quotationId) {
        await TransportQuotation.findByIdAndUpdate(booking.quotationId, { status: 'Rejected' })
      }
      if (booking.loadId) {
        const hasOtherQuotes = await TransportQuotation.exists({
          loadId: booking.loadId,
          _id: { $ne: booking.quotationId },
        })
        await TransportLoad.findByIdAndUpdate(booking.loadId, {
          status: hasOtherQuotes ? 'Quoted' : 'Open',
        })
      }
    } else if (booking.loadId && (bookingStatus === 'In Transit' || bookingStatus === 'Completed')) {
      await TransportLoad.findByIdAndUpdate(booking.loadId, { status: bookingStatus })
    }

    const notifCopy = {
      Confirmed: {
        title: `✅ Transport Booking Confirmed (${booking.bookingCode})`,
        body: `${booking.ownerName} confirmed your transport booking (${booking.vehicleType}) for ${booking.machineName}.`,
      },
      'In Transit': {
        title: `🚛 Load Dispatched (${booking.bookingCode})`,
        body: `${booking.ownerName} dispatched ${booking.machineName} (${booking.vehicleType})${booking.vehicleNumber ? ` • ${booking.vehicleNumber}` : ''}.`,
      },
      Completed: {
        title: `✅ Load Delivered (${booking.bookingCode})`,
        body: `${booking.ownerName} completed delivery of ${booking.machineName} to ${booking.dropLocation}.`,
      },
      Cancelled: {
        title: `❌ Booking Request Declined (${booking.bookingCode})`,
        body: `${booking.ownerName} declined your booking request for ${booking.machineName}. Your load is open for other quotes.`,
      },
    }[bookingStatus]

    await sendTransportPush({
      phones: [booking.customerPhone],
      role: 'customer',
      title: notifCopy.title,
      body: notifCopy.body,
      data: {
        type: 'transport_booking_updated',
        bookingId: booking._id.toString(),
        targetScreen: 'transport_bookings',
      },
    })

    const sanitizedBooking = {
      ...(typeof booking.toObject === 'function' ? booking.toObject() : booking),
      customerPhone: booking.adminContactAllowed ? booking.customerPhone : maskPhone(false),
      contactViaAdmin: !booking.adminContactAllowed,
    }

    return successResponse(res, `Booking marked as ${bookingStatus}`, { booking: sanitizedBooking })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}
