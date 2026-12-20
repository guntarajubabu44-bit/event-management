const express = require('express')
const { Booking } = require('./model')
const {
  optionalAuth,
  requireAuth,
  requireOwnership,
  requireRole,
} = require('../../shared/middleware/auth')
const { cancelLimit, publicBookingLimit } = require('../../shared/middleware/security')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const {
  createBookingRules,
  cancelBookingRules,
  updateBookingStatusRules,
  updateFulfillmentRules,
  refundBookingRules,
  rejectCancellationRules,
  reserveOrderRules,
} = require('./validation')

const requireOwnedBooking = requireOwnership({
  model: Booking,
  idParam: 'id',
  ownerField: 'organizer',
  attachAs: 'booking',
  notFoundMessage: 'Booking not found.',
})

const router = express.Router()

router.post(
  '/orders/reserve',
  publicBookingLimit,
  optionalAuth,
  reserveOrderRules,
  validate,
  controller.reserveOrder,
)
router.get('/orders/:orderRef', optionalAuth, controller.getOrder)
router.get('/orders/:orderRef/invoice', optionalAuth, controller.downloadOrderInvoice)
router.get('/bookings/:bookingRef/invoice', optionalAuth, controller.downloadBookingInvoice)

router.post(
  '/bookings/events/:publicId/book',
  publicBookingLimit,
  optionalAuth,
  createBookingRules,
  validate,
  controller.createPublicBooking,
)
router.get(
  '/bookings/history',
  requireAuth,
  requireRole('customer', 'organizer', 'admin'),
  controller.listHistory,
)
router.get(
  '/bookings/:bookingRef',
  requireAuth,
  requireRole('customer', 'organizer', 'admin'),
  controller.getOne,
)
router.patch(
  '/bookings/:bookingRef/cancel',
  cancelLimit,
  optionalAuth,
  cancelBookingRules,
  validate,
  controller.cancel,
)

router.get(
  '/admin/bookings/export',
  requireAuth,
  requireRole('organizer', 'admin'),
  controller.exportAdminCsv,
)
router.get(
  '/admin/bookings',
  requireAuth,
  requireRole('organizer', 'admin'),
  controller.listAdmin,
)
router.get(
  '/admin/bookings/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  refundBookingRules,
  validate,
  requireOwnedBooking,
  controller.getAdminDetail,
)
router.patch(
  '/admin/bookings/:id/status',
  requireAuth,
  requireRole('organizer', 'admin'),
  updateBookingStatusRules,
  validate,
  requireOwnedBooking,
  controller.updateStatus,
)
router.patch(
  '/admin/bookings/:id/fulfillment',
  requireAuth,
  requireRole('organizer', 'admin'),
  updateFulfillmentRules,
  validate,
  requireOwnedBooking,
  controller.updateFulfillment,
)
router.post(
  '/admin/bookings/:id/refund-complete',
  requireAuth,
  requireRole('organizer', 'admin'),
  refundBookingRules,
  validate,
  requireOwnedBooking,
  controller.refundComplete,
)
router.patch(
  '/admin/bookings/:id/cancellation/reject',
  requireAuth,
  requireRole('organizer', 'admin'),
  rejectCancellationRules,
  validate,
  requireOwnedBooking,
  controller.rejectCancellation,
)

module.exports = router
