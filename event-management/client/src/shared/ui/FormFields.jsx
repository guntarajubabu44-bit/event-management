import { forwardRef, useId } from 'react'
import { cx } from './utils'

const fieldBaseClass =
  'w-full rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition duration-150 focus-visible:border-[var(--color-blue)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-blue)] disabled:cursor-not-allowed disabled:opacity-60'

function FieldShell({ id, label, hint, error, required, children }) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={id}
          className="text-xs font-semibold tracking-wide text-[var(--text-primary)]"
        >
          {label}
          {required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
        </label>
      )}
      {children(describedBy)}
      {hint && !error && (
        <p id={hintId} className="text-xs text-[var(--text-muted)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  )
}

export const Input = forwardRef(function Input(
  { id: idProp, label, hint, error, required, leftIcon, rightIcon, className, ...props },
  ref,
) {
  const autoId = useId()
  const id = idProp || autoId

  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required}>
      {(describedBy) => (
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="pointer-events-none absolute left-3 text-[var(--text-muted)]">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={id}
            required={required}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={describedBy}
            className={cx(
              fieldBaseClass,
              leftIcon && 'pl-9',
              rightIcon && 'pr-9',
              error && 'border-[var(--color-danger)]',
              className,
            )}
            {...props}
          />
          {rightIcon && (
            <span className="absolute right-3 flex items-center text-[var(--text-muted)]">
              {rightIcon}
            </span>
          )}
        </div>
      )}
    </FieldShell>
  )
})

export const Select = forwardRef(function Select(
  { id: idProp, label, hint, error, required, options = [], className, children, ...props },
  ref,
) {
  const autoId = useId()
  const id = idProp || autoId

  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required}>
      {(describedBy) => (
        <select
          ref={ref}
          id={id}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={cx(fieldBaseClass, error && 'border-[var(--color-danger)]', className)}
          {...props}
        >
          {children ||
            options.map((opt) =>
              typeof opt === 'object' ? (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ) : (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ),
            )}
        </select>
      )}
    </FieldShell>
  )
})

export const Textarea = forwardRef(function Textarea(
  { id: idProp, label, hint, error, required, rows = 4, className, ...props },
  ref,
) {
  const autoId = useId()
  const id = idProp || autoId

  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required}>
      {(describedBy) => (
        <textarea
          ref={ref}
          id={id}
          rows={rows}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={cx(
            fieldBaseClass,
            'resize-y',
            error && 'border-[var(--color-danger)]',
            className,
          )}
          {...props}
        />
      )}
    </FieldShell>
  )
})

export const Checkbox = forwardRef(function Checkbox(
  { id: idProp, label, description, error, className, ...props },
  ref,
) {
  const autoId = useId()
  const id = idProp || autoId
  const errorId = error ? `${id}-error` : undefined

  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="inline-flex cursor-pointer items-start gap-2.5 select-none">
        <input
          ref={ref}
          id={id}
          type="checkbox"
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={errorId}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--border-strong)] accent-[var(--color-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-blue)]"
          {...props}
        />
        <span className="text-sm text-[var(--text-primary)]">
          <span className="font-medium">{label}</span>
          {description && (
            <span className="block text-xs text-[var(--text-muted)]">{description}</span>
          )}
        </span>
      </label>
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  )
})
