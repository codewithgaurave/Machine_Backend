import { Category } from '../models/Category.js'
import { Listing } from '../models/Listing.js'
import { ensureDefaultMaterialGradesSeeded } from './materialController.js'
import { successResponse, errorResponse } from '../utils/apiResponse.js'

// Shared exact category matcher (handles direct category, Transport vehicleType, and Material materialCategory)
const buildExactCategoryQuery = ({name: categoryName, categoryType}) => {
  const cleanName = (categoryName || '').trim()
  const escapedName = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const catNameRegex = new RegExp(`^${escapedName}$`, 'i')
  return {
    type: {sell:'Sale',rent:'Rent',transport:'Transport',material:'MaterialSupply'}[categoryType || 'rent'],
    approvalStatus: 'Approved',
    status: 'Active',
    $or: [
      { category: catNameRegex },
      { category: cleanName },
      { 'specifications.vehicleType': catNameRegex },
      { 'specifications.materialCategory': catNameRegex },
    ],
  }
}

// 1. Get All Categories (with Search, Filter, Sort, Pagination, Live Stats)
export const getCategories = async (req, res) => {
  try {
    const {
      search = '',
      status = 'All',
      categoryType = 'All',
      sortBy = 'Latest',
      page = 1,
      limit = 10,
      stats = 'true',
    } = req.query

    const query = {}

    // Search filter
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i')
      query.$or = [{ name: regex }, { description: regex }]
    }

    // Status filter
    if (status && status !== 'All') {
      query.status = status
    }

    if (!req.user || req.mobile) query.status = 'Active'

    // Category Type filter (rent, sell, transport, material)
    if (categoryType && categoryType !== 'All') {
      query.categoryType = categoryType.toLowerCase()
    }

    // Sorting
    let sortObj = { createdAt: -1 }
    if (sortBy === 'Name A-Z') {
      sortObj = { name: 1 }
    } else if (sortBy === 'Most Machines') {
      sortObj = { machinesCount: -1 }
    } else if (sortBy === 'Most Subcategories') {
      sortObj = { subcategories: -1 }
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1)
    const limitNum = Math.max(1, parseInt(limit, 10) || 10)
    const skip = (pageNum - 1) * limitNum

    const [categories, totalFiltered] = await Promise.all([
      Category.find(query).sort(sortObj).skip(skip).limit(limitNum).lean(),
      Category.countDocuments(query),
    ])

    // Live Stats
    const skipStats = stats === 'false'
    const [totalAll, activeCount, inactiveCount, allCats] = skipStats
      ? [totalFiltered, 0, 0, []]
      : await Promise.all([
          Category.countDocuments(),
          Category.countDocuments({ status: 'Active' }),
          Category.countDocuments({ status: 'Inactive' }),
          Category.find({}, 'subcategories').lean(),
        ])

    const totalSubcategories = allCats.reduce((acc, curr) => acc + (curr.subcategories || 0), 0)
    const totalPages = Math.ceil(totalFiltered / limitNum) || 1

    // Attach dynamic live count of listings per category (exact match with /listings?category=...&exactCategory=true)
    const categoriesWithLiveCounts = await Promise.all(
      categories.map(async (cat) => {
        const criteria = buildExactCategoryQuery(cat)
        const liveListingCount = cat.categoryType === 'transport_load' ? 0 : await Listing.countDocuments(criteria)
        return {
          ...cat,
          machinesCount: liveListingCount,
        }
      })
    )

    if (sortBy === 'Most Machines') {
      categoriesWithLiveCounts.sort((a, b) => b.machinesCount - a.machinesCount)
    }

    return successResponse(res, 'Categories retrieved successfully', {
      categories: categoriesWithLiveCounts,
      pagination: {
        total: totalFiltered,
        page: pageNum,
        limit: limitNum,
        totalPages,
      },
      stats: {
        total: totalAll,
        active: activeCount,
        inactive: inactiveCount,
        subcategories: totalSubcategories,
      },
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 2. Get Single Category by ID
export const getCategoryById = async (req, res) => {
  try {
    const category = await Category.findById(req.params.id).lean()
    if (!category || ((!req.user || req.mobile) && category.status !== 'Active')) {
      return errorResponse(res, 'Category not found', 404)
    }

    const liveListingCount = category.categoryType === 'transport_load' ? 0 : await Listing.countDocuments(buildExactCategoryQuery(category))

    const categoryWithLiveCount = {
      ...category,
      machinesCount: liveListingCount,
    }

    return successResponse(res, 'Category details retrieved', categoryWithLiveCount)
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 3. Create Category
export const createCategory = async (req, res) => {
  try {
    const { name, description, image, icon, subcategories, machinesCount, categoryType, status } = req.body

    if (typeof name !== 'string' || !name.trim()) {
      return errorResponse(res, 'Category name is required', 400)
    }

    if ((categoryType || 'rent').toLowerCase() === 'material' && /^(all|other)$/i.test(name.trim())) {
      return errorResponse(res, 'All and Other are reserved material options.', 400)
    }
    const slug = name
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
      .replace(/(^-|-$)+/g, '')

    const category = await Category.create({
      name: name.trim(),
      ...(categoryType === 'transport_load' && {loadSource: req.body.loadSource, loadItems: req.body.loadItems, loadImages: req.body.loadImages}),
      capacity: categoryType === 'transport' ? req.body.capacity : '',
      slug,
      description: (description || '').trim(),
      image: image || '',
      icon: icon || 'Truck',
      subcategories: parseInt(subcategories, 10) || 1,
      machinesCount: parseInt(machinesCount, 10) || 0,
      categoryType: (categoryType || 'rent').toLowerCase(),
      status: status || 'Active',
    })

    if (category.categoryType === 'material') {
      await ensureDefaultMaterialGradesSeeded()
    }

    return successResponse(res, 'Category created successfully', category, 201)
  } catch (error) {
    if (error.code === 11000) {
      return errorResponse(res, 'This category name already exists in the selected section.', 400)
    }
    return errorResponse(res, error.message, 500)
  }
}

// 4. Update Category
export const updateCategory = async (req, res) => {
  try {
    const { id } = req.params
    const updateData = { ...req.body }

    const category = await Category.findById(id)
    if (!category) {
      return errorResponse(res, 'Category not found', 404)
    }

    if (updateData.name !== undefined && (typeof updateData.name !== 'string' || !updateData.name.trim())) {
      return errorResponse(res, 'Category name is required', 400)
    }
    if ((updateData.categoryType ?? category.categoryType).toLowerCase() === 'material' &&
        /^(all|other)$/i.test((updateData.name ?? category.name).trim())) {
      return errorResponse(res, 'All and Other are reserved material options.', 400)
    }
    delete updateData.slug
    if (updateData.name && updateData.name.trim() !== category.name) {
      updateData.slug = updateData.name
        .toLowerCase()
        .trim()
        .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
        .replace(/(^-|-$)+/g, '')
    }

    if (updateData.subcategories !== undefined) {
      updateData.subcategories = parseInt(updateData.subcategories, 10) || 1
    }

    if (updateData.machinesCount !== undefined) {
      updateData.machinesCount = parseInt(updateData.machinesCount, 10) || 0
    }

    if (updateData.categoryType !== undefined) {
      updateData.categoryType = (updateData.categoryType || 'rent').toLowerCase()
    }

    const updated = await Category.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    })

    if (updated?.categoryType === 'material' && updateData.name) {
      const { MaterialBrand } = await import('../models/MaterialBrand.js')
      await MaterialBrand.updateMany({ categoryId: updated._id }, { $set: { category: updated.name } }).catch(() => {})
    }

    return successResponse(res, 'Category updated successfully', updated)
  } catch (error) {
    if (error.code === 11000) {
      return errorResponse(res, 'This category name already exists in the selected section.', 400)
    }
    return errorResponse(res, error.message, 500)
  }
}

// 5. Toggle Category Status (Active <-> Inactive)
export const toggleCategoryStatus = async (req, res) => {
  try {
    const { id } = req.params
    const category = await Category.findById(id)
    if (!category) {
      return errorResponse(res, 'Category not found', 404)
    }

    const nextStatus =
      req.body?.status || (category.status === 'Active' ? 'Inactive' : 'Active')
    category.status = nextStatus
    await category.save()

    return successResponse(res, `Category status changed to ${nextStatus}`, category)
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 6. Delete Single Category
export const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params
    const category = await Category.findByIdAndDelete(id)
    if (!category) {
      return errorResponse(res, 'Category not found', 404)
    }
    return successResponse(res, 'Category deleted successfully', { id })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 7. Bulk Status Update
export const bulkUpdateCategoryStatus = async (req, res) => {
  try {
    const { ids, status } = req.body
    if (!Array.isArray(ids) || ids.length === 0) {
      return errorResponse(res, 'Please provide category IDs array', 400)
    }

    const result = await Category.updateMany(
      { _id: { $in: ids } },
      { $set: { status } }
    )

    return successResponse(res, `Updated status for ${result.modifiedCount} categories`, {
      modifiedCount: result.modifiedCount,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}

// 8. Bulk Delete Categories
export const bulkDeleteCategories = async (req, res) => {
  try {
    const { ids } = req.body
    if (!Array.isArray(ids) || ids.length === 0) {
      return errorResponse(res, 'Please provide category IDs array', 400)
    }

    const result = await Category.deleteMany({ _id: { $in: ids } })
    return successResponse(res, `Deleted ${result.deletedCount} categories`, {
      deletedCount: result.deletedCount,
    })
  } catch (error) {
    return errorResponse(res, error.message, 500)
  }
}
