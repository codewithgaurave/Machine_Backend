import mongoose from 'mongoose'

const transportVehicleAvailabilitySchema = new mongoose.Schema(
  {
    availabilityCode: { type: String, unique: true, index: true, trim: true },
    ownerName: { type: String, required: true, trim: true },
    ownerPhone: { type: String, required: true, trim: true, index: true },
    listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', default: null },
    vehicleType: {
      type: String,
      required: true,
      enum: [
        'Low Bed Trailer',
        'Semi Low Bed Trailer',
        'Flat Bed Trailer',
        'Hyva / Dumper',
        'Truck',
        'Pickup / Mini Truck',
      ],
      default: 'Low Bed Trailer',
    },
    vehicleNumber: { type: String, default: '', trim: true },
    loadingCapacity: { type: String, required: true, trim: true },
    currentLocation: { type: String, required: true, trim: true },
    availableDate: { type: String, required: true, trim: true },
    returnDestination: { type: String, default: '', trim: true },
    isReturnLoad: { type: Boolean, default: false },
    notes: { type: String, default: '', trim: true },
    verificationStatus: {
      type: String,
      enum: ['Pending', 'Verified', 'Rejected'],
      default: 'Pending',
      index: true,
    },
    status: {
      type: String,
      enum: ['Active', 'Matched', 'Booked', 'Completed', 'Paused'],
      default: 'Active',
      index: true,
    },
  },
  { timestamps: true }
)

transportVehicleAvailabilitySchema.pre('validate', function (next) {
  if (!this.availabilityCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.availabilityCode = `TRV-${suffix}`
  }
  if (this.returnDestination && this.returnDestination.trim().length > 0) {
    this.isReturnLoad = true
  }
  next()
})

export const TransportVehicleAvailability = mongoose.model(
  'TransportVehicleAvailability',
  transportVehicleAvailabilitySchema
)
