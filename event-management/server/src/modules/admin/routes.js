const express = require('express')
const { optionalAuth, requireAuth, requireRole } = require('../../shared/middleware/auth')
const {
  contactLimit,
  publicBookingLimit,
  reviewLimit,
} = require('../../shared/middleware/security')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const {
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
} = require('./validation')

const router = express.Router()

router.get('/public/site-content', controller.getPublicContent)
router.get('/admin/site-content', requireAuth, requireRole('admin'), controller.getAdminContent)
router.put(
  '/admin/site-content',
  requireAuth,
  requireRole('admin'),
  siteContentRules,
  validate,
  controller.saveAdminContent,
)

router.get(
  '/admin/finance/settings',
  requireAuth,
  requireRole('admin'),
  controller.getFinanceSettings,
)
router.put(
  '/admin/finance/settings',
  requireAuth,
  requireRole('admin'),
  financeSettingsRules,
  validate,
  controller.saveFinanceSettings,
)

router.get('/admin/coupons', requireAuth, requireRole('admin'), controller.listCoupons)
router.post(
  '/admin/coupons',
  requireAuth,
  requireRole('admin'),
  createCouponRules,
  validate,
  controller.createCoupon,
)
router.put(
  '/admin/coupons/:id',
  requireAuth,
  requireRole('admin'),
  mongoIdParam,
  validate,
  controller.updateCoupon,
)
router.delete(
  '/admin/coupons/:id',
  requireAuth,
  requireRole('admin'),
  mongoIdParam,
  validate,
  controller.deleteCoupon,
)
router.get('/public/coupons', controller.listPublicCoupons)
router.post(
  '/public/coupons/validate',
  publicBookingLimit,
  validateCouponRules,
  validate,
  controller.validateCoupon,
)

router.post(
  '/contact',
  contactLimit,
  optionalAuth,
  contactRules,
  validate,
  controller.submitContact,
)
router.get('/admin/contact', requireAuth, requireRole('admin'), controller.listContact)
router.patch(
  '/admin/contact/:id/status',
  requireAuth,
  requireRole('admin'),
  contactStatusRules,
  validate,
  controller.updateContactStatus,
)

router.get('/categories', controller.listPublicCategories)
router.get('/admin/categories', requireAuth, requireRole('admin'), controller.listAdminCategories)
router.post(
  '/admin/categories',
  requireAuth,
  requireRole('admin'),
  createCategoryRules,
  validate,
  controller.createCategory,
)
router.put(
  '/admin/categories/:id',
  requireAuth,
  requireRole('admin'),
  updateCategoryRules,
  validate,
  controller.updateCategory,
)
router.delete(
  '/admin/categories/:id',
  requireAuth,
  requireRole('admin'),
  mongoIdParam,
  validate,
  controller.deleteCategory,
)

router.get('/public/events/:publicId/reviews', controller.listPublicReviews)
router.get(
  '/public/events/:publicId/review-eligibility',
  requireAuth,
  requireRole('customer'),
  controller.getReviewEligibility,
)
router.post(
  '/public/events/:publicId/reviews',
  reviewLimit,
  requireAuth,
  requireRole('customer'),
  createReviewRules,
  validate,
  controller.createReview,
)
router.get('/reviews/my', requireAuth, requireRole('customer'), controller.listMyReviews)
router.patch(
  '/reviews/my/:id',
  requireAuth,
  requireRole('customer'),
  updateReviewRules,
  validate,
  controller.updateMyReview,
)
router.delete(
  '/reviews/my/:id',
  requireAuth,
  requireRole('customer'),
  mongoIdParam,
  validate,
  controller.deleteMyReview,
)
router.get('/admin/reviews', requireAuth, requireRole('admin'), controller.listAdminReviews)
router.patch(
  '/admin/reviews/:id/status',
  requireAuth,
  requireRole('admin'),
  reviewStatusRules,
  validate,
  controller.moderateReview,
)
router.patch(
  '/admin/reviews/:id/respond',
  requireAuth,
  requireRole('admin'),
  reviewResponseRules,
  validate,
  controller.respondToReview,
)

router.get('/admin/organizers', requireAuth, requireRole('admin'), controller.listOrganizers)
router.patch(
  '/admin/organizers/:id/status',
  requireAuth,
  requireRole('admin'),
  organizerStatusRules,
  validate,
  controller.moderateOrganizer,
)

router.get('/admin/customers', requireAuth, requireRole('admin'), controller.listCustomers)
router.patch(
  '/admin/customers/:id/status',
  requireAuth,
  requireRole('admin'),
  activeStatusRules,
  validate,
  controller.updateCustomerStatus,
)

router.get('/admin/audit-logs', requireAuth, requireRole('admin'), controller.listAuditLogs)

// Organizer coupons & check-in staff management
router.get(
  '/organizer/coupons',
  requireAuth,
  requireRole('organizer'),
  controller.listOrganizerCoupons,
)
router.post(
  '/organizer/coupons',
  requireAuth,
  requireRole('organizer'),
  createCouponRules,
  validate,
  controller.createOrganizerCoupon,
)
router.put(
  '/organizer/coupons/:id',
  requireAuth,
  requireRole('organizer'),
  mongoIdParam,
  validate,
  controller.updateOrganizerCoupon,
)
router.delete(
  '/organizer/coupons/:id',
  requireAuth,
  requireRole('organizer'),
  mongoIdParam,
  validate,
  controller.deleteOrganizerCoupon,
)

router.get('/organizer/staff', requireAuth, requireRole('organizer'), controller.listOrganizerStaff)
router.post(
  '/organizer/staff',
  requireAuth,
  requireRole('organizer'),
  createStaffRules,
  validate,
  controller.createOrganizerStaff,
)
router.patch(
  '/organizer/staff/:id/status',
  requireAuth,
  requireRole('organizer'),
  activeStatusRules,
  validate,
  controller.updateOrganizerStaffStatus,
)

// Cities
router.get('/cities', controller.listPublicCities)
router.get('/admin/cities', requireAuth, requireRole('admin'), controller.listAdminCities)
router.post(
  '/admin/cities',
  requireAuth,
  requireRole('admin'),
  createCityRules,
  validate,
  controller.createCity,
)
router.put(
  '/admin/cities/:id',
  requireAuth,
  requireRole('admin'),
  mongoIdParam,
  validate,
  controller.updateCity,
)

// Admin event moderation, user suspension, and refunds overview
router.get('/admin/events', requireAuth, requireRole('admin'), controller.listAdminEvents)
router.patch(
  '/admin/events/:id/moderation',
  requireAuth,
  requireRole('admin'),
  eventModerationRules,
  validate,
  controller.moderateAdminEvent,
)
router.get('/admin/users', requireAuth, requireRole('admin'), controller.listAdminUsers)
router.get(
  '/admin/users/:id',
  requireAuth,
  requireRole('admin'),
  mongoIdParam,
  validate,
  controller.getAdminUserDetails,
)
router.get(
  '/admin/customer-analytics',
  requireAuth,
  requireRole('admin'),
  controller.getCustomerAnalytics,
)
router.patch(
  '/admin/users/:id/status',
  requireAuth,
  requireRole('admin'),
  activeStatusRules,
  validate,
  controller.updateUserStatus,
)
router.patch(
  '/admin/users/:id/role',
  requireAuth,
  requireRole('admin'),
  userRoleRules,
  validate,
  controller.updateUserRole,
)
router.get('/admin/refunds', requireAuth, requireRole('admin'), controller.listAdminRefunds)
router.get('/admin/reports', requireAuth, requireRole('admin'), controller.getReports)
router.get('/admin/reports/export', requireAuth, requireRole('admin'), controller.exportReportsCsv)
router.post(
  '/admin/announcements',
  requireAuth,
  requireRole('admin'),
  announcementRules,
  validate,
  controller.sendAnnouncement,
)
router.get('/admin/security', requireAuth, requireRole('admin'), controller.getSecurity)
router.post(
  '/admin/security/revoke-sessions',
  requireAuth,
  requireRole('admin'),
  controller.revokeSessions,
)
router.get('/admin/email-settings', requireAuth, requireRole('admin'), controller.getEmailSettings)
router.put(
  '/admin/email-settings',
  requireAuth,
  requireRole('admin'),
  emailSettingsRules,
  validate,
  controller.saveEmailSettings,
)
router.post(
  '/admin/email/test',
  requireAuth,
  requireRole('admin'),
  testEmailRules,
  validate,
  controller.testEmailDelivery,
)
router.post(
  '/admin/email/retry/:id',
  requireAuth,
  requireRole('admin'),
  mongoIdParam,
  validate,
  controller.retryEmailDelivery,
)

router.get('/admin/search', requireAuth, requireRole('admin'), controller.searchEntities)
router.post(
  '/admin/bookings/:id/force-cancel',
  requireAuth,
  requireRole('admin'),
  forceCancelRules,
  validate,
  controller.forceCancelBooking,
)
router.patch(
  '/admin/bookings/:id/fraud-flag',
  requireAuth,
  requireRole('admin'),
  fraudFlagRules,
  validate,
  controller.flagFraudBooking,
)

router.get(
  '/stats/dashboard',
  requireAuth,
  requireRole('customer', 'organizer', 'admin'),
  controller.getDashboardStats,
)

module.exports = router
