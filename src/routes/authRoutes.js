import { appOnly, ownerOnly, protect } from '../middlewares/authMiddleware.js'
import {sendCode,verifyCode} from '../middlewares/mobileOtp.js'
import express from 'express'
import {
  registerAdmin,
  loginAdmin,
  getProfile,
  updateProfile,
  changePassword,
  uploadAvatar,
  logoutOtherSessions,

  verifyOwnerOtp,
  switchOwnerMode,
  registerOwner,
  getOwnerProfile,
  updateOwnerProfile,
  uploadOwnerAvatar,
} from '../controllers/authController.js'
import { uploadProfilePhoto } from '../middlewares/uploadMiddleware.js'

const router = express.Router()

// ==========================================
// PUBLIC OWNER APP AUTH ROUTES
// ==========================================
router.post('/owner/send-otp', sendCode)
router.post('/owner/verify-otp', verifyCode, verifyOwnerOtp)
router.post('/owner/switch-mode', appOnly, switchOwnerMode)
router.post('/owner/register', appOnly, registerOwner)

// Protected Owner Profile Routes
router.get('/owner/profile', ownerOnly, getOwnerProfile)
router.put('/owner/profile', ownerOnly, updateOwnerProfile)
router.post('/owner/upload-avatar', ownerOnly, uploadProfilePhoto.single('avatar'), uploadOwnerAvatar)

// Public Admin Auth Routes
router.post('/register', protect, registerAdmin)
router.post('/login', loginAdmin)

// Protected Profile & Security Routes
router.get('/profile', protect, getProfile)
router.put('/profile', protect, updateProfile)
router.post('/upload-avatar', protect, uploadProfilePhoto.single('avatar'), uploadAvatar)
router.put('/change-password', protect, changePassword)
router.put('/password', protect, changePassword)
router.post('/logout-other-sessions', protect, logoutOtherSessions)

export default router
