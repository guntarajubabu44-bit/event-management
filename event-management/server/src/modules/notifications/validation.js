const { body, param } = require('express-validator')

const notificationIdParam = [param('id').isMongoId()]

const updatePreferencesRules = [
  body('inApp').optional().isBoolean(),
  body('emailBooking').optional().isBoolean(),
  body('emailPayment').optional().isBoolean(),
  body('emailReminders').optional().isBoolean(),
]

module.exports = { notificationIdParam, updatePreferencesRules }
