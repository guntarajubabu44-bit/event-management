const { createHash, randomBytes, randomUUID, timingSafeEqual } = require('crypto')
const jwt = require('jsonwebtoken')
const { RefreshToken } = require('../../modules/auth/model')
const { User } = require('../../modules/users/model')
const { ACCESS_TOKEN_TTL, REFRESH_TOKEN_DAYS, getJwtSecret } = require('../config/env')
const { emitAdminSecurityUpdate } = require('../realtime/socket')
const { fail } = require('../utils/http')

const REFRESH_COOKIE_NAME = 'tickety_refresh'
const CSRF_COOKIE_NAME = 'tickety_csrf'
const hashToken = (raw) => createHash('sha256').update(String(raw)).digest('hex')

function parseCookies(req, res, next) {
  const header = req.headers.cookie
  const cookies = {}
  if (header) {
    for (const part of header.split(';')) {
      const idx = part.indexOf('=')
      if (idx === -1) continue
      const key = part.slice(0, idx).trim()
      const val = part.slice(idx + 1).trim()
      if (!key) continue
      try {
        cookies[key] = decodeURIComponent(val)
      } catch {
        cookies[key] = val
      }
    }
  }
  req.cookies = cookies
  next()
}

function cookieSecurityOptions() {
  const isProd = process.env.NODE_ENV === 'production'
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax')
  return {
    secure: isProd || sameSite === 'none',
    sameSite,
  }
}

function issueCsrfCookie(res, maxAgeMs = REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000, persistent = true) {
  const csrfToken = randomBytes(24).toString('base64url')
  const { secure, sameSite } = cookieSecurityOptions()
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure,
    sameSite,
    path: '/',
    ...(persistent && maxAgeMs ? { maxAge: maxAgeMs } : {}),
  })
  return csrfToken
}

function clearSessionCookies(res) {
  const { secure, sameSite } = cookieSecurityOptions()
  res.clearCookie(REFRESH_COOKIE_NAME, { httpOnly: true, secure, sameSite, path: '/api/auth' })
  res.clearCookie(CSRF_COOKIE_NAME, { httpOnly: false, secure, sameSite, path: '/' })
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tv: user.tokenVersion || 0,
      type: 'access',
    },
    getJwtSecret(),
    { expiresIn: ACCESS_TOKEN_TTL },
  )
}

async function issueAuthSession(res, user, { rememberMe = false, familyId = null } = {}) {
  const accessToken = signAccessToken(user)
  const rawRefresh = randomBytes(48).toString('base64url')
  const tokenHash = hashToken(rawRefresh)
  const ttlMs =
    (rememberMe ? Math.max(REFRESH_TOKEN_DAYS, 30) : REFRESH_TOKEN_DAYS) * 24 * 60 * 60 * 1000
  const expiresAt = new Date(Date.now() + ttlMs)

  await RefreshToken.create({
    user: user._id,
    familyId: familyId || randomUUID(),
    tokenHash,
    expiresAt,
    rememberMe: Boolean(rememberMe),
  })

  const { secure, sameSite } = cookieSecurityOptions()
  res.cookie(REFRESH_COOKIE_NAME, rawRefresh, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/auth',
    ...(rememberMe ? { maxAge: ttlMs } : {}),
  })
  const csrfToken = issueCsrfCookie(res, ttlMs, Boolean(rememberMe))
  emitAdminSecurityUpdate({ type: 'session_created', userId: String(user._id) })

  return { token: accessToken, csrfToken, refreshTokenHash: tokenHash }
}

async function rotateRefreshSession(req, res) {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME]
  if (!rawRefresh) return { error: 'Refresh token missing.', status: 401 }

  const tokenHash = hashToken(rawRefresh)
  const claimed = await RefreshToken.findOneAndUpdate(
    {
      tokenHash,
      usedAt: null,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } },
    { new: false },
  )

  if (!claimed) {
    const existing = await RefreshToken.findOne({ tokenHash })
    if (existing) {
      await RefreshToken.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      )
    }
    clearSessionCookies(res)
    return { error: 'Refresh session is invalid or expired. Please sign in again.', status: 401 }
  }

  const user = await User.findById(claimed.user)
  if (!user || !user.isActive || user.status === 'suspended') {
    await RefreshToken.updateMany({ familyId: claimed.familyId }, { $set: { revokedAt: new Date() } })
    clearSessionCookies(res)
    return { error: 'Authentication required.', status: 401 }
  }
  if (user.role === 'organizer' && user.organizerStatus !== 'approved') {
    await RefreshToken.updateMany({ familyId: claimed.familyId }, { $set: { revokedAt: new Date() } })
    clearSessionCookies(res)
    return {
      error:
        user.organizerStatus === 'rejected'
          ? 'Your organizer application was not approved.'
          : 'Your organizer account is waiting for admin approval.',
      status: 403,
    }
  }

  const session = await issueAuthSession(res, user, {
    rememberMe: claimed.rememberMe,
    familyId: claimed.familyId,
  })
  await RefreshToken.updateOne(
    { _id: claimed._id },
    { $set: { replacedByHash: session.refreshTokenHash } },
  )
  return { user, ...session }
}

async function revokeRefreshCookie(req, res) {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME]
  if (rawRefresh) {
    const tokenHash = hashToken(rawRefresh)
    const doc = await RefreshToken.findOne({ tokenHash })
    if (doc) {
      await RefreshToken.updateMany(
        { familyId: doc.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      )
    }
  }
  clearSessionCookies(res)
  emitAdminSecurityUpdate({ type: 'session_revoked' })
}

function verifyCsrf(req, res, next) {
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME]
  const headerToken = req.headers['x-csrf-token']
  if (!cookieToken || typeof headerToken !== 'string' || !headerToken) {
    return fail(res, 'CSRF token missing or invalid.', 403)
  }
  const expected = Buffer.from(cookieToken)
  const supplied = Buffer.from(headerToken)
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return fail(res, 'CSRF token missing or invalid.', 403)
  }
  return next()
}

async function requireAuth(req, res, next) {
  try {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
    if (!token) return fail(res, 'Authentication required.', 401)
    const payload = jwt.verify(token, getJwtSecret())
    if (payload.type && payload.type !== 'access') {
      return fail(res, 'Invalid or expired token.', 401)
    }
    const user = await User.findById(payload.sub)
    if (!user || !user.isActive || user.status === 'suspended') {
      return fail(res, 'Authentication required.', 401)
    }

    if (payload.tv !== undefined) {
      if (payload.tv !== (user.tokenVersion || 0)) {
        return fail(res, 'Session has expired. Please sign in again.', 401)
      }
    } else if (
      user.passwordChangedAt &&
      payload.iat &&
      payload.iat * 1000 < user.passwordChangedAt.getTime()
    ) {
      return fail(res, 'Session has expired. Please sign in again.', 401)
    }

    if (user.role === 'organizer' && user.organizerStatus !== 'approved') {
      return fail(
        res,
        user.organizerStatus === 'rejected'
          ? 'Your organizer application was not approved.'
          : 'Your organizer account is waiting for admin approval.',
        403,
      )
    }
    req.user = user
    return next()
  } catch {
    return fail(res, 'Invalid or expired token.', 401)
  }
}

async function optionalAuth(req, res, next) {
  if (!req.headers.authorization) return next()
  return requireAuth(req, res, next)
}

const requireRole =
  (...roles) =>
  (req, res, next) =>
    req.user && roles.includes(req.user.role)
      ? next()
      : fail(res, 'You do not have permission to perform this action.', 403)

function requireOwnership({
  model,
  idParam = 'id',
  lookupField = '_id',
  ownerField = 'owner',
  select = null,
  attachAs = 'resource',
  notFoundMessage = 'Resource not found.',
}) {
  return async (req, res, next) => {
    try {
      const value = req.params[idParam]
      const filter = { [lookupField]: value }
      if (req.user.role !== 'admin') {
        const resolvedField = typeof ownerField === 'function' ? ownerField(req) : ownerField
        filter[resolvedField] = req.user._id
      }
      let query = model.findOne(filter)
      if (select) query = query.select(select)
      const doc = await query
      if (!doc) return fail(res, notFoundMessage, 404)
      req[attachAs] = doc
      return next()
    } catch (error) {
      return next(error)
    }
  }
}

const authenticate = requireAuth

module.exports = {
  REFRESH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  parseCookies,
  issueCsrfCookie,
  clearSessionCookies,
  signAccessToken,
  issueAuthSession,
  rotateRefreshSession,
  revokeRefreshCookie,
  verifyCsrf,
  authenticate,
  requireAuth,
  optionalAuth,
  requireRole,
  requireOwnership,
}
