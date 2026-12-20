import { useCallback, useEffect, useState } from 'react'
import { Toast } from './Display'
import { ToastContext } from './toastContext'

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)

  const dismissToast = useCallback(() => setToast(null), [])

  const showToast = useCallback((message, tone = 'info') => {
    if (!message) return
    setToast({ id: Date.now(), message: String(message), tone })
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(null), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <Toast
        message={toast?.message}
        tone={toast?.tone || 'info'}
        onDismiss={dismissToast}
      />
    </ToastContext.Provider>
  )
}
