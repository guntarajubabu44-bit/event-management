const { body, param } = require('express-validator')

const createOrderRules = [
  body('bookingAccessToken').optional().trim().notEmpty(),
  body('orderRef').optional({ values: 'falsy' }).trim().notEmpty(),
  body('bookingRef').optional({ values: 'falsy' }).trim().notEmpty(),
]

const verifyPaymentRules = [
  body('bookingAccessToken').optional().trim().notEmpty(),
  body('orderRef').optional({ values: 'falsy' }).trim().notEmpty(),
  body('bookingRef').optional({ values: 'falsy' }).trim().notEmpty(),
  body('razorpay_order_id').trim().notEmpty(),
  body('razorpay_payment_id').trim().notEmpty(),
  body('razorpay_signature').trim().notEmpty(),
]

const submitManualPaymentRules = [
  body('paymentReference').trim().isLength({ min: 4, max: 160 }),
  body('bookingAccessToken').optional().trim().notEmpty(),
]

const paymentActionParam = [param('paymentId').trim().notEmpty()]

const rejectPaymentRules = [
  param('paymentId').trim().notEmpty(),
  body('reason').optional().isString().trim().isLength({ max: 300 }),
  body('rejectionReason').optional().isString().trim().isLength({ max: 300 }),
]

module.exports = {
  createOrderRules,
  verifyPaymentRules,
  submitManualPaymentRules,
  paymentActionParam,
  rejectPaymentRules,
}
