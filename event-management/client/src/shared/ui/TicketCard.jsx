import { Button } from './Button'
import { cx } from './utils'

export function TicketCard({
  eyebrow = 'Admit · Pass',
  title,
  badge,
  children,
  stubLeftLabel = 'Event Date',
  stubLeftValue,
  stubCenterLabel = 'Pass ID',
  stubCenterValue,
  stubRightLabel = 'Total',
  stubRightValue,
  actionLabel,
  onAction,
  actionVariant = 'primary',
  actionDisabled = false,
  torn = false,
  statusBanner,
  ariaLabel = 'Ticket stub card',
  className,
}) {
  return (
    <section
      aria-label={ariaLabel}
      className={cx('relative min-w-0 filter drop-shadow-[var(--shadow-stub)]', className)}
    >
      <div className="rounded-t-[18px] border border-b-0 border-[var(--border-strong)] bg-[var(--surface-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[17px] bg-[#14121A] px-5 py-4 text-[#FBF7F0] sm:px-6">
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold tracking-[0.22em] text-[var(--color-marigold)] uppercase">
              {eyebrow}
            </span>
            <h2 className="font-display-wide mt-0.5 text-xl font-extrabold tracking-tight text-[#FBF7F0] md:text-2xl">
              {title}
            </h2>
          </div>
          {badge ? (
            <span className="shrink-0 rounded-[10px] bg-[var(--color-marigold)] px-2.5 py-1 text-[11px] font-extrabold tracking-wider text-[#14121A] uppercase">
              {badge}
            </span>
          ) : null}
        </div>
        <div className="p-6 text-[var(--text-primary)]">{children}</div>
      </div>

      {/* Perforated Divider with Circular Side Notches */}
      <div className="relative flex items-center bg-[var(--surface-card)] px-6">
        <span
          aria-hidden="true"
          className="absolute -left-3.5 h-7 w-7 rounded-full border-r border-[var(--border-strong)] bg-[var(--surface-page)]"
        />
        <span
          aria-hidden="true"
          className="w-full border-t-2 border-dashed border-[var(--border-strong)]"
        />
        <span
          aria-hidden="true"
          className="absolute -right-3.5 h-7 w-7 rounded-full border-l border-[var(--border-strong)] bg-[var(--surface-page)]"
        />
      </div>

      {/* Tear-Off Stub */}
      <div
        className={cx(
          'ticket-stub-section rounded-b-[18px] border border-t-0 border-[var(--border-strong)] bg-[var(--surface-stub)] px-6 py-4',
          torn && 'ticket-stub-torn border-t border-dashed border-[var(--border-strong)]',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="block text-[10px] font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
              {stubLeftLabel}
            </span>
            <strong className="font-display-wide tabular-nums text-lg font-extrabold text-[var(--text-primary)] md:text-xl">
              {stubLeftValue}
            </strong>
          </div>

          {stubCenterValue ? (
            <div className="text-center">
              <span className="block text-[10px] font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
                {stubCenterLabel}
              </span>
              <strong className="tabular-nums font-mono text-xs font-bold text-[var(--text-primary)]">
                {stubCenterValue}
              </strong>
            </div>
          ) : null}

          <div className="flex items-center gap-3 text-right">
            <div>
              <span className="block text-[10px] font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
                {stubRightLabel}
              </span>
              <strong className="font-display-wide tabular-nums text-lg font-extrabold text-[var(--color-accent)] md:text-xl">
                {stubRightValue}
              </strong>
            </div>
            {actionLabel && onAction && (
              <Button
                size="sm"
                variant={actionVariant}
                disabled={actionDisabled}
                onClick={onAction}
              >
                {actionLabel}
              </Button>
            )}
          </div>
        </div>

        {statusBanner ? (
          <div className="mt-3 flex items-center justify-between border-t border-dashed border-[var(--border-subtle)] pt-2.5 text-[11px] font-bold tracking-wider text-[var(--color-success)] uppercase">
            {statusBanner}
          </div>
        ) : null}
      </div>
    </section>
  )
}

export default TicketCard
