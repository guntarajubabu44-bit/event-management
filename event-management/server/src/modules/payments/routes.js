const express = require('express')
const { optionalAuth, requireAuth, requireRole } = require('../../shared/middleware/auth')
const {
  cleanupTempUploads,
  imageUpload,
  publicBookingLimit,
} = require('../../shared/middleware/security')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const {
  createOrderRules,
  paymentActionParam,
  rejectPaymentRules,
  submitManualPaymentRules,
  verifyPaymentRules,
} = require('./validation')

const router = express.Router()

router.get('/payments/config', controller.getConfig)
router.post(
  '/payments/razorpay/order',
  publicBookingLimit,
  optionalAuth,
  createOrderRules,
  validate,
  controller.createOrder,
)
router.post(
  '/payments/razorpay/verify',
  publicBookingLimit,
  optionalAuth,
  verifyPaymentRules,
  validate,
  controller.verifyOrder,
)
router.post('/payments/webhook', controller.razorpayWebhook)
router.post(
  '/bookings/:bookingRef/payment/order',
  publicBookingLimit,
  optionalAuth,
  createOrderRules,
  validate,
  controller.createOrder,
)
router.post(
  '/bookings/:bookingRef/payment/verify',
  publicBookingLimit,
  optionalAuth,
  verifyPaymentRules,
  validate,
  controller.verifyOrder,
)
router.post('/webhooks/razorpay', controller.razorpayWebhook)
router.post(
  '/bookings/:bookingRef/payment',
  publicBookingLimit,
  optionalAuth,
  imageUpload.single('proof'),
  cleanupTempUploads,
  submitManualPaymentRules,
  validate,
  controller.submitManual,
)
router.get(
  '/payments/history',
  requireAuth,
  requireRole('customer', 'organizer', 'admin'),
  controller.listHistory,
)
router.get(
  '/admin/payments',
  requireAuth,
  requireRole('organizer', 'admin'),
  controller.listAdmin,
)
router.get(
  '/admin/payments/:paymentId',
  requireAuth,
  requireRole('organizer', 'admin'),
  paymentActionParam,
  validate,
  controller.getAdminDetail,
)
router.get(
  '/admin/payments/:paymentId/proof',
  requireAuth,
  requireRole('organizer', 'admin'),
  paymentActionParam,
  validate,
  controller.getAdminProof,
)
router.patch(
  '/admin/payments/:paymentId/verify',
  requireAuth,
  requireRole('organizer', 'admin'),
  paymentActionParam,
  validate,
  controller.verifyManual,
)
router.patch(
  '/admin/payments/:paymentId/reject',
  requireAuth,
  requireRole('organizer', 'admin'),
  rejectPaymentRules,
  validate,
  controller.rejectManual,
)

router.get(
  '/organizer/earnings',
  requireAuth,
  requireRole('organizer', 'admin'),
  controller.organizerEarnings,
)
router.get(
  '/organizer/earnings/export',
  requireAuth,
  requireRole('organizer', 'admin'),
  controller.exportOrganizerEarnings,
)

module.exports = router
