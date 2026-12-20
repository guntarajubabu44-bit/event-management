import api from '../../lib/api'

export const createEvent = (payload) => api.post('/events', payload)
export const getEvents = (params) => api.get('/events', { params })
export const getEvent = (id) => api.get(`/events/${id}`)
export const updateEvent = (id, payload) => api.put(`/events/${id}`, payload)
export const deleteEvent = (id) => api.delete(`/events/${id}`)
export const duplicateEvent = (id) => api.post(`/events/${id}/duplicate`)
export const announceToAttendees = (id, payload) => api.post(`/events/${id}/announce`, payload)
export const searchEvents = (params) => api.get('/events/search', { params })
export const updateEventStatus = (id, status) => api.patch(`/events/${id}/status`, { status })
export const submitEventForApproval = (id) => api.post(`/events/${id}/submit-approval`)
export const getOrganizerEarnings = (params = {}) => api.get('/organizer/earnings', { params })
export const exportOrganizerEarningsCsvBlob = (params = {}) =>
  api.get('/organizer/earnings/export', { params, responseType: 'blob' })

export const uploadEventImages = (id, files) => {
  const formData = new FormData()
  files.forEach((file) => formData.append('images', file))
  return api.post(`/events/${id}/images`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

export const uploadEventVideos = (id, files) => {
  const formData = new FormData()
  files.forEach((file) => formData.append('videos', file))
  return api.post(`/events/${id}/videos`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

export const addAttendee = (eventId, payload) => api.post(`/events/${eventId}/attendees`, payload)
export const getAttendees = (eventId, params = {}) =>
  api.get(`/events/${eventId}/attendees`, { params })
export const exportAttendeesCsvBlob = (eventId, params = {}) =>
  api.get(`/events/${eventId}/attendees/export`, { params, responseType: 'blob' })
export const getEventWaitlist = (eventId, params = {}) =>
  api.get(`/events/${eventId}/waitlist`, { params })
export const updateAttendee = (id, payload) => api.put(`/attendees/${id}`, payload)
export const deleteAttendee = (id) => api.delete(`/attendees/${id}`)
export const toggleCheckIn = (id) => api.patch(`/attendees/${id}/checkin`)
export const undoCheckIn = (id) => api.patch(`/attendees/${id}/checkin/undo`)
export const resendAttendeeTicket = (id) => api.post(`/attendees/${id}/resend`)

export const lookupTicket = (code) =>
  api.get('/tickets/lookup', { params: { code } })
export const checkInTicketCode = (ticketCode, qrPayload) =>
  api.patch(`/tickets/${encodeURIComponent(ticketCode)}/checkin`, qrPayload ? { qrPayload } : {})
export const undoCheckInTicketCode = (ticketCode) =>
  api.patch(`/tickets/${encodeURIComponent(ticketCode)}/checkin/undo`)

export const getOrganizerCoupons = (params) => api.get('/organizer/coupons', { params })
export const createOrganizerCoupon = (payload) => api.post('/organizer/coupons', payload)
export const updateOrganizerCoupon = (id, payload) => api.put(`/organizer/coupons/${id}`, payload)
export const deleteOrganizerCoupon = (id) => api.delete(`/organizer/coupons/${id}`)

export const getOrganizerStaff = (params) => api.get('/organizer/staff', { params })
export const createOrganizerStaff = (payload) => api.post('/organizer/staff', payload)
export const updateOrganizerStaffStatus = (id, isActive) =>
  api.patch(`/organizer/staff/${id}/status`, { isActive })

export const getAdminBookings = (params) => api.get('/admin/bookings', { params })
export const getAdminBookingDetail = (id) => api.get(`/admin/bookings/${id}`)
export const exportAdminBookingsCsvBlob = (params = {}) =>
  api.get('/admin/bookings/export', { params, responseType: 'blob' })
export const getAdminPayments = (params) => api.get('/admin/payments', { params })
export const verifyAdminPayment = (paymentId) => api.patch(`/admin/payments/${paymentId}/verify`)
export const rejectAdminPayment = (paymentId, reason = '') =>
  api.patch(`/admin/payments/${paymentId}/reject`, { reason })
export const updateAdminBookingStatus = (id, status) =>
  api.patch(`/admin/bookings/${id}/status`, { status })
export const updateBookingFulfillment = (id, fulfillmentStatus, note = '') =>
  api.patch(`/admin/bookings/${id}/fulfillment`, { fulfillmentStatus, note })
export const completeAdminRefund = (id) =>
  api.post(`/admin/bookings/${id}/refund-complete`, { confirmManualRefund: true })
export const rejectAdminCancellation = (id, reason) =>
  api.patch(`/admin/bookings/${id}/cancellation/reject`, { reason })
export const forceCancelAdminBooking = (id, reason = '') =>
  api.post(`/admin/bookings/${id}/force-cancel`, { reason })
export const toggleBookingFraudFlag = (id, flagged, reason = '') =>
  api.patch(`/admin/bookings/${id}/fraud-flag`, { flagged, reason })
