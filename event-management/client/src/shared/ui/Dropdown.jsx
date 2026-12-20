import { useEffect, useId, useRef, useState } from 'react'
import { cx } from './utils'

export function Dropdown({ trigger, items = [], align = 'right', className }) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const itemRefs = useRef([])

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function focusItem(index) {
    const enabled = itemRefs.current.filter(Boolean)
    if (!enabled.length) return
    const wrapped = (index + enabled.length) % enabled.length
    enabled[wrapped]?.focus()
  }

  function handleMenuKeyDown(event) {
    const enabled = itemRefs.current.filter(Boolean)
    const activeIdx = enabled.indexOf(document.activeElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusItem(activeIdx + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusItem(activeIdx - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusItem(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusItem(enabled.length - 1)
    }
  }

  return (
    <div ref={rootRef} className={cx('relative inline-block', className)}>
      <div
        ref={triggerRef}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            if (!open) {
              e.preventDefault()
              setOpen(true)
              window.setTimeout(() => focusItem(0), 10)
            }
          }
        }}
      >
        {typeof trigger === 'function'
          ? trigger({
              open,
              'aria-haspopup': 'menu',
              'aria-expanded': open,
              'aria-controls': menuId,
            })
          : trigger}
      </div>

      {open && (
        <div
          id={menuId}
          role="menu"
          onKeyDown={handleMenuKeyDown}
          className={cx(
            'absolute z-40 mt-2 min-w-48 rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface-card)] p-1.5 shadow-[var(--shadow-card)]',
            align === 'left' ? 'left-0' : 'right-0',
          )}
        >
          {items.map((item, idx) => (
            <button
              key={item.key || item.label}
              ref={(el) => {
                itemRefs.current[idx] = item.disabled ? null : el
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                item.onSelect?.()
              }}
              className={cx(
                'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-left text-sm transition duration-150 focus-visible:outline-2 focus-visible:outline-[var(--color-blue)] disabled:cursor-not-allowed disabled:opacity-50',
                item.tone === 'danger'
                  ? 'text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10'
                  : 'text-[var(--text-primary)] hover:bg-[var(--surface-quiet)]',
              )}
            >
              <span>{item.label}</span>
              {item.shortcut && (
                <kbd className="rounded bg-[var(--surface-quiet)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                  {item.shortcut}
                </kbd>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
