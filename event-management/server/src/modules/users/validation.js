const { body } = require('express-validator')

const updateProfileRules = [
  body('name').optional().isString().trim().isLength({ min: 2, max: 80 }),
  body('phone').optional().isString(),
  body('paymentAccounts').optional().isArray({ max: 5 }),
  body('marketingConsent').optional().isBoolean(),
  body('notificationPreferences').optional().isObject(),
  body('notificationPreferences.inApp').optional().isBoolean(),
  body('notificationPreferences.emailBooking').optional().isBoolean(),
  body('notificationPreferences.emailPayment').optional().isBoolean(),
  body('notificationPreferences.emailReminders').optional().isBoolean(),
  body('locationConsent').optional().isBoolean(),
  body('location').optional().isObject(),
  body('location.country').optional().isString().trim().isLength({ max: 80 }),
  body('location.state').optional().isString().trim().isLength({ max: 80 }),
  body('location.district').optional().isString().trim().isLength({ max: 80 }),
  body('location.city').optional().isString().trim().isLength({ max: 80 }),
  body('location.area').optional().isString().trim().isLength({ max: 120 }),
  body('location.pincode').optional().isString().trim().matches(/^[A-Za-z0-9 -]{3,12}$/),
  body('location.gps.latitude').optional().isFloat({ min: -90, max: 90 }),
  body('location.gps.longitude').optional().isFloat({ min: -180, max: 180 }),
]

const deleteAccountRules = [
  body('confirm').equals('DELETE').withMessage('Type DELETE to confirm account deletion.'),
  body('password').optional().isString(),
]

module.exports = { updateProfileRules, deleteAccountRules }
