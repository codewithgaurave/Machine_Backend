import express from 'express'
import {
  getListings,
  getListingById,
  createListing,
  updateListing,
  toggleListingStatus,
  deleteListing,
  bulkUpdateStatus,
  bulkDeleteListings,
  getPromotedListings,
  addPromotion,
  togglePromotionStatus,
  removePromotion,
  createRentListing,
  createSellListing,
  createTransportListing,
  createMaterialListing,
  getMyListings,
  recordListingView,
} from '../controllers/listingController.js'
import { protect } from '../middlewares/authMiddleware.js'

const router = express.Router()

// Public Customer & Owner App Listing Routes (Token optional or verified)
router.get('/', getListings)
router.get('/my-listings', getMyListings)
router.post('/rent', createRentListing)
router.post('/sell', createSellListing)
router.post('/transport', createTransportListing)
router.post('/material', createMaterialListing)

// Admin Protected Static Routes (MUST come before /:id wildcard routes)
router.get('/promoted', protect, getPromotedListings)
router.post('/promoted', protect, addPromotion)
router.patch('/promoted/:id/status', protect, togglePromotionStatus)
router.delete('/promoted/:id', protect, removePromotion)
router.post('/bulk-status', protect, bulkUpdateStatus)
router.post('/bulk-delete', protect, bulkDeleteListings)

// Public view counter & single listing lookup/update by ID
router.post('/:id/view', recordListingView)
router.route('/:id').get(getListingById).put(updateListing)

// Protect subsequent admin routes with JWT
router.use(protect)

// Admin Listing Creation & Deletion
router.post('/', createListing)
router.patch('/:id/status', toggleListingStatus)
router.route('/:id').delete(deleteListing)

export default router

