import mongoose from 'mongoose'

const materialQuotationSchema = new mongoose.Schema(
  {
    quoteCode: { type: String, unique: true, index: true, trim: true },
    requirementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MaterialRequirement',
      required: true,
      index: true,
    },
    supplierListingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MaterialSupplierListing',
      default: null,
    },
    supplierName: { type: String, required: true, trim: true },
    supplierPhone: { type: String, required: true, trim: true, index: true },
    businessName: { type: String, default: '', trim: true },
    plantLocation: { type: String, default: '', trim: true },
    ratePerUnit: { type: Number, default: 0 },
    materialAmount: { type: Number, default: 0 },
    gstPercent: { type: Number, default: 0 },
    gstAmount: { type: Number, default: 0 },
    transportCharge: { type: Number, default: 0 },
    pumpCharge: { type: Number, default: 0 },
    totalPrice: { type: Number, required: true },
    estimatedDelivery: { type: String, default: 'Same Day / Next Day', trim: true },
    deliveryMode: {
      type: String,
      enum: ['Transport Required', 'Self Pickup'],
      default: 'Transport Required',
    },
    notes: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['Pending', 'Forwarded', 'Accepted', 'Rejected'],
      default: 'Forwarded',
      index: true,
    },
    adminNotes: { type: String, default: '' },
  },
  { timestamps: true }
)

materialQuotationSchema.pre('validate', function (next) {
  if (!this.quoteCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.quoteCode = `MTQ-${suffix}`
  }
  next()
})

export const MaterialQuotation = mongoose.model('MaterialQuotation', materialQuotationSchema)
