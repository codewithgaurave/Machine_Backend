import express from 'express'
import { signedIn } from '../middlewares/authMiddleware.js'
import { uploadSingleImage } from '../middlewares/uploadMiddleware.js'
import { uploadImage } from '../controllers/uploadController.js'

const router = express.Router()

const parseUpload=uploadSingleImage.fields([{name:'file',maxCount:1},{name:'image',maxCount:1}])
const handleFileUpload = (req,res,next) => {
  parseUpload(req,res,err=>{
    if(err) return res.status(400).json({success:false,message:err.message})
    req.file=req.files?.file?.[0] ?? req.files?.image?.[0]
    next()
  })
}

// POST /api/v1/upload or /api/v1/upload/:folder (e.g. /api/v1/upload/machines)
router.post('/:folder?', signedIn, handleFileUpload, uploadImage)

export default router
