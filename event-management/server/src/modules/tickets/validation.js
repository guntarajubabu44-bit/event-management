const { body, param } = require('express-validator')

const eventIdParam = [param('eventId').isMongoId()]
const attendeeIdParam = [param('id').isMongoId()]

const createAttendeeRules = [
  param('eventId').isMongoId(),
  body('name').trim().isLength({ min: 1, max: 120 }),
  body('email').isEmail().normalizeEmail(),
  body('phone').optional({ values: 'falsy' }).isString().trim(),
  body('rsvpStatus').optional().isIn(['invited', 'confirmed', 'declined']),
  body('issueCompTicket').optional().isBoolean(),
]

const updateAttendeeRules = [
  param('id').isMongoId(),
  body('name').optional().trim().isLength({ min: 1, max: 120 }),
  body('email').optional().isEmail().normalizeEmail(),
  body('phone').optional().isString().trim(),
  body('rsvpStatus').optional().isIn(['invited', 'confirmed', 'declined']),
]

module.exports = { eventIdParam, attendeeIdParam, createAttendeeRules, updateAttendeeRules }
