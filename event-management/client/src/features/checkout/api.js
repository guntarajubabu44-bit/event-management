import api from '../../lib/api'

export const getPaymentsConfig = () => api.get('/payments/config')
export const validateCoupon = (payload) => api.post('/public/coupons/validate', payload)
export const reserveOrder = (payload) => api.post('/orders/reserve', payload)
export const getOrderDetails = (orderRef, token) =>
  api.get(`/orders/${encodeURIComponent(orderRef)}`, { params: token ? { token } : undefined })
export const createOrderRazorpayPayment = (payload) => api.post('/payments/razorpay/order', payload)
export const verifyOrderRazorpayPayment = (payload) => api.post('/payments/razorpay/verify', payload)
export const createPublicBooking = (publicId, payload) =>
  api.post(`/bookings/events/${publicId}/book`, payload)
export const submitBookingPayment = (bookingRef, paymentReference, bookingAccessToken, proofFile) => {
  if (!proofFile) {
    return api.post(`/bookings/${bookingRef}/payment`, { paymentReference, bookingAccessToken })
  }
  const formData = new FormData()
  formData.append('paymentReference', paymentReference)
  if (bookingAccessToken) formData.append('bookingAccessToken', bookingAccessToken)
  formData.append('proof', proofFile)
  return api.post(`/bookings/${bookingRef}/payment`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}
export const createRazorpayOrder = (bookingRef, bookingAccessToken) =>
  api.post(`/bookings/${bookingRef}/payment/order`, { bookingAccessToken })
export const verifyRazorpayPayment = (bookingRef, bookingAccessToken, paymentDetails) =>
  api.post(`/bookings/${bookingRef}/payment/verify`, { bookingAccessToken, ...paymentDetails })
export const getPaymentHistory = (params) => api.get('/payments/history', { params })

export function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve(true)
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout]')
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true })
      existing.addEventListener('error', reject, { once: true })
      return
    }
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.dataset.razorpayCheckout = 'true'
    script.onload = () => resolve(true)
    script.onerror = () => reject(new Error('Secure checkout could not be loaded.'))
    document.body.appendChild(script)
  })
}
