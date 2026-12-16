import express from 'express'
import cors from 'cors'
import path from 'path'
import zlib from 'node:zlib'
import routes from './routes/index.js'
import { notFoundHandler, errorHandler } from './middlewares/errorMiddleware.js'

const app = express()

// Lightweight built-in gzip compression for API JSON payloads >= 1KB
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '')
  if (!accept.includes('gzip')) return next()
  const origJson = res.json.bind(res)
  res.json = (body) => {
    try {
      const payload = JSON.stringify(body)
      if (!payload || payload.length < 1024 || res.headersSent) {
        return origJson(body)
      }
      zlib.gzip(payload, (err, compressed) => {
        if (err || res.headersSent) return origJson(body)
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Content-Encoding', 'gzip')
        res.setHeader('Vary', 'Accept-Encoding')
        return res.status(res.statusCode || 200).send(compressed)
      })
      return res
    } catch {
      return origJson(body)
    }
  }
  next()
})

// Global Middlewares
const allowedOrigins = [
  'https://machinary-frontend-ten.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:5000',
]

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, Postman) or matched/any origin
      if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
        callback(null, true)
      } else {
        callback(null, true) // Still allow other origins for Flutter Web & development
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
  })
)
app.options('*', cors())
app.use(express.json({ limit: '25mb' }))
app.use(express.urlencoded({ extended: true, limit: '25mb' }))

// Serve static uploads (Dynamic local disk storage, NOT Cloudinary)
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')))

// Root Route
app.get('/', (req, res) => {
  res.json({
    name: 'Machine Wallah Backend API',
    version: '1.0.0',
    status: 'online',
    docs: '/api/v1/health',
  })
})

// Mount API v1 Routes
app.use('/api/v1', routes)

// Error Handling Middlewares
app.use(notFoundHandler)
app.use(errorHandler)

export default app
