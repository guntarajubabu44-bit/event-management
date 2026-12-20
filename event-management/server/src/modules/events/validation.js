const { body, param } = require('express-validator')

const eventIdParam = [param('id').isMongoId()]
const requiredUnlessDraft = (_value, { req }) => (req.body.status || 'draft') !== 'draft'

const createEventRules = [
  body('title')
    .if(requiredUnlessDraft)
    .trim()
    .isLength({ min: 3, max: 120 })
    .withMessage('Title must be 3-120 characters.'),
  body('title')
    .optional({ checkFalsy: true })
    .isString()
    .trim()
    .isLength({ min: 3, max: 120 })
    .withMessage('Title must be 3-120 characters.'),
  body('location').if(requiredUnlessDraft).trim().notEmpty().withMessage('Location is required.'),
  body('location').optional({ checkFalsy: true }).isString(),
  body('startDate')
    .if(requiredUnlessDraft)
    .notEmpty()
    .isISO8601()
    .withMessage('Valid start date is required.'),
  body('startDate').optional({ checkFalsy: true }).isISO8601(),
  body('endDate')
    .if(requiredUnlessDraft)
    .notEmpty()
    .isISO8601()
    .withMessage('Valid end date is required.'),
  body('endDate').optional({ checkFalsy: true }).isISO8601(),
  body('capacity')
    .if(requiredUnlessDraft)
    .isInt({ min: 1 })
    .withMessage('Capacity must be at least 1.'),
  body('capacity').optional({ checkFalsy: true }).isInt({ min: 1 }),
  body('ticketPrice').optional({ values: 'null' }).isFloat({ min: 0 }),
  body('advanceAmount').optional({ values: 'null' }).isFloat({ min: 0 }),
  body('description').optional().isString().isLength({ max: 5000 }),
  body('coverImage').optional().isString().trim(),
  body('tags').optional().isArray({ max: 20 }),
  body('status').optional().isIn(['draft', 'published', 'live']),
]

const updateEventRules = [
  param('id').isMongoId(),
  body('title').optional({ checkFalsy: true }).trim().isLength({ min: 3, max: 120 }),
  body('location').optional({ checkFalsy: true }).trim().notEmpty(),
  body('startDate').optional({ checkFalsy: true }).isISO8601(),
  body('endDate').optional({ checkFalsy: true }).isISO8601(),
  body('capacity').optional({ checkFalsy: true }).isInt({ min: 1 }),
  body('ticketPrice').optional({ values: 'null' }).isFloat({ min: 0 }),
  body('advanceAmount').optional({ values: 'null' }).isFloat({ min: 0 }),
  body('description').optional().isString().isLength({ max: 5000 }),
]

const removeImageRules = [
  param('id').isMongoId(),
  body('imageUrl').isString().trim().notEmpty().withMessage('Image URL is required.'),
]

const updateStatusRules = [
  param('id').isMongoId(),
  body('status').isIn([
    'draft',
    'published',
    'live',
    'ongoing',
    'completed',
    'cancelled',
    'archived',
  ]),
]

const waitlistRules = [
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Enter your full name.'),
  body('email').isEmail().normalizeEmail().withMessage('Enter a valid email address.'),
  body('phone')
    .optional({ values: 'falsy' })
    .matches(/^(?:\+91[-\s]?)?[6-9]\d{9}$/)
    .withMessage('Enter a valid 10-digit Indian mobile number.'),
  body('quantity').optional().isInt({ min: 1, max: 10 }).toInt(),
]

const announceRules = [
  param('id').isMongoId(),
  body('subject').trim().isLength({ min: 3, max: 150 }).withMessage('Enter an email subject.'),
  body('message')
    .trim()
    .isLength({ min: 10, max: 4000 })
    .withMessage('Enter an announcement message.'),
]

const updateSpecialRules = [
  param('id').isMongoId(),
  body('isFeatured').optional().isBoolean(),
  body('specialDiscountPercent').optional().isFloat({ min: 0, max: 90 }),
  body('specialOfferLabel').optional().isString().trim().isLength({ max: 80 }),
]

module.exports = {
  eventIdParam,
  createEventRules,
  updateEventRules,
  removeImageRules,
  updateStatusRules,
  updateSpecialRules,
  waitlistRules,
  announceRules,
}
