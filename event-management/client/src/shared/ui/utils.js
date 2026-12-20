export function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

export function formatInr(amount, maxFractionDigits = 2) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: maxFractionDigits,
  }).format(Number(amount || 0))
}

const THEME_STORAGE_KEY = 'tickety-workspace-theme'

export function readStoredTheme(defaultTheme = 'light') {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'dark' || stored === 'light') return stored
    return defaultTheme
  } catch {
    return defaultTheme
  }
}

export function applyDocumentTheme(theme) {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme)
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
