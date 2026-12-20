import { cx } from './utils'

const BADGE_VARIANTS = {
  neutral: 'border-[var(--border-strong)] bg-[var(--surface-quiet)] text-[var(--text-primary)]',
  accent: 'border-[var(--color-accent)]/30 bg-[var(--color-accent)]/12 text-[var(--color-accent)]',
  marigold: 'border-[#B87B00]/30 bg-[var(--color-marigold)]/20 text-[#7A5100] dark:text-[#FFD670]',
  blue: 'border-[var(--color-blue)]/30 bg-[var(--color-blue)]/12 text-[var(--color-blue)]',
  success:
    'border-[var(--color-success)]/30 bg-[var(--color-success)]/12 text-[var(--color-success)]',
  danger: 'border-[var(--color-danger)]/30 bg-[var(--color-danger)]/12 text-[var(--color-danger)]',
  ink: 'border-transparent bg-[#14121A] text-[#FBF7F0] dark:bg-[#FBF7F0] dark:text-[#14121A]',
}

export function Badge({ variant = 'neutral', className, children }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase',
        BADGE_VARIANTS[variant] || BADGE_VARIANTS.neutral,
        className,
      )}
    >
      {children}
    </span>
  )
}

const AVATAR_SIZES = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
}

export function Avatar({ src, name = 'Member', alt, size = 'md', status, className }) {
  const initials = String(name || 'T')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()

  return (
    <span
      className={cx(
        'relative inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-quiet)] font-bold text-[var(--text-primary)]',
        AVATAR_SIZES[size] || AVATAR_SIZES.md,
        className,
      )}
    >
      {src ? (
        <img src={src} alt={alt || name} className="h-full w-full rounded-full object-cover" />
      ) : (
        <span aria-hidden="true">{initials || 'T'}</span>
      )}
      {status && (
        <span
          aria-label={`Status: ${status}`}
          className={cx(
            'absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--surface-card)]',
            status === 'active' || status === 'online'
              ? 'bg-[var(--color-success)]'
              : 'bg-[var(--color-danger)]',
          )}
        />
      )}
    </span>
  )
}

const CARD_VARIANTS = {
  default: 'border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-[var(--shadow-soft)]',
  elevated:
    'border-[var(--border-strong)] bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]',
  quiet: 'border-[var(--border-subtle)] bg-[var(--surface-quiet)]',
}

export function Card({ variant = 'default', className, children, ...props }) {
  return (
    <div
      className={cx(
        'min-w-0 rounded-[16px] border p-5 text-[var(--text-primary)]',
        CARD_VARIANTS[variant] || CARD_VARIANTS.default,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function StatCard({ label, value, hint, delta, deltaTone = 'success', icon, className }) {
  return (
    <Card className={cx('flex flex-col justify-between gap-3 p-5', className)}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
          {label}
        </span>
        {icon && (
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--surface-quiet)] text-sm text-[var(--color-accent)]"
          >
            {icon}
          </span>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <strong className="font-display-wide tabular-nums text-2xl font-extrabold tracking-tight md:text-3xl">
          {value}
        </strong>
        {delta && (
          <Badge
            variant={deltaTone === 'danger' ? 'danger' : deltaTone === 'blue' ? 'blue' : 'success'}
          >
            {delta}
          </Badge>
        )}
      </div>
      {hint && <p className="text-xs text-[var(--text-muted)]">{hint}</p>}
    </Card>
  )
}

export function Skeleton({ variant = 'text', count = 1, className }) {
  const base = 'animate-pulse rounded-[12px] bg-[var(--surface-quiet)]'
  if (variant === 'card') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading content"
        className={cx('grid gap-4 sm:grid-cols-2 lg:grid-cols-3', className)}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 space-y-3"
          >
            <div className={cx(base, 'h-4 w-24')} />
            <div className={cx(base, 'h-6 w-3/4')} />
            <div className={cx(base, 'h-4 w-1/2')} />
          </div>
        ))}
      </div>
    )
  }
  if (variant === 'table') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading table rows"
        className={cx('space-y-2.5', className)}
      >
        {Array.from({ length: count || 4 }).map((_, idx) => (
          <div key={idx} className={cx(base, 'h-12 w-full')} />
        ))}
      </div>
    )
  }
  return (
    <div aria-busy="true" aria-label="Loading" className={cx('space-y-2', className)}>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className={cx(base, variant === 'stat' ? 'h-24 w-full' : 'h-4 w-full')} />
      ))}
    </div>
  )
}

export function EmptyState({ icon = '🎟', title, description, action, className }) {
  return (
    <Card
      variant="quiet"
      className={cx('flex flex-col items-center justify-center px-6 py-12 text-center', className)}
    >
      <span
        aria-hidden="true"
        className="mb-3 flex h-12 w-12 items-center justify-center rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface-card)] text-xl"
      >
        {icon}
      </span>
      <h3 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-md text-sm text-[var(--text-muted)]">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </Card>
  )
}

const TOAST_TONES = {
  info: 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)]',
  success: 'border-[var(--color-success)]/45 bg-[var(--surface-card)] text-[var(--color-success)]',
  danger: 'border-[var(--color-danger)]/45 bg-[var(--surface-card)] text-[var(--color-danger)]',
}

export function Toast({ message, tone = 'info', onDismiss, className }) {
  if (!message) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        'fixed right-5 bottom-5 z-50 flex max-w-sm items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-sm font-semibold shadow-[var(--shadow-card)]',
        TOAST_TONES[tone] || TOAST_TONES.info,
        className,
      )}
    >
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={onDismiss}
          className="cursor-pointer rounded px-1.5 py-0.5 text-base leading-none opacity-75 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--color-blue)]"
        >
          ×
        </button>
      )}
    </div>
  )
}
