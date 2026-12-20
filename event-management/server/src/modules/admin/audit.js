const { AsyncLocalStorage } = require('async_hooks')
const { AuditLog } = require('./model')
const { emitAdminDashboardUpdate } = require('../../shared/realtime/socket')

const auditRequestStore = new AsyncLocalStorage()

function auditContextMiddleware(req, res, next) {
  const forwarded = req.headers['x-forwarded-for']
  const rawIp =
    typeof forwarded === 'string' && forwarded.trim()
      ? forwarded.split(',')[0].trim()
      : req.ip || req.socket?.remoteAddress || ''
  const context = {
    ipAddress: String(rawIp).replace(/^::ffff:/, '').slice(0, 64),
    userAgent: String(req.get('user-agent') || '').slice(0, 240),
  }
  return auditRequestStore.run(context, () => next())
}

async function recordAuditLog({
  actor = null,
  action,
  targetType,
  targetId = '',
  details = {},
  ipAddress,
  userAgent,
}) {
  try {
    const reqCtx = auditRequestStore.getStore() || {}
    await AuditLog.create({
      actor: actor?._id || null,
      actorRole: actor?.role || 'system',
      action,
      targetType,
      targetId: targetId ? String(targetId) : '',
      ipAddress: ipAddress !== undefined ? String(ipAddress) : reqCtx.ipAddress || '',
      userAgent: userAgent !== undefined ? String(userAgent) : reqCtx.userAgent || '',
      details,
    })
    emitAdminDashboardUpdate()
  } catch (err) {
    console.error('Audit log write failed:', err.message)
  }
}

module.exports = { recordAuditLog, auditContextMiddleware }
