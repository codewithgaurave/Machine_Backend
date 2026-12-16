import { appOnly, signedIn, protect } from '../middlewares/authMiddleware.js'
import express from 'express'
import {
  updateInbox,
  getNotificationStats,
  getNotifications,
  createNotification,
  resendNotification,
  updateNotificationStatus,
  deleteNotification,
  bulkDelete,
  registerToken,
  testPushNotification,
} from '../controllers/notificationController.js'

const router = express.Router()

router.post('/inbox', appOnly, updateInbox)
router.get('/stats', protect, getNotificationStats)
router.get('/', signedIn, getNotifications)
router.post('/register-token', appOnly, registerToken)
router.post('/test-push', protect, testPushNotification)
router.post('/', protect, createNotification)
router.patch('/:id/resend', protect, resendNotification)
router.patch('/:id/status', protect, updateNotificationStatus)
router.delete('/:id', protect, deleteNotification)
router.post('/bulk-delete', protect, bulkDelete)

export default router
