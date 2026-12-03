import mongoose from 'mongoose'
import { MATERIAL_CATEGORIES } from './MaterialSupplierListing.js'

const materialRequirementSchema = new mongoose.Schema(
  {
    reqCode: { type: String, unique: true, index: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true, index: true },
    customerEmail: { type: String, default: '', trim: true },
    materialCategory: {
      type: String,
      required: true,
      enum: MATERIAL_CATEGORIES,
      index: true,
    },
    grade: { type: String, default: '', trim: true },
    brand: { type: String, default: '', trim: true },
    size: { type: String, default: '', trim: true },
    quantity: { type: String, required: true, trim: true },
    unit: { type: String, default: 'Ton', trim: true },

    // RMC Concrete Special Requirements
    rmcServiceType: {
      type: String,
      enum: ['', 'RMC + Transit Mixer Delivery', 'Only RMC Concrete', 'Only Transit Mixer'],
      default: '',
      trim: true,
    },
    rmcConcreteGrade: { type: String, default: '', trim: true },
    rmcQuantityCubicMeters: { type: String, default: '', trim: true },
    transitMixerRequired: { type: Boolean, default: false },
    concretePumpRequired: { type: Boolean, default: false },

    // Pickup (Optional RMC Plant) & Delivery Location & Schedule
    pickupPlantLocation: { type: String, default: '', trim: true },
    pickupLat: { type: Number, default: null },
    pickupLng: { type: Number, default: null },
    estimatedDistanceKm: { type: Number, default: null },
    deliveryLocation: { type: String, required: true, trim: true },
    city: { type: String, default: '', trim: true, index: true },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    requiredDate: { type: String, required: true, trim: true },
    requiredTime: { type: String, default: 'Any Time', trim: true },
    deliveryMode: {
      type: String,
      enum: ['Transport Required', 'Self Pickup'],
      default: 'Transport Required',
    },
    expectedBudget: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },

    status: {
      type: String,
      enum: ['Open', 'Matched', 'Quoted', 'Ordered', 'Dispatched', 'Delivered', 'Cancelled'],
      default: 'Open',
      index: true,
    },
    matchedSupplierIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MaterialSupplierListing',
      },
    ],
    adminContactAllowed: { type: Boolean, default: false },
    adminNotes: { type: String, default: '' },
  },
  { timestamps: true }
)

materialRequirementSchema.pre('validate', function (next) {
  if (!this.reqCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.reqCode = `MTR-${suffix}`
  }
  next()
})

export const MaterialRequirement = mongoose.model('MaterialRequirement', materialRequirementSchema)
