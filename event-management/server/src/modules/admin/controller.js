const { ok, asyncRoute } = require('../../shared/utils/http')
const service = require('./service')

const getPublicContent = asyncRoute(async (req, res) =>
  ok(res, await service.getPublicSiteContent()),
)
const getAdminContent = asyncRoute(async (req, res) =>
  ok(res, await service.getPublicSiteContent()),
)
const saveAdminContent = asyncRoute(async (req, res) =>
  ok(res, await service.saveSiteContent(req.body, req.user), 200, {
    message: 'Website content saved.',
  }),
)

const getFinanceSettings = asyncRoute(async (req, res) =>
  ok(res, await service.getFinanceSettings()),
)
const saveFinanceSettings = asyncRoute(async (req, res) =>
  ok(res, await service.saveFinanceSettings(req.body, req.user), 200, {
    message: 'Platform finance & GST settings saved.',
  }),
)

const listPublicCoupons = asyncRoute(async (req, res) => ok(res, await service.listPublicCoupons()))
const listCoupons = asyncRoute(async (req, res) => {
  const result = await service.listCoupons(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const createCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.createCoupon(req.body, req.user), 201),
)
const updateCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.updateCoupon(req.params.id, req.body, req.user)),
)
const deleteCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.deleteCoupon(req.params.id, req.user)),
)
const validateCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.validatePublicCoupon(req.body), 200, { message: 'Coupon applied.' }),
)

const submitContact = asyncRoute(async (req, res) =>
  ok(res, await service.submitContactMessage(req.body, req.user || null), 201, {
    message: 'Thanks for sharing with Tickety. Your message has been received.',
  }),
)
const listContact = asyncRoute(async (req, res) => {
  const result = await service.listContactMessages(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination, counts: result.counts })
})
const updateContactStatus = asyncRoute(async (req, res) =>
  ok(res, await service.updateContactStatus(req.params.id, req.body, req.user)),
)

const listPublicCategories = asyncRoute(async (req, res) =>
  ok(res, await service.listPublicCategories()),
)
const listAdminCategories = asyncRoute(async (req, res) => {
  const result = await service.listAdminCategories(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const createCategory = asyncRoute(async (req, res) =>
  ok(res, await service.createCategory(req.body, req.user), 201),
)
const updateCategory = asyncRoute(async (req, res) =>
  ok(res, await service.updateCategory(req.params.id, req.body, req.user)),
)
const deleteCategory = asyncRoute(async (req, res) =>
  ok(res, await service.deleteCategory(req.params.id, req.user), 200, {
    message: 'Category deleted.',
  }),
)

const listPublicReviews = asyncRoute(async (req, res) => {
  const result = await service.listPublicEventReviews(req.params.publicId, req.query)
  return ok(res, result.data, 200, {
    pagination: result.pagination,
    ratingSummary: result.ratingSummary,
  })
})
const createReview = asyncRoute(async (req, res) =>
  ok(res, await service.createEventReview(req.params.publicId, req.body, req.user), 201, {
    message: 'Thanks for your review. It will appear after moderation.',
  }),
)
const getReviewEligibility = asyncRoute(async (req, res) =>
  ok(res, await service.getReviewEligibility(req.params.publicId, req.user)),
)
const listAdminReviews = asyncRoute(async (req, res) => {
  const result = await service.listAdminReviews(req.query)
  return ok(res, result.data, 200, {
    pagination: result.pagination,
    ratingStats: result.ratingStats,
  })
})
const listMyReviews = asyncRoute(async (req, res) => ok(res, await service.listMyReviews(req.user)))
const updateMyReview = asyncRoute(async (req, res) =>
  ok(res, await service.updateMyReview(req.params.id, req.body, req.user)),
)
const deleteMyReview = asyncRoute(async (req, res) =>
  ok(res, await service.deleteMyReview(req.params.id, req.user)),
)
const moderateReview = asyncRoute(async (req, res) =>
  ok(res, await service.moderateReview(req.params.id, req.body.status, req.user)),
)
const respondToReview = asyncRoute(async (req, res) =>
  ok(res, await service.respondToReview(req.params.id, req.body.adminResponse, req.user), 200, {
    message: 'Response saved and customer notified.',
  }),
)

const listOrganizers = asyncRoute(async (req, res) => {
  const result = await service.listOrganizers(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination, counts: result.counts })
})
const moderateOrganizer = asyncRoute(async (req, res) => {
  const result = await service.moderateOrganizer(req.params.id, req.body.status, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const listCustomers = asyncRoute(async (req, res) => {
  const result = await service.listCustomers(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const updateCustomerStatus = asyncRoute(async (req, res) => {
  const result = await service.updateCustomerStatus(req.params.id, req.body.isActive, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const listAuditLogs = asyncRoute(async (req, res) => {
  const result = await service.listAuditLogs(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const listOrganizerCoupons = asyncRoute(async (req, res) => {
  const result = await service.listOrganizerCoupons(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const createOrganizerCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.createOrganizerCoupon(req.user, req.body), 201),
)
const updateOrganizerCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.updateOrganizerCoupon(req.user, req.params.id, req.body)),
)
const deleteOrganizerCoupon = asyncRoute(async (req, res) =>
  ok(res, await service.deleteOrganizerCoupon(req.user, req.params.id)),
)

const listOrganizerStaff = asyncRoute(async (req, res) => {
  const result = await service.listOrganizerStaff(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const createOrganizerStaff = asyncRoute(async (req, res) =>
  ok(res, await service.createOrganizerStaff(req.user, req.body), 201, {
    message: 'Check-in staff account created.',
  }),
)
const updateOrganizerStaffStatus = asyncRoute(async (req, res) =>
  ok(
    res,
    await service.updateOrganizerStaffStatus(req.user, req.params.id, req.body.isActive),
    200,
    {
      message: 'Staff status updated.',
    },
  ),
)

const listPublicCities = asyncRoute(async (req, res) => ok(res, await service.listPublicCities()))
const listAdminCities = asyncRoute(async (req, res) => {
  const result = await service.listAdminCities(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const createCity = asyncRoute(async (req, res) =>
  ok(res, await service.createCity(req.body, req.user), 201),
)
const updateCity = asyncRoute(async (req, res) =>
  ok(res, await service.updateCity(req.params.id, req.body, req.user)),
)

const listAdminEvents = asyncRoute(async (req, res) => {
  const result = await service.listAdminEvents(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})
const moderateAdminEvent = asyncRoute(async (req, res) => {
  const result = await service.moderateAdminEvent(req.params.id, req.body, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const listAdminUsers = asyncRoute(async (req, res) => {
  const result = await service.listAdminUsers(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination, counts: result.counts })
})
const getAdminUserDetails = asyncRoute(async (req, res) =>
  ok(res, await service.getAdminUserDetails(req.params.id, req.user, req.query)),
)
const getCustomerAnalytics = asyncRoute(async (req, res) =>
  ok(res, await service.getCustomerAnalytics()),
)
const updateUserStatus = asyncRoute(async (req, res) => {
  const result = await service.updateUserStatus(req.params.id, req.body.isActive, req.user)
  return ok(res, result.data, 200, { message: result.message })
})
const updateUserRole = asyncRoute(async (req, res) => {
  const result = await service.updateAdminUserRole(req.params.id, req.body.role, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const listAdminRefunds = asyncRoute(async (req, res) => {
  const result = await service.listAdminRefunds(req.query)
  return ok(res, result.data, 200, {
    pagination: result.pagination,
    summary: result.summary,
  })
})

const getDashboardStats = asyncRoute(async (req, res) =>
  ok(res, await service.getDashboardStats(req.user, req.query)),
)

const getReports = asyncRoute(async (req, res) => ok(res, await service.getAdminReports(req.query)))

const exportReportsCsv = asyncRoute(async (req, res) => {
  const type = String(req.query.type || 'events')
  const csv = await service.exportAdminReportsCsv(req.query)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="tickety-report-${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
  )
  return res.send(csv)
})

const sendAnnouncement = asyncRoute(async (req, res) => {
  const result = await service.sendAdminAnnouncement(req.body, req.user)
  const recipientLabel = `recipient${result.recipientCount === 1 ? '' : 's'}`
  const inAppSummary = `${result.inAppCount} in-app notification${result.inAppCount === 1 ? '' : 's'} delivered${
    result.inAppFailed ? `, ${result.inAppFailed} failed` : ''
  }`
  const emailSummary = req.body.sendEmail
    ? `; ${result.emailsSent} email${result.emailsSent === 1 ? '' : 's'} delivered` +
      `${result.emailsSkipped ? `, ${result.emailsSkipped} skipped` : ''}` +
      `${result.emailsFailed ? `, ${result.emailsFailed} failed` : ''}`
    : ''
  return ok(res, result, 201, {
    message: `Announcement processed for ${result.recipientCount} ${recipientLabel}: ${inAppSummary}${emailSummary}.`,
  })
})

const getSecurity = asyncRoute(async (req, res) => ok(res, await service.getSecurityStatus()))

const revokeSessions = asyncRoute(async (req, res) => {
  const result = await service.revokeSecuritySessions(req.body, req.user)
  return ok(res, result, 200, {
    message: `Revoked ${result.revokedTokens} active refresh session(s).`,
  })
})

const forceCancelBooking = asyncRoute(async (req, res) => {
  const data = await service.forceCancelAdminBooking(req.params.id, req.body?.reason, req.user)
  return ok(res, data, 200, { message: `Booking ${data.bookingRef} force-cancelled.` })
})

const flagFraudBooking = asyncRoute(async (req, res) => {
  const data = await service.toggleBookingFraudFlag(req.params.id, req.body, req.user)
  return ok(res, data, 200, {
    message: data.fraudFlagged ? 'Booking flagged for fraud review.' : 'Fraud flag cleared.',
  })
})

const searchEntities = asyncRoute(async (req, res) =>
  ok(res, await service.searchAdminEntities(req.query.q)),
)

const getEmailSettings = asyncRoute(async (req, res) => ok(res, await service.getEmailSettings()))

const saveEmailSettings = asyncRoute(async (req, res) => {
  const data = await service.saveEmailSettings(req.body, req.user)
  return ok(res, data, 200, {
    message: data.enabled ? 'Gmail / SMTP email settings saved.' : 'SMTP email settings disabled.',
  })
})

const testEmailDelivery = asyncRoute(async (req, res) => {
  const data = await service.testEmailDelivery(req.body, req.user)
  return ok(res, data, 200, {
    message: `Test email sent to ${data.to} via ${data.provider}.`,
  })
})

const retryEmailDelivery = asyncRoute(async (req, res) => {
  const data = await service.retryEmailDelivery(req.params.id, req.user)
  return ok(res, data, 200, {
    message: data.result?.delivered
      ? 'Email retried and delivered.'
      : 'Email retry failed; check error log.',
  })
})

module.exports = {
  getPublicContent,
  getAdminContent,
  saveAdminContent,
  getFinanceSettings,
  saveFinanceSettings,
  listCoupons,
  listPublicCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  listOrganizerCoupons,
  createOrganizerCoupon,
  updateOrganizerCoupon,
  deleteOrganizerCoupon,
  listOrganizerStaff,
  createOrganizerStaff,
  updateOrganizerStaffStatus,
  validateCoupon,
  submitContact,
  listContact,
  updateContactStatus,
  listPublicCategories,
  listAdminCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listPublicCities,
  listAdminCities,
  createCity,
  updateCity,
  listAdminEvents,
  moderateAdminEvent,
  listAdminUsers,
  getAdminUserDetails,
  getCustomerAnalytics,
  updateUserStatus,
  updateUserRole,
  listAdminRefunds,
  listPublicReviews,
  createReview,
  getReviewEligibility,
  listAdminReviews,
  listMyReviews,
  updateMyReview,
  deleteMyReview,
  moderateReview,
  respondToReview,
  listOrganizers,
  moderateOrganizer,
  listCustomers,
  updateCustomerStatus,
  listAuditLogs,
  getDashboardStats,
  getReports,
  exportReportsCsv,
  sendAnnouncement,
  getSecurity,
  revokeSessions,
  forceCancelBooking,
  flagFraudBooking,
  searchEntities,
  getEmailSettings,
  saveEmailSettings,
  testEmailDelivery,
  retryEmailDelivery,
}
