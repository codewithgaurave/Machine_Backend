import jwt from 'jsonwebtoken'
import { errorResponse } from '../utils/apiResponse.js'

export const mobile = value => String(value ?? '').replace(/[\s()-]/g, '').replace(/^\+?91(?=\d{10}$)/, '')
export const isOwnListing = (req, listing) => Boolean(req.mobile &&
  [listing.ownerPhone, listing.contactPhone].some(phone => mobile(phone) === req.mobile))

const authorize = scope => (req, res, next) => {
  let user
  try {
    user = jwt.verify(req.get('authorization')?.replace(/^Bearer /i, ''), process.env.JWT_SECRET)
  } catch {
    return errorResponse(res, 'Your session has expired. Please log in again.', 401)
  }
  const admin = ['Super Admin','Admin','Moderator'].includes(user.role) && user.id
  const app = user.verifiedMobile === true && /^\d{10}$/.test(mobile(user.phone))
  if (!(admin && ['admin','either'].includes(scope)) &&
      !(app && (['app','either'].includes(scope) || (scope === 'owner' && user.role === 'Owner')))) {
    return errorResponse(res, 'You do not have permission to access this information.', 403)
  }
  req.user = user
  if (app) {
    req.mobile = mobile(user.phone)
    req.user.phone = req.mobile
    req.body ??= {}
    const query = { ...req.query, phone: req.mobile, ownerPhone: req.mobile, sellerPhone: req.mobile }
    Object.defineProperty(req, 'query', {value:query, configurable:true})
    for (const field of ['phone','customerPhone','ownerPhone','supplierPhone','userPhone']) {
      if (field in req.body) req.body[field] = req.mobile
    }
  }
  return next()
}
export const protect = authorize('admin')
export const appOnly = authorize('app')
export const ownerOnly = authorize('owner')
export const signedIn = authorize('either')

export const publicListing = (req,res,next) => {
  if (req.get('authorization')) return signedIn(req,res,next)
  next()
}
