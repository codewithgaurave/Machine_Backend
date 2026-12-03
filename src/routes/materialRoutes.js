import express from 'express'
import {
  getMaterialCatalog,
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
import { protect } from '../middlewares/authMiddleware.js'

const router = express.Router()

// Shared / Customer Routes
router.get('/catalog', getMaterialCatalog)
router.get('/suppliers', browseMaterialSuppliers)
router.post('/requirements', createMaterialRequirement)
router.get('/requirements/my', getMyMaterialRequirements)
router.get('/requirements/:reqId/quotations', getRequirementQuotations)
router.get('/quotations/my', getMyMaterialQuotations)
router.post('/orders/confirm', confirmMaterialOrder)
router.get('/orders/my', getMyMaterialOrders)

// Supplier / Owner Routes
router.post('/supplier/listings', addSupplierMaterial)
router.get('/supplier/listings/my', getMySupplierMaterials)
router.patch('/supplier/listings/:id', updateSupplierStockAndRate)
router.get('/requirements/open', findCustomerRequirementsForSupplier)
router.post('/quotations', sendMaterialQuotation)
router.get('/records/my', getSupplierMaterialRecords)

// Admin Panel Material Division Routes (JWT Protected)
router.use('/admin', protect)
router.get('/admin/overview', getAdminMaterialOverview)
router.patch('/admin/suppliers/:id', adminUpdateSupplierListing)
router.patch('/admin/requirements/:id', adminUpdateMaterialRequirement)
router.post('/admin/match', adminMatchRequirementAndSupplier)
router.patch('/admin/quotations/:id', adminUpdateMaterialQuotation)
router.patch('/admin/orders/:id', adminUpdateMaterialOrder)

export default router
