import { signedIn, protect } from '../middlewares/authMiddleware.js'
import express from 'express'
import {
  getSupportStats,
  getSupportTickets,
  createSupportTicket,
  updateTicketStatus,
  reassignTicket,
  addTicketMessage,
  deleteSupportTicket,
} from '../controllers/supportController.js'

const router = express.Router()

router.get('/stats', protect, getSupportStats)
router.get('/', signedIn, getSupportTickets)
router.post('/', signedIn, createSupportTicket)
router.patch('/:id/status', protect, updateTicketStatus)
router.patch('/:id/reassign', protect, reassignTicket)
router.post('/:id/messages', signedIn, addTicketMessage)
router.delete('/:id', protect, deleteSupportTicket)

export default router
