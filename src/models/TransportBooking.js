import mongoose from 'mongoose'

const transportBookingSchema = new mongoose.Schema(
  {
    bookingCode: { type: String, unique: true, index: true, trim: true },
    loadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportLoad',
      required: true,
      index: true,
    },
    quotationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportQuotation',
      default: null,
    },
    vehicleAvailabilityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportVehicleAvailability',
      default: null,
    },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true, index: true },
    ownerName: { type: String, required: true, trim: true },
    ownerPhone: { type: String, required: true, trim: true, index: true },
    pickupLocation: { type: String, required: true, trim: true },
    dropLocation: { type: String, required: true, trim: true },
    vehicleType: { type: String, required: true, trim: true },
    machineName: { type: String, required: true, trim: true },
    tripType: { type: String, default: 'One Way' },
    transportDate: { type: String, default: '' },
    agreedAmount: { type: Number, required: true, default: 0 },
    bookingStatus: {
      type: String,
      enum: ['Pending Confirmation', 'Confirmed', 'In Transit', 'Completed', 'Cancelled'],
      default: 'Pending Confirmation',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['Pending', 'Partial', 'Paid'],
      default: 'Pending',
      index: true,
    },
    paidAmount: { type: Number, default: 0 },
    paymentMode: { type: String, default: '' },
    paymentReference: { type: String, default: '' },
    paymentNotes: { type: String, default: '' },
    vehicleNumber: { type: String, default: '', trim: true },
    driverDetails: { type: String, default: '', trim: true },
    adminContactAllowed: { type: Boolean, default: false },
  },
  { timestamps: true }
)

transportBookingSchema.pre('validate', function (next) {
  if (!this.bookingCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.bookingCode = `TRB-${suffix}`
  }
  next()
})

export const TransportBooking = mongoose.model(
  'TransportBooking',
  transportBookingSchema
)
