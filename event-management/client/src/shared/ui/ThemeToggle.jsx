import { useEffect, useState } from 'react'
import { Button } from './Button'
import { applyDocumentTheme, cx, readStoredTheme } from './utils'

export function ThemeToggle({ theme: controlledTheme, onToggle, className }) {
  const [internalTheme, setInternalTheme] = useState(() => readStoredTheme())
  const theme = controlledTheme ?? internalTheme

  useEffect(() => {
    applyDocumentTheme(theme)
  }, [theme])

  function handleClick() {
    if (onToggle) {
      onToggle()
      return
    }
    setInternalTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
  }

  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
      aria-pressed={theme === 'dark'}
      onClick={handleClick}
      className={cx('tabular-nums', className)}
    >
      <span aria-hidden="true">{theme === 'light' ? '◐' : '☼'}</span>
      <span className="hidden sm:inline">{theme === 'light' ? 'Dark' : 'Light'}</span>
    </Button>
  )
}
