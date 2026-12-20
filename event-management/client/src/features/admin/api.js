import api from '../../lib/api'

export const getAdminOrganizers = (params) => api.get('/admin/organizers', { params })
export const moderateOrganizer = (id, status) =>
  api.patch(`/admin/organizers/${id}/status`, { status })

export const getAdminUsers = (params) => api.get('/admin/users', { params })
export const getAdminUserDetails = (id, params) => api.get(`/admin/users/${id}`, { params })
export const getCustomerAnalytics = () => api.get('/admin/customer-analytics')
export const updateUserStatus = (id, isActive) =>
  api.patch(`/admin/users/${id}/status`, { isActive })
export const updateUserRole = (id, role) =>
  api.patch(`/admin/users/${id}/role`, { role })

export const getAdminCustomers = (params) => api.get('/admin/customers', { params })
export const updateCustomerStatus = (id, isActive) =>
  api.patch(`/admin/customers/${id}/status`, { isActive })

export const getAdminEvents = (params) => api.get('/admin/events', { params })
export const moderateAdminEvent = (id, payloadOrStatus) =>
  api.patch(
    `/admin/events/${id}/moderation`,
    typeof payloadOrStatus === 'string' ? { moderationStatus: payloadOrStatus } : payloadOrStatus,
  )
export const updateEventSpecial = (id, payload) => api.patch(`/admin/events/${id}/special`, payload)

export const getAdminRefunds = (params) => api.get('/admin/refunds', { params })

export const getAdminCategories = (params) => api.get('/admin/categories', { params })
export const createCategory = (payload) => api.post('/admin/categories', payload)
export const updateCategory = (id, payload) => api.put(`/admin/categories/${id}`, payload)
export const deleteCategory = (id) => api.delete(`/admin/categories/${id}`)

export const getAdminTickets = (params) => api.get('/admin/tickets', { params })
export const cancelAdminTicket = (ticketCode) =>
  api.patch(`/admin/tickets/${encodeURIComponent(ticketCode)}/cancel`)
export const checkInAdminTicket = (ticketCode) =>
  api.patch(`/tickets/${encodeURIComponent(ticketCode)}/checkin`, {})
export const undoAdminTicketCheckIn = (ticketCode) =>
  api.patch(`/tickets/${encodeURIComponent(ticketCode)}/checkin/undo`)
export const downloadAdminTicketPdfBlob = (ticketCode) =>
  api.get(`/tickets/${encodeURIComponent(ticketCode)}/pdf`, { responseType: 'blob' })

export const getAdminCities = (params) => api.get('/admin/cities', { params })
export const createCity = (payload) => api.post('/admin/cities', payload)
export const updateCity = (id, payload) => api.put(`/admin/cities/${id}`, payload)

export const getAdminCoupons = (params) => api.get('/admin/coupons', { params })
export const createCoupon = (payload) => api.post('/admin/coupons', payload)
export const updateCoupon = (id, payload) => api.put(`/admin/coupons/${id}`, payload)
export const deleteCoupon = (id) => api.delete(`/admin/coupons/${id}`)

export const getAdminReviews = (params) => api.get('/admin/reviews', { params })
export const moderateReview = (id, status) => api.patch(`/admin/reviews/${id}/status`, { status })
export const respondToAdminReview = (id, adminResponse) =>
  api.patch(`/admin/reviews/${id}/respond`, { adminResponse })

export const getAdminContactMessages = (params) => api.get('/admin/contact', { params })
export const updateContactStatus = (id, payloadOrStatus) =>
  api.patch(
    `/admin/contact/${id}/status`,
    typeof payloadOrStatus === 'string' ? { status: payloadOrStatus } : payloadOrStatus,
  )

export const getFinanceSettings = () => api.get('/admin/finance/settings')
export const saveFinanceSettings = (payload) =>
  api.put(
    '/admin/finance/settings',
    typeof payload === 'number' ? { commissionPercent: payload } : payload,
  )

export const getSiteContent = () => api.get('/admin/site-content')
export const saveSiteContent = (payload) => api.put('/admin/site-content', payload)

export const getAuditLogs = (params) => api.get('/admin/audit-logs', { params })
export const getDashboardStats = (params) => api.get('/stats/dashboard', { params })
export const getApiHealth = () => api.get('/health', { validateStatus: () => true })
export const getAdminReports = (params) => api.get('/admin/reports', { params })
export const exportAdminReportsCsvBlob = (params) =>
  api.get('/admin/reports/export', { params, responseType: 'blob' })
export const sendAdminAnnouncement = (payload) => api.post('/admin/announcements', payload)
export const getAdminSecurity = () => api.get('/admin/security')
export const revokeAdminSessions = (payload = {}) =>
  api.post('/admin/security/revoke-sessions', payload)
export const searchAdminEntities = (q) => api.get('/admin/search', { params: { q } })
export const getAdminPaymentDetail = (paymentId) =>
  api.get(`/admin/payments/${encodeURIComponent(paymentId)}`)
export const getAdminPaymentProofBlob = (paymentId) =>
  api.get(`/admin/payments/${encodeURIComponent(paymentId)}/proof`, { responseType: 'blob' })
export const getAdminEmailSettings = () => api.get('/admin/email-settings')
export const saveAdminEmailSettings = (payload) => api.put('/admin/email-settings', payload)
export const sendAdminTestEmail = (payload = {}) => api.post('/admin/email/test', payload)
export const retryAdminEmailJob = (jobId) =>
  api.post(`/admin/email/retry/${encodeURIComponent(jobId)}`)
