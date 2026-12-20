const { ok, fail, asyncRoute } = require('../../shared/utils/http')
const {
  issueCsrfCookie,
  rotateRefreshSession,
  revokeRefreshCookie,
  verifyCsrf,
} = require('../../shared/middleware/auth')
const { safeUserDto } = require('../users/service')
const service = require('./service')

const csrf = (req, res) => {
  const csrfToken = issueCsrfCookie(res)
  return ok(res, { csrfToken })
}

const register = asyncRoute(async (req, res) => {
  const result = await service.registerUser(res, req.body)
  return ok(res, result.data, 201, result.message ? { message: result.message } : {})
})

const verifyEmail = asyncRoute(async (req, res) => {
  const data = await service.verifyEmailCode(req.body)
  return ok(res, data, 200, { message: 'Email verified successfully.' })
})

const resendVerification = asyncRoute(async (req, res) => {
  const data = await service.resendVerificationCode(req.body.email)
  return ok(res, data, 200, {
    message: 'If this account requires verification, a new code has been sent.',
  })
})

const loginOtpRequest = asyncRoute(async (req, res) => {
  const result = await service.requestLoginOtp(req.body)
  return ok(res, result.data, 200, { message: result.message })
})

const loginOtpVerify = asyncRoute(async (req, res) => {
  const data = await service.verifyLoginOtp(res, req.body)
  return ok(res, data)
})

const login = asyncRoute(async (req, res) => {
  const data = await service.loginWithPassword(res, req.body)
  return ok(res, data)
})

const refresh = asyncRoute(async (req, res) => {
  const rotated = await rotateRefreshSession(req, res)
  if (rotated.error) return fail(res, rotated.error, rotated.status)
  return ok(res, {
    user: safeUserDto(rotated.user, true),
    token: rotated.token,
  })
})

const logout = asyncRoute(async (req, res) => {
  if (!req.user && req.cookies?.tickety_refresh) {
    return verifyCsrf(req, res, async () => {
      await revokeRefreshCookie(req, res)
      return ok(res, { loggedOut: true })
    })
  }
  await revokeRefreshCookie(req, res)
  return ok(res, { loggedOut: true })
})

const forgotPassword = asyncRoute(async (req, res) => {
  const data = await service.requestPasswordReset(req.body.email)
  return ok(res, data, 200, {
    message: 'If this email is registered, password reset instructions will be sent.',
  })
})

const resetPassword = asyncRoute(async (req, res) => {
  const data = await service.resetUserPassword(req.body)
  return ok(res, data, 200, {
    message: 'Password updated. You can sign in with your new password.',
  })
})

const changePassword = asyncRoute(async (req, res) => {
  const data = await service.changeUserPassword(res, req.user, req.body)
  return ok(res, data, 200, { message: 'Password updated successfully.' })
})

const logoutAll = asyncRoute(async (req, res) => {
  const data = await service.logoutEverywhere(res, req.user)
  return ok(res, data, 200, { message: 'Signed out from all active sessions.' })
})

module.exports = {
  csrf,
  register,
  verifyEmail,
  resendVerification,
  loginOtpRequest,
  loginOtpVerify,
  login,
  refresh,
  logout,
  logoutAll,
  forgotPassword,
  resetPassword,
  changePassword,
}
