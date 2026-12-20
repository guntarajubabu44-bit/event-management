const { randomUUID } = require('crypto')
const pino = require('pino')

const isTestEnv = () => process.env.NODE_ENV === 'test'

const REDACT_PATHS = [
  'password',
  'currentPassword',
  'newPassword',
  'token',
  'accessToken',
  'refreshToken',
  'bookingAccessToken',
  'otp',
  'secret',
  'jwtSecret',
  'razorpay_signature',
  'authorization',
  'cookie',
  'headers.authorization',
  'headers.cookie',
  'headers["x-csrf-token"]',
  'headers["x-razorpay-signature"]',
  '*.password',
  '*.token',
  '*.refreshToken',
  '*.bookingAccessToken',
  '*.secret',
  '*.otp',
  '*.JWT_SECRET',
  '*.MONGO_URI',
  '*.SMTP_PASSWORD',
  '*.RAZORPAY_KEY_SECRET',
  '*.RAZORPAY_WEBHOOK_SECRET',
  '*.CLOUDINARY_API_SECRET',
  '*.MSG91_AUTH_KEY',
]

const SENSITIVE_KEY_RE =
  /^(password|currentPassword|newPassword|token|accessToken|refreshToken|bookingAccessToken|secret|jwtSecret|otp|authorization|cookie|x-csrf-token|x-razorpay-signature|razorpay_signature|SMTP_PASSWORD|JWT_SECRET|MONGO_URI|RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|CLOUDINARY_API_SECRET|MSG91_AUTH_KEY)$/i

function sanitizeMeta(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((item) => sanitizeMeta(item, depth + 1))
  if (typeof value === 'object' && !(value instanceof Date)) {
    const clean = {}
    for (const [key, val] of Object.entries(value)) {
      clean[key] = SENSITIVE_KEY_RE.test(key) ? '[REDACTED]' : sanitizeMeta(val, depth + 1)
    }
    return clean
  }
  return value
}

function sanitizePath(rawUrl = '') {
  return String(rawUrl).replace(
    /([?&](?:token|accessToken|refreshToken|bookingAccessToken|otp|code|secret|password|key)=)([^&]+)/gi,
    '$1[REDACTED]',
  )
}

const logger = pino({
  level: isTestEnv() ? 'silent' : process.env.LOG_LEVEL || 'info',
  base: { service: 'tickety-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  formatters: {
    level: (label) => ({ level: label }),
  },
})

function writeLog(level, message, meta = {}) {
  if (isTestEnv() && level !== 'fatal') return
  const cleanMeta = sanitizeMeta(meta)
  if (level === 'fatal' && isTestEnv()) {
    console.error(
      JSON.stringify({
        level: 'fatal',
        timestamp: new Date().toISOString(),
        message,
        ...cleanMeta,
      }),
    )
    return
  }
  if (typeof logger[level] === 'function') {
    logger[level](cleanMeta, message)
  } else {
    logger.info(cleanMeta, message)
  }
}

async function captureException(error, context = {}) {
  const errObj = error instanceof Error ? error : new Error(String(error))
  const safeContext = sanitizeMeta(context)
  writeLog('error', errObj.message, {
    stack: process.env.NODE_ENV === 'production' ? undefined : errObj.stack,
    name: errObj.name,
    ...safeContext,
  })

  // Optional webhook/Sentry-compatible error forwarding when ERROR_WEBHOOK_URL is set
  const alertUrl = process.env.ERROR_WEBHOOK_URL
  if (alertUrl && !isTestEnv()) {
    try {
      await fetch(alertUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: 'tickety-api',
          timestamp: new Date().toISOString(),
          message: errObj.message,
          context: safeContext,
        }),
      })
    } catch {
      // Never cascade error reporting failures
    }
  }
}

function requestLogger(req, res, next) {
  const requestId = req.headers['x-request-id'] || randomUUID()
  req.requestId = requestId
  res.setHeader('X-Request-Id', requestId)

  const startedAt = process.hrtime.bigint()
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
    writeLog(res.statusCode >= 500 ? 'error' : 'info', 'http_request', {
      requestId,
      method: req.method,
      path: sanitizePath(req.originalUrl),
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      userId: req.user?._id ? String(req.user._id) : undefined,
    })
  })
  next()
}

module.exports = {
  logger,
  writeLog,
  captureException,
  requestLogger,
  sanitizeMeta,
  sanitizePath,
}
