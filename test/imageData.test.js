import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import jwt from 'jsonwebtoken'
import upload from '../src/routes/uploadRoutes.js'
import {imageData,mapImages} from '../src/middlewares/imageData.js'
import {mkdir,writeFile,unlink,rmdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'

const encoded='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const picture='data:image/png;base64,'+encoded
test('uploads and subsequent GETs preserve exact bytes and MIME type',async t=>{
 process.env.JWT_SECRET='unit-test-only'
 const token=jwt.sign({phone:'9000000001',verifiedMobile:true,role:'Customer'},process.env.JWT_SECRET)
 let stored
 const app=express().use(express.json()).use(imageData).use('/upload',upload)
 app.post('/listing',(req,res)=>{stored=req.body;res.json({success:true})})
 app.get('/listing',(req,res)=>res.json(stored))
 const server=app.listen(0,'127.0.0.1')
 await new Promise(resolve=>server.once('listening',resolve))
 t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port
 for(const field of ['file','image']){
   const form=new FormData()
   form.append(field,new Blob([Buffer.from(encoded,'base64')],{type:'image/png'}),'example.png')
   const response=await fetch(base+'/upload/machines',{method:'POST',headers:{Authorization:'Bearer '+token},body:form})
   assert.equal(response.status,200)
   assert.equal((await response.json()).data.url,picture)
 }
 const body={images:[picture],image:picture,avatarImg:picture,avatar:picture,photoUrl:picture,imageUrl:picture}
 const post=data=>fetch(base+'/listing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 assert.equal((await post(body)).status,200)
 assert.deepEqual(await (await fetch(base+'/listing')).json(),body)
 for(const image of ['blob:local','/storage/phone/picture.png','data:image/png;base64,broken','file:///tmp/image.jpg']){
   assert.equal((await post({images:[image]})).status,400)
 }
})
test('old uploaded pictures are returned as Base64 and normalized when re-saved',async t=>{
 const folder='uploads/'+randomUUID()
 const file=folder+'/sample.png'
 await mkdir(folder,{recursive:true})
 await writeFile(file,Buffer.from(encoded,'base64'))
 t.after(async()=>{await unlink(file);await rmdir(folder)})
 const doc={image:'/'+file,images:[file],text:'/'+file}
 for(const writing of [false,true]){
   const result=await mapImages(doc,writing)
   assert.equal(result.image,picture)
   assert.equal(result.images[0],picture)
   assert.equal(result.text,doc.text)
 }
})
