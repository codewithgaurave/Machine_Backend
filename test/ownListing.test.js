import jwt from 'jsonwebtoken'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Listing } from '../src/models/Listing.js'
import { Category } from '../src/models/Category.js'
import { TransportLoad } from '../src/models/TransportLoad.js'
import { TransportVehicleAvailability } from '../src/models/TransportVehicleAvailability.js'
import { TransportQuotation } from '../src/models/TransportQuotation.js'
import { MaterialSupplierListing } from '../src/models/MaterialSupplierListing.js'
import { MaterialRequirement } from '../src/models/MaterialRequirement.js'
import { MaterialQuotation } from '../src/models/MaterialQuotation.js'
import { getListings } from '../src/controllers/listingController.js'
import { createEnquiry } from '../src/controllers/enquiryController.js'
import { confirmTransportBooking, sendTransportQuotation, getAvailableVehicles } from '../src/controllers/transportController.js'
import { confirmMaterialOrder, sendMaterialQuotation, browseMaterialSuppliers } from '../src/controllers/materialController.js'
import { isOwnListing, mobile, publicListing } from '../src/middlewares/authMiddleware.js'

const ownerPhone = '+91 (91234) 567-89'
const number = '9123456789'
const id = '123456789012345678901234'
const req = {mobile:number,query:{},user:{role:'Customer'}}
const res = {status(code){this.code=code;return this},json(value){return value}}
const rows = [{ownerPhone},{ownerPhone:'9000000000'}]
function stubRows(t,model) {
  t.mock.method(model,'find',()=>({sort(){return this},skip(){return this},limit(){return this},lean:async()=>rows}))
}

test('ownership matches the entire normalized number independent of role',()=>{
  assert.equal(mobile(ownerPhone),number)
  assert.equal(mobile(number),number)
  assert.equal(isOwnListing(req,rows[0]),true)
  assert.equal(isOwnListing(req,rows[1]),false)
  assert.equal(isOwnListing({},{}),false)
})

test('catalogs label only the current account before masking the phone', async t=>{
  for(const model of [Listing,TransportVehicleAvailability,MaterialSupplierListing]) stubRows(t,model)
  t.mock.method(Category,'distinct',async()=>['Example'])
  t.mock.method(Listing,'countDocuments',async()=>2)
  for(const [controller,key] of [[getListings,'listings'],[getAvailableVehicles,'vehicles'],[browseMaterialSuppliers,'materials']]){
    const response=await controller(req,res)
    assert.equal(res.code,200,response.message)
    const items=response.data[key]
    assert.equal(items.length,key==='listings'?2:4)
    items.forEach((item,i)=>{
      assert.equal(item.isOwnListing,i%2===0)
      assert.notEqual(item.ownerPhone,ownerPhone)
    })
  }
})

for(const [type,enquiryType] of [['Rent','Rent'],['Sale','Buy']]){
  test(enquiryType+' checks the stored owner despite different submitted numbers',async t=>{
    t.mock.method(Listing,'findById',()=>({lean:async()=>({type,status:'Active',approvalStatus:'Approved',ownerPhone})}))
    const body={listingId:id,machine:'Example',phone:'9000000000',sellerPhone:'9000000000',name:'Test',enquiryType}
    await createEnquiry({...req,body},res)
    assert.equal(res.code,403)
    await createEnquiry({...req,body:{...body,listingId:''}},res)
    assert.equal(res.code,400)
  })
}

test('self quotes and orders are blocked for both supply services',async t=>{
  for(const model of [TransportLoad,MaterialRequirement])t.mock.method(model,'findById',async()=>({_id:id,customerPhone:ownerPhone,status:'Open'}))
  for(const model of [TransportQuotation,MaterialQuotation])t.mock.method(model,'findById',async()=>({loadId:id,requirementId:id,ownerPhone,supplierPhone:ownerPhone,status:'Pending'}))
  const body={loadId:id,requirementId:id,quotationId:id,ownerPhone,supplierPhone:ownerPhone,quotedPrice:100,totalPrice:100}
  for(const action of [sendTransportQuotation,sendMaterialQuotation,confirmTransportBooking,confirmMaterialOrder]){
    const result=await action({...req,body},res)
    assert.equal(res.code,403,result.message)
    assert.match(result.message,/own/)
  }
})

test('switching roles preserves verified ownership even with a different body phone', () => {
  const previous = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'local-unit-test-only'
  try {
    for (const role of ['Customer', 'Owner']) {
      const token = jwt.sign({role, verifiedMobile:true, phone:ownerPhone}, process.env.JWT_SECRET)
      const request = {get:()=> 'Bearer '+token, body:{phone:'9000000000'},query:{}}
      let passed = false
      publicListing(request,res,()=>{passed=true})
      assert.equal(passed,true)
      assert.equal(request.body.phone,number)
      assert.equal(isOwnListing(request,rows[0]),true)
      assert.equal(isOwnListing(request,rows[1]),false)
    }
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previous
  }
})
