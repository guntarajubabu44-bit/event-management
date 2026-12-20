import { Component } from 'react'

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected rendering failure.' }
  }

  componentDidCatch(error, info) {
    if (import.meta.env.DEV) {
      console.error(
        'App error boundary:',
        error?.message || 'Unexpected rendering failure',
        error,
        info?.componentStack || '',
      )
    } else {
      console.error('App error boundary:', error?.message || error)
    }
    try {
      const apiBase =
        import.meta.env.VITE_API_URL ||
        (import.meta.env.PROD ? 'https://tickety-api.onrender.com/api' : '/api')
      const payload = JSON.stringify({
        message: error?.message || 'Client runtime error',
        path: typeof window !== 'undefined' ? window.location.pathname : '',
        componentStack: info?.componentStack || '',
      })
      if (typeof fetch === 'function') {
        fetch(`${apiBase}/client-errors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {})
      }
    } catch {
      // Safe fallback
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          role="alert"
          className="flex min-h-screen items-center justify-center bg-[#FAFAFC] px-5 py-12 text-[#1E1B4B]"
        >
          <div className="w-full max-w-lg rounded-2xl border-2 border-[#1E1B4B] bg-white p-8 text-center shadow-lg">
            <span className="inline-block rounded-full bg-[#C2185B]/10 px-3 py-1 text-xs font-bold tracking-wider text-[#C2185B] uppercase">
              500 · Application Error
            </span>
            <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
              Something went wrong on this screen.
            </h1>
            <p className="mt-2 text-sm text-[#524F7A]">
              We logged this error so our team can inspect it. Reload the page or head back home.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="cursor-pointer rounded-xl bg-[#C2185B] px-4 py-2.5 text-sm font-bold text-white hover:opacity-95"
              >
                Reload page
              </button>
              <a
                href="/"
                className="rounded-xl border border-[#1E1B4B]/20 px-4 py-2.5 text-sm font-semibold text-[#1E1B4B] no-underline hover:bg-[#F2F0FA]"
              >
                Go to Home
              </a>
            </div>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}

export default ErrorBoundary
