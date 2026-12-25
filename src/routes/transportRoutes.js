import { publicListing, appOnly, ownerOnly, protect } from '../middlewares/authMiddleware.js'
import express from 'express'
import {
  getLoadItems,
  createTransportLoad,
  getMyTransportLoads,
  getAvailableVehicles,
  getLoadQuotations,
  getCustomerQuotations,
  confirmTransportBooking,
  getMyBookings,
  getOpenLoadsForOwner,
  postVehicleAvailability,
  getMyVehicleAvailabilities,
  sendTransportQuotation,
  getOwnerTransportRecords,
  getAdminTransportOverview,
  adminUpdateLoad,
  adminVerifyVehicleAvailability,
  adminMatchLoadAndVehicle,
  adminUpdateQuotation,
  adminUpdateBooking,
  ownerUpdateTransportBookingStatus,
} from '../controllers/transportController.js'

const router = express.Router()

// Customer App Transport Routes
router.get('/load-items', getLoadItems)
router.post('/loads', appOnly, createTransportLoad)
router.get('/loads/my', appOnly, getMyTransportLoads)
router.get('/vehicles', publicListing, getAvailableVehicles)
router.get('/loads/:loadId/quotations', appOnly, getLoadQuotations)
router.get('/quotations/my', appOnly, getCustomerQuotations)
router.post('/bookings/confirm', appOnly, confirmTransportBooking)
router.get('/bookings/my', appOnly, getMyBookings)

// Owner / Transporter App Routes
router.get('/loads/open', appOnly, getOpenLoadsForOwner)
router.post('/vehicles/availability', appOnly, postVehicleAvailability)
router.get('/vehicles/my', appOnly, getMyVehicleAvailabilities)
router.post('/quotations', appOnly, sendTransportQuotation)
router.get('/records/my', appOnly, getOwnerTransportRecords)
router.patch('/bookings/:id/status', ownerOnly, ownerUpdateTransportBookingStatus)

// Admin Panel Transport Division Routes (JWT Protected)
router.use('/admin', protect)
router.get('/admin/overview', getAdminTransportOverview)
router.patch('/admin/loads/:id', adminUpdateLoad)
router.patch('/admin/vehicles/:id/verify', adminVerifyVehicleAvailability)
router.post('/admin/match', adminMatchLoadAndVehicle)
router.patch('/admin/quotations/:id', adminUpdateQuotation)
router.patch('/admin/bookings/:id', adminUpdateBooking)

export default router
