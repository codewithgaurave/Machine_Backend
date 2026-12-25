import mongoose from 'mongoose'

const materialOrderSchema = new mongoose.Schema(
  {
    orderCode: { type: String, unique: true, index: true, trim: true },
    requirementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MaterialRequirement',
      required: true,
    },
    quotationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MaterialQuotation',
      required: true,
    },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true, index: true },
    supplierName: { type: String, required: true, trim: true },
    supplierPhone: { type: String, required: true, trim: true, index: true },
    materialCategory: { type: String, required: true, trim: true },
    materialSummary: { type: String, default: '', trim: true },
    quantity: { type: String, default: '', trim: true },
    unit: { type: String, default: '', trim: true },
    deliveryLocation: { type: String, required: true, trim: true },
    requiredDate: { type: String, default: '', trim: true },
    requiredTime: { type: String, default: '', trim: true },
    deliveryMode: {
      type: String,
      enum: ['Transport Required', 'Self Pickup'],
      default: 'Transport Required',
    },
    agreedAmount: { type: Number, required: true },
    paidAmount: { type: Number, default: 0 },
    paymentStatus: {
      type: String,
      enum: ['Pending', 'Partial', 'Paid', 'Settled'],
      default: 'Pending',
      index: true,
    },
    paymentMode: { type: String, default: '', trim: true },
    paymentReference: { type: String, default: '', trim: true },
    paymentNotes: { type: String, default: '', trim: true },
    orderStatus: {
      type: String,
      enum: ['Pending Confirmation', 'Confirmed', 'Preparing', 'Dispatched', 'Delivered', 'Cancelled'],
      default: 'Pending Confirmation',
      index: true,
    },
    transportStatus: {
      type: String,
      enum: ['Not Needed', 'Pending Assignment', 'Vehicle Assigned', 'In Transit', 'Delivered'],
      default: 'Pending Assignment',
    },
    assignedVehicle: { type: String, default: '', trim: true },
    driverDetails: { type: String, default: '', trim: true },
    transitMixerAssigned: { type: Boolean, default: false },
    pumpAssigned: { type: Boolean, default: false },
    adminContactAllowed: { type: Boolean, default: false },
  },
  { timestamps: true }
)

materialOrderSchema.pre('validate', function (next) {
  if (!this.orderCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.orderCode = `MTO-${suffix}`
  }
  next()
})

export const MaterialOrder = mongoose.model('MaterialOrder', materialOrderSchema)
