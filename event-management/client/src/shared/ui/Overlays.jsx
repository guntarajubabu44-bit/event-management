import { useEffect, useId, useRef } from 'react'
import { Button, IconButton } from './Button'
import { cx } from './utils'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

function useFocusTrap(open, containerRef, onClose) {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined

    const previousFocused = document.activeElement
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const focusTimer = window.setTimeout(() => {
      const node = containerRef.current
      if (!node) return
      const focusables = node.querySelectorAll(FOCUSABLE_SELECTOR)
      if (focusables.length > 0) focusables[0].focus()
      else node.focus()
    }, 10)

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose?.()
        return
      }
      if (event.key !== 'Tab' || !containerRef.current) return
      const focusables = [...containerRef.current.querySelectorAll(FOCUSABLE_SELECTOR)]
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = prevOverflow
      if (previousFocused && typeof previousFocused.focus === 'function') {
        previousFocused.focus()
      }
    }
  }, [open, containerRef, onClose])
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  className,
  children,
  footer,
}) {
  const titleId = useId()
  const panelRef = useRef(null)
  useFocusTrap(open, panelRef, onClose)

  if (!open) return null

  const sizeClass =
    size === 'sm'
      ? 'max-w-md'
      : size === 'lg'
        ? 'max-w-2xl'
        : size === 'xl'
          ? 'max-w-4xl'
          : 'max-w-lg'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#14121A]/55 p-4 backdrop-blur-[2px] transition duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cx(
          'w-full rounded-[20px] border border-[var(--border-strong)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-card)] focus:outline-none',
          sizeClass,
          className,
        )}
      >
        {(title || onClose) && (
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              {title && (
                <h2 id={titleId} className="font-display-wide text-xl font-bold tracking-tight">
                  {title}
                </h2>
              )}
              {description && (
                <p className="mt-1 text-sm text-[var(--text-muted)]">{description}</p>
              )}
            </div>
            {onClose && (
              <IconButton variant="ghost" size="sm" label="Close dialog" onClick={onClose}>
                <span aria-hidden="true">×</span>
              </IconButton>
            )}
          </div>
        )}
        <div>{children}</div>
        {footer && <div className="mt-6 flex flex-wrap justify-end gap-2.5">{footer}</div>}
      </div>
    </div>
  )
}

export function Drawer({ open, onClose, title, side = 'right', className, children }) {
  const titleId = useId()
  const panelRef = useRef(null)
  useFocusTrap(open, panelRef, onClose)

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex bg-[#14121A]/55 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cx(
          'flex h-full w-full max-w-sm flex-col border-[var(--border-strong)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-card)] transition-transform duration-200 focus:outline-none',
          side === 'right' ? 'ml-auto border-l' : 'mr-auto border-r',
          className,
        )}
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          {title && (
            <h2 id={titleId} className="font-display-wide text-lg font-bold">
              {title}
            </h2>
          )}
          <IconButton variant="ghost" size="sm" label="Close drawer" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) {
  return (
    <Modal
      open={open}
      onClose={() => !busy && onCancel?.()}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-[var(--text-muted)]">{message}</p>
    </Modal>
  )
}
