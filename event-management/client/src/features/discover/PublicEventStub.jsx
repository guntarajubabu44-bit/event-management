import { Link, useNavigate } from 'react-router-dom'
import { buildImageSrcSet, optimizeImageUrl } from '../../lib/format'
import { Badge, TicketCard, formatInr, useToast } from '../../shared/ui'
import { useCart } from '../tickets/cartContextValue'

export function PublicEventStub({
  event,
  saved = false,
  onToggleSave,
  linkPrefix = '/public/events',
}) {
  const navigate = useNavigate()
  const { addItem } = useCart()
  const { showToast } = useToast()
  const slugOrId = event.publicId || event.slug || event._id
  const eventPath = `${linkPrefix}/${encodeURIComponent(slugOrId)}`
  const startDate = new Date(event.startDate)
  const day = startDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
  const month = startDate
    .toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' })
    .toUpperCase()
  const poster = event.coverImage || event.featuredImage || event.images?.[0] || ''
  const available = Number(event.availableSeats ?? event.capacity ?? 0)
  const price = Number(event.ticketPrice || 0)

  return (
    <TicketCard
      eyebrow={`${event.category?.replaceAll('_', ' ') || 'Event'}${event.city ? ` · ${event.city}` : ''}`}
      title={
        <Link to={eventPath} className="text-[#FBF7F0] no-underline hover:text-[var(--color-marigold)]">
          {event.title}
        </Link>
      }
      badge={available > 0 ? `${available} left` : 'Waitlist'}
      stubLeftLabel="When"
      stubLeftValue={`${day} ${month}`}
      stubRightLabel="From"
      stubRightValue={price > 0 ? formatInr(price, 0) : 'Free'}
      actionLabel="View"
      actionVariant="primary"
      onAction={() => navigate(eventPath)}
      className="flex h-full flex-col justify-between"
    >
      <div className="space-y-3">
        {poster && (
          <Link to={eventPath} className="block overflow-hidden rounded-[12px] bg-[var(--surface-quiet)]">
            <img
              src={optimizeImageUrl(poster, 640)}
              srcSet={buildImageSrcSet(poster)}
              sizes="(max-width: 768px) 100vw, 33vw"
              alt={event.title}
              loading="lazy"
              decoding="async"
              className="h-40 w-full object-cover transition duration-200 hover:scale-[1.02]"
            />
          </Link>
        )}

        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
          {event.venue ? `${event.venue} · ` : ''}
          {[event.city, event.state].filter(Boolean).join(', ') || event.location || 'India'}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant={available > 0 ? 'success' : 'marigold'}>
            {available > 0 ? `${available} seats open` : 'Join waitlist'}
          </Badge>
          <div className="flex items-center gap-1.5">
            {available > 0 && (
              <button
                type="button"
                onClick={() => {
                  addItem(event, 1)
                  showToast(`Added "${event.title}" to cart.`, 'success')
                }}
                className="cursor-pointer rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10 px-2.5 py-1 text-[11px] font-bold text-[var(--color-accent)] hover:border-[var(--color-accent)]"
              >
                + Cart
              </button>
            )}
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(event.publicId || slugOrId)}
                aria-pressed={saved}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition duration-150 ${
                  saved
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/12 text-[var(--color-accent)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {saved ? '♥ Saved' : '♡ Save'}
              </button>
            )}
          </div>
        </div>
      </div>
    </TicketCard>
  )
}
