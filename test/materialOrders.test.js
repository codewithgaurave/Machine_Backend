import test from 'node:test'
import assert from 'node:assert/strict'
import { MaterialOrder } from '../src/models/MaterialOrder.js'
import { MaterialRequirement } from '../src/models/MaterialRequirement.js'
import { MaterialQuotation } from '../src/models/MaterialQuotation.js'
import { Notification } from '../src/models/Notification.js'
import { DeviceToken } from '../src/models/DeviceToken.js'
import {
  confirmMaterialOrder,
  supplierUpdateMaterialOrderStatus,
} from '../src/controllers/materialController.js'

const customerPhone = '9111111111'
const supplierPhone = '9876543210'
const otherSupplierPhone = '9000000001'
const orderId = 'a'.repeat(24)
const reqId = 'b'.repeat(24)
const quoteId = 'e'.repeat(24)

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

test('customer material request waits for supplier confirmation before dispatch and delivery', async (t) => {
  let reqStatus = 'Quoted'
  const requirement = {
    _id: reqId,
    customerName: 'Test Customer',
    customerPhone,
    materialCategory: 'RMC',
    quantity: '10',
    unit: 'm³',
    deliveryLocation: 'Lucknow',
    deliveryMode: 'Transport Required',
    status: 'Quoted',
    adminContactAllowed: false,
    async save() { reqStatus = this.status; return this },
  }
  const quotation = {
    _id: quoteId,
    requirementId: reqId,
    supplierName: 'Balaji RMC',
    businessName: 'Balaji RMC',
    supplierPhone: '+91 9876543210',
    totalPrice: 45000,
    status: 'Forwarded',
    async save() { return this },
  }
  const order = {
    _id: orderId,
    orderCode: 'MTO-12345',
    requirementId: reqId,
    quotationId: quoteId,
    customerName: 'Test Customer',
    customerPhone,
    supplierName: 'Balaji RMC',
    supplierPhone: '+91 9876543210',
    materialCategory: 'RMC',
    agreedAmount: 45000,
    orderStatus: 'Pending Confirmation',
    transportStatus: 'Pending Assignment',
    assignedVehicle: '',
    driverDetails: '',
    adminContactAllowed: false,
    async save() { return this },
    toObject() {
      const { save, toObject, ...rest } = this
      return rest
    },
  }

  t.mock.method(MaterialRequirement, 'findById', async () => requirement)
  t.mock.method(MaterialQuotation, 'findById', async () => quotation)
  t.mock.method(MaterialQuotation, 'updateMany', async () => ({}))
  t.mock.method(MaterialOrder, 'create', async (doc) => {
    Object.assign(order, doc)
    return order
  })
  t.mock.method(MaterialOrder, 'findById', async (id) => (id === orderId ? order : null))
  t.mock.method(MaterialRequirement, 'findByIdAndUpdate', async (id, upd) => {
    if (id === reqId) reqStatus = upd.status
  })
  t.mock.method(Notification, 'create', async (doc) => ({ _id: 'n'.repeat(24), ...doc }))
  t.mock.method(DeviceToken, 'find', () => ({ lean: async () => [] }))

  // Customer requests order -> NOT auto-confirmed!
  const custRes = makeRes()
  await confirmMaterialOrder(
    { mobile: customerPhone, body: { requirementId: reqId, quotationId: quoteId } },
    custRes
  )
  assert.equal(custRes.code, 201)
  assert.equal(custRes.data.data.order.orderStatus, 'Pending Confirmation')

  // Cannot dispatch before owner confirms
  const prematureRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    { params: { id: orderId }, mobile: supplierPhone, body: { orderStatus: 'Dispatched' } },
    prematureRes
  )
  assert.equal(prematureRes.code, 409)

  // Another owner is blocked
  const forbiddenRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    { params: { id: orderId }, mobile: otherSupplierPhone, body: { orderStatus: 'Confirmed' } },
    forbiddenRes
  )
  assert.equal(forbiddenRes.code, 403)

  // Invalid target status is rejected
  const badRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    { params: { id: orderId }, mobile: supplierPhone, body: { orderStatus: 'Paid' } },
    badRes
  )
  assert.equal(badRes.code, 400)

  // Owner confirms the order
  const confirmRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    { params: { id: orderId }, mobile: supplierPhone, body: { orderStatus: 'Confirmed' } },
    confirmRes
  )
  assert.equal(confirmRes.code, 200)
  assert.equal(order.orderStatus, 'Confirmed')

  // Supplier dispatches material
  const dispatchRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    {
      params: { id: orderId },
      mobile: supplierPhone,
      body: {
        orderStatus: 'Dispatched',
        assignedVehicle: 'UP32 TM 4455',
        driverDetails: 'Ramesh',
      },
    },
    dispatchRes
  )
  assert.equal(dispatchRes.code, 200)
  assert.equal(order.orderStatus, 'Dispatched')
  assert.equal(order.transportStatus, 'In Transit')
  assert.equal(order.assignedVehicle, 'UP32 TM 4455')
  assert.equal(reqStatus, 'Dispatched')
  assert.equal(dispatchRes.data.data.order.customerPhone, 'Contact via Admin')

  // Supplier marks Delivered after task completion
  const deliverRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    { params: { id: orderId }, mobile: supplierPhone, body: { orderStatus: 'Delivered' } },
    deliverRes
  )
  assert.equal(deliverRes.code, 200)
  assert.equal(order.orderStatus, 'Delivered')
  assert.equal(order.transportStatus, 'Delivered')
  assert.equal(reqStatus, 'Delivered')

  // Cannot mutate after Delivered
  const lockedRes = makeRes()
  await supplierUpdateMaterialOrderStatus(
    { params: { id: orderId }, mobile: supplierPhone, body: { orderStatus: 'Dispatched' } },
    lockedRes
  )
  assert.equal(lockedRes.code, 409)
})
