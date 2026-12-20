import { createContext, useContext, useEffect, useState } from 'react'
import {
  getMe,
  login as loginRequest,
  logout as logoutRequest,
  refreshSession,
  register as registerRequest,
  verifyLoginOtp as verifyLoginOtpRequest,
} from '../features/auth/api'
import { queryClient } from '../lib/queryClient'
import { disconnectSocket, updateSocketAuth } from '../lib/socket'

const AuthContext = createContext(null)

const readStoredToken = () => localStorage.getItem('token') || sessionStorage.getItem('token') || ''

const hasSessionCookieHint = () =>
  typeof document !== 'undefined' && document.cookie.includes('tickety_csrf=')

const storeToken = (token, remember = true) => {
  localStorage.removeItem('token')
  sessionStorage.removeItem('token')
  if (token) {
    ;(remember ? localStorage : sessionStorage).setItem('token', token)
    updateSocketAuth(token)
  } else {
    disconnectSocket()
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(() => readStoredToken())
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [sessionRetry, setSessionRetry] = useState(0)

  useEffect(() => {
    const handleTokenUpdate = (event) => {
      const nextToken = event.detail?.token
      if (typeof nextToken !== 'string' || !nextToken) return
      storeToken(nextToken, Boolean(localStorage.getItem('token')))
      setToken(nextToken)
    }
    window.addEventListener('tickety:access-token-updated', handleTokenUpdate)
    return () => window.removeEventListener('tickety:access-token-updated', handleTokenUpdate)
  }, [])

  useEffect(() => {
    let active = true

    async function loadUser() {
      try {
        if (token) {
          const response = await getMe()
          if (active) {
            setUser(response.data.data)
            setSessionError('')
          }
          return
        }

        if (!hasSessionCookieHint()) {
          if (active) {
            setUser(null)
            setSessionError('')
          }
          return
        }

        const refreshed = await refreshSession()
        const nextToken = refreshed.data?.data?.token
        if (nextToken && active) {
          storeToken(nextToken, Boolean(localStorage.getItem('token')))
          setToken(nextToken)
          setUser(refreshed.data.data.user)
          setSessionError('')
        }
      } catch (error) {
        if (error.response?.status === 401) {
          storeToken('')
          localStorage.removeItem('refreshToken')
          if (active) {
            setToken('')
            setUser(null)
            setSessionError('')
          }
        } else if (active) {
          setSessionError(
            error.response?.data?.message ||
              'Could not verify your session because the service is temporarily unavailable.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadUser()
    return () => {
      active = false
    }
  }, [token, sessionRetry])

  function retrySession() {
    setSessionError('')
    setLoading(true)
    setSessionRetry((attempt) => attempt + 1)
  }

  async function login(credentials) {
    const remember = credentials.remember !== false
    const response = await loginRequest(credentials)
    const { token: nextToken, user: nextUser } = response.data.data
    storeToken(nextToken, remember)
    setToken(nextToken)
    setUser(nextUser)
    setSessionError('')
    return nextUser
  }

  async function loginWithOtp(payload) {
    const remember = payload.remember !== false
    const response = await verifyLoginOtpRequest(payload)
    const { token: nextToken, user: nextUser } = response.data.data
    storeToken(nextToken, remember)
    setToken(nextToken)
    setUser(nextUser)
    setSessionError('')
    return nextUser
  }

  async function register(details) {
    const response = await registerRequest(details)
    const { token: nextToken, user: nextUser, pendingApproval } = response.data.data
    if (nextToken) {
      storeToken(nextToken, true)
      setToken(nextToken)
      setUser(nextUser)
      setSessionError('')
    }
    return { user: nextUser, pendingApproval, message: response.data.message }
  }

  async function logout({ skipRequest = false } = {}) {
    if (!skipRequest) {
      try {
        await logoutRequest()
      } catch {
        // Clear local session state even if network logout fails
      }
    }
    storeToken('')
    localStorage.removeItem('refreshToken')
    queryClient.clear()
    setToken('')
    setUser(null)
  }

  function updateAccessToken(nextToken) {
    if (!nextToken) return
    const remember = Boolean(localStorage.getItem('token'))
    storeToken(nextToken, remember)
    setToken(nextToken)
    setSessionError('')
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        loginWithOtp,
        register,
        logout,
        setUser,
        updateAccessToken,
        sessionError,
        retrySession,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

/* eslint-disable react-refresh/only-export-components */
// oxlint-disable-next-line react/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
