import { forwardRef } from 'react'
import { cx } from './utils'

const BUTTON_VARIANTS = {
  primary:
    'bg-[var(--color-accent)] text-[#FFFFFF] border-transparent hover:bg-[var(--color-accent-hover)] shadow-[var(--shadow-soft)]',
  ink: 'bg-[#14121A] text-[#FBF7F0] border-transparent hover:opacity-90 dark:bg-[#FBF7F0] dark:text-[#14121A]',
  secondary:
    'bg-[var(--surface-card)] text-[var(--text-primary)] border-[var(--border-strong)] hover:bg-[var(--surface-quiet)]',
  ghost:
    'bg-transparent text-[var(--text-primary)] border-transparent hover:bg-[var(--surface-quiet)]',
  danger:
    'bg-[var(--color-danger)] text-[#FFFFFF] border-transparent hover:opacity-90 shadow-[var(--shadow-soft)]',
  success:
    'bg-[var(--color-success)] text-[#FFFFFF] border-transparent hover:opacity-90 shadow-[var(--shadow-soft)]',
}

const BUTTON_SIZES = {
  sm: 'min-h-[44px] px-3.5 py-2 text-xs rounded-xl',
  md: 'min-h-[44px] px-4 py-2.5 text-sm rounded-xl',
  lg: 'min-h-[48px] px-6 py-3 text-base rounded-xl',
}

export const Button = forwardRef(function Button(
  {
    type = 'button',
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    disabledReason = '',
    fullWidth = false,
    icon = null,
    leftIcon = null,
    rightIcon = null,
    title,
    className,
    children,
    ...props
  },
  ref,
) {
  const hasHiddenBase = /(?:^|\s)hidden(?:\s|$)/.test(className || '')
  const isDisabled = Boolean(disabled || loading)
  const resolvedIcon = leftIcon || icon
  const resolvedTitle = isDisabled && disabledReason ? disabledReason : title

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      title={resolvedTitle}
      className={cx(
        !hasHiddenBase && 'inline-flex',
        'cursor-pointer items-center justify-center gap-2 border font-semibold transition duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-blue)] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100',
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary,
        BUTTON_SIZES[size] || BUTTON_SIZES.md,
        fullWidth && 'w-full',
        className,
      )}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        />
      )}
      {!loading && resolvedIcon && (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {resolvedIcon}
        </span>
      )}
      <span>{children}</span>
      {!loading && rightIcon && (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {rightIcon}
        </span>
      )}
    </button>
  )
})

export const IconButton = forwardRef(function IconButton(
  { type = 'button', variant = 'secondary', size = 'md', label, className, children, ...props },
  ref,
) {
  const hasHiddenBase = /(?:^|\s)hidden(?:\s|$)/.test(className || '')
  const iconSizeClass =
    size === 'sm' ? 'h-11 w-11 rounded-xl' : size === 'lg' ? 'h-12 w-12 rounded-xl' : 'h-11 w-11 rounded-xl'

  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        !hasHiddenBase && 'inline-flex',
        'shrink-0 cursor-pointer items-center justify-center border transition duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-blue)] disabled:cursor-not-allowed disabled:opacity-50',
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.secondary,
        iconSizeClass,
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
})
