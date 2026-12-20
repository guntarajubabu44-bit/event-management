import api from '../../lib/api'

export const getBookingHistory = (params) => api.get('/bookings/history', { params })
export const getBookingDetails = (bookingRef) =>
  api.get(`/bookings/${encodeURIComponent(bookingRef)}`)
export const cancelBooking = (bookingRef, reason = '') =>
  api.patch(`/bookings/${encodeURIComponent(bookingRef)}/cancel`, { reason })
export const getMyTickets = (params) => api.get('/tickets/my', { params })
export const downloadTicketPdfBlob = (ticketCode) =>
  api.get(`/tickets/${encodeURIComponent(ticketCode)}/pdf`, { responseType: 'blob' })
export const downloadBookingInvoiceBlob = (bookingRef) =>
  api.get(`/bookings/${encodeURIComponent(bookingRef)}/invoice`, { responseType: 'blob' })
export const downloadOrderInvoiceBlob = (orderRef) =>
  api.get(`/orders/${encodeURIComponent(orderRef)}/invoice`, { responseType: 'blob' })
export const getDashboardStats = () => api.get('/stats/dashboard')
export const getNotifications = (params) => api.get('/notifications', { params })
export const getNotificationPreferences = () => api.get('/notifications/preferences')
export const updateNotificationPreferences = (payload) =>
  api.put('/notifications/preferences', payload)
export const markNotificationRead = (id) => api.patch(`/notifications/${id}/read`)
export const markAllNotificationsRead = () => api.patch('/notifications/read-all')
export const validatePublicCoupon = (payload) => api.post('/public/coupons/validate', payload)
export const createQuickBooking = (publicId, payload) =>
  api.post(`/bookings/events/${encodeURIComponent(publicId)}/book`, payload)
export const getMyFeedback = () => api.get('/reviews/my')
export const submitEventReview = (publicId, payload) =>
  api.post(`/public/events/${encodeURIComponent(publicId)}/reviews`, payload)
export const updateCustomerReview = (id, payload) =>
  api.patch(`/reviews/my/${encodeURIComponent(id)}`, payload)
export const deleteCustomerReview = (id) => api.delete(`/reviews/my/${encodeURIComponent(id)}`)
export const submitCustomerFeedback = (payload) => api.post('/contact', payload)
export const submitSuggestionFeedback = (payload) =>
  api.post('/contact', { ...payload, kind: payload.kind || 'suggestion' })
