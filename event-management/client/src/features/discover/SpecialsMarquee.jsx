import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { formatInr, useToast } from '../../shared/ui'
import { useCart } from '../tickets/cartContextValue'
import { getPublicSpecials } from './api'

export function SpecialsMarquee() {
  const navigate = useNavigate()
  const { addItem } = useCart()
  const { showToast } = useToast()
  const trackRef = useRef(null)
  const [paused, setPaused] = useState(false)

  const specialsQuery = useQuery({
    queryKey: ['public-specials'],
    queryFn: async () => (await getPublicSpecials(12)).data.data || [],
    refetchInterval: 30_000,
  })

  const specials = specialsQuery.data || []

  useEffect(() => {
    const el = trackRef.current
    if (!el || paused || specials.length <= 1) return undefined
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) return undefined

    const timer = window.setInterval(() => {
      if (!el) return
      const maxScroll = el.scrollWidth - el.clientWidth
      if (maxScroll <= 4) return
      if (el.scrollLeft + 2 >= maxScroll) {
        el.scrollTo({ left: 0, behavior: 'smooth' })
      } else {
        el.scrollBy({ left: 320, behavior: 'smooth' })
      }
    }, 3200)

    return () => window.clearInterval(timer)
  }, [paused, specials.length])

  if (specialsQuery.isLoading || specials.length === 0) {
    return null
  }

  return (
    <section
      aria-label="Today's Special Featured Events"
      className="rounded-[20px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-[var(--shadow-soft)]"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="m-0 text-[11px] font-extrabold tracking-[0.16em] text-[var(--color-accent)] uppercase">
            Today&apos;s Specials · Limited Offers
          </p>
          <h2 className="font-display-wide m-0 mt-1 text-xl font-extrabold text-[var(--text-primary)]">
            Featured Specials &amp; Flash Deals
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Scroll specials left"
            onClick={() => trackRef.current?.scrollBy({ left: -320, behavior: 'smooth' })}
            className="min-h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--color-accent)]"
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Scroll specials right"
            onClick={() => trackRef.current?.scrollBy({ left: 320, behavior: 'smooth' })}
            className="min-h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--color-accent)]"
          >
            →
          </button>
          <Link
            to="/offers"
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
          >
            All offers →
          </Link>
        </div>
      </div>

      <div
        ref={trackRef}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
      >
        {specials.map((ev) => {
          const slug = ev.publicId || ev.slug || ev._id
          const cover = ev.coverImage || ev.featuredImage || ev.images?.[0] || ''
          const basePrice = Number(ev.ticketPrice || 0)
          const discountPct = Number(ev.specialDiscountPercent || 0)
          const finalPrice =
            ev.discountedPrice !== undefined
              ? Number(ev.discountedPrice)
              : basePrice > 0 && discountPct > 0
                ? Math.round(basePrice * (1 - discountPct / 100) * 100) / 100
                : basePrice

          return (
            <article
              key={ev._id}
              className="flex w-[285px] shrink-0 snap-start flex-col overflow-hidden rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-page)] transition hover:border-[var(--color-accent)]"
            >
              <div className="relative h-36 bg-[var(--surface-quiet)]">
                {cover ? (
                  <img
                    src={cover}
                    alt={ev.title}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs font-bold text-[var(--text-muted)]">
                    FEATURED EVENT
                  </div>
                )}
                {(ev.specialOfferLabel || discountPct > 0) && (
                  <span className="absolute top-2.5 left-2.5 rounded-full bg-[var(--color-accent)] px-2.5 py-1 text-[10px] font-extrabold text-white shadow">
                    {ev.specialOfferLabel || `${discountPct}% OFF TODAY`}
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div>
                  <p className="m-0 text-[11px] font-bold text-[var(--text-muted)]">
                    {ev.city || 'India'} · {new Date(ev.startDate).toLocaleDateString('en-IN')}
                  </p>
                  <Link
                    to={`/events/${slug}`}
                    className="font-display-wide mt-1 block truncate text-base font-bold text-[var(--text-primary)] no-underline hover:text-[var(--color-accent)]"
                  >
                    {ev.title}
                  </Link>
                  <div className="mt-2 flex items-baseline gap-2">
                    <strong className="tabular-nums text-base font-extrabold text-[var(--color-accent)]">
                      {finalPrice > 0 ? formatInr(finalPrice, 0) : 'Free'}
                    </strong>
                    {discountPct > 0 && basePrice > finalPrice && (
                      <span className="tabular-nums text-xs text-[var(--text-muted)] line-through">
                        {formatInr(basePrice, 0)}
                      </span>
                    )}
                    <span className="ml-auto text-[11px] text-[var(--text-muted)]">
                      {ev.availableSeats} left
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      addItem(ev, 1)
                      showToast(`Added "${ev.title}" to cart.`, 'success')
                    }}
                    className="min-h-9 rounded-[10px] border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--color-accent)]"
                  >
                    + Add Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addItem(ev, 1)
                      navigate('/cart')
                    }}
                    className="min-h-9 rounded-[10px] bg-[var(--color-accent)] px-2.5 text-xs font-bold text-white hover:bg-[var(--color-accent-hover)]"
                  >
                    Order Now
                  </button>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
