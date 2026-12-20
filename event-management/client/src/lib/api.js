import axios from 'axios'
import { disconnectSocket, updateSocketAuth } from './socket'

const API_TIMEOUT_MS = 15_000
const RETRYABLE_READ_METHODS = new Set(['get', 'head', 'options'])
const TEMPORARY_SERVER_STATUSES = new Set([502, 503, 504])

const apiBaseUrl = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? 'https://tickety-api.onrender.com/api' : '/api')
).replace(/\/+$/, '')

function readCookie(name) {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`))
  return match ? decodeURIComponent(match.slice(name.length + 1)) : ''
}

const api = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true,
  timeout: API_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
})

const delay = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

function addAvailabilityMessage(error, method, isRefresh = false) {
  const status = error.response?.status
  const timedOut = ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code)
  let message = ''

  if (TEMPORARY_SERVER_STATUSES.has(status)) {
    message = isRefresh
      ? 'Session refresh is temporarily unavailable. Your session has been kept; please retry.'
      : 'The backend is temporarily unavailable. Please retry in a moment.'
  } else if (!error.response) {
    message = isRefresh
      ? 'Could not reach the session service. Your session has been kept; please retry.'
      : timedOut && !RETRYABLE_READ_METHODS.has(method)
        ? 'The request timed out and its outcome is unknown. Check the current payment or booking status before retrying.'
        : timedOut
          ? 'The server took too long to respond. Please retry.'
          : 'Could not reach the backend. Check your connection and retry.'
  }

  if (!message) return error
  if (error.response) {
    const data =
      error.response.data && typeof error.response.data === 'object' ? error.response.data : {}
    error.response.data = {
      ...data,
      message: typeof data.message === 'string' && data.message.trim() ? data.message : message,
    }
  } else {
    error.message = message
  }
  return error
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token') || sessionStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  const csrfToken = readCookie('tickety_csrf')
  if (csrfToken) config.headers['X-CSRF-Token'] = csrfToken
  return config
})

let refreshPromise = null

async function refreshAccessToken() {
  if (!refreshPromise) {
    const csrfToken = readCookie('tickety_csrf')
    refreshPromise = axios
      .post(
        `${apiBaseUrl}/auth/refresh`,
        {},
        {
          withCredentials: true,
          timeout: API_TIMEOUT_MS,
          headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : {},
        },
      )
      .then((response) => {
        const nextToken = response.data?.data?.token
        if (!nextToken) throw new Error('Session refresh returned no access token.')
        const useLocal = Boolean(localStorage.getItem('token'))
        localStorage.removeItem('token')
        sessionStorage.removeItem('token')
        ;(useLocal ? localStorage : sessionStorage).setItem('token', nextToken)
        updateSocketAuth(nextToken)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('tickety:access-token-updated', { detail: { token: nextToken } }),
          )
        }
        return nextToken
      })
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    const url = originalRequest?.url || ''
    const method = String(originalRequest?.method || 'get').toLowerCase()
    const retryCount = originalRequest?._networkRetryCount || 0
    const retryableStatus = [502, 503, 504].includes(error.response?.status)
    if (
      originalRequest &&
      RETRYABLE_READ_METHODS.has(method) &&
      error.code !== 'ERR_CANCELED' &&
      (!error.response || retryableStatus) &&
      retryCount < 2
    ) {
      originalRequest._networkRetryCount = retryCount + 1
      await delay(250 * 2 ** retryCount)
      return api(originalRequest)
    }

    const isAuthRequest =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/forgot-password') ||
      url.includes('/auth/reset-password') ||
      url.includes('/auth/verify-email')

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthRequest
    ) {
      originalRequest._retry = true
      try {
        const nextToken = await refreshAccessToken()
        if (nextToken) {
          originalRequest.headers = originalRequest.headers || {}
          originalRequest.headers.Authorization = `Bearer ${nextToken}`
          return api(originalRequest)
        }
      } catch (refreshError) {
        addAvailabilityMessage(refreshError, method, true)
        if (refreshError.response?.status === 401) {
          const hadToken = Boolean(localStorage.getItem('token') || sessionStorage.getItem('token'))
          localStorage.removeItem('token')
          sessionStorage.removeItem('token')
          localStorage.removeItem('refreshToken')
          disconnectSocket()
          if (hadToken && typeof window !== 'undefined') {
            window.location.assign('/login')
          }
        }
        return Promise.reject(refreshError)
      }
    }
    return Promise.reject(addAvailabilityMessage(error, method))
  },
)

export default api
