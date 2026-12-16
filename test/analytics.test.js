import test from 'node:test'
import assert from 'node:assert/strict'
import {chartPeriods,getGrowthCharts} from '../src/controllers/analyticsController.js'
import {Customer} from '../src/models/Customer.js'
import {Owner} from '../src/models/Owner.js'
import {Listing} from '../src/models/Listing.js'
import {MaterialOrder} from '../src/models/MaterialOrder.js'
import {TransportBooking} from '../src/models/TransportBooking.js'

test('calendar ranges start at midnight in India',()=>{
 const now=new Date('2026-12-15T11:00:00Z')
 for(const [range,start] of [['Last 7 Days','2026-12-09'],['Last 30 Days','2026-11-16'],['This Quarter','2026-10-01'],['This Year','2026-01-01']]){
   const {labels,boundaries}=chartPeriods(range,now)
   assert.equal(+boundaries[0],Date.parse(start+'T00:00:00+05:30'))
   assert.equal(+boundaries.at(-1),+now+1)
   assert.equal(labels.length+1,boundaries.length)
 }
})
for(const empty of [true,false]){
 test(empty?'empty collections give zero values':'payments and signups only populate their own interval',async t=>{
   for(const [model,row] of [[Customer,{count:3,active:2}],[Owner,{count:1,active:1}],[Listing,{total:2,buy:1,rent:1}],[MaterialOrder,{amount:1250}],[TransportBooking,{amount:990}]]){
     t.mock.method(model,'aggregate',async ([match,bucket])=>{
       if(row.amount){
         assert.deepEqual(match.$match.paidAmount,{$gt:0})
         assert.deepEqual(match.$match[model===TransportBooking?'bookingStatus':'orderStatus'],{$ne:'Cancelled'})
         assert.equal(bucket.$bucket.output.amount.$sum,'$paidAmount')
       }
       return empty?[]:[{_id:bucket.$bucket.boundaries[2],...row}]
     })
   }
   let result
   await getGrowthCharts({query:{range:'Last 7 Days'}},{status(code){assert.equal(code,200);return this},json(body){result=body.data}})
   result.revenueOverview.forEach((item,i)=>{
     const populated=!empty && i===2
     assert.equal(item.material,populated?1250:0)
     assert.equal(item.transport,populated?990:0)
     assert.equal(result.usersGrowth[i].newUsers,populated?4:0)
     assert.equal(result.listingsGrowth[i].total,populated?2:0)
   })
 })
}
