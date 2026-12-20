const express = require('express')
const { optionalAuth, requireAuth, verifyCsrf } = require('../../shared/middleware/auth')
const {
  loginOtpRequestLimit,
  loginOtpVerifyLimit,
  recoveryLimit,
} = require('../../shared/middleware/security')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const {
  registerRules,
  verifyEmailRules,
  resendVerificationRules,
  otpRequestRules,
  otpVerifyRules,
  loginRules,
  forgotPasswordRules,
  resetPasswordRules,
  changePasswordRules,
} = require('./validation')

const router = express.Router()

router.get('/csrf', controller.csrf)
router.post('/register', registerRules, validate, controller.register)
router.post('/verify-email', recoveryLimit, verifyEmailRules, validate, controller.verifyEmail)
router.post('/resend-verification', recoveryLimit, resendVerificationRules, validate, controller.resendVerification)
router.post('/login-otp/request', loginOtpRequestLimit, otpRequestRules, validate, controller.loginOtpRequest)
router.post('/login-otp/verify', loginOtpVerifyLimit, otpVerifyRules, validate, controller.loginOtpVerify)
router.post('/login', loginRules, validate, controller.login)
router.post('/refresh', verifyCsrf, controller.refresh)
router.post('/logout', optionalAuth, controller.logout)
router.post('/logout-all', requireAuth, controller.logoutAll)
router.post('/forgot-password', recoveryLimit, forgotPasswordRules, validate, controller.forgotPassword)
router.post('/reset-password', recoveryLimit, resetPasswordRules, validate, controller.resetPassword)
router.patch('/password', requireAuth, changePasswordRules, validate, controller.changePassword)

module.exports = router
