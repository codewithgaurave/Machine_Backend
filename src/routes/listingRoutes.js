import { checkMaterialCategory, checkBrand } from '../controllers/materialController.js'
import { appOnly, signedIn, publicListing, protect } from '../middlewares/authMiddleware.js'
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
  markListingSold,
  getMyListings,
  recordListingView,
} from '../controllers/listingController.js'

const router = express.Router()

// Public Customer & Owner App Listing Routes (Token optional or verified)
router.get('/', publicListing, getListings)
router.get('/my-listings', appOnly, getMyListings)
router.post('/rent', appOnly, createRentListing)
router.post('/sell', appOnly, createSellListing)
router.post('/transport', appOnly, createTransportListing)
router.post('/material', appOnly, checkMaterialCategory, checkBrand, createMaterialListing)

// Admin Protected Static Routes (MUST come before /:id wildcard routes)
router.get('/promoted', protect, getPromotedListings)
router.post('/promoted', protect, addPromotion)
router.patch('/promoted/:id/status', protect, togglePromotionStatus)
router.delete('/promoted/:id', protect, removePromotion)
router.post('/bulk-status', protect, bulkUpdateStatus)
router.post('/bulk-delete', protect, bulkDeleteListings)

// Public view counter & single listing lookup/update by ID
router.patch('/:id/sold', appOnly, markListingSold)
router.post('/:id/view', recordListingView)
router.route('/:id').get(publicListing,getListingById).put(signedIn, updateListing)

// Protect subsequent admin routes with JWT
router.use(protect)

// Admin Listing Creation & Deletion
router.post('/', createListing)
router.patch('/:id/status', toggleListingStatus)
router.route('/:id').delete(deleteListing)

export default router

