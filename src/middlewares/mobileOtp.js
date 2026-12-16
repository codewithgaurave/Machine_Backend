import mongoose from 'mongoose'
import {randomInt,createHmac} from 'node:crypto'
import {mobile} from './authMiddleware.js'
import {errorResponse,successResponse} from '../utils/apiResponse.js'

const FIXED_TEST_OTP = '123456'

export function logOtpConfiguration() {
  const gateway = Boolean(process.env.SMS_OTP_URL?.startsWith('https://') && process.env.SMS_OTP_TOKEN)
  console.info('[otp] startup', {
    development: process.env.NODE_ENV === 'development',
    gatewayConfigured: gateway,
    fixedOtpFallback: !gateway && process.env.REQUIRE_SMS_OTP !== 'true',
    revision: process.env.RENDER_GIT_COMMIT?.slice(0, 8) || 'local',
  })
}
const Code = mongoose.model('LoginCode', new mongoose.Schema({
  _id:String, digest:String, attempts:Number, issued:Date,
  expires:{type:Date,expires:0}
}))
const hash = (phone,otp) => createHmac('sha256',process.env.JWT_SECRET).update(phone+'|'+otp).digest('hex')
export async function sendCode(req,res) {
  const phone = mobile(req.body.phone)
  if (!/^[6-9]\d{9}$/.test(phone)) return errorResponse(res,'Enter a valid 10-digit mobile number.',400)
  const {SMS_OTP_URL:url,SMS_OTP_TOKEN:token} = process.env
  const gateway = Boolean(url?.startsWith('https://') && token)
  if (!gateway && process.env.REQUIRE_SMS_OTP === 'true') {
    console.error('[otp] send: SMS configuration missing or invalid 503')
    return errorResponse(res,'SMS login is unavailable. Please contact support.',503)
  }
  const otp = gateway ? String(randomInt(100000,1000000)) : FIXED_TEST_OTP
  const digest = hash(phone,otp)
  const filter = gateway ? {_id:phone,issued:{$lt:new Date(Date.now()-60000)}} : {_id:phone}
  let stage = 'database'
  try {
    await Code.findOneAndUpdate(filter,
      {digest,attempts:0,issued:new Date(),expires:new Date(Date.now()+300000)},{upsert:true})
    if (gateway) {
      stage = 'SMS gateway'
      const response = await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({phone:'+91'+phone,otp})})
      if (!response.ok) {
        stage = 'SMS gateway HTTP ' + response.status
        throw Error()
      }
    } else {
      console.info('[otp] send: using fixed fallback OTP (SMS gateway not configured)')
    }
    return successResponse(res,'OTP sent successfully',{phone})
  } catch (err) {
    if (err.code === 11000) return errorResponse(res,'Please wait one minute before requesting another OTP.',429)
    console.error('[otp] send: failure at ' + stage + ' 503')
    await Code.deleteOne({_id:phone,digest}).catch(()=>{})
    return errorResponse(res,'Could not send OTP. Please try again.',503)
  }
}
export async function verifyCode(req,res,next) {
  const phone = mobile(req.body.phone)
  const otp = String(req.body.otp ?? '')
  const valid = /^[6-9]\d{9}$/.test(phone) && /^\d{6}$/.test(otp)
  const query = {_id:phone,expires:{$gt:new Date()},attempts:{$lt:5}}
  if (!valid || !await Code.findOneAndDelete({...query,digest:hash(phone,otp)})) {
    if(valid) await Code.updateOne(query,{$inc:{attempts:1}})
    return errorResponse(res,'Incorrect or expired OTP. Please request a new code if needed.',400)
  }
  req.body.phone = phone
  next()
}
