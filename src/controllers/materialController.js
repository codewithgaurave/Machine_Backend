import {
  MATERIAL_CATEGORIES,
  MaterialSupplierListing,
} from '../models/MaterialSupplierListing.js'
import { MaterialRequirement } from '../models/MaterialRequirement.js'
import { MaterialQuotation } from '../models/MaterialQuotation.js'
import { MaterialOrder } from '../models/MaterialOrder.js'
import { Listing } from '../models/Listing.js'
import { Owner } from '../models/Owner.js'
import { Customer } from '../models/Customer.js'
import { DeviceToken } from '../models/DeviceToken.js'
import { Notification } from '../models/Notification.js'
import { sendPushNotification } from '../utils/fcmService.js'
import { successResponse, errorResponse } from '../utils/apiResponse.js'

const normalizePhone = (raw = '') =>
  raw.toString().replace(/^\+91/, '').replace(/\s+/g, '').replace(/-/g, '').trim()

const extractCityKeyword = (loc = '') => {
  const firstPart = loc.toString().split(',')[0].split('(')[0].trim().toLowerCase()
  return firstPart.length >= 3 ? firstPart : loc.toString().trim().toLowerCase()
}

// Haversine distance in km
const haversineKm = (lat1, lon1, lat2, lon2) => {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number' ||
    !lat1 ||
    !lon1 ||
    !lat2 ||
    !lon2
  ) {
    return null
  }
  const toRad = (deg) => (deg * Math.PI) / 180
  const R = 6371
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Math.round(R * c)
}

export const MATERIAL_CATALOG_SPECS = {
  'RMC Concrete': {
    grades: ['M15', 'M20', 'M25', 'M30', 'M35', 'M40', 'M45'],
    brands: ['UltraTech RMC', 'ACC Concrete', 'RDC Concrete', 'Nuvoco', 'Local Batching Plant'],
    sizes: ['20mm Aggregate Mix', '10mm Pumpable Mix', 'Self Compacting (SCC)'],
    units: ['m³ (Cubic Meter)'],
    isRmc: true,
  },
  Cement: {
    grades: ['OPC 43 Grade', 'OPC 53 Grade', 'PPC', 'PSC (Slag)'],
    brands: ['UltraTech', 'ACC', 'Ambuja', 'Shree / Bangur', 'Dalmia', 'JK Lakshmi'],
    sizes: ['50 Kg Bag', 'Bulk Silo / Jumbo Bag'],
    units: ['Bags (50 Kg)', 'Ton'],
    isRmc: false,
  },
  Sand: {
    grades: ['Morang / Coarse River Sand', 'Fine Plaster Sand', 'M-Sand (Crushed)', 'P-Sand'],
    brands: ['Son River / Local Mine', 'Banas / Chambal', 'Crusher M-Sand'],
    sizes: ['Coarse (Zone II)', 'Fine (Zone III/IV)', 'Washed'],
    units: ['Cu.Ft (Cubic Feet)', 'Ton', 'Brass', 'Dumper Load'],
    isRmc: false,
  },
  Gitti: {
    grades: ['20mm Crushed Stone', '10mm Grit / Baby Gitti', '40mm Ballast', 'GSB / WMM'],
    brands: ['Black Granite Crusher', 'Quartzite Quarry', 'Local Crusher'],
    sizes: ['10mm', '20mm', '40mm', 'Mixed 10+20mm'],
    units: ['Cu.Ft (Cubic Feet)', 'Ton', 'Brass', 'Hyva / Dumper'],
    isRmc: false,
  },
  'Steel/TMT': {
    grades: ['Fe 500', 'Fe 500D', 'Fe 550', 'Fe 550D'],
    brands: ['Tata Tiscon', 'JSW Neosteel', 'SAIL', 'Jindal Panther', 'Kamdhenu', 'Gallantt'],
    sizes: ['8mm', '10mm', '12mm', '16mm', '20mm', '25mm', 'Mixed Dia'],
    units: ['Ton', 'Kilogram (Kg)', 'Bundles'],
    isRmc: false,
  },
  Bricks: {
    grades: ['1st Class Red Clay (Awwal)', '2nd Class Red Brick', 'Fly Ash Brick', 'Machine Made'],
    brands: ['Local Bhatta', 'Kiln Red Clay', 'Eco Fly Ash'],
    sizes: ['9 x 4.5 x 3 inch (Standard)', '230 x 110 x 75 mm'],
    units: ['Pieces (Nos.)', '1000 Pcs', 'Tractor / Truckload'],
    isRmc: false,
  },
  'AAC Blocks': {
    grades: ['Standard Density (550-650 kg/m³)', 'High Strength Block'],
    brands: ['UltraTech Xtralite', 'Magicrete', 'Siporex', 'Biltech', 'Renacon', 'Local Plant'],
    sizes: ['600 x 200 x 100mm (4 inch)', '600 x 200 x 150mm (6 inch)', '600 x 200 x 200mm (8 inch)'],
    units: ['Pieces (Nos.)', 'm³ (Cubic Meter)', 'Pallet / Truckload'],
    isRmc: false,
  },
  Soil: {
    grades: ['Filling Mitti / Earth', 'Murrum / Red Soil', 'Garden / Top Soil'],
    brands: ['Site Excavation / Local Quarry'],
    sizes: ['Loose Bulk', 'Screened / Clean'],
    units: ['Cu.Ft (Cubic Feet)', 'Dumper / Hyva Load', 'Tractor Trolley', 'Ton'],
    isRmc: false,
  },
  'Other Materials': {
    grades: ['Standard Construction Grade', 'Commercial Grade'],
    brands: ['Specify in Notes / Any Brand'],
    sizes: ['Standard Size', 'Custom'],
    units: ['Ton', 'Pieces (Nos.)', 'Bags', 'Cu.Ft', 'm³'],
    isRmc: false,
  },
}

const sendMaterialPush = async ({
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
      const fallbackDevices = await DeviceToken.find({ role: { $in: [role, 'all'] } }, 'token').lean()
      fallbackDevices.forEach((d) => d.token && tokens.add(d.token))
    }

    const tokenList = Array.from(tokens).filter((t) => typeof t === 'string' && t.trim().length > 10)
    if (tokenList.length > 0) {
      await sendPushNotification({ tokens: tokenList, title, body, data })
    }
    return tokenList.length
  } catch (err) {
    console.error('[Material Push] Error:', err.message)
    return 0
  }
}

const isSupplierLocationMatched = (supplier, reqDoc) => {
  const dist = haversineKm(
    supplier.latitude,
    supplier.longitude,
    reqDoc.latitude,
    reqDoc.longitude
  )
  if (dist !== null) {
    const radius = Number(supplier.deliveryRadiusKm) || 50
    return dist <= radius
  }
  const supCity = extractCityKeyword(supplier.city || supplier.plantLocation)
  const reqCity = extractCityKeyword(reqDoc.city || reqDoc.deliveryLocation)
  if (!supCity || !reqCity) return true
  return supCity.includes(reqCity) || reqCity.includes(supCity)
}

// ==================== CUSTOMER ENDPOINTS ====================

// 1. Material Catalog (9 Categories + Grade/Brand/Size/Unit specs)
export const getMaterialCatalog = async (req, res) => {
  return successResponse(res, 'Material catalog retrieved', {
    categories: MATERIAL_CATEGORIES,
    specs: MATERIAL_CATALOG_SPECS,
  })
}

// 2. Customer: Post Material Requirement + Auto-Match Nearby Suppliers & Notify
export const createMaterialRequirement = async (req, res) => {
  try {
    const {
      customerName = 'Customer',
      customerPhone,
      customerEmail = '',
      materialCategory,
      grade = '',
      brand = '',
      size = '',
      quantity,
      unit = 'Ton',
      rmcServiceType = '',
      rmcConcreteGrade = '',
      rmcQuantityCubicMeters = '',
      transitMixerRequired = false,
      concretePumpRequired = false,
      pickupPlantLocation = '',
      pickupLat = null,
      pickupLng = null,
      estimatedDistanceKm = null,
      deliveryLocation,
      city = '',
      latitude = null,
      longitude = null,
      requiredDate,
      requiredTime = 'Any Time',
      deliveryMode = 'Transport Required',
      expectedBudget = '',
      notes = '',
    } = req.body

    if (!customerPhone || !materialCategory || !quantity || !deliveryLocation || !requiredDate) {
      return errorResponse(
        res,
        'customerPhone, materialCategory, quantity, deliveryLocation, and requiredDate are required',
        400
      )
    }

    const activeSuppliers = await MaterialSupplierListing.find({
      materialCategory,
      status: 'Active',
      verificationStatus: { $ne: 'Rejected' },
      inStock: true,
    }).lean()

    const tempReq = { city, deliveryLocation, latitude, longitude }
    const matchedSuppliers = activeSuppliers.filter((s) => isSupplierLocationMatched(s, tempReq))

    const pLat = typeof pickupLat === 'number' ? pickupLat : (pickupLat != null && pickupLat !== '' ? Number(pickupLat) : null)
    const pLng = typeof pickupLng === 'number' ? pickupLng : (pickupLng != null && pickupLng !== '' ? Number(pickupLng) : null)
    const dLat = typeof latitude === 'number' ? latitude : (latitude != null && latitude !== '' ? Number(latitude) : null)
    const dLng = typeof longitude === 'number' ? longitude : (longitude != null && longitude !== '' ? Number(longitude) : null)

    const calcDist =
      estimatedDistanceKm != null && !isNaN(Number(estimatedDistanceKm))
        ? Number(estimatedDistanceKm)
        : haversineKm(pLat, pLng, dLat, dLng)

    const needsMixer =
      Boolean(transitMixerRequired) ||
      rmcServiceType === 'RMC + Transit Mixer Delivery' ||
      rmcServiceType === 'Only Transit Mixer'

    const requirement = await MaterialRequirement.create({
      customerName: customerName.trim() || 'Customer',
      customerPhone: normalizePhone(customerPhone),
      customerEmail: customerEmail.trim(),
      materialCategory,
      grade: grade.toString().trim(),
      brand: brand.toString().trim(),
      size: size.toString().trim(),
      quantity: quantity.toString().trim(),
      unit: unit.toString().trim() || 'Ton',
      rmcServiceType: rmcServiceType.toString().trim(),
      rmcConcreteGrade: rmcConcreteGrade.toString().trim(),
      rmcQuantityCubicMeters: rmcQuantityCubicMeters.toString().trim(),
      transitMixerRequired: needsMixer,
      concretePumpRequired: Boolean(concretePumpRequired),
      pickupPlantLocation: pickupPlantLocation.toString().trim(),
      pickupLat: !isNaN(pLat) ? pLat : null,
      pickupLng: !isNaN(pLng) ? pLng : null,
      estimatedDistanceKm: calcDist,
      deliveryLocation: deliveryLocation.trim(),
      city: city.trim() || extractCityKeyword(deliveryLocation),
      latitude: !isNaN(dLat) ? dLat : null,
      longitude: !isNaN(dLng) ? dLng : null,
      requiredDate: requiredDate.toString().trim(),
      requiredTime: requiredTime.toString().trim(),
      deliveryMode: deliveryMode === 'Self Pickup' ? 'Self Pickup' : 'Transport Required',
      expectedBudget: expectedBudget.toString().trim(),
      notes: notes.toString().trim(),
      status: matchedSuppliers.length > 0 ? 'Matched' : 'Open',
      matchedSupplierIds: matchedSuppliers.map((s) => s._id),
    })

    const matchedPhones = matchedSuppliers.map((s) => normalizePhone(s.ownerPhone)).filter(Boolean)
    const rmcLabel =
      materialCategory === 'RMC Concrete'
        ? ` (${rmcConcreteGrade || grade} • ${rmcQuantityCubicMeters || quantity} m³${transitMixerRequired ? ' • Mixer' : ''}${concretePumpRequired ? ' • Pump' : ''})`
        : ` (${quantity} ${unit})`

    await sendMaterialPush({
      phones: matchedPhones,
      role: 'owner',
      title: `🧱 New Material Requirement: ${materialCategory}`,
      body: `${requirement.reqCode}: ${materialCategory}${rmcLabel} at ${deliveryLocation} on ${requiredDate}. Tap to send quotation!`,
      broadcastIfNoTokens: true,
      data: {
        type: 'material_requirement_match',
        requirementId: requirement._id.toString(),
        targetScreen: 'owner_material_requirements',
      },
    })

    return successResponse(
      res,
      'Material requirement posted successfully',
      { requirement, matchedSuppliersCount: matchedSuppliers.length },
      201
    )
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 3. Customer: My Material Requirements (with quotes count)
export const getMyMaterialRequirements = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.phone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No phone provided', { requirements: [] })
    }

    const requirements = await MaterialRequirement.find({
      customerPhone: { $regex: new RegExp(cleanPhone, 'i') },
    })
      .sort({ createdAt: -1 })
      .lean()

    const reqIds = requirements.map((r) => r._id)
    const quotesAgg = await MaterialQuotation.aggregate([
      { $match: { requirementId: { $in: reqIds }, status: { $in: ['Pending', 'Forwarded', 'Accepted'] } } },
      { $group: { _id: '$requirementId', count: { $sum: 1 } } },
    ])

    const countMap = {}
    for (const row of quotesAgg) {
      countMap[row._id.toString()] = row.count
    }

    const enriched = requirements.map((r) => ({
      ...r,
      quotesCount: countMap[r._id.toString()] || 0,
    }))

    return successResponse(res, 'Customer material requirements fetched', { requirements: enriched })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 4. Customer: Quotations for a Single Requirement (Supplier Phone Masked)
export const getRequirementQuotations = async (req, res) => {
  try {
    const { reqId } = req.params
    const requirement = await MaterialRequirement.findById(reqId).lean()
    if (!requirement) {
      return errorResponse(res, 'Material requirement not found', 404)
    }

    const quotations = await MaterialQuotation.find({
      requirementId: reqId,
      status: { $in: ['Forwarded', 'Accepted', 'Pending'] },
    })
      .sort({ totalPrice: 1, createdAt: -1 })
      .lean()

    const sanitized = quotations.map((q) => ({
      ...q,
      supplierPhone: requirement.adminContactAllowed ? q.supplierPhone : 'Contact via Admin',
      phoneHidden: !requirement.adminContactAllowed,
    }))

    return successResponse(res, 'Material quotations retrieved', {
      requirement,
      quotations: sanitized,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 5. Customer: All Quotations Across Customer Requirements (Supplier Phone Masked)
export const getMyMaterialQuotations = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.phone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No phone provided', { quotations: [] })
    }

    const requirements = await MaterialRequirement.find({
      customerPhone: { $regex: new RegExp(cleanPhone, 'i') },
    }).lean()

    if (requirements.length === 0) {
      return successResponse(res, 'No quotations found', { quotations: [] })
    }

    const reqMap = new Map(requirements.map((r) => [r._id.toString(), r]))
    const quotations = await MaterialQuotation.find({
      requirementId: { $in: requirements.map((r) => r._id) },
      status: { $in: ['Forwarded', 'Accepted', 'Pending'] },
    })
      .sort({ createdAt: -1 })
      .lean()

    const sanitized = quotations.map((q) => {
      const parent = reqMap.get(q.requirementId?.toString()) || {}
      return {
        ...q,
        supplierPhone: parent.adminContactAllowed ? q.supplierPhone : 'Contact via Admin',
        phoneHidden: !parent.adminContactAllowed,
        requirement: parent,
      }
    })

    return successResponse(res, 'Customer material quotations fetched', { quotations: sanitized })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 6. Customer: Confirm Order from a Quotation
export const confirmMaterialOrder = async (req, res) => {
  try {
    const { requirementId, quotationId } = req.body
    if (!requirementId || !quotationId) {
      return errorResponse(res, 'requirementId and quotationId are required', 400)
    }

    const [requirement, quotation] = await Promise.all([
      MaterialRequirement.findById(requirementId),
      MaterialQuotation.findById(quotationId),
    ])

    if (!requirement) return errorResponse(res, 'Material requirement not found', 404)
    if (!quotation) return errorResponse(res, 'Material quotation not found', 404)

    quotation.status = 'Accepted'
    await quotation.save()

    await MaterialQuotation.updateMany(
      {
        requirementId: requirement._id,
        _id: { $ne: quotation._id },
        status: { $in: ['Pending', 'Forwarded'] },
      },
      { $set: { status: 'Rejected' } }
    )

    requirement.status = 'Ordered'
    await requirement.save()

    const summary = [
      requirement.materialCategory,
      requirement.rmcConcreteGrade || requirement.grade,
      requirement.brand,
      requirement.size,
    ]
      .filter(Boolean)
      .join(' • ')

    const needsTransport =
      requirement.deliveryMode === 'Transport Required' ||
      requirement.transitMixerRequired ||
      requirement.concretePumpRequired

    const order = await MaterialOrder.create({
      requirementId: requirement._id,
      quotationId: quotation._id,
      customerName: requirement.customerName,
      customerPhone: requirement.customerPhone,
      supplierName: quotation.businessName || quotation.supplierName,
      supplierPhone: quotation.supplierPhone,
      materialCategory: requirement.materialCategory,
      materialSummary: summary,
      quantity:
        requirement.materialCategory === 'RMC Concrete' && requirement.rmcQuantityCubicMeters
          ? requirement.rmcQuantityCubicMeters
          : requirement.quantity,
      unit: requirement.unit,
      deliveryLocation: requirement.deliveryLocation,
      requiredDate: requirement.requiredDate,
      requiredTime: requirement.requiredTime,
      deliveryMode: requirement.deliveryMode,
      agreedAmount: quotation.totalPrice,
      orderStatus: 'Confirmed',
      paymentStatus: 'Pending',
      transportStatus: needsTransport ? 'Pending Assignment' : 'Not Needed',
      transitMixerAssigned: false,
      pumpAssigned: false,
      adminContactAllowed: requirement.adminContactAllowed || false,
    })

    await Promise.all([
      sendMaterialPush({
        phones: [quotation.supplierPhone],
        role: 'owner',
        title: `✅ Material Order Confirmed (${order.orderCode})`,
        body: `Customer confirmed ₹${quotation.totalPrice} order for ${requirement.materialCategory} (${order.quantity} ${order.unit}) at ${requirement.deliveryLocation}.`,
        data: {
          type: 'material_order_confirmed',
          orderId: order._id.toString(),
          targetScreen: 'owner_material_orders',
        },
      }),
      sendMaterialPush({
        phones: [requirement.customerPhone],
        role: 'customer',
        title: `🎉 Order Confirmed (${order.orderCode})`,
        body: `Your ${requirement.materialCategory} order (₹${quotation.totalPrice}) is confirmed via Machine Wallah Admin.`,
        data: {
          type: 'material_order_confirmed',
          orderId: order._id.toString(),
          targetScreen: 'customer_material_orders',
        },
      }),
    ])

    const sanitizedOrder = {
      ...order.toObject(),
      supplierPhone: order.adminContactAllowed ? order.supplierPhone : 'Contact via Admin',
      phoneHidden: !order.adminContactAllowed,
    }

    return successResponse(res, 'Material order confirmed successfully', { order: sanitizedOrder }, 201)
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 7. Customer / Supplier: My Material Orders (Phones Masked unless Admin Allowed)
export const getMyMaterialOrders = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.phone || req.user?.phone || '')
    const role = (req.query.role || 'customer').toLowerCase()
    if (!cleanPhone) {
      return successResponse(res, 'No phone provided', { orders: [] })
    }

    const query =
      role === 'owner'
        ? { supplierPhone: { $regex: new RegExp(cleanPhone, 'i') } }
        : { customerPhone: { $regex: new RegExp(cleanPhone, 'i') } }

    const orders = await MaterialOrder.find(query).sort({ createdAt: -1 }).lean()

    const sanitized = orders.map((o) => ({
      ...o,
      customerPhone: role === 'customer' || o.adminContactAllowed ? o.customerPhone : 'Contact via Admin',
      supplierPhone: role === 'owner' || o.adminContactAllowed ? o.supplierPhone : 'Contact via Admin',
      contactViaAdmin: !o.adminContactAllowed,
    }))

    return successResponse(res, 'Material orders fetched', { orders: sanitized })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 8. Customer: Browse Available Materials & Verified Suppliers (Supplier Phones Masked)
export const browseMaterialSuppliers = async (req, res) => {
  try {
    const { category, location } = req.query
    const filter = {
      status: 'Active',
      verificationStatus: { $ne: 'Rejected' },
      inStock: true,
    }
    if (category && category !== 'All') {
      filter.materialCategory = category
    }

    const [suppliers, legacyListings] = await Promise.all([
      MaterialSupplierListing.find(filter).sort({ createdAt: -1 }).lean(),
      Listing.find({ type: 'Material', status: 'Active', approvalStatus: 'Approved' })
        .sort({ createdAt: -1 })
        .lean(),
    ])

    const locLower = (location || '').trim().toLowerCase()

    const mappedSuppliers = suppliers
      .filter((s) => {
        if (!locLower) return true
        return (
          (s.plantLocation || '').toLowerCase().includes(locLower) ||
          (s.city || '').toLowerCase().includes(locLower)
        )
      })
      .map((s) => ({
        ...s,
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        source: 'material_supplier',
      }))

    const mappedLegacy = legacyListings
      .filter((l) => {
        if (category && category !== 'All') {
          const cat = `${l.category || ''} ${l.title || ''}`.toLowerCase()
          if (!cat.includes(category.toLowerCase().split('/')[0])) return false
        }
        if (locLower) {
          const locStr = `${l.location?.city || ''} ${l.location?.address || ''}`.toLowerCase()
          if (!locStr.includes(locLower)) return false
        }
        return true
      })
      .map((l) => ({
        _id: l._id,
        supplierCode: l.listingCode || 'MAT',
        ownerName: l.ownerName || 'Verified Supplier',
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        businessName: l.ownerName || 'Verified Supplier',
        plantLocation: l.location?.address || l.location?.city || '',
        city: l.location?.city || '',
        materialCategory: l.category || 'Other Materials',
        materialName: l.title || 'Construction Material',
        grade: l.specifications?.grade || '',
        unit: l.specifications?.unit || l.rateUnit || 'Ton',
        ratePerUnit: Number((l.rateOrPrice || '').toString().replace(/[^\d.]/g, '')) || 0,
        stockQuantity: 100,
        inStock: true,
        verificationStatus: 'Verified',
        source: 'listing',
      }))

    return successResponse(res, 'Available material suppliers fetched', {
      materials: [...mappedSuppliers, ...mappedLegacy],
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// ==================== SUPPLIER / OWNER ENDPOINTS ====================

// 9. Supplier: Add Material + Plant / Shop / Stock Location
export const addSupplierMaterial = async (req, res) => {
  try {
    const {
      ownerName = 'Supplier',
      ownerPhone,
      businessName = '',
      plantLocation,
      city = '',
      state = '',
      latitude = null,
      longitude = null,
      deliveryRadiusKm = 50,
      dailyCapacity = '',
      materialCategory,
      materialName = '',
      grade = '',
      brand = '',
      size = '',
      unit = 'Ton',
      ratePerUnit,
      stockQuantity = 0,
      inStock = true,
      hasTransitMixer = false,
      hasConcretePump = false,
      images = [],
      notes = '',
    } = req.body

    if (!ownerPhone || !plantLocation || !materialCategory || ratePerUnit === undefined) {
      return errorResponse(
        res,
        'ownerPhone, plantLocation, materialCategory, and ratePerUnit are required',
        400
      )
    }

    const listing = await MaterialSupplierListing.create({
      ownerName: ownerName.trim() || 'Supplier',
      ownerPhone: normalizePhone(ownerPhone),
      businessName: businessName.trim() || ownerName.trim(),
      plantLocation: plantLocation.trim(),
      city: city.trim() || extractCityKeyword(plantLocation),
      state: state.trim(),
      latitude: typeof latitude === 'number' ? latitude : null,
      longitude: typeof longitude === 'number' ? longitude : null,
      deliveryRadiusKm: Number(deliveryRadiusKm) || 50,
      dailyCapacity: dailyCapacity.toString().trim(),
      materialCategory,
      materialName: materialName.trim(),
      grade: grade.toString().trim(),
      brand: brand.toString().trim(),
      size: size.toString().trim(),
      unit: unit.toString().trim() || 'Ton',
      ratePerUnit: Number(ratePerUnit) || 0,
      stockQuantity: Number(stockQuantity) || 0,
      inStock: Boolean(inStock),
      hasTransitMixer: Boolean(hasTransitMixer),
      hasConcretePump: Boolean(hasConcretePump),
      images: Array.isArray(images) ? images : [],
      notes: notes.toString().trim(),
      verificationStatus: 'Pending',
      status: 'Active',
    })

    return successResponse(
      res,
      'Material & plant stock added successfully (pending Admin verification)',
      { supplierMaterial: listing },
      201
    )
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 10. Supplier: Get My Materials & Stock
export const getMySupplierMaterials = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.ownerPhone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No owner phone provided', { materials: [] })
    }

    const materials = await MaterialSupplierListing.find({
      ownerPhone: { $regex: new RegExp(cleanPhone, 'i') },
    })
      .sort({ createdAt: -1 })
      .lean()

    return successResponse(res, 'Supplier materials fetched', { materials })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 11. Supplier: Quick Update Stock, Rate, Delivery Area & Capacity
export const updateSupplierStockAndRate = async (req, res) => {
  try {
    const { id } = req.params
    const allowed = [
      'ratePerUnit',
      'stockQuantity',
      'inStock',
      'status',
      'deliveryRadiusKm',
      'dailyCapacity',
      'plantLocation',
      'city',
      'hasTransitMixer',
      'hasConcretePump',
      'grade',
      'brand',
      'size',
      'notes',
    ]
    const updates = {}
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key]
    }
    if (updates.stockQuantity !== undefined && Number(updates.stockQuantity) <= 0) {
      updates.inStock = false
      updates.status = 'Out of Stock'
    } else if (updates.inStock === true && !updates.status) {
      updates.status = 'Active'
    }

    const updated = await MaterialSupplierListing.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Material stock entry not found', 404)

    return successResponse(res, 'Stock and rate updated successfully', { supplierMaterial: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 12. Supplier: Find Customer Material Requirements (Location & Category Matched, Phone Masked)
export const findCustomerRequirementsForSupplier = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.ownerPhone || req.user?.phone || '')
    const { category, location } = req.query

    const filter = { status: { $in: ['Open', 'Matched', 'Quoted'] } }
    if (category && category !== 'All') {
      filter.materialCategory = category
    }

    const requirements = await MaterialRequirement.find(filter).sort({ createdAt: -1 }).lean()

    let supplierListings = []
    let sentQuotes = []
    if (cleanPhone) {
      ;[supplierListings, sentQuotes] = await Promise.all([
        MaterialSupplierListing.find({
          ownerPhone: { $regex: new RegExp(cleanPhone, 'i') },
          status: 'Active',
        }).lean(),
        MaterialQuotation.find({
          supplierPhone: { $regex: new RegExp(cleanPhone, 'i') },
        }).lean(),
      ])
    }

    const quotedReqIds = new Set(sentQuotes.map((q) => q.requirementId.toString()))
    const locLower = (location || '').trim().toLowerCase()

    const list = requirements
      .filter((r) => {
        if (!locLower) return true
        return (
          (r.deliveryLocation || '').toLowerCase().includes(locLower) ||
          (r.city || '').toLowerCase().includes(locLower)
        )
      })
      .map((r) => {
        const isMatched = supplierListings.some(
          (s) => s.materialCategory === r.materialCategory && isSupplierLocationMatched(s, r)
        )
        return {
          ...r,
          customerPhone: r.adminContactAllowed ? r.customerPhone : 'Contact via Admin',
          customerEmail: '',
          phoneHidden: !r.adminContactAllowed,
          isMatchedForSupplier: isMatched,
          alreadyQuoted: quotedReqIds.has(r._id.toString()),
        }
      })

    return successResponse(res, 'Customer material requirements fetched', { requirements: list })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 13. Supplier: Send Quotation for a Customer Requirement
export const sendMaterialQuotation = async (req, res) => {
  try {
    const {
      requirementId,
      supplierListingId = null,
      supplierName = 'Supplier',
      supplierPhone,
      businessName = '',
      plantLocation = '',
      ratePerUnit = 0,
      materialAmount = 0,
      gstPercent = 0,
      gstAmount = 0,
      transportCharge = 0,
      pumpCharge = 0,
      totalPrice,
      estimatedDelivery = 'Same Day / Next Day',
      deliveryMode,
      notes = '',
    } = req.body

    if (!requirementId || !supplierPhone || (totalPrice === undefined && !materialAmount)) {
      return errorResponse(
        res,
        'requirementId, supplierPhone, and totalPrice (or materialAmount) are required',
        400
      )
    }

    const requirement = await MaterialRequirement.findById(requirementId)
    if (!requirement) return errorResponse(res, 'Material requirement not found', 404)

    const matAmtNum = Number(materialAmount) || 0
    const gstPctNum = Number(gstPercent) || 0
    const gstAmtNum =
      Number(gstAmount) ||
      (gstPctNum > 0 && matAmtNum > 0 ? Math.round((matAmtNum * gstPctNum) / 100) : 0)

    const computedTotal =
      Number(totalPrice) ||
      matAmtNum + gstAmtNum + Number(transportCharge || 0) + Number(pumpCharge || 0)

    if (!computedTotal || isNaN(computedTotal)) {
      return errorResponse(res, 'Please enter a valid numeric totalPrice', 400)
    }

    const quotation = await MaterialQuotation.create({
      requirementId: requirement._id,
      supplierListingId: supplierListingId || null,
      supplierName: supplierName.trim() || 'Supplier',
      supplierPhone: normalizePhone(supplierPhone),
      businessName: businessName.trim() || supplierName.trim(),
      plantLocation: plantLocation.trim(),
      ratePerUnit: Number(ratePerUnit) || 0,
      materialAmount: matAmtNum || computedTotal,
      gstPercent: gstPctNum,
      gstAmount: gstAmtNum,
      transportCharge: Number(transportCharge) || 0,
      pumpCharge: Number(pumpCharge) || 0,
      totalPrice: computedTotal,
      estimatedDelivery: estimatedDelivery.trim(),
      deliveryMode: deliveryMode || requirement.deliveryMode,
      notes: notes.trim(),
      status: 'Forwarded',
    })

    if (requirement.status === 'Open' || requirement.status === 'Matched') {
      requirement.status = 'Quoted'
      await requirement.save()
    }

    await sendMaterialPush({
      phones: [requirement.customerPhone],
      role: 'customer',
      title: `💬 New Material Quotation: ₹${computedTotal}`,
      body: `${quotation.businessName} quoted ₹${computedTotal} for ${requirement.materialCategory} (${requirement.quantity} ${requirement.unit}). Tap to compare & confirm.`,
      data: {
        type: 'material_quotation_received',
        requirementId: requirement._id.toString(),
        quotationId: quotation._id.toString(),
        targetScreen: 'customer_material_quotations',
      },
    })

    return successResponse(res, 'Material quotation sent successfully', { quotation }, 201)
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 14. Supplier: My Material Records (Orders, Quotations, Earnings Summary)
export const getSupplierMaterialRecords = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.query.ownerPhone || req.user?.phone || '')
    if (!cleanPhone) {
      return successResponse(res, 'No owner phone provided', {
        orders: [],
        quotations: [],
        summary: { totalEarnings: 0, paidAmount: 0, pendingAmount: 0, totalOrders: 0 },
      })
    }

    const [orders, quotations] = await Promise.all([
      MaterialOrder.find({ supplierPhone: { $regex: new RegExp(cleanPhone, 'i') } })
        .sort({ createdAt: -1 })
        .lean(),
      MaterialQuotation.find({ supplierPhone: { $regex: new RegExp(cleanPhone, 'i') } })
        .populate('requirementId', 'reqCode materialCategory quantity unit deliveryLocation requiredDate status')
        .sort({ createdAt: -1 })
        .lean(),
    ])

    const sanitizedOrders = orders.map((o) => ({
      ...o,
      customerPhone: o.adminContactAllowed ? o.customerPhone : 'Contact via Admin',
      phoneHidden: !o.adminContactAllowed,
    }))

    const totalEarnings = orders.reduce((s, o) => s + (Number(o.agreedAmount) || 0), 0)
    const paidAmount = orders.reduce((s, o) => s + (Number(o.paidAmount) || 0), 0)

    return successResponse(res, 'Supplier material records fetched', {
      orders: sanitizedOrders,
      quotations,
      summary: {
        totalEarnings,
        paidAmount,
        pendingAmount: Math.max(0, totalEarnings - paidAmount),
        totalOrders: orders.length,
      },
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// ==================== ADMIN PANEL ENDPOINTS ====================

// 15. Admin: Full Material Division Overview (All 7 Admin Modules + Unmasked Contacts)
export const getAdminMaterialOverview = async (req, res) => {
  try {
    const [suppliers, legacyMaterialListings, requirements, quotations, orders] = await Promise.all([
      MaterialSupplierListing.find().sort({ createdAt: -1 }).lean(),
      Listing.find({ type: 'Material' }).sort({ createdAt: -1 }).lean(),
      MaterialRequirement.find().sort({ createdAt: -1 }).lean(),
      MaterialQuotation.find()
        .populate(
          'requirementId',
          'reqCode materialCategory quantity unit deliveryLocation customerName customerPhone'
        )
        .sort({ createdAt: -1 })
        .lean(),
      MaterialOrder.find().sort({ createdAt: -1 }).lean(),
    ])

    const totalRevenue = orders.reduce((sum, o) => sum + (Number(o.agreedAmount) || 0), 0)
    const collectedPayments = orders.reduce((sum, o) => sum + (Number(o.paidAmount) || 0), 0)

    return successResponse(res, 'Admin material division overview fetched', {
      suppliers,
      legacyMaterialListings,
      requirements,
      quotations,
      orders,
      stats: {
        totalSuppliers: suppliers.length + legacyMaterialListings.length,
        pendingSupplierVerifications: suppliers.filter((s) => s.verificationStatus === 'Pending').length,
        totalRequirements: requirements.length,
        openRequirements: requirements.filter((r) => ['Open', 'Matched', 'Quoted'].includes(r.status))
          .length,
        totalQuotations: quotations.length,
        totalOrders: orders.length,
        pendingTransportCoordination: orders.filter(
          (o) => o.transportStatus === 'Pending Assignment'
        ).length,
        totalRevenue,
        collectedPayments,
      },
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 16. Admin: Verify / Update Supplier Listing & Stock
export const adminUpdateSupplierListing = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    const allowed = [
      'verificationStatus',
      'status',
      'ratePerUnit',
      'stockQuantity',
      'inStock',
      'deliveryRadiusKm',
      'dailyCapacity',
    ]
    for (const k of allowed) {
      if (req.body[k] !== undefined) updates[k] = req.body[k]
    }

    const updated = await MaterialSupplierListing.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Supplier listing not found', 404)

    if (updates.verificationStatus) {
      await sendMaterialPush({
        phones: [updated.ownerPhone],
        role: 'owner',
        title:
          updates.verificationStatus === 'Verified'
            ? `✅ Material Supplier Verified (${updated.supplierCode})`
            : `⚠️ Material Listing ${updates.verificationStatus}`,
        body: `Your ${updated.materialCategory} plant listing at ${updated.plantLocation} is now ${updated.verificationStatus}.`,
        data: { type: 'material_supplier_verified', targetScreen: 'owner_material_hub' },
      })
    }

    return successResponse(res, 'Supplier listing updated', { supplierMaterial: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 17. Admin: Update Customer Material Requirement (Status, Contact Sharing, Notes)
export const adminUpdateMaterialRequirement = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    for (const key of ['status', 'adminContactAllowed', 'adminNotes']) {
      if (req.body[key] !== undefined) updates[key] = req.body[key]
    }

    const updated = await MaterialRequirement.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Material requirement not found', 404)

    return successResponse(res, 'Material requirement updated', { requirement: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 18. Admin: Location-Based Match Requirement & Supplier + Notify Both
export const adminMatchRequirementAndSupplier = async (req, res) => {
  try {
    const { requirementId, supplierListingId } = req.body
    if (!requirementId || !supplierListingId) {
      return errorResponse(res, 'requirementId and supplierListingId are required', 400)
    }

    const [requirement, supplier] = await Promise.all([
      MaterialRequirement.findById(requirementId),
      MaterialSupplierListing.findById(supplierListingId),
    ])

    if (!requirement) return errorResponse(res, 'Requirement not found', 404)
    if (!supplier) return errorResponse(res, 'Supplier listing not found', 404)

    if (!requirement.matchedSupplierIds.some((id) => id.toString() === supplier._id.toString())) {
      requirement.matchedSupplierIds.push(supplier._id)
    }
    requirement.status = 'Matched'
    await requirement.save()

    await Promise.all([
      sendMaterialPush({
        phones: [supplier.ownerPhone],
        role: 'owner',
        title: `🔗 Admin Matched Material Requirement (${requirement.reqCode})`,
        body: `${requirement.materialCategory} (${requirement.quantity} ${requirement.unit}) at ${requirement.deliveryLocation}. Please submit your quotation!`,
        data: {
          type: 'material_requirement_match',
          requirementId: requirement._id.toString(),
          targetScreen: 'owner_material_requirements',
        },
      }),
      sendMaterialPush({
        phones: [requirement.customerPhone],
        role: 'customer',
        title: `🧱 Supplier Matched for ${requirement.materialCategory}`,
        body: `Admin matched a verified supplier (${supplier.businessName}) near ${requirement.deliveryLocation}. Quotation arriving soon!`,
        data: {
          type: 'material_requirement_matched',
          requirementId: requirement._id.toString(),
          targetScreen: 'customer_material_quotations',
        },
      }),
    ])

    return successResponse(res, 'Requirement matched with supplier and notified', {
      requirement,
      supplier,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 19. Admin: Update Material Quotation Status / Price / Notes
export const adminUpdateMaterialQuotation = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    if (req.body.status !== undefined) updates.status = req.body.status
    if (req.body.totalPrice !== undefined) updates.totalPrice = Number(req.body.totalPrice)
    if (req.body.transportCharge !== undefined)
      updates.transportCharge = Number(req.body.transportCharge)
    if (req.body.adminNotes !== undefined) updates.adminNotes = req.body.adminNotes

    const updated = await MaterialQuotation.findByIdAndUpdate(id, updates, { new: true }).populate(
      'requirementId'
    )
    if (!updated) return errorResponse(res, 'Material quotation not found', 404)

    if (updated.requirementId?.customerPhone && updated.status === 'Forwarded') {
      await sendMaterialPush({
        phones: [updated.requirementId.customerPhone],
        role: 'customer',
        title: `📩 Quotation Forwarded: ₹${updated.totalPrice}`,
        body: `${updated.businessName} for ${updated.requirementId.materialCategory}. Tap to confirm order.`,
        data: {
          type: 'material_quotation_received',
          requirementId: updated.requirementId._id.toString(),
          targetScreen: 'customer_material_quotations',
        },
      })
    }

    await sendMaterialPush({
      phones: [updated.supplierPhone],
      role: 'owner',
      title: `Quotation ${updated.quoteCode}: ${updated.status}`,
      body: `Admin updated material quotation ₹${updated.totalPrice} to ${updated.status}.`,
      data: { type: 'material_quotation_status', targetScreen: 'owner_material_hub' },
    })

    return successResponse(res, 'Material quotation updated', { quotation: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 20. Admin: Update Order Status, Payment Record, Transport Coordination, Contact Sharing
export const adminUpdateMaterialOrder = async (req, res) => {
  try {
    const { id } = req.params
    const updates = {}
    const fields = [
      'orderStatus',
      'paymentStatus',
      'paidAmount',
      'agreedAmount',
      'paymentMode',
      'paymentReference',
      'paymentNotes',
      'transportStatus',
      'assignedVehicle',
      'driverDetails',
      'transitMixerAssigned',
      'pumpAssigned',
      'adminContactAllowed',
    ]
    for (const f of fields) {
      if (req.body[f] !== undefined) updates[f] = req.body[f]
    }

    const updated = await MaterialOrder.findByIdAndUpdate(id, updates, { new: true })
    if (!updated) return errorResponse(res, 'Material order not found', 404)

    if (updates.orderStatus === 'Delivered' && updated.requirementId) {
      await MaterialRequirement.findByIdAndUpdate(updated.requirementId, { status: 'Delivered' })
    } else if (updates.orderStatus === 'Dispatched' && updated.requirementId) {
      await MaterialRequirement.findByIdAndUpdate(updated.requirementId, { status: 'Dispatched' })
    }

    await Promise.all([
      sendMaterialPush({
        phones: [updated.customerPhone],
        role: 'customer',
        title: `🧱 Order ${updated.orderCode}: ${updated.orderStatus}`,
        body: `Transport: ${updated.transportStatus} • Payment: ${updated.paymentStatus} (₹${updated.paidAmount}/${updated.agreedAmount}).`,
        data: { type: 'material_order_updated', targetScreen: 'customer_material_orders' },
      }),
      sendMaterialPush({
        phones: [updated.supplierPhone],
        role: 'owner',
        title: `💰 Order ${updated.orderCode}: ${updated.orderStatus}`,
        body: `Payment ${updated.paymentStatus} • Paid ₹${updated.paidAmount} of ₹${updated.agreedAmount}.`,
        data: { type: 'material_order_updated', targetScreen: 'owner_material_orders' },
      }),
    ])

    return successResponse(res, 'Material order updated successfully', { order: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}
