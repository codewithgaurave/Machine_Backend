import mongoose from 'mongoose'

const transportLoadSchema = new mongoose.Schema(
  {
    loadCode: { type: String, unique: true, index: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true, index: true },
    customerEmail: { type: String, trim: true, default: '' },
    category: {
      type: String,
      required: true,
      enum: ['Construction Machine', 'Construction Material', 'Other Items'],
      default: 'Construction Machine',
    },
    pickupLocation: { type: String, required: true, trim: true },
    dropLocation: { type: String, required: true, trim: true },
    extraStops: { type: [String], default: [] },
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
        'Suggest Me Vehicle',
      ],
      default: 'Low Bed Trailer',
    },
    suggestedVehicleType: { type: String, default: '' },
    machineName: { type: String, required: true, trim: true },
    weight: { type: String, default: '', trim: true },
    quantity: { type: String, default: '1', trim: true },
    dimensions: { type: String, default: '', trim: true },
    photoUrl: { type: String, default: '' },
    specialInstructions: { type: String, default: '', trim: true },
    transportDate: { type: String, required: true, trim: true },
    tripType: {
      type: String,
      enum: ['One Way', 'Round Trip'],
      default: 'One Way',
    },
    expectedBudget: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['Open', 'Quoted', 'Matched', 'Booked', 'In Transit', 'Completed', 'Cancelled'],
      default: 'Open',
      index: true,
    },
    matchedVehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportVehicleAvailability',
      default: null,
    },
    adminContactAllowed: { type: Boolean, default: false },
    adminNotes: { type: String, default: '' },
  },
  { timestamps: true }
)

transportLoadSchema.pre('validate', function (next) {
  if (!this.loadCode) {
    const suffix = Math.floor(10000 + Math.random() * 90000)
    this.loadCode = `TRL-${suffix}`
  }
  next()
})

export const TransportLoad = mongoose.model('TransportLoad', transportLoadSchema)
