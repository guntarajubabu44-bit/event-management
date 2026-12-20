const { body, param } = require('express-validator')

const createBookingRules = [
  body('name').trim().isLength({ min: 2, max: 100 }),
  body('email').isEmail().normalizeEmail(),
  body('phone').matches(/^(?:\+91[-\s]?)?[6-9]\d{9}$/),
  body('quantity').isInt({ min: 1, max: 20 }),
  body('paymentMethod')
    .optional({ values: 'falsy' })
    .isIn(['upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cash']),
  body('eventDate').optional({ values: 'falsy' }).isISO8601(),
  body('venue').optional().trim().isLength({ max: 160 }),
  body('packageId').optional({ values: 'falsy' }).isMongoId(),
  body('serviceIds').optional().isArray({ max: 20 }),
  body('serviceIds.*').optional().isMongoId(),
  body('couponCode').optional({ values: 'falsy' }).trim().isLength({ max: 32 }),
  body('specialRequirements').optional().isLength({ max: 1000 }),
]

const cancelBookingRules = [
  body('bookingAccessToken').optional().trim().notEmpty(),
  body('reason').optional().trim().isLength({ max: 500 }),
]

const updateBookingStatusRules = [
  param('id').isMongoId(),
  body('status').isIn(['confirmed', 'rejected', 'completed', 'cancelled']),
]

const updateFulfillmentRules = [
  param('id').isMongoId(),
  body('fulfillmentStatus').isIn([
    'new_order',
    'pending',
    'accepted',
    'preparing',
    'ready',
    'completed',
    'cancelled',
  ]),
  body('note').optional().trim().isLength({ max: 300 }),
]

const refundBookingRules = [param('id').isMongoId()]

const rejectCancellationRules = [
  param('id').isMongoId(),
  body('reason').trim().isLength({ min: 3, max: 500 }),
]

const reserveOrderRules = [
  body('eventId').optional({ values: 'falsy' }).isMongoId(),
  body('publicId').optional({ values: 'falsy' }).trim().isLength({ min: 1, max: 160 }),
  body('items').isArray({ min: 1, max: 20 }),
  body('items.*.ticketTypeId').isMongoId(),
  body('items.*.quantity').isInt({ min: 1, max: 20 }),
  body('name').trim().isLength({ min: 2, max: 100 }),
  body('email').isEmail().normalizeEmail(),
  body('phone').matches(/^(?:\+91[-\s]?)?[6-9]\d{9}$/),
  body('eventDate').optional({ values: 'falsy' }).isISO8601(),
  body('venue').optional().trim().isLength({ max: 160 }),
  body('couponCode').optional({ values: 'falsy' }).trim().isLength({ max: 32 }),
  body('specialRequirements').optional().isLength({ max: 1000 }),
]

module.exports = {
  createBookingRules,
  cancelBookingRules,
  updateBookingStatusRules,
  updateFulfillmentRules,
  refundBookingRules,
  rejectCancellationRules,
  reserveOrderRules,
}
