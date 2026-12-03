import mongoose from 'mongoose'

export const MATERIAL_CATEGORIES = [
  'RMC Concrete',
  'Cement',
  'Sand',
  'Gitti',
  'Steel/TMT',
  'Bricks',
  'AAC Blocks',
  'Soil',
  'Other Materials',
]

const materialSupplierListingSchema = new mongoose.Schema(
  {
    supplierCode: { type: String, unique: true, index: true, trim: true },
    ownerName: { type: String, required: true, trim: true },
    ownerPhone: { type: String, required: true, trim: true, index: true },
    businessName: { type: String, default: '', trim: true },
    plantLocation: { type: String, required: true, trim: true },
    city: { type: String, default: '', trim: true, index: true },
    state: { type: String, default: '', trim: true },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    deliveryRadiusKm: { type: Number, default: 50 },
    dailyCapacity: { type: String, default: '', trim: true },
    materialCategory: {
      type: String,
      required: true,
      enum: MATERIAL_CATEGORIES,
      index: true,
    },
    materialName: { type: String, default: '', trim: true },
    grade: { type: String, default: '', trim: true },
    brand: { type: String, default: '', trim: true },
    size: { type: String, default: '', trim: true },
    unit: { type: String, default: 'Ton', trim: true },
    ratePerUnit: { type: Number, required: true, default: 0 },
    stockQuantity: { type: Number, default: 0 },
    inStock: { type: Boolean, default: true },
    hasTransitMixer: { type: Boolean, default: false },
    hasConcretePump: { type: Boolean, default: false },
    images: { type: [String], default: [] },
    notes: { type: String, default: '', trim: true },
    verificationStatus: {
      type: String,
      enum: ['Pending', 'Verified', 'Rejected'],
      default: 'Pending',
      index: true,
    },
    status: {
      type: String,
      enum: ['Active', 'Out of Stock', 'Inactive'],
      default: 'Active',
      index: true,
    },
  },
  { timestamps: true }
)

materialSupplierListingSchema.pre('validate', function (next) {
  if (!this.supplierCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.supplierCode = `MSP-${suffix}`
  }
  if (!this.materialName) {
    this.materialName = [this.brand, this.materialCategory, this.grade].filter(Boolean).join(' ')
  }
  next()
})

export const MaterialSupplierListing = mongoose.model(
  'MaterialSupplierListing',
  materialSupplierListingSchema
)
