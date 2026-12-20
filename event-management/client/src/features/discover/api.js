import api from '../../lib/api'

export const getPublicSiteContent = () => api.get('/public/site-content')
export const getPublicCategories = () => api.get('/categories')
export const getPublicEvents = (params) => api.get('/public/events', { params })
export const getPublicSpecials = (limit = 12) => api.get('/public/events/specials', { params: { limit } })
export const getPublicOffers = () => api.get('/public/coupons')
export const getPublicOrganizers = (params) => api.get('/public/organizers', { params })
export const getSavedEvents = () => api.get('/events/saved')
export const toggleSavedEvent = (publicId) =>
  api.post(`/public/events/${encodeURIComponent(publicId)}/save`)
export const submitContactMessage = (payload) => api.post('/contact', payload)
