import { MaterialOrder } from '../models/MaterialOrder.js'
import { TransportBooking } from '../models/TransportBooking.js'
import { Listing } from '../models/Listing.js'
import { Customer } from '../models/Customer.js'
import { Owner } from '../models/Owner.js'
import { Enquiry } from '../models/Enquiry.js'
import { Admin } from '../models/Admin.js'
import { successResponse, errorResponse } from '../utils/apiResponse.js'

// Helper: Format number with commas
const formatNumber = (num) => {
  return Number(num || 0).toLocaleString('en-IN')
}

// 1. Overview KPI Stats
export const getAnalyticsOverview = async (req, res) => {
  try {
    const [customerCount, ownerCount, totalListings, viewsAgg, materials, transport] =
      await Promise.all([
        Customer.countDocuments(),
        Owner.countDocuments(),
        Listing.countDocuments(),
        Listing.aggregate([{ $group: { _id: null, totalViews: { $sum: '$viewsCount' } } }]),
        paidTotal(MaterialOrder, 'orderStatus'),
        paidTotal(TransportBooking, 'bookingStatus'),
      ])

    const totalUsers = customerCount + ownerCount
    const totalViews = viewsAgg[0]?.totalViews || 0

    const revenueValue = materials + transport
    const formattedRevenue = `₹ ${formatNumber(revenueValue)}`

    return successResponse(res, 'Analytics overview retrieved', {
      totalUsers: formatNumber(totalUsers),
      totalUsersRaw: totalUsers,
      totalListings: formatNumber(totalListings),
      totalListingsRaw: totalListings,
      totalViews: formatNumber(totalViews),
      totalViewsRaw: totalViews,
      totalRevenue: formattedRevenue,
      totalRevenueRaw: revenueValue,
    })
  } catch (err) {
    return errorResponse(res, 'Failed to fetch analytics overview', 500, err.message)
  }
}

// A payment is attached to its order, not a separate payment event.
const paidFilter = status => ({ paidAmount: { $gt: 0 }, [status]: { $ne: 'Cancelled' } })

async function paidTotal(model, status) {
  const [result] = await model.aggregate([
    { $match: paidFilter(status) },
    { $group: { _id: null, amount: { $sum: '$paidAmount' } } },
  ])
  return result?.amount ?? 0
}

// Use IST calendar days even when the server runs in UTC.
export function chartPeriods(range, now = new Date()) {
  const day = 86400000
  const offset = 330 * 60000
  const today = Math.floor((now.getTime() + offset) / day) * day
  const local = new Date(today)
  const year = local.getUTCFullYear()
  const month = local.getUTCMonth()
  const yearly = ['year', 'This Year'].includes(range)
  const quarterly = ['quarter', 'This Quarter'].includes(range)
  const days = ['7d', 'Last 7 Days'].includes(range) ? 7 : 30
  const start = quarterly ? Date.UTC(year, month - month % 3, 1) : today - (days - 1) * day
  const starts = []
  if (yearly) {
    for (let i = 0; i <= month; i++) starts.push(Date.UTC(year, i, 1))
  } else {
    const step = quarterly ? 14 : days === 7 ? 1 : 5
    for (let date = start; date <= today; date += day * step) starts.push(date)
  }
  const labels = starts.map(date => new Date(date).toLocaleDateString('en-GB', {
    timeZone: 'UTC', month: 'short', ...(yearly ? {} : { day: 'numeric' }),
  }))
  const boundaries = starts.map(date => new Date(date - offset))
  boundaries.push(new Date(now.getTime() + 1))
  return { labels, boundaries }
}

export const getGrowthCharts = async (req, res) => {
  try {
    const { range = '30d' } = req.query
    const { labels, boundaries } = chartPeriods(range)
    const series = async (model, match, output) => {
      const rows = await model.aggregate([
        { $match: { ...match, createdAt: { $gte: boundaries[0], $lt: boundaries.at(-1) } } },
        { $bucket: { groupBy: '$createdAt', boundaries, output } },
      ])
      const byDate = new Map(rows.map(row => [row._id.getTime(), row]))
      return labels.map((_, i) => byDate.get(boundaries[i].getTime()) ?? {})
    }
    const accounts = {
      count: { $sum: 1 },
      active: { $sum: { $cond: [{ $eq: ['$status', 'Active'] }, 1, 0] } },
    }
    const paid = { amount: { $sum: '$paidAmount' } }
    const [customers, owners, listings, materials, transport] = await Promise.all([
      series(Customer, {}, accounts),
      series(Owner, {}, accounts),
      series(Listing, {}, {
        total: { $sum: 1 },
        buy: { $sum: { $cond: [{ $in: ['$type', ['Sale', 'Buy']] }, 1, 0] } },
        rent: { $sum: { $cond: [{ $eq: ['$type', 'Rent'] }, 1, 0] } },
      }),
      series(MaterialOrder, paidFilter('orderStatus'), paid),
      series(TransportBooking, paidFilter('bookingStatus'), paid),
    ])
    const usersGrowth = labels.map((label, i) => ({
      label,
      newUsers: (customers[i].count ?? 0) + (owners[i].count ?? 0),
      activeUsers: (customers[i].active ?? 0) + (owners[i].active ?? 0),
    }))
    const listingsGrowth = labels.map((label, i) => ({
      label, total: listings[i].total ?? 0, buy: listings[i].buy ?? 0, rent: listings[i].rent ?? 0,
    }))
    const revenueOverview = labels.map((label, i) => ({
      label, material: materials[i].amount ?? 0, transport: transport[i].amount ?? 0,
    }))

    return successResponse(res, 'Growth charts retrieved', {
      range,
      usersGrowth,
      listingsGrowth,
      revenueOverview,
    })
  } catch (err) {
    return errorResponse(res, 'Failed to fetch growth charts', 500, err.message)
  }
}

// 3. Top Categories Breakdown
export const getTopCategories = async (req, res) => {
  try {
    const agg = await Listing.aggregate([
      {
        $group: {
          _id: '$category',
          listings: { $sum: 1 },
          views: { $sum: '$viewsCount' },
        },
      },
      { $sort: { listings: -1, views: -1 } },
      { $limit: 10 },
    ])

    const iconMap = {
      Excavator: '🚜',
      Excavators: '🚜',
      'Backhoe Loader': '🚜',
      'Backhoe Loaders': '🚜',
      Crane: '🏗️',
      Cranes: '🏗️',
      'Tipper Truck': '🚚',
      'Tipper Trucks': '🚚',
      Forklift: '🚜',
      Forklifts: '🚜',
      Bulldozer: '🚜',
      Tractor: '🚜',
      Compactor: '🚜',
      MotorGrader: '🚜',
      ConcreteMixer: '🚚',
    }

    const categories = agg.map((item, idx) => ({
      id: idx + 1,
      name: item._id || 'General Machinery',
      listings: formatNumber(item.listings),
      listingsRaw: item.listings,
      views: formatNumber(item.views),
      icon: iconMap[item._id] || '🚜',
    }))

    return successResponse(res, 'Top categories retrieved', categories)
  } catch (err) {
    return errorResponse(res, 'Failed to fetch top categories', 500, err.message)
  }
}

// 4. Top Locations Breakdown
export const getTopLocations = async (req, res) => {
  try {
    const agg = await Listing.aggregate([
      { $lookup: { from: Enquiry.collection.name, localField: '_id', foreignField: 'listingId',
        pipeline: [{ $count: 'count' }], as: 'requests' } },
      {
        $group: {
          enquiries: { $sum: { $ifNull: [{ $first: '$requests.count' }, 0] } },
          _id: { $ifNull: ['$location.state', '$location.city'] },
          listings: { $sum: 1 },
        },
      },
      { $sort: { listings: -1 } },
      { $limit: 10 },
    ])

    const locations = agg.map((item, idx) => ({
      id: idx + 1,
      name: item._id || 'Pan India',
      listings: formatNumber(item.listings),
      listingsRaw: item.listings,
      enquiries: formatNumber(item.enquiries),
    }))

    return successResponse(res, 'Top locations retrieved', locations)
  } catch (err) {
    return errorResponse(res, 'Failed to fetch top locations', 500, err.message)
  }
}

// 5. Listing Status Breakdown (Donut)
export const getListingStatusBreakdown = async (req, res) => {
  try {
    const total = await Listing.countDocuments()
    const active = await Listing.countDocuments({
      $or: [{ status: 'Active' }, { approvalStatus: 'Approved' }],
    })
    const pending = await Listing.countDocuments({
      $or: [{ status: 'Pending' }, { approvalStatus: 'Pending' }],
    })
    const rejected = await Listing.countDocuments({
      $or: [{ status: 'Rejected' }, { approvalStatus: 'Rejected' }],
    })
    const expiredOrInactive = Math.max(0, total - (active + pending + rejected))

    const calcPercent = (count) => {
      if (total === 0) return '0.0%'
      return `${((count / total) * 100).toFixed(1)}%`
    }

    const segments = [
      { label: 'Active', count: active, percent: calcPercent(active), color: '#10B981' },
      { label: 'Pending', count: pending, percent: calcPercent(pending), color: '#F59E0B' },
      { label: 'Rejected', count: rejected, percent: calcPercent(rejected), color: '#EF4444' },
      { label: 'Expired', count: expiredOrInactive, percent: calcPercent(expiredOrInactive), color: '#3B82F6' },
    ]

    return successResponse(res, 'Listing status breakdown retrieved', {
      total,
      segments,
    })
  } catch (err) {
    return errorResponse(res, 'Failed to fetch listing status breakdown', 500, err.message)
  }
}

// 6. Recent Enquiries
export const getRecentEnquiries = async (req, res) => {
  try {
    const items = await Enquiry.find()
      .sort({ createdAt: -1 })
      .limit(6)

    const enquiries = items.map((item, idx) => {
      const d = new Date(item.createdAt)
      return {
        id: item._id,
        customer: item.customerName || item.name || 'Anonymous Customer',
        listing: item.machineName || item.machine || 'General Machinery',
        type: item.enquiryType || 'Rent',
        date: isNaN(d.getTime())
          ? 'Today'
          : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      }
    })

    return successResponse(res, 'Recent enquiries retrieved', enquiries)
  } catch (err) {
    return errorResponse(res, 'Failed to fetch recent enquiries', 500, err.message)
  }
}

// 7. Top Performing Listings
export const getTopPerformingListings = async (req, res) => {
  try {
    const items = await Listing.find()
      .sort({ viewsCount: -1, createdAt: -1 })
      .limit(6)

    const counts = await Enquiry.aggregate([
      { $match: { listingId: { $in: items.map(item => item._id) } } },
      { $group: { _id: '$listingId', count: { $sum: 1 } } },
    ])
    const byListing = new Map(counts.map(row => [String(row._id), row.count]))
    const listings = items.map(item => {
      const views = item.viewsCount ?? 0
      return {
        id: item._id,
        name: item.title,
        views: formatNumber(views),
        enquiries: formatNumber(byListing.get(String(item._id)) ?? 0),
        icon: item.category?.includes('Truck') ? '🚚' : item.category?.includes('Crane') ? '🏗️' : '🚜',
      }
    })

    return successResponse(res, 'Top performing listings retrieved', listings)
  } catch (err) {
    return errorResponse(res, 'Failed to fetch top listings', 500, err.message)
  }
}

// 8. User Type Distribution (Donut)
export const getUserTypeDistribution = async (req, res) => {
  try {
    const [customers, owners, admins] = await Promise.all([
      Customer.countDocuments(),
      Owner.countDocuments(),
      Admin.countDocuments(),
    ])

    const total = customers + owners + (admins)

    const calcPercent = (count) => {
      if (total === 0) return '0.0%'
      return `${((count / total) * 100).toFixed(1)}%`
    }

    const segments = [
      { label: 'Customers', count: customers, percent: calcPercent(customers), color: '#3B82F6' },
      { label: 'Owners', count: owners, percent: calcPercent(owners), color: '#10B981' },
      { label: 'Admins', count: admins, percent: calcPercent(admins), color: '#EF4444' },
    ]

    return successResponse(res, 'User type distribution retrieved', {
      total,
      segments,
    })
  } catch (err) {
    return errorResponse(res, 'Failed to fetch user type distribution', 500, err.message)
  }
}
