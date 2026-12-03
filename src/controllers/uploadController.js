import path from 'path'
import { successResponse, errorResponse } from '../utils/apiResponse.js'

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
}

/**
 * Convert a multer memory-storage file into a persistent Base64 Data URL.
 */
export const fileToBase64DataUrl = (file) => {
  const ext = path.extname(file.originalname || '').toLowerCase()
  const mimeType =
    file.mimetype && file.mimetype !== 'application/octet-stream'
      ? file.mimetype
      : MIME_BY_EXT[ext] || 'image/jpeg'
  const base64Str = file.buffer.toString('base64')
  return {
    mimeType,
    dataUrl: `data:${mimeType};base64,${base64Str}`,
  }
}

// Upload single image/document and return Base64 Data URL for DB storage
export const uploadImage = async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return errorResponse(res, 'No image file uploaded. Please select an image.', 400)
    }

    const folder = req.params.folder || req.query.folder || 'general'
    const { mimeType, dataUrl } = fileToBase64DataUrl(req.file)

    return successResponse(res, 'Image converted to Base64 successfully', {
      filename: req.file.originalname || `${folder}-${Date.now()}`,
      relativePath: dataUrl,
      url: dataUrl,
      fullUrl: dataUrl,
      base64: dataUrl,
      size: req.file.size,
      mimetype: mimeType,
      folder,
    })
  } catch (error) {
    console.error('Upload image error:', error)
    return errorResponse(res, error.message || 'Failed to upload image', 500)
  }
}
