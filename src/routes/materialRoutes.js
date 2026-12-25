import { publicListing, appOnly, ownerOnly, protect } from '../middlewares/authMiddleware.js'
import {
  requestBrand,
  reviewBrand,
  checkBrand,
  getAdminMaterialOptions,
  adminCreateMaterialOption,
  adminUpdateMaterialOption,
  adminToggleMaterialOptionStatus,
  adminDeleteMaterialOption,
  supplierUpdateMaterialOrderStatus,
} from '../controllers/materialController.js'
import express from 'express'
import {
  getMaterialCatalog, requestMaterialCategory, checkMaterialCategory,
  createMaterialRequirement,
  getMyMaterialRequirements,
  getRequirementQuotations,
  getMyMaterialQuotations,
  confirmMaterialOrder,
  getMyMaterialOrders,
  browseMaterialSuppliers,
  addSupplierMaterial,
  getMySupplierMaterials,
  updateSupplierStockAndRate,
  findCustomerRequirementsForSupplier,
  sendMaterialQuotation,
  getSupplierMaterialRecords,
  getAdminMaterialOverview,
  adminUpdateSupplierListing,
  adminUpdateMaterialRequirement,
  adminMatchRequirementAndSupplier,
  adminUpdateMaterialQuotation,
  adminUpdateMaterialOrder,
} from '../controllers/materialController.js'

const router = express.Router()

// Shared / Customer Routes
router.post('/categories', ownerOnly, requestMaterialCategory)
router.post('/options',appOnly,requestBrand)
router.post('/brands',appOnly,requestBrand)
router.patch('/admin/brands/:id',protect,reviewBrand)
router.get('/catalog', getMaterialCatalog)
router.get('/suppliers', publicListing, browseMaterialSuppliers)
router.post('/requirements', appOnly, checkMaterialCategory, checkBrand, createMaterialRequirement)
router.get('/requirements/my', appOnly, getMyMaterialRequirements)
router.get('/requirements/:reqId/quotations', appOnly, getRequirementQuotations)
router.get('/quotations/my', appOnly, getMyMaterialQuotations)
router.post('/orders/confirm', appOnly, confirmMaterialOrder)
router.get('/orders/my', appOnly, getMyMaterialOrders)

// Supplier / Owner Routes
router.post('/supplier/listings', appOnly, checkMaterialCategory, checkBrand, addSupplierMaterial)
router.get('/supplier/listings/my', appOnly, getMySupplierMaterials)
router.patch('/supplier/listings/:id', appOnly, updateSupplierStockAndRate)
router.get('/requirements/open', appOnly, findCustomerRequirementsForSupplier)
router.post('/quotations', appOnly, sendMaterialQuotation)
router.get('/records/my', appOnly, getSupplierMaterialRecords)
router.patch('/orders/:id/status', ownerOnly, supplierUpdateMaterialOrderStatus)

// Admin Panel Material Division Routes (JWT Protected)
router.use('/admin', protect)
router.get('/admin/overview', getAdminMaterialOverview)
router.get('/admin/options', getAdminMaterialOptions)
router.post('/admin/options', adminCreateMaterialOption)
router.put('/admin/options/:id', adminUpdateMaterialOption)
router.patch('/admin/options/:id', adminUpdateMaterialOption)
router.patch('/admin/options/:id/status', adminToggleMaterialOptionStatus)
router.delete('/admin/options/:id', adminDeleteMaterialOption)
router.patch('/admin/suppliers/:id', adminUpdateSupplierListing)
router.patch('/admin/requirements/:id', adminUpdateMaterialRequirement)
router.post('/admin/match', adminMatchRequirementAndSupplier)
router.patch('/admin/quotations/:id', adminUpdateMaterialQuotation)
router.patch('/admin/orders/:id', adminUpdateMaterialOrder)

export default router
