if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config()
}
const express = require('express')
const mongoose = require('mongoose')
const cors = require('cors')
const helmet = require('helmet')
const path = require('path')

// Register all models
require('./modules/users/model')
require('./modules/auth/model')
require('./modules/events/model')
require('./modules/bookings/model')
require('./modules/payments/model')
require('./modules/tickets/model')
require('./modules/notifications/model')
require('./modules/admin/model')

const { getJwtSecret } = require('./shared/config/env')
const { parseCookies } = require('./shared/middleware/auth')
const {
  authLimit,
  buildCorsOptions,
  clientErrorLimit,
  globalApiLimit,
  sanitizeInput,
} = require('./shared/middleware/security')
const { errorHandler, notFoundHandler } = require('./shared/middleware/errorHandler')
const { getIo } = require('./shared/realtime/socket')
const { ok } = require('./shared/utils/http')
const { captureException, requestLogger } = require('./shared/utils/logger')
const { auditContextMiddleware } = require('./modules/admin/audit')

const authRoutes = require('./modules/auth/routes')
const userRoutes = require('./modules/users/routes')
const eventRoutes = require('./modules/events/routes')
const bookingRoutes = require('./modules/bookings/routes')
const paymentRoutes = require('./modules/payments/routes')
const ticketRoutes = require('./modules/tickets/routes')
const notificationRoutes = require('./modules/notifications/routes')
const adminRoutes = require('./modules/admin/routes')

// Validate production JWT secret eagerly at startup
getJwtSecret()

const app = express()
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1))
app.use(helmet())
app.use(cors(buildCorsOptions()))
app.use(parseCookies)
app.use(
  express.json({
    limit: '1mb',
    verify: (req, res, buffer) => {
      req.rawBody = Buffer.from(buffer)
    },
  }),
)
app.use(sanitizeInput)
app.use(auditContextMiddleware)
app.use(requestLogger)
app.use('/api', globalApiLimit)
app.use(
  '/api/media/videos',
  express.static(path.resolve(__dirname, '../uploads/videos'), {
    dotfiles: 'deny',
    fallthrough: false,
    index: false,
    maxAge: '1d',
    setHeaders(res) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    },
  }),
)

const escapeXml = (str) =>
  String(str ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch],
  )

app.get('/api/health', async (req, res) => {
  const connected = mongoose.connection.readyState === 1
  let latencyMs = null
  let pingOk = false
  if (connected && mongoose.connection.db) {
    const start = process.hrtime.bigint()
    try {
      await mongoose.connection.db.admin().ping()
      latencyMs = Math.round((Number(process.hrtime.bigint() - start) / 1e6) * 100) / 100
      pingOk = true
    } catch {
      pingOk = false
    }
  }
  const healthy = connected && pingOk
  const mem = process.memoryUsage()
  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      database: healthy ? 'connected' : 'disconnected',
      databaseLatencyMs: latencyMs,
      realtime: getIo() ? 'active' : 'idle',
      jobs: {
        holdSweep: 'active',
        reminderJob: 'active',
        emailQueue: 'active',
      },
    },
  })
})

async function serveSitemap(req, res) {
  const baseUrl = (process.env.CLIENT_URL || `${req.protocol}://${req.get('host')}`)
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '')

  const Event = mongoose.model('Event')
  const events = await Event.find({
    status: { $in: ['published', 'live'] },
    moderationStatus: { $ne: 'taken_down' },
    approvalStatus: { $nin: ['pending', 'rejected'] },
    startDate: { $gte: new Date() },
  })
    .select('publicId slug updatedAt')
    .sort({ startDate: 1 })
    .limit(500)
    .lean()

  const staticPaths = [
    '/',
    '/explore',
    '/about',
    '/contact',
    '/privacy',
    '/terms',
    '/refund-policy',
  ]
  const urls = [
    ...staticPaths.map((p) => ({
      loc: `${baseUrl}${p}`,
      lastmod: new Date().toISOString().slice(0, 10),
      priority: p === '/' ? '1.0' : '0.8',
    })),
    ...events.map((ev) => ({
      loc: `${baseUrl}/public/events/${encodeURIComponent(ev.publicId)}`,
      lastmod: new Date(ev.updatedAt || Date.now()).toISOString().slice(0, 10),
      priority: '0.9',
    })),
  ]

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(
      (u) =>
        `  <url><loc>${escapeXml(u.loc)}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`,
    )
    .join('\n')}\n</urlset>`

  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  return res.send(xml)
}

app.get('/sitemap.xml', serveSitemap)
app.get('/api/sitemap.xml', serveSitemap)

app.post('/api/client-errors', clientErrorLimit, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const message = typeof body.message === 'string' ? body.message.slice(0, 500) : 'Client runtime error'
  captureException(message,
    {
    source: 'client',
    path: typeof body.path === 'string' ? body.path.slice(0, 200) : '',
    componentStack: typeof body.componentStack === 'string' ? body.componentStack.slice(0, 500) : '',
    },
  )
  return ok(res, { recorded: true }, 202)
})

app.use('/api/auth', authLimit, authRoutes, userRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api', adminRoutes)
app.use('/api', paymentRoutes)
app.use('/api', bookingRoutes)
app.use('/api', eventRoutes)
app.use('/api', ticketRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

module.exports = app
