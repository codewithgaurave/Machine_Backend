import mongoose from 'mongoose'

const transportQuotationSchema = new mongoose.Schema(
  {
    quoteCode: { type: String, unique: true, index: true, trim: true },
    loadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportLoad',
      required: true,
      index: true,
    },
    ownerName: { type: String, required: true, trim: true },
    ownerPhone: { type: String, required: true, trim: true, index: true },
    vehicleType: { type: String, required: true, trim: true },
    vehicleNumber: { type: String, default: '', trim: true },
    quotedPrice: { type: Number, required: true },
    estimatedDelivery: { type: String, default: '1 - 2 Days', trim: true },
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

transportQuotationSchema.pre('validate', function (next) {
  if (!this.quoteCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.quoteCode = `TRQ-${suffix}`
  }
  next()
})

export const TransportQuotation = mongoose.model(
  'TransportQuotation',
  transportQuotationSchema
)
