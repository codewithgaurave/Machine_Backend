import express from 'express'
import {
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
} from '../controllers/transportController.js'
import { protect } from '../middlewares/authMiddleware.js'

const router = express.Router()

// Customer App Transport Routes
router.post('/loads', createTransportLoad)
router.get('/loads/my', getMyTransportLoads)
router.get('/vehicles', getAvailableVehicles)
router.get('/loads/:loadId/quotations', getLoadQuotations)
router.get('/quotations/my', getCustomerQuotations)
router.post('/bookings/confirm', confirmTransportBooking)
router.get('/bookings/my', getMyBookings)

// Owner / Transporter App Routes
router.get('/loads/open', getOpenLoadsForOwner)
router.post('/vehicles/availability', postVehicleAvailability)
router.get('/vehicles/my', getMyVehicleAvailabilities)
router.post('/quotations', sendTransportQuotation)
router.get('/records/my', getOwnerTransportRecords)

// Admin Panel Transport Division Routes (JWT Protected)
router.use('/admin', protect)
router.get('/admin/overview', getAdminTransportOverview)
router.patch('/admin/loads/:id', adminUpdateLoad)
router.patch('/admin/vehicles/:id/verify', adminVerifyVehicleAvailability)
router.post('/admin/match', adminMatchLoadAndVehicle)
router.patch('/admin/quotations/:id', adminUpdateQuotation)
router.patch('/admin/bookings/:id', adminUpdateBooking)

export default router
