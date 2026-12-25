import test from 'node:test'
import assert from 'node:assert/strict'
import { TransportBooking } from '../src/models/TransportBooking.js'
import { TransportLoad } from '../src/models/TransportLoad.js'
import { TransportQuotation } from '../src/models/TransportQuotation.js'
import { Notification } from '../src/models/Notification.js'
import { DeviceToken } from '../src/models/DeviceToken.js'
import {
  confirmTransportBooking,
  ownerUpdateTransportBookingStatus,
} from '../src/controllers/transportController.js'

const customerPhone = '9111111111'
const ownerPhone = '9876543210'
const otherOwnerPhone = '9000000001'
const bookingId = 'c'.repeat(24)
const loadId = 'd'.repeat(24)
const quoteId = 'f'.repeat(24)

function makeRes() {
  return {
    code: 200,
    data: null,
    status(c) {
      this.code = c
      return this
    },
    json(payload) {
      this.data = payload
      return this
    },
  }
}

test('customer transport request waits for owner confirmation before dispatch and delivery', async (t) => {
  let loadStatus = 'Quoted'
  const load = {
    _id: loadId,
    customerName: 'Load Customer',
    customerPhone,
    machineName: 'JCB 3DX',
    pickupLocation: 'Lucknow',
    dropLocation: 'Kanpur',
    transportDate: '30 Dec',
    tripType: 'One Way',
    status: 'Quoted',
    adminContactAllowed: false,
    async save() { loadStatus = this.status; return this },
  }
  const quotation = {
    _id: quoteId,
    loadId,
    ownerName: 'Shree Transport',
    ownerPhone: '+91 9876543210',
    vehicleType: 'Low Bed Trailer',
    quotedPrice: 22000,
    status: 'Forwarded',
    async save() { return this },
  }
  const booking = {
    _id: bookingId,
    bookingCode: 'TRB-54321',
    loadId,
    quotationId: quoteId,
    customerName: 'Load Customer',
    customerPhone,
    ownerName: 'Shree Transport',
    ownerPhone: '+91 9876543210',
    machineName: 'JCB 3DX',
    vehicleType: 'Low Bed Trailer',
    pickupLocation: 'Lucknow',
    dropLocation: 'Kanpur',
    bookingStatus: 'Pending Confirmation',
    vehicleNumber: '',
    driverDetails: '',
    adminContactAllowed: false,
    async save() { return this },
    toObject() {
      const { save, toObject, ...rest } = this
      return rest
    },
  }

  t.mock.method(TransportLoad, 'findById', async () => load)
  t.mock.method(TransportQuotation, 'findById', async () => quotation)
  t.mock.method(TransportQuotation, 'updateMany', async () => ({}))
  t.mock.method(TransportBooking, 'create', async (doc) => {
    Object.assign(booking, doc)
    return booking
  })
  t.mock.method(TransportBooking, 'findById', async (id) => (id === bookingId ? booking : null))
  t.mock.method(TransportLoad, 'findByIdAndUpdate', async (id, upd) => {
    if (id === loadId) loadStatus = upd.status
  })
  t.mock.method(Notification, 'create', async (doc) => ({ _id: 'n'.repeat(24), ...doc }))
  t.mock.method(DeviceToken, 'find', () => ({ lean: async () => [] }))

  // Customer requests booking -> NOT auto-confirmed!
  const custRes = makeRes()
  await confirmTransportBooking(
    { mobile: customerPhone, body: { loadId, quotationId: quoteId } },
    custRes
  )
  assert.equal(custRes.code, 201)
  assert.equal(custRes.data.data.booking.bookingStatus, 'Pending Confirmation')

  // Cannot dispatch before owner confirms
  const prematureRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    { params: { id: bookingId }, mobile: ownerPhone, body: { bookingStatus: 'In Transit' } },
    prematureRes
  )
  assert.equal(prematureRes.code, 409)

  // Non-owner is blocked
  const forbiddenRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    { params: { id: bookingId }, mobile: otherOwnerPhone, body: { bookingStatus: 'Confirmed' } },
    forbiddenRes
  )
  assert.equal(forbiddenRes.code, 403)

  // Invalid target status is rejected
  const badRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    { params: { id: bookingId }, mobile: ownerPhone, body: { bookingStatus: 'Paid' } },
    badRes
  )
  assert.equal(badRes.code, 400)

  // Owner confirms booking
  const confirmRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    { params: { id: bookingId }, mobile: ownerPhone, body: { bookingStatus: 'Confirmed' } },
    confirmRes
  )
  assert.equal(confirmRes.code, 200)
  assert.equal(booking.bookingStatus, 'Confirmed')

  // Transporter dispatches vehicle / load -> In Transit
  const dispatchRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    {
      params: { id: bookingId },
      mobile: ownerPhone,
      body: {
        bookingStatus: 'In Transit',
        vehicleNumber: 'UP32 TX 9988',
        driverDetails: 'Suresh',
      },
    },
    dispatchRes
  )
  assert.equal(dispatchRes.code, 200)
  assert.equal(booking.bookingStatus, 'In Transit')
  assert.equal(booking.vehicleNumber, 'UP32 TX 9988')
  assert.equal(loadStatus, 'In Transit')
  assert.equal(dispatchRes.data.data.booking.customerPhone, 'Contact via Admin')

  // Transporter completes delivery -> Completed
  const deliverRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    { params: { id: bookingId }, mobile: ownerPhone, body: { bookingStatus: 'Completed' } },
    deliverRes
  )
  assert.equal(deliverRes.code, 200)
  assert.equal(booking.bookingStatus, 'Completed')
  assert.equal(loadStatus, 'Completed')

  // Cannot mutate after Completed
  const lockedRes = makeRes()
  await ownerUpdateTransportBookingStatus(
    { params: { id: bookingId }, mobile: ownerPhone, body: { bookingStatus: 'In Transit' } },
    lockedRes
  )
  assert.equal(lockedRes.code, 409)
})
