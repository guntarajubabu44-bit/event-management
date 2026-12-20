const { body } = require('express-validator')

const registerRules = [
  body('name').trim().isLength({ min: 2, max: 80 }),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }),
  body('phone').matches(/^(?:\+91[-\s]?)?[6-9]\d{9}$/),
  body('role').optional().isIn(['customer', 'organizer']),
  body('state').trim().notEmpty(),
  body('city').trim().notEmpty(),
]

const verifyEmailRules = [
  body('email').isEmail().normalizeEmail(),
  body('otp').matches(/^\d{6}$/),
]

const resendVerificationRules = [body('email').isEmail().normalizeEmail()]

const otpRequestRules = [
  body('channel').isIn(['email', 'phone']),
  body('identifier').trim().notEmpty(),
  body('portal').optional().isIn(['user', 'admin']),
]

const otpVerifyRules = [
  body('channel').isIn(['email', 'phone']),
  body('identifier').trim().notEmpty(),
  body('otp').matches(/^\d{6}$/),
  body('portal').optional().isIn(['user', 'admin']),
]

const loginRules = [
  body('identifier').optional().isString().trim().notEmpty(),
  body('email').optional().isString().trim().notEmpty(),
  body('password').isString().notEmpty(),
  body('portal').optional().isIn(['user', 'admin']),
]

const forgotPasswordRules = [body('email').isEmail().normalizeEmail()]

const resetPasswordRules = [
  body('email').isEmail().normalizeEmail(),
  body('otp').optional().isLength({ min: 6, max: 6 }).isNumeric(),
  body('token').optional().isLength({ min: 6, max: 6 }).isNumeric(),
  body('password').isLength({ min: 8 }),
]

const changePasswordRules = [
  body('currentPassword').isString().notEmpty(),
  body('newPassword').isLength({ min: 8, max: 120 }),
]

module.exports = {
  registerRules,
  verifyEmailRules,
  resendVerificationRules,
  otpRequestRules,
  otpVerifyRules,
  loginRules,
  forgotPasswordRules,
  resetPasswordRules,
  changePasswordRules,
}
