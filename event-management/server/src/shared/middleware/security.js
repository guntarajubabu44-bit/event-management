const fs = require('fs')
const os = require('os')
const path = require('path')
const { randomUUID } = require('crypto')
const rateLimit = require('express-rate-limit')
const multer = require('multer')

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime'])

function buildCorsOptions() {
  const configured = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return {
    origin(origin, callback) {
      if (!origin) return callback(null, true)
      if (configured.includes(origin)) return callback(null, true)
      if (
        process.env.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
      ) {
        return callback(null, true)
      }
      const err = new Error('Not allowed by CORS')
      err.status = 403
      return callback(err)
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  }
}

function sanitizeValue(value) {
  if (typeof value === 'string') return value.replace(/\0/g, '')
  if (Array.isArray(value)) return value.map(sanitizeValue)
  if (value && typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    const clean = {}
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) continue
      clean[key] = sanitizeValue(val)
    }
    return clean
  }
  return value
}

function sanitizeInput(req, res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeValue(req.body)
  }
  if (req.params && typeof req.params === 'object') {
    for (const [key, val] of Object.entries(req.params)) {
      if (typeof val === 'string') req.params[key] = val.replace(/\0/g, '')
    }
  }
  next()
}

const uploadTempDir = path.join(os.tmpdir(), 'tickety-uploads')
fs.mkdirSync(uploadTempDir, { recursive: true })

const diskStorage = multer.diskStorage({
  destination: (req, file, done) => done(null, uploadTempDir),
  filename: (req, file, done) => done(null, `${Date.now()}-${randomUUID()}`),
})

const imageUpload = multer({
  storage: diskStorage,
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, done) =>
    ALLOWED_IMAGE_TYPES.has(file.mimetype)
      ? done(null, true)
      : done(new Error('Only JPG, PNG, WebP, and GIF image files are allowed.')),
})

const videoUpload = multer({
  storage: diskStorage,
  limits: { fileSize: 50 * 1024 * 1024, files: 3 },
  fileFilter: (req, file, done) =>
    ALLOWED_VIDEO_TYPES.has(file.mimetype)
      ? done(null, true)
      : done(new Error('Only MP4, WebM, and MOV video files are allowed.')),
})

async function hasValidMagicBytes(filePath, kind) {
  const handle = await fs.promises.open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(16)
    const { bytesRead } = await handle.read(buffer, 0, 16, 0)
    if (bytesRead < 4) return false

    if (kind === 'image') {
      const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
      const isPng =
        buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
      const isGif = buffer.subarray(0, 4).toString('ascii') === 'GIF8'
      const isWebp =
        bytesRead >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      return isJpeg || isPng || isGif || isWebp
    }

    if (kind === 'video') {
      const isMp4OrMov = bytesRead >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp'
      const isWebm =
        buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3
      return isMp4OrMov || isWebm
    }
    return false
  } finally {
    await handle.close()
  }
}

async function cleanupUploadedFiles(files = []) {
  await Promise.all(
    files.map((file) =>
      file?.path
        ? fs.promises.unlink(file.path).catch((error) => {
            if (error.code !== 'ENOENT') {
              console.error('Uploaded file cleanup failed:', error.message)
            }
          })
        : Promise.resolve(),
    ),
  )
}

function cleanupTempUploads(req, res, next) {
  res.once('finish', () => {
    cleanupUploadedFiles(req.file ? [req.file] : req.files || []).catch((err) =>
      console.error('Temporary upload cleanup failed:', err.message),
    )
  })
  next()
}

const createLimiter = (options) =>
  rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...options,
  })

module.exports = {
  buildCorsOptions,
  sanitizeInput,
  sanitizeValue,
  imageUpload,
  videoUpload,
  hasValidMagicBytes,
  cleanupUploadedFiles,
  cleanupTempUploads,
  globalApiLimit: createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    skip: (req) =>
      process.env.NODE_ENV === 'test' ||
      req.path === '/health' ||
      req.path === '/webhooks/razorpay',
  }),
  authLimit: createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    skip: () => process.env.NODE_ENV === 'test',
  }),
  publicBookingLimit: createLimiter({ windowMs: 60 * 60 * 1000, limit: 30 }),
  recoveryLimit: createLimiter({ windowMs: 60 * 60 * 1000, limit: 5 }),
  loginOtpRequestLimit: createLimiter({
    windowMs: 10 * 60 * 1000,
    limit: 10,
    skip: () => process.env.NODE_ENV !== 'production',
  }),
  loginOtpVerifyLimit: createLimiter({ windowMs: 15 * 60 * 1000, limit: 15 }),
  contactLimit: createLimiter({ windowMs: 60 * 60 * 1000, limit: 8 }),
  clientErrorLimit: createLimiter({ windowMs: 15 * 60 * 1000, limit: 20 }),
  cancelLimit: createLimiter({ windowMs: 15 * 60 * 1000, limit: 20 }),
  reviewLimit: createLimiter({ windowMs: 60 * 60 * 1000, limit: 15 }),
}
