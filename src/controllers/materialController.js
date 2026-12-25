import mongoose from 'mongoose'
import { Category } from '../models/Category.js'
import {MaterialBrand} from '../models/MaterialBrand.js'
import { mobile, isOwnListing } from '../middlewares/authMiddleware.js'
import {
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

const normalizePhone = mobile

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

const published = {categoryType: 'material', status: 'Active'}

async function availableNames(filter) {
  const names = await Category.distinct('name', published)
  return filter && filter !== 'All' ? names.filter(name => name === filter) : names
}

export async function requestMaterialCategory(req, res) {
  const name = typeof req.body.name === 'string' ? req.body.name.normalize('NFC').trim().replace(/\s+/g,' ') : ''
  if (!/[\p{L}\p{N}]/u.test(name) || name.length > 80 || /^(other|all)$/i.test(name)) {
    return errorResponse(res, 'Enter a valid material category name (up to 80 characters).', 400)
  }
  const duplicate = () => errorResponse(res, 'This material category already exists or is awaiting publication.', 409)
  try {
    const item = new Category({name, categoryType:'material', status:'Inactive', submittedByOwner:true, requestedByOwner:req.mobile})
    await item.validate()
    if (await Category.exists({categoryType:'material', $or:[{name},{slug:item.slug}]}).collation({locale:'en', strength:2})) return duplicate()
    await item.save()
    return successResponse(res, 'Category submitted for admin approval.', {name}, 201)
  } catch (err) {
    if (err.code === 11000) return duplicate()
    return errorResponse(res, 'Cannot submit category. Please try again.', 500)
  }
}

// Private, just-submitted categories are usable only by their submitting owner.
async function formCategory(name, phone) {
  if (typeof name !== 'string') return null
  const allowed = [{status:'Active'}]
  if (phone) allowed.push({status:'Inactive',submittedByOwner:true,requestedByOwner:phone})
  return Category.findOne({name, categoryType:'material', $or:allowed}).select('name status gradesSeeded').lean()
}

function resolveDefaultSpecKey(categoryName = '') {
  if (Object.hasOwn(MATERIAL_CATALOG_SPECS, categoryName)) return categoryName
  const n = String(categoryName).toLowerCase()
  if (n.includes('rmc') || n.includes('concrete')) return 'RMC Concrete'
  if (n.includes('cement')) return 'Cement'
  if (n.includes('sand') || n.includes('balu') || n.includes('morang') || n.includes('mourang')) return 'Sand'
  if (n.includes('gitti') || n.includes('aggregate') || n.includes('stone')) return 'Gitti'
  if (n.includes('steel') || n.includes('tmt') || n.includes('iron')) return 'Steel/TMT'
  if (n.includes('aac') || n.includes('block')) return 'AAC Blocks'
  if (n.includes('brick')) return 'Bricks'
  if (n.includes('soil') || n.includes('mitti')) return 'Soil'
  return 'Other Materials'
}

export async function ensureDefaultMaterialGradesSeeded() {
  if (mongoose.connection?.readyState !== 1) return
  try {
    const unseeded = await Category.find({
      categoryType: 'material',
      $or: [
        { gradesSeeded: { $ne: true } },
        { gradesSeededVersion: { $ne: 3 } },
      ],
    }).select('_id name gradesSeeded gradesSeededVersion').lean()
    if (!unseeded.length) return

    const ops = []
    for (const cat of unseeded) {
      const hasApprovedGrades = await MaterialBrand.exists({ categoryId: cat._id, field: 'grade', status: 'Approved' })
      if (!hasApprovedGrades) {
        const specKey = resolveDefaultSpecKey(cat.name)
        const defaults = MATERIAL_CATALOG_SPECS[specKey]?.grades || []
        for (const gradeName of defaults) {
          const clean = normalizeOption(gradeName)
          if (!clean) continue
          const key = `${String(cat._id)}:grade:${clean.toLowerCase()}`
          ops.push({
            updateOne: {
              filter: { key },
              update: {
                $setOnInsert: {
                  name: clean,
                  categoryId: cat._id,
                  category: cat.name,
                  field: 'grade',
                  key,
                  requestedBy: 'admin',
                  status: 'Approved',
                },
              },
              upsert: true,
            },
          })
        }
      }
    }
    if (ops.length) {
      await MaterialBrand.bulkWrite(ops, { ordered: false }).catch(() => {})
    }
    await Category.updateMany(
      { _id: { $in: unseeded.map((c) => c._id) } },
      { $set: { gradesSeeded: true, gradesSeededVersion: 3 } }
    )
  } catch (err) {
    console.error('[Material Grades Seed] Error:', err.message)
  }
}

export async function checkMaterialCategory(req,res,next) {
  try {
    const name = req.body.materialCategory
    req.formCategory = await formCategory(name, req.user?.role === 'Owner' ? req.mobile : null)
    if (!req.formCategory) {
      return errorResponse(res, 'Select a published material category. Refresh the list and try again.', 400)
    }
    return next()
  } catch (err) { return next(err) }
}

export const getMaterialCatalog = async (req, res, next) => {
  try {
    await ensureDefaultMaterialGradesSeeded()
    const includeImages = req.query?.images !== 'false'
    const rawItems = await Category.find(published)
      .sort({name:1})
      .select(includeImages ? 'name image gradesSeeded' : 'name gradesSeeded')
      .lean()
    const items = includeImages ? rawItems : rawItems.map(item => ({...item, image: ''}))
    const approved = await MaterialBrand.find({status:'Approved'}).sort({name:1}).select('name categoryId field').lean()
    const categories = items.map(item => item.name)
    const specs = Object.fromEntries(items.map(item => [item.name, materialSpecs(item, approved)]))
    return successResponse(res, 'Material catalog retrieved', {categories, items, specs, customSpec:MATERIAL_CATALOG_SPECS['Other Materials']})
  } catch (err) { return next(err) }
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

    if (!customerPhone || !materialCategory || (!Number.isFinite(+quantity) || +quantity <= 0) || !deliveryLocation || !requiredDate) {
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
    const matchedSuppliers = activeSuppliers.filter((s) => mobile(s.ownerPhone)!==req.mobile && isSupplierLocationMatched(s, tempReq))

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
    if (requirement && mobile(requirement.customerPhone) !== req.mobile) return errorResponse(res,'This request belongs to another account.',403)
    if (!requirement) {
      return errorResponse(res, 'Material requirement not found', 404)
    }

    const quotations = await MaterialQuotation.find({
      requirementId: reqId,
      status: { $in: ['Forwarded', 'Accepted', 'Pending'] },
    })
      .sort({ totalPrice: 1, createdAt: -1 })
      .lean()

    const sanitized = quotations.filter(q => mobile(q.supplierPhone) !== req.mobile).map((q) => ({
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

    const sanitized = quotations.filter(q => mobile(q.supplierPhone) !== req.mobile).map((q) => {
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

    if (mobile(requirement.customerPhone) !== req.mobile || String(quotation.requirementId) !== String(requirement._id))
      return errorResponse(res,'This quote does not belong to your request.',403)
    if (mobile(quotation.supplierPhone) === req.mobile)
      return errorResponse(res, 'You cannot place an order on your own listing.', 403)
    if (!['Open','Matched','Quoted'].includes(requirement.status) || !['Pending','Forwarded'].includes(quotation.status))
      return errorResponse(res,'This quote is no longer available.',409)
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
      orderStatus: 'Pending Confirmation',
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
        title: `📩 New Order Request (${order.orderCode})`,
        body: `Customer requested ₹${quotation.totalPrice} order for ${requirement.materialCategory} (${order.quantity} ${order.unit}) at ${requirement.deliveryLocation}. Tap My Orders to confirm.`,
        data: {
          type: 'material_order_requested',
          orderId: order._id.toString(),
          targetScreen: 'owner_material_orders',
        },
      }),
      sendMaterialPush({
        phones: [requirement.customerPhone],
        role: 'customer',
        title: `⏳ Order Request Sent (${order.orderCode})`,
        body: `Your ${requirement.materialCategory} order request (₹${quotation.totalPrice}) was sent. Waiting for supplier confirmation.`,
        data: {
          type: 'material_order_requested',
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

    return successResponse(res, 'Order request sent. Waiting for supplier confirmation.', { order: sanitizedOrder }, 201)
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
    filter.materialCategory = { $in: await availableNames(category) }

    const [suppliers, legacyListings] = await Promise.all([
      MaterialSupplierListing.find(filter).sort({ createdAt: -1 }).lean(),
      Listing.find({ type: 'MaterialSupply', availability:{$ne:'Sold'},
        $or: [{'specifications.materialCategory': filter.materialCategory},
          {'specifications.materialCategory': {$exists:false}, category:filter.materialCategory}], status: 'Active', approvalStatus: 'Approved' })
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
        isOwnListing: isOwnListing(req, s),
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        source: 'material_supplier',
      }))

    const mappedLegacy = legacyListings
      .filter((l) => {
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
        isOwnListing: isOwnListing(req, l),
        ownerPhone: 'Contact via Admin',
        phoneHidden: true,
        businessName: l.ownerName || 'Supplier',
        plantLocation: l.location?.address || l.location?.city || '',
        city: l.location?.city || '',
        materialCategory: l.specifications?.materialCategory || l.category,
        image: l.image || l.images?.[0] || '',
        materialName: l.title || 'Construction Material',
        grade: l.specifications?.grade || '',
        unit: l.specifications?.supplyUnit || l.specifications?.unit || l.rateUnit || '',
        ratePerUnit: Number(String(l.rateOrPrice || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0]) || 0,
        stockQuantity: l.specifications?.stockQuantity ?? null,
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

    if(!Number.isFinite(+stockQuantity) || +stockQuantity < 0 || !Number.isFinite(+deliveryRadiusKm) || +deliveryRadiusKm<=0)
      return errorResponse(res,'Enter a non-negative stock quantity and positive delivery radius.',400)
    if (!ownerPhone || !plantLocation || !materialCategory || (!Number.isFinite(+ratePerUnit) || +ratePerUnit <= 0)) {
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
    if(['stockQuantity','deliveryRadiusKm','ratePerUnit'].some(key=>key in updates &&
        (!Number.isFinite(+updates[key]) || (key==='stockQuantity'?+updates[key]<0:+updates[key]<=0))))
      return errorResponse(res,'Check stock, rate and delivery radius.',400)
    if (updates.stockQuantity !== undefined && Number(updates.stockQuantity) <= 0) {
      updates.inStock = false
      updates.status = 'Out of Stock'
    } else if (updates.inStock === true && !updates.status) {
      updates.status = 'Active'
    }

    const updated = await MaterialSupplierListing.findOneAndUpdate({_id:id,ownerPhone:req.mobile}, updates, {new:true,runValidators:true})
    if (!updated) return errorResponse(res, 'Material stock entry not found', 404)

    return successResponse(res, 'Stock and rate updated successfully', { supplierMaterial: updated })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 12. Supplier: Find Customer Material Requirements (Location & Category Matched, Phone Masked)
export const findCustomerRequirementsForSupplier = async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.mobile || req.query.ownerPhone || req.user?.phone || '')
    const { category, location, matchedOnly } = req.query

    const filter = { customerPhone: { $ne:req.mobile }, status: { $in: ['Open', 'Matched', 'Quoted'] } }
    filter.materialCategory = { $in: await availableNames(category) }

    const requirements = await MaterialRequirement.find(filter).sort({ createdAt: -1 }).lean()

    let supplierListings = []
    let ownerMaterialListings = []
    let sentQuotes = []
    const last10 = cleanPhone.replace(/\D/g, '').slice(-10)
    const phoneRegex = last10 ? new RegExp(last10 + '$', 'i') : null
    if (cleanPhone && phoneRegex) {
      ;[supplierListings, ownerMaterialListings, sentQuotes] = await Promise.all([
        MaterialSupplierListing.find({
          ownerPhone: { $regex: phoneRegex },
          status: 'Active',
        }).lean(),
        Listing.find({
          type: 'MaterialSupply',
          status: 'Active',
          approvalStatus: 'Approved',
          $or: [{ ownerPhone: phoneRegex }, { contactPhone: phoneRegex }],
        })
          .select('category specifications location')
          .lean(),
        MaterialQuotation.find({
          supplierPhone: { $regex: phoneRegex },
        }).lean(),
      ])
    }

    const quotedReqIds = new Set(sentQuotes.map((q) => q.requirementId.toString()))
    const locLower = (location || '').trim().toLowerCase()

    const mapped = requirements
      .filter((r) => {
        if (mobile(r.customerPhone) === req.mobile) return false
        if (!locLower) return true
        return (
          (r.deliveryLocation || '').toLowerCase().includes(locLower) ||
          (r.city || '').toLowerCase().includes(locLower)
        )
      })
      .map((r) => {
        const matchedBySupplier = supplierListings.some(
          (s) => s.materialCategory === r.materialCategory && isSupplierLocationMatched(s, r)
        )
        const matchedByListing = ownerMaterialListings.some((lst) => {
          const cat = (lst.specifications?.materialCategory || lst.category || '').toString().trim().toLowerCase()
          const catMatches = cat === (r.materialCategory || '').toString().trim().toLowerCase()
          if (!catMatches) return false
          return isSupplierLocationMatched(
            {
              city: lst.location?.city || '',
              plantLocation: lst.location?.address || lst.specifications?.supplyArea || '',
              latitude: lst.location?.latitude,
              longitude: lst.location?.longitude,
            },
            r
          )
        })
        const isMatched = matchedBySupplier || matchedByListing
        return {
          ...r,
          customerPhone: r.adminContactAllowed ? r.customerPhone : 'Contact via Admin',
          customerEmail: '',
          phoneHidden: !r.adminContactAllowed,
          isMatchedForSupplier: isMatched,
          alreadyQuoted: quotedReqIds.has(r._id.toString()),
        }
      })

    const list = matchedOnly === 'true' ? mapped.filter((r) => r.isMatchedForSupplier) : mapped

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

    if (mobile(requirement.customerPhone) === req.mobile)
      return errorResponse(res,'You cannot submit a quotation on your own post.',403)
    if (!['Open','Matched','Quoted'].includes(requirement.status))
      return errorResponse(res,'This request is closed.',409)
    if (supplierListingId && !await MaterialSupplierListing.exists({_id:supplierListingId, ownerPhone:req.mobile}))
      return errorResponse(res,'Select one of your own listings.',403)
    if ([materialAmount,ratePerUnit,gstAmount,gstPercent,transportCharge,pumpCharge].some(x=>!Number.isFinite(Number(x)) || Number(x)<0) || Number(gstPercent)>100)
      return errorResponse(res,'Enter valid charges and a GST rate between 0 and 100.',400)
    const matAmtNum = Number(materialAmount) || 0
    const gstPctNum = Number(gstPercent) || 0
    const gstAmtNum =
      Number(gstAmount) ||
      (gstPctNum > 0 && matAmtNum > 0 ? Math.round((matAmtNum * gstPctNum) / 100) : 0)

    const computedTotal =
      Number(totalPrice) ||
      matAmtNum + gstAmtNum + Number(transportCharge || 0) + Number(pumpCharge || 0)

    if (!Number.isFinite(computedTotal) || computedTotal <= 0 || (totalPrice != null && Number(totalPrice) <= 0)) {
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
    await ensureDefaultMaterialGradesSeeded()
    const [suppliers, legacyMaterialListings, requirements, quotations, orders] = await Promise.all([
      MaterialSupplierListing.find().sort({ createdAt: -1 }).lean(),
      Listing.find({ type: 'MaterialSupply' }).sort({ createdAt: -1 }).lean(),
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
      brands: await MaterialBrand.find().sort({createdAt:-1}).lean(),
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

    if (mobile(requirement.customerPhone) === mobile(supplier.ownerPhone)) return errorResponse(res,'Cannot match a user with their own post.',409)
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
    const amount=req.body.totalPrice
    if(amount!==undefined && (!Number.isFinite(Number(amount)) || Number(amount)<=0))
      return errorResponse(res,'Enter a quotation price greater than zero.',400)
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

const specKeys = {grade:'grades',unit:'units',brand:'brands',size:'sizes'}
const normalizeOption = value => typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g,' ') : ''

function materialSpecs(category, approved) {
  const specKey = category.status !== 'Inactive' ? resolveDefaultSpecKey(category.name) : 'Other Materials'
  const base = MATERIAL_CATALOG_SPECS[specKey] || MATERIAL_CATALOG_SPECS['Other Materials']
  const result = {...base}
  for (const key of Object.values(specKeys)) {
    result[key] = (key === 'grades' && category.gradesSeeded) ? [] : [...base[key]]
  }
  for (const option of approved) {
    // Requests predating category-scoped options are RMC brands.
    if (option.categoryId ? String(option.categoryId) !== String(category._id) : category.name !== 'RMC Concrete') continue
    const list = result[specKeys[option.field || 'brand']]
    if (list && !list.some(v=>v.toLowerCase()===option.name.toLowerCase())) list.push(option.name)
  }
  return result
}

export async function requestBrand(req,res) {
  const {field='brand',category='RMC Concrete'} = req.body
  const name = normalizeOption(req.body.name)
  if (typeof field !== 'string' || !Object.hasOwn(specKeys,field) || typeof category !== 'string')
    return errorResponse(res,'Select a valid material and option type.',400)
  if (!name || name.length>60 || !/[\p{L}\p{N}]/u.test(name) || /[<>]/.test(name) || /^other$/i.test(name))
    return errorResponse(res,'Enter a valid value (up to 60 characters).',400)
  try {
    const item = await formCategory(category, req.user?.role === 'Owner' ? req.mobile : null)
    if (!item) return errorResponse(res,'Select a published material category.',400)
    const normalized = name.toLowerCase()
    const existing = materialSpecs(item,[])[specKeys[field]]
    if (existing.some(v=>normalizeOption(v).toLowerCase()===normalized))
      return errorResponse(res,'This option already exists.',409)
    if (category==='RMC Concrete' && field==='brand' && await MaterialBrand.exists({key:normalized,categoryId:{$exists:false}}))
      return errorResponse(res,'This brand has already been submitted.',409)
    const key = String(item._id)+':'+field+':'+normalized
    await MaterialBrand.create({name,key,category,categoryId:item._id,field,requestedBy:req.mobile})
    return successResponse(res,'Option submitted for admin approval.',{},201)
  } catch(e) {
    if(e.code===11000) {
      if (mongoose.connection?.readyState === 1) {
        const dupCat = await formCategory(category, req.user?.role === 'Owner' ? req.mobile : null).catch(() => null)
        if (dupCat) {
          const dupKey = `${String(dupCat._id)}:${field}:${name.toLowerCase()}`
          const dup = await MaterialBrand.findOne({ key: dupKey }).lean().catch(() => null)
          if (dup?.status === 'Pending' && dup.requestedBy === req.mobile) {
            return successResponse(res, 'Option already pending admin approval; selected for this listing.', {}, 201)
          }
          if (dup?.status === 'Rejected') {
            return errorResponse(res, 'This option was rejected by admin.', 409)
          }
        }
      }
      return errorResponse(res,'This option has already been submitted.',409)
    }
    return errorResponse(res,'Could not save this option. Please try again.',500)
  }
}

export async function getAdminMaterialOptions(req, res) {
  try {
    await ensureDefaultMaterialGradesSeeded()
    const { field = 'all', categoryId = 'All', status = 'All', search = '' } = req.query
    const query = {}
    if (field && field !== 'all' && Object.hasOwn(specKeys, field)) {
      query.field = field
    }
    if (categoryId && categoryId !== 'All' && /^[a-f0-9]{24}$/i.test(categoryId)) {
      query.categoryId = categoryId
    }
    if (status && status !== 'All' && ['Pending', 'Approved', 'Rejected'].includes(status)) {
      query.status = status
    }
    if (search && search.trim()) {
      const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      query.$or = [{ name: regex }, { category: regex }, { requestedBy: regex }]
    }

    const [options, categories, allFieldCounts] = await Promise.all([
      MaterialBrand.find(query).sort({ createdAt: -1 }).lean(),
      Category.find({ categoryType: 'material' }).sort({ name: 1 }).select('_id name status').lean(),
      MaterialBrand.find(field && field !== 'all' && Object.hasOwn(specKeys, field) ? { field } : {})
        .select('status')
        .lean(),
    ])

    const catNameById = new Map(categories.map((c) => [String(c._id), c.name]))
    const normalizedOptions = options.map((opt) => ({
      ...opt,
      field: opt.field || 'brand',
      category: (opt.categoryId && catNameById.get(String(opt.categoryId))) || opt.category || 'RMC Concrete',
    }))

    const stats = {
      total: allFieldCounts.length,
      approved: allFieldCounts.filter((o) => o.status === 'Approved').length,
      pending: allFieldCounts.filter((o) => o.status === 'Pending').length,
      rejected: allFieldCounts.filter((o) => o.status === 'Rejected').length,
    }

    return successResponse(res, 'Material options fetched', {
      options: normalizedOptions,
      categories,
      stats,
    })
  } catch (err) {
    return errorResponse(res, err.message, 500)
  }
}

export async function adminCreateMaterialOption(req, res) {
  try {
    await ensureDefaultMaterialGradesSeeded()
    const field = Object.hasOwn(specKeys, req.body?.field) ? req.body.field : 'grade'
    const name = normalizeOption(req.body?.name)
    const status = ['Approved', 'Pending', 'Rejected'].includes(req.body?.status) ? req.body.status : 'Approved'
    const { categoryId, category } = req.body || {}

    if (!name || name.length > 60 || !/[\p{L}\p{N}]/u.test(name) || /[<>]/.test(name) || /^(other|all)$/i.test(name)) {
      return errorResponse(res, 'Enter a valid option name (up to 60 characters).', 400)
    }

    let catDoc = null
    if (categoryId && /^[a-f0-9]{24}$/i.test(String(categoryId))) {
      catDoc = await Category.findOne({ _id: categoryId, categoryType: 'material' }).select('_id name').lean()
    } else if (typeof category === 'string' && category.trim()) {
      catDoc = await Category.findOne({ name: category.trim(), categoryType: 'material' }).select('_id name').lean()
    }
    if (!catDoc) {
      return errorResponse(res, 'Select a valid material category.', 400)
    }

    const key = `${String(catDoc._id)}:${field}:${name.toLowerCase()}`
    if (await MaterialBrand.exists({ key })) {
      return errorResponse(res, `This ${field} already exists for "${catDoc.name}".`, 409)
    }

    const created = await MaterialBrand.create({
      name,
      categoryId: catDoc._id,
      category: catDoc.name,
      field,
      key,
      requestedBy: 'admin',
      status,
      reviewedBy: req.user?.id,
    })

    return successResponse(res, 'Material option created successfully', { option: created }, 201)
  } catch (err) {
    if (err.code === 11000) {
      return errorResponse(res, 'This option already exists for this material category.', 409)
    }
    return errorResponse(res, err.message, 500)
  }
}

export async function adminUpdateMaterialOption(req, res) {
  try {
    const { id } = req.params
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return errorResponse(res, 'Invalid option ID.', 400)
    }
    const existing = await MaterialBrand.findById(id)
    if (!existing) {
      return errorResponse(res, 'Material option not found.', 404)
    }

    const nextField = req.body?.field && Object.hasOwn(specKeys, req.body.field)
      ? req.body.field
      : (existing.field || 'brand')
    const nextName = req.body?.name !== undefined ? normalizeOption(req.body.name) : existing.name
    if (!nextName || nextName.length > 60 || !/[\p{L}\p{N}]/u.test(nextName) || /[<>]/.test(nextName) || /^(other|all)$/i.test(nextName)) {
      return errorResponse(res, 'Enter a valid option name (up to 60 characters).', 400)
    }

    let catDoc = null
    const targetCatId = req.body?.categoryId || existing.categoryId
    if (targetCatId && /^[a-f0-9]{24}$/i.test(String(targetCatId))) {
      catDoc = await Category.findOne({ _id: targetCatId, categoryType: 'material' }).select('_id name').lean()
    } else if (req.body?.category || existing.category) {
      catDoc = await Category.findOne({ name: (req.body?.category || existing.category).trim(), categoryType: 'material' }).select('_id name').lean()
    }
    if (!catDoc) {
      return errorResponse(res, 'Select a valid material category.', 400)
    }

    const nextStatus = req.body?.status !== undefined
      ? (['Approved', 'Pending', 'Rejected'].includes(req.body.status) ? req.body.status : null)
      : existing.status
    if (!nextStatus) {
      return errorResponse(res, 'Invalid status value.', 400)
    }

    const nextKey = `${String(catDoc._id)}:${nextField}:${nextName.toLowerCase()}`
    if (nextKey !== existing.key && await MaterialBrand.exists({ key: nextKey, _id: { $ne: existing._id } })) {
      return errorResponse(res, `This ${nextField} already exists for "${catDoc.name}".`, 409)
    }

    existing.name = nextName
    existing.field = nextField
    existing.categoryId = catDoc._id
    existing.category = catDoc.name
    existing.key = nextKey
    existing.status = nextStatus
    existing.reviewedBy = req.user?.id
    await existing.save()

    return successResponse(res, 'Material option updated successfully', { option: existing })
  } catch (err) {
    if (err.code === 11000) {
      return errorResponse(res, 'This option already exists for this material category.', 409)
    }
    return errorResponse(res, err.message, 500)
  }
}

export async function adminToggleMaterialOptionStatus(req, res) {
  try {
    const { id } = req.params
    const { status } = req.body || {}
    if (!/^[a-f0-9]{24}$/i.test(id) || !['Approved', 'Pending', 'Rejected'].includes(status)) {
      return errorResponse(res, 'Invalid option status request.', 400)
    }
    const updated = await MaterialBrand.findByIdAndUpdate(
      id,
      { status, reviewedBy: req.user?.id },
      { new: true }
    )
    if (!updated) {
      return errorResponse(res, 'Material option not found.', 404)
    }
    return successResponse(res, `Material option marked as ${status}`, { option: updated })
  } catch (err) {
    return errorResponse(res, err.message, 500)
  }
}

export async function adminDeleteMaterialOption(req, res) {
  try {
    const { id } = req.params
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return errorResponse(res, 'Invalid option ID.', 400)
    }
    const deleted = await MaterialBrand.findByIdAndDelete(id)
    if (!deleted) {
      return errorResponse(res, 'Material option not found.', 404)
    }
    return successResponse(res, 'Material option deleted successfully')
  } catch (err) {
    return errorResponse(res, err.message, 500)
  }
}
export async function reviewBrand(req,res){
  const {status}=req.body
  if(!['Approved','Rejected'].includes(status) || !/^[a-f0-9]{24}$/i.test(req.params.id)) return errorResponse(res,'Invalid review.',400)
  const brand=await MaterialBrand.findOneAndUpdate({_id:req.params.id,status:'Pending'},{status,reviewedBy:req.user.id},{new:true})
  if(!brand) return errorResponse(res,'Request unavailable or already reviewed.',409)
  return successResponse(res,'Material option review saved.',{brand})
}
export async function checkBrand(req,res,next){
  try {
    const category = req.formCategory || await formCategory(req.body.materialCategory, null)
    if (!category) return errorResponse(res,'Select a published material category.',400)
    const allowed = [{status:'Approved'}]
    if (req.mobile) allowed.push({status:'Pending',requestedBy:req.mobile})
    const choices = await MaterialBrand.find({$and:[
      {$or:allowed},
      {$or:[{categoryId:category._id}, ...(category.name==='RMC Concrete'?[{categoryId:{$exists:false}}]:[])]}
    ]}).select('name categoryId field').lean()
    const specs = materialSpecs(category,choices)
    for (const [field,key] of Object.entries(specKeys)) {
      const rawValue = req.body[field]
      const value = typeof rawValue === 'string' ? normalizeOption(rawValue) : rawValue
      if (value != null && value !== '' && !specs[key].some(v => normalizeOption(v).toLowerCase() === String(value).toLowerCase()))
        return errorResponse(res,'Please select an approved '+field+' for this material.',400)
    }
    return next()
  } catch (err) {return next(err)}
}

// 21. Supplier / Owner: Dispatch Material & Mark Delivered Directly
export async function supplierUpdateMaterialOrderStatus(req, res) {
  try {
    const { id } = req.params
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return errorResponse(res, 'Invalid order ID.', 400)
    }

    const { orderStatus, assignedVehicle, driverDetails, transitMixerAssigned, pumpAssigned } = req.body || {}
    const allowedTargets = ['Confirmed', 'Preparing', 'Dispatched', 'Delivered', 'Cancelled']
    if (!allowedTargets.includes(orderStatus)) {
      return errorResponse(res, 'Invalid supplier order status update.', 400)
    }

    const order = await MaterialOrder.findById(id)
    if (!order) {
      return errorResponse(res, 'Material order not found.', 404)
    }

    if (mobile(order.supplierPhone) !== req.mobile) {
      return errorResponse(res, 'You can only update your own material orders.', 403)
    }

    if (['Delivered', 'Cancelled'].includes(order.orderStatus)) {
      return errorResponse(res, `Order is already ${order.orderStatus} and cannot be changed.`, 409)
    }

    if (order.orderStatus === 'Pending Confirmation') {
      if (!['Confirmed', 'Cancelled'].includes(orderStatus)) {
        return errorResponse(res, 'Please confirm the order request first before dispatching.', 409)
      }
    } else if (orderStatus === 'Confirmed' || orderStatus === 'Cancelled') {
      return errorResponse(res, `Order is already ${order.orderStatus}.`, 409)
    }

    if (orderStatus === 'Preparing' && order.orderStatus !== 'Confirmed') {
      return errorResponse(res, `Cannot move order from ${order.orderStatus} to Preparing.`, 409)
    }

    if (orderStatus === 'Dispatched' && !['Confirmed', 'Preparing'].includes(order.orderStatus)) {
      return errorResponse(res, `Order is already ${order.orderStatus}.`, 409)
    }

    order.orderStatus = orderStatus
    if (typeof assignedVehicle === 'string' && assignedVehicle.trim()) {
      order.assignedVehicle = assignedVehicle.trim().slice(0, 80)
    }
    if (typeof driverDetails === 'string' && driverDetails.trim()) {
      order.driverDetails = driverDetails.trim().slice(0, 120)
    }
    if (typeof transitMixerAssigned === 'boolean') {
      order.transitMixerAssigned = transitMixerAssigned
    }
    if (typeof pumpAssigned === 'boolean') {
      order.pumpAssigned = pumpAssigned
    }

    if (orderStatus === 'Dispatched' && order.transportStatus !== 'Not Needed') {
      order.transportStatus = 'In Transit'
    } else if (orderStatus === 'Delivered' && order.transportStatus !== 'Not Needed') {
      order.transportStatus = 'Delivered'
    }

    await order.save()

    if (orderStatus === 'Cancelled') {
      if (order.quotationId) {
        await MaterialQuotation.findByIdAndUpdate(order.quotationId, { status: 'Rejected' })
      }
      if (order.requirementId) {
        const hasOtherQuotes = await MaterialQuotation.exists({
          requirementId: order.requirementId,
          _id: { $ne: order.quotationId },
        })
        await MaterialRequirement.findByIdAndUpdate(order.requirementId, {
          status: hasOtherQuotes ? 'Quoted' : 'Open',
        })
      }
    } else if (order.requirementId && (orderStatus === 'Dispatched' || orderStatus === 'Delivered')) {
      await MaterialRequirement.findByIdAndUpdate(order.requirementId, { status: orderStatus })
    }

    if (['Confirmed', 'Dispatched', 'Delivered', 'Cancelled'].includes(orderStatus)) {
      const notifCopy = {
        Confirmed: {
          title: `✅ Material Order Confirmed (${order.orderCode})`,
          body: `${order.supplierName} confirmed your ${order.materialCategory} order (₹${order.agreedAmount}). Dispatch details will follow.`,
        },
        Dispatched: {
          title: `🚛 Material Dispatched (${order.orderCode})`,
          body: `${order.supplierName} dispatched ${order.materialCategory}${order.assignedVehicle ? ` via ${order.assignedVehicle}` : ''}.`,
        },
        Delivered: {
          title: `✅ Material Delivered (${order.orderCode})`,
          body: `${order.supplierName} marked your ${order.materialCategory} order as Delivered.`,
        },
        Cancelled: {
          title: `❌ Order Request Declined (${order.orderCode})`,
          body: `${order.supplierName} declined your ${order.materialCategory} order request. Your requirement is open for other quotes.`,
        },
      }[orderStatus]

      await sendMaterialPush({
        phones: [order.customerPhone],
        role: 'customer',
        title: notifCopy.title,
        body: notifCopy.body,
        data: {
          type: 'material_order_updated',
          orderId: order._id.toString(),
          targetScreen: 'customer_material_orders',
        },
      })
    }

    const sanitizedOrder = {
      ...(typeof order.toObject === 'function' ? order.toObject() : order),
      customerPhone: order.adminContactAllowed ? order.customerPhone : 'Contact via Admin',
      contactViaAdmin: !order.adminContactAllowed,
    }

    return successResponse(res, `Order marked as ${orderStatus}`, { order: sanitizedOrder })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}
