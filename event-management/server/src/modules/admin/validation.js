const { body, param } = require('express-validator')

const mongoIdParam = [param('id').isMongoId().withMessage('Invalid resource ID.')]
const activeStatusRules = [
  param('id').isMongoId().withMessage('Invalid resource ID.'),
  body('isActive').isBoolean().withMessage('isActive must be true or false.'),
]

const siteContentRules = [
  body('heroKicker').trim().isLength({ min: 3, max: 80 }),
  body('heroTitle').trim().isLength({ min: 3, max: 100 }),
  body('heroSubtitle').trim().isLength({ min: 10, max: 300 }),
  body('supportEmail').isEmail(),
  body('announcement').optional().isLength({ max: 180 }),
]

const financeSettingsRules = [
  body('commissionPercent').isFloat({ min: 0, max: 50 }),
  body('gstPercent').optional().isFloat({ min: 0, max: 50 }),
  body('payoutSchedule').optional().isIn(['daily', 'weekly', 'biweekly', 'monthly']),
]

const createCouponRules = [
  body('code')
    .trim()
    .matches(/^[A-Za-z0-9_-]{3,32}$/),
  body('discountType').isIn(['percentage', 'fixed']),
  body('discountValue').isFloat({ min: 0.01 }),
  body('minimumAmount').optional().isFloat({ min: 0 }),
  body('maximumDiscount').optional().isFloat({ min: 0 }),
  body('startsAt').isISO8601(),
  body('expiresAt').isISO8601(),
  body('usageLimit').optional().isInt({ min: 0 }),
]

const validateCouponRules = [
  body('code').trim().isLength({ min: 3, max: 32 }),
  body('subtotal').isFloat({ min: 0 }),
]

const contactRules = [
  body('kind').optional().isIn(['inquiry', 'complaint', 'suggestion']),
  body('category')
    .optional()
    .isIn(['events', 'booking', 'payments', 'accessibility', 'feature_request', 'other']),
  body('eventPublicId').optional().isString().trim().isLength({ min: 1, max: 160 }),
  body('name').trim().isLength({ min: 2, max: 80 }),
  body('email').isEmail().normalizeEmail(),
  body('phone')
    .optional({ values: 'falsy' })
    .matches(/^(?:\+91[-\s]?)?[6-9]\d{9}$/),
  body('subject').trim().isLength({ min: 3, max: 120 }),
  body('message').trim().isLength({ min: 10, max: 3000 }),
]

const contactStatusRules = [
  body('status').isIn(['new', 'pending', 'in_review', 'accepted', 'rejected', 'resolved']),
  body('adminNote').optional().isString().isLength({ max: 2000 }),
]

const createCategoryRules = [
  body('name').trim().isLength({ min: 2, max: 60 }),
  body('description').optional().isLength({ max: 240 }),
]

const updateCategoryRules = [
  body('name').optional().trim().isLength({ min: 2, max: 60 }),
  body('description').optional().isLength({ max: 240 }),
]

const createReviewRules = [
  body('bookingRef')
    .trim()
    .matches(/^EVT-\d{4}-\d{6}$/),
  body('experienceRating').isInt({ min: 1, max: 5 }),
  body('venueRating').isInt({ min: 1, max: 5 }),
  body('organizationRating').isInt({ min: 1, max: 5 }),
  body('title').trim().isLength({ min: 3, max: 120 }),
  body('description').trim().isLength({ min: 10, max: 1500 }),
]
const updateReviewRules = [
  param('id').isMongoId(),
  body('experienceRating').isInt({ min: 1, max: 5 }),
  body('venueRating').isInt({ min: 1, max: 5 }),
  body('organizationRating').isInt({ min: 1, max: 5 }),
  body('title').trim().isLength({ min: 3, max: 120 }),
  body('description').trim().isLength({ min: 10, max: 1500 }),
]

const reviewStatusRules = [body('status').isIn(['approved', 'rejected'])]
const reviewResponseRules = [
  param('id').isMongoId(),
  body('adminResponse').trim().isLength({ min: 2, max: 1500 }),
]
const organizerStatusRules = [body('status').isIn(['approved', 'rejected'])]

const createCityRules = [
  body('name').trim().isLength({ min: 2, max: 80 }),
  body('state').trim().isLength({ min: 2, max: 80 }),
]

const eventModerationRules = [
  body('moderationStatus').optional().isIn(['approved', 'pending', 'taken_down']),
  body('approvalStatus').optional().isIn(['approved', 'pending', 'rejected']),
  body('isFeatured').optional().isBoolean(),
  body('reason').optional().isString().trim().isLength({ max: 500 }),
]

const forceCancelRules = [
  param('id').isMongoId(),
  body('reason').optional().isString().trim().isLength({ max: 500 }),
]

const fraudFlagRules = [
  param('id').isMongoId(),
  body('flagged').isBoolean(),
  body('reason').optional().isString().trim().isLength({ max: 500 }),
]

const userRoleRules = [body('role').isIn(['customer', 'organizer', 'staff', 'admin'])]

const announcementRules = [
  body('audience').isIn(['all_users', 'customers', 'organizers', 'event_attendees']),
  body('title').trim().isLength({ min: 3, max: 120 }),
  body('message').trim().isLength({ min: 5, max: 1500 }),
  body('eventId').optional({ values: 'falsy' }).isMongoId(),
  body('sendEmail').optional().isBoolean(),
]

const createStaffRules = [
  body('name').trim().isLength({ min: 2, max: 80 }),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8, max: 100 }),
  body('phone')
    .optional({ values: 'falsy' })
    .matches(/^(?:\+91[-\s]?)?[6-9]\d{9}$/),
]

const emailSettingsRules = [
  body('enabled').optional().isBoolean(),
  body('provider').optional().isIn(['gmail', 'smtp']),
  body('host').optional({ values: 'falsy' }).isString().trim().isLength({ min: 3, max: 160 }),
  body('port').optional({ values: 'falsy' }).isInt({ min: 1, max: 65535 }),
  body('secure').optional().isBoolean(),
  body('user').optional({ values: 'falsy' }).isString().trim().isLength({ max: 160 }),
  body('password').optional({ values: 'falsy' }).isString().isLength({ max: 200 }),
  body('from').optional({ values: 'falsy' }).isString().trim().isLength({ max: 180 }),
]

const testEmailRules = [body('to').optional({ values: 'falsy' }).isEmail()]

module.exports = {
  mongoIdParam,
  activeStatusRules,
  siteContentRules,
  financeSettingsRules,
  createCouponRules,
  validateCouponRules,
  contactRules,
  contactStatusRules,
  createCategoryRules,
  updateCategoryRules,
  createCityRules,
  createReviewRules,
  updateReviewRules,
  reviewStatusRules,
  reviewResponseRules,
  organizerStatusRules,
  eventModerationRules,
  forceCancelRules,
  fraudFlagRules,
  userRoleRules,
  announcementRules,
  createStaffRules,
  emailSettingsRules,
  testEmailRules,
}
