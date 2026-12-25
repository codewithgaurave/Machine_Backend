import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import {appOnly,protect} from '../src/middlewares/authMiddleware.js'
import {MaterialRequirement} from '../src/models/MaterialRequirement.js'
import {TransportLoad} from '../src/models/TransportLoad.js'
import {MaterialBrand} from '../src/models/MaterialBrand.js'
import {sendMaterialQuotation,requestBrand,getMaterialCatalog,checkBrand,reviewBrand} from '../src/controllers/materialController.js'
import {sendTransportQuotation} from '../src/controllers/transportController.js'
import {sendCode,verifyCode} from '../src/middlewares/mobileOtp.js'
import mongoose from 'mongoose'
process.env.JWT_SECRET='local-test-secret'
process.env.NODE_ENV='test'
const phone='9000000001', other='9000000002'
function response(){return {status(code){this.code=code;return this},json(data){this.data=data}}}
const reqFor=user=>({get:()=>user?'Bearer '+jwt.sign(user,process.env.JWT_SECRET):undefined,query:{phone:other},body:{ownerPhone:other,supplierPhone:other}})
test('session controls phone for reads and writes in both roles',()=>{
  for(const role of ['Customer','Owner']){
    const req=reqFor({verifiedMobile:true,phone,role})
    let allowed=false
    appOnly(req,response(),()=>allowed=true)
    assert.ok(allowed)
    assert.equal(req.query.phone,phone)
    assert.equal(req.body.ownerPhone,phone)
    assert.equal(req.body.supplierPhone,phone)
    const res=response()
    protect(req,res,assert.fail)
    assert.equal(res.code,403)
  }
})
test('no anonymous or old unverified app sessions',()=>{
  for(const user of [null,{phone,role:'Owner'}]){
    const res=response()
    appOnly(reqFor(user),res,assert.fail)
    assert.ok([401,403].includes(res.code))
  }
})
test('expired or reused OTP cannot log in',async t=>{
  const model=mongoose.model('LoginCode')
  t.mock.method(model,'findOneAndDelete',async()=>null)
  t.mock.method(model,'updateOne',async()=>{})
  const res=response()
  await verifyCode({body:{phone,otp:'123456'}},res,assert.fail)
  assert.equal(res.code,400)
})
for(const [name,model,send,body] of [
 ['material',MaterialRequirement,sendMaterialQuotation,{requirementId:'1',supplierPhone:phone,totalPrice:90}],
 ['transport',TransportLoad,sendTransportQuotation,{loadId:'1',ownerPhone:phone,quotedPrice:90}]
]){
 test(name+' blocks own quotes including country prefix',async t=>{
   t.mock.method(model,'findById',async()=>({customerPhone:'+91 '+phone,status:'Open'}))
   const res=response()
   await send({mobile:phone,body},res)
   assert.equal(res.code,403)
 })
 test(name+' rejects negative quotes',async t=>{
   t.mock.method(model,'findById',async()=>({customerPhone:other,status:'Open'}))
   const res=response()
   await send({mobile:phone,body:{...body,totalPrice:-10,quotedPrice:-10}},res)
   assert.equal(res.code,400)
 })
}
test('pending RMC brands remain private until approved',async t=>{
  let doc
  t.mock.method(MaterialBrand,'create',async fields=>doc={...fields,status:'Pending'})
  const category={name:'RMC Concrete',_id:'b'.repeat(24)}
  const query=rows=>({sort(){return this},select(){return this},lean:async()=>rows})
  t.mock.method(mongoose.model('Category'),'findOne',()=>query(category))
  t.mock.method(mongoose.model('Category'),'find',()=>query([category]))
  t.mock.method(MaterialBrand,'find',filter=>{
    const status=filter.status || filter.$and[0].$or[0].status
    return query(status===doc.status?[doc]:[])
  })
  t.mock.method(MaterialBrand,'exists',async()=>false)
  t.mock.method(MaterialBrand,'findOneAndUpdate',async (filter,data)=>Object.assign(doc,data))
  const res=response(), name='Example Concrete'
  await requestBrand({mobile:phone,body:{name}},res)
  assert.equal(res.code,201)
  await getMaterialCatalog({},res)
  assert.ok(!res.data.data.specs['RMC Concrete'].brands.includes(name))
  await checkBrand({body:{materialCategory:'RMC Concrete',brand:name}},res,assert.fail)
  assert.equal(res.code,400)
  await reviewBrand({body:{status:'Approved'},params:{id:'a'.repeat(24)},user:{id:'admin'}},res)
  await getMaterialCatalog({},res)
  assert.ok(res.data.data.specs['RMC Concrete'].brands.includes(name))
})

test('missing SMS gateway prevents login when REQUIRE_SMS_OTP is true',async t=>{
  const url=process.env.SMS_OTP_URL
  const strict=process.env.REQUIRE_SMS_OTP
  delete process.env.SMS_OTP_URL
  process.env.REQUIRE_SMS_OTP='true'
  t.after(()=>{
    if(url!==undefined) process.env.SMS_OTP_URL=url
    if(strict!==undefined) process.env.REQUIRE_SMS_OTP=strict
    else delete process.env.REQUIRE_SMS_OTP
  })
  const res=response()
  await sendCode({body:{phone}},res)
  assert.equal(res.code,503)
})

test('fixed OTP 123456 works when SMS gateway is not configured',async t=>{
  const url=process.env.SMS_OTP_URL
  const strict=process.env.REQUIRE_SMS_OTP
  delete process.env.SMS_OTP_URL
  delete process.env.REQUIRE_SMS_OTP
  t.after(()=>{
    if(url!==undefined) process.env.SMS_OTP_URL=url
    if(strict!==undefined) process.env.REQUIRE_SMS_OTP=strict
  })
  const codes=new Map()
  const model=mongoose.model('LoginCode')
  t.mock.method(model,'findOneAndUpdate',async (q,v)=>{codes.set(q._id,v.digest);return true})
  t.mock.method(model,'findOneAndDelete',async q=>codes.get(q._id)===q.digest && codes.delete(q._id))
  t.mock.method(model,'updateOne',async()=>{})
  const sendRes=response()
  await sendCode({body:{phone}},sendRes)
  assert.equal(sendRes.code,200)
  assert.equal(sendRes.data.success,true)
  const wrongRes=response()
  await verifyCode({body:{phone,otp:'000000'}},wrongRes,assert.fail)
  assert.equal(wrongRes.code,400)
  let verified=false
  await verifyCode({body:{phone,otp:'123456'}},response(),()=>{verified=true})
  assert.equal(verified,true)
})

test('API login and cross-account isolation with two simulated customers',async t=>{
  const {default:express}=await import('express')
  const {default:routes}=await import('../src/routes/index.js')
  const {Customer}=await import('../src/models/Customer.js')
  const server=express().use(express.json()).use('/api/v1',routes).listen(0,'127.0.0.1')
  await new Promise(resolve=>server.once('listening',resolve))
  t.after(()=>server.close())
  const codes=new Map()
  const model=mongoose.model('LoginCode')
  t.mock.method(model,'findOneAndUpdate',async (q,v)=>codes.set(q._id,v.digest))
  t.mock.method(model,'findOneAndDelete',async q=>codes.get(q._id)===q.digest && codes.delete(q._id))
  const gateway='https://sms.invalid/send'
  const previous=process.env
  process.env={...previous,SMS_OTP_URL:gateway,SMS_OTP_TOKEN:'mock'}
  t.after(()=>{process.env=previous})
  const originalFetch=globalThis.fetch
  let sms
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url!==gateway) return originalFetch(url,options)
    sms=JSON.parse(options.body)
    return {ok:true}
  })
  const api=(path,token,body)=>fetch('http://127.0.0.1:'+server.address().port+'/api/v1/'+path,{
    method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined
  })
  const profile='customers/profile?phone='
  assert.equal((await api(profile+phone)).status,401)
  t.mock.method(Customer,'findOne',async query=>({phone:query.$or[0].phone}))
  for(const current of [phone,other]){
    sms=null
    const sent=await api('auth/owner/send-otp',null,{phone:current})
    assert.equal(sent.status,200)
    assert.equal((await sent.json()).success,true)
    assert.equal(sms.phone,'+91'+current)
    const response=await api('auth/owner/verify-otp',null,{customer:true,phone:current,otp:sms.otp})
    assert.equal(response.status,200)
    const {data:{token}}=await response.json()
    const user=await (await api(profile+(current===phone?other:phone),token)).json()
    assert.equal(user.data.phone,current)
    assert.equal((await api('material/admin/overview',token)).status,403)
    assert.equal((await api('users',token)).status,403)
  }
})

test('counts only include active approved listings in the correct category type',async t=>{
 const {Category}=await import('../src/models/Category.js')
 const {Listing}=await import('../src/models/Listing.js')
 const {getCategories}=await import('../src/controllers/categoryController.js')
 const docs=['rent','sell'].map(categoryType=>({name:'Crane',categoryType}))
 const chain={sort(){return this},skip(){return this},limit(){return this},lean:async()=>docs}
 t.mock.method(Category,'find',()=>chain)
 t.mock.method(Category,'countDocuments',async()=>2)
 t.mock.method(Listing,'countDocuments',async query=>{
   assert.equal(query.approvalStatus,'Approved')
   assert.equal(query.status,'Active')
   return query.type==='Sale'?3:0
 })
 const res=response()
 await getCategories({query:{}},res)
 assert.equal(res.code,200)
 assert.deepEqual(res.data.data.categories.map(cat=>cat.machinesCount),[0,3])
})

test('private alerts for another phone never belong in the notification query',async t=>{
 const {Notification}=await import('../src/models/Notification.js')
 const {getNotifications}=await import('../src/controllers/notificationController.js')
 const {Owner}=await import('../src/models/Owner.js')
 const {Customer}=await import('../src/models/Customer.js')
 t.mock.method(Owner,'exists',async()=>null)
 t.mock.method(Customer,'exists',async()=>true)
 let criteria
 t.mock.method(Notification,'find',query=>{
   criteria=query
   return {select(){return this},sort(){return this},skip(){return this},limit:async()=>[]}
 })
 t.mock.method(Notification,'countDocuments',async()=>0)
 const res=response()
 await getNotifications({query:{audience:'Admins',status:'Scheduled'},mobile:phone,user:{role:'Customer'}},res)
 assert.equal(res.code,200)
 assert.equal(criteria.status,'Delivered')
 assert.deepEqual(criteria.$and[0].$or,[{recipientPhones:phone,targetAudience:'Customers'},{broadcast:true,targetAudience:{$in:['All Users','Customers']}}])
})

test('admin quotation updates reject invalid totals before database writes',async()=>{
 const {adminUpdateQuotation}=await import('../src/controllers/transportController.js')
 const {adminUpdateMaterialQuotation}=await import('../src/controllers/materialController.js')
 for (const update of [adminUpdateQuotation,adminUpdateMaterialQuotation]){
   for(const amount of [0,-1,'not a price']){
     const res=response()
     await update({params:{id:'fake'},body:{quotedPrice:amount,totalPrice:amount}},res)
     assert.equal(res.code,400)
   }
 }
})

test('pending sync isolates the active role and excludes read and announced items',async t=>{
 const {Owner}=await import('../src/models/Owner.js')
 const {Customer}=await import('../src/models/Customer.js')
 const {Notification}=await import('../src/models/Notification.js')
 const {updateInbox}=await import('../src/controllers/notificationController.js')
 for(const model of [Owner,Customer]) t.mock.method(model,'exists',async q=>q.phone===phone)
 let criteria,change
 t.mock.method(Notification,'updateMany',async(q,update)=>{
   criteria=q
   change=update
   return {modifiedCount:2,matchedCount:2}
 })
 const res=response()
 const req={mobile:phone,user:{role:'Owner'},body:{action:'sync',phone:other}}
 await updateInbox(req,res)
 assert.equal(res.data.data.count,2)
 assert.deepEqual(criteria.$and[0].$or,[{recipientPhones:phone,targetAudience:'Owners'},{broadcast:true,targetAudience:{$in:['All Users','Owners']}}])
 assert.deepEqual(criteria.readBy,{$ne:phone})
 assert.deepEqual(criteria.announcedTo,{$ne:phone})
 assert.deepEqual(change,{$addToSet:{announcedTo:phone}})
 req.body.role='customer'
 await updateInbox(req,res)
 assert.equal(criteria.$and[0].$or[0].targetAudience,'Customers')
 req.user.role='Customer'
 req.body.role='owner'
 await updateInbox(req,res)
 assert.equal(criteria.$and[0].$or[0].targetAudience,'Customers')
 req.body.action='readAll'
 await updateInbox(req,res)
 assert.deepEqual(change,{$addToSet:{readBy:phone}})
 assert.equal(criteria.status,'Delivered')
})

test('matchedOnly isolates open transport loads and material requirements per owner',async t=>{
 const {Listing}=await import('../src/models/Listing.js')
 const {TransportVehicleAvailability}=await import('../src/models/TransportVehicleAvailability.js')
 const {TransportQuotation}=await import('../src/models/TransportQuotation.js')
 const {MaterialSupplierListing}=await import('../src/models/MaterialSupplierListing.js')
 const {MaterialQuotation}=await import('../src/models/MaterialQuotation.js')
 const {getOpenLoadsForOwner}=await import('../src/controllers/transportController.js')
 const {findCustomerRequirementsForSupplier}=await import('../src/controllers/materialController.js')

 const chain=rows=>({sort(){return this},select(){return this},lean:async()=>rows})
 t.mock.method(TransportLoad,'find',()=>chain([
   {_id:'1',customerPhone:other,vehicleType:'Low Bed Trailer',pickupLocation:'Lucknow, UP',dropLocation:'Kanpur, UP'},
   {_id:'2',customerPhone:other,vehicleType:'Hyva / Dumper',pickupLocation:'Jaipur, RJ',dropLocation:'Ajmer, RJ'},
 ]))
 t.mock.method(TransportVehicleAvailability,'find',()=>chain([]))
 t.mock.method(TransportQuotation,'find',()=>chain([]))
 t.mock.method(Listing,'find',filter=>{
   if(filter.type==='Transport') return chain([{category:'Low Bed Trailer',location:{city:'Lucknow'},specifications:{vehicleType:'Low Bed Trailer'}}])
   if(filter.type==='MaterialSupply') return chain([{category:'Cement',location:{city:'Lucknow'},specifications:{materialCategory:'Cement'}}])
   return chain([])
 })
 const tRes=response()
 await getOpenLoadsForOwner({mobile:phone,query:{matchedOnly:'true'},user:{phone}},tRes)
 assert.equal(tRes.code,200)
 assert.deepEqual(tRes.data.data.loads.map(l=>l._id),['1'])

 t.mock.method(mongoose.model('Category'),'distinct',async()=>['Cement','Sand'])
 t.mock.method(MaterialRequirement,'find',()=>chain([
   {_id:'a',customerPhone:other,materialCategory:'Cement',deliveryLocation:'Lucknow, UP',city:'Lucknow'},
   {_id:'b',customerPhone:other,materialCategory:'Sand',deliveryLocation:'Patna, BR',city:'Patna'},
 ]))
 t.mock.method(MaterialSupplierListing,'find',()=>chain([]))
 t.mock.method(MaterialQuotation,'find',()=>chain([]))
 const mRes=response()
 await findCustomerRequirementsForSupplier({mobile:phone,query:{matchedOnly:'true'},user:{phone}},mRes)
 assert.equal(mRes.code,200)
 assert.deepEqual(mRes.data.data.requirements.map(r=>r._id),['a'])
})
