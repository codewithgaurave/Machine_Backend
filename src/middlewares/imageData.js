import path from 'node:path'
import { readFile, realpath, stat } from 'node:fs/promises'

const imageKeys = new Set(['image','images','imageUrl','photoUrl','avatar','avatarImg','profilePic','thumbnail','logo','banner','coverImage'])
const types = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'}
const uploads = path.resolve(process.cwd(),'uploads')
const limit = 10 * 1024 * 1024

// Legacy files stay on disk. Only read image files directly beneath uploads.
async function fromDisk(value) {
  const ext = path.extname(value).toLowerCase()
  if (!Object.hasOwn(types,ext) || !/^\/?uploads\/[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(value)) return value
  try {
    const target = await realpath(path.resolve(process.cwd(),value.replace(/^\//,'')))
    if (!target.startsWith(uploads+path.sep) || (await stat(target)).size>limit) return value
    const bytes = await readFile(target)
    return 'data:'+types[ext]+';base64,'+bytes.toString('base64')
  } catch {
    return value
  }
}

export async function mapImages(data, writing=false) {
  const cache = new Map()
  async function visit(obj, isImage=false) {
    if (typeof obj==='string' && isImage && obj) {
      if (obj.startsWith('/uploads/') || obj.startsWith('uploads/')) {
        if (!cache.has(obj)) cache.set(obj,fromDisk(obj))
        return cache.get(obj)
      }
      if (writing && /^(?:file:|blob:|content:|[a-z]:[\\/]|\/(?:data|storage|private|tmp|var)\/)/i.test(obj))
        throw new Error('Please select the image again. Device paths cannot be saved.')
      if (writing && obj.startsWith('data:')) {
        const comma=obj.indexOf(',')
        if(comma<0 || !/^data:image\/[a-z0-9.+-]+;base64$/i.test(obj.slice(0,comma)))
          throw new Error('Please select a Base64 image.')
        const encoded=obj.slice(comma+1)
        if(!encoded || encoded.length>Math.ceil(limit/3)*4 || Buffer.from(encoded,'base64').toString('base64')!==encoded)
          throw new Error('Invalid image. Choose a valid image up to 10 MB.')
      }
      return obj
    }
    if (!obj || typeof obj!=='object') return obj
    if (Array.isArray(obj)) return Promise.all(obj.map(v=>visit(v,isImage)))
    if (obj.$__ && typeof obj.toJSON==='function') obj=obj.toJSON()
    if (Object.getPrototypeOf(obj)!==Object.prototype) return obj
    const result={...obj}
    await Promise.all(Object.keys(obj).map(async key=>{
      if(imageKeys.has(key) || (obj[key] && typeof obj[key]==='object')){
        result[key]=await visit(obj[key],imageKeys.has(key))
      }
    }))
    return result
  }
  return visit(data)
}

export async function imageData(req,res,next) {
  if (['POST','PATCH','PUT'].includes(req.method) && req.is('application/json')) {
    try { req.body=await mapImages(req.body,true) }
    catch(error){ return res.status(400).json({success:false,message:error.message}) }
  }
  if(req.method==='GET'){
    const send=res.json.bind(res)
    res.json=payload=>{
      if(res.statusCode>=400) return send(payload)
      mapImages(payload).then(send).catch(next)
      return res
    }
  }
  next()
}
