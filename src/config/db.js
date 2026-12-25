import mongoose from 'mongoose'
import { ensureCategoryIndexes } from '../models/Category.js'
import { Listing } from '../models/Listing.js'
import { ensureDefaultMaterialGradesSeeded } from '../controllers/materialController.js'

let retryTimer = null

export const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
    })
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    await ensureCategoryIndexes()
    await Listing.createIndexes().catch(() => {})
    await ensureDefaultMaterialGradesSeeded()
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`)
  } catch (error) {
    console.error(`❌ MongoDB Connection Error: ${error.message}`)
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null
        connectDB()
      }, 5000)
    }
  }
}
