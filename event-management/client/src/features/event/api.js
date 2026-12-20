import api from '../../lib/api'

export const getPublicEvent = (publicId) => api.get(`/public/events/${publicId}`)
export const getPublicEventReviews = (publicId, params) =>
  api.get(`/public/events/${publicId}/reviews`, { params })
export const getReviewEligibility = (publicId) =>
  api.get(`/public/events/${publicId}/review-eligibility`)
export const submitPublicEventReview = (publicId, payload) =>
  api.post(`/public/events/${publicId}/reviews`, payload)
export const joinEventWaitlist = (publicId, payload) =>
  api.post(`/public/events/${publicId}/waitlist`, payload)
