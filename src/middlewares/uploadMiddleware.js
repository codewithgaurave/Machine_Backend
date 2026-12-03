import multer from 'multer'
import path from 'path'
import fs from 'fs'

// Helper to ensure target upload directory exists
export const getUploadDir = (folder = 'general') => {
  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'general'
  const dir = path.join(process.cwd(), 'uploads', safeFolder)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

// 1. Memory Storage so uploaded images/docs convert directly to Base64 Data URLs
const memoryStorage = multer.memoryStorage()

// File Type Filter for Images & Documents (PDF, DOC, etc.)
const imageFileFilter = (req, file, cb) => {
  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.pdf', '.doc', '.docx', '.txt']
  const ext = path.extname(file.originalname).toLowerCase()
  if (
    allowedExtensions.includes(ext) ||
    file.mimetype.startsWith('image/') ||
    file.mimetype === 'application/pdf' ||
    file.mimetype.includes('word') ||
    file.mimetype.includes('document') ||
    file.mimetype.includes('octet-stream')
  ) {
    cb(null, true)
  } else {
    cb(new Error('Only Image and Document files (JPG, PNG, WEBP, PDF, DOC, DOCX) are allowed'), false)
  }
}

// 2. Generic Single Image / Document Upload Middleware (10 MB max)
export const uploadSingleImage = multer({
  storage: memoryStorage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
})

// 3. Profile Specific Upload Middleware (Backwards compatibility with authRoutes)
export const uploadProfilePhoto = multer({
  storage: memoryStorage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
})
