import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Badge, Button, Card, EmptyState, Skeleton, formatInr, useToast } from '../../shared/ui'
import { getPublicOffers, getPublicSpecials } from '../discover/api'
import { useCart } from './cartContextValue'

function CustomerOffers() {
  const navigate = useNavigate()
  const { addItem } = useCart()
  const { showToast } = useToast()

  const offersQuery = useQuery({
    queryKey: ['public-offers'],
    queryFn: async () => (await getPublicOffers()).data.data || [],
  })

  const specialsQuery = useQuery({
    queryKey: ['public-specials'],
    queryFn: async () => (await getPublicSpecials(12)).data.data || [],
  })

  const offers = offersQuery.data || []
  const specials = specialsQuery.data || []

  function copyCode(code) {
    navigator.clipboard?.writeText(code).catch(() => {})
    showToast(`Copied promo code ${code}! Apply at cart or checkout.`, 'success')
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-5 py-8 text-[var(--text-primary)]">
      <div>
        <p className="text-xs font-bold tracking-[0.18em] text-[var(--color-accent)] uppercase">
          Deals &amp; Promo Codes
        </p>
        <h1 className="font-display-wide mt-1 text-3xl font-extrabold">Offers &amp; Discounts</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Browse active promo coupons and Today&apos;s Special event discounts before ordering.
        </p>
      </div>

      <section className="space-y-4">
        <h2 className="font-display-wide m-0 text-xl font-bold">Active Promo Coupons</h2>
        {offersQuery.isLoading ? (
          <Skeleton className="h-32 rounded-2xl" />
        ) : offers.length === 0 ? (
          <EmptyState
            title="No active promo coupons right now"
            description="Check Today's Specials below or explore events for early-bird rates."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {offers.map((coupon) => (
              <Card key={coupon._id} className="flex flex-col justify-between gap-4 p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg border border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/10 px-3 py-1 font-mono text-sm font-extrabold text-[var(--color-accent)]">
                      {coupon.code}
                    </span>
                    <Badge variant="success">
                      {coupon.discountType === 'percentage'
                        ? `${coupon.discountValue}% OFF`
                        : `${formatInr(coupon.discountValue, 0)} OFF`}
                    </Badge>
                  </div>
                  <p className="mt-3 mb-1 text-xs text-[var(--text-muted)]">
                    {coupon.minimumAmount > 0
                      ? `Min spend: ${formatInr(coupon.minimumAmount, 0)}`
                      : 'No minimum order required'}
                    {coupon.maximumDiscount > 0
                      ? ` · Max discount: ${formatInr(coupon.maximumDiscount, 0)}`
                      : ''}
                  </p>
                  <p className="m-0 text-xs text-[var(--text-muted)]">
                    Valid until {new Date(coupon.expiresAt).toLocaleDateString('en-IN')}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => copyCode(coupon.code)}>
                  Copy Offer Code
                </Button>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="font-display-wide m-0 text-xl font-bold">Today&apos;s Special Deals</h2>
        {specialsQuery.isLoading ? (
          <Skeleton className="h-36 rounded-2xl" />
        ) : specials.length === 0 ? (
          <EmptyState
            title="No specials marked today"
            description="Check Explore Events to discover upcoming concerts, comedy shows, and workshops."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {specials.map((ev) => (
              <Card key={ev._id} className="flex flex-col justify-between gap-4 p-5">
                <div>
                  <Badge variant="marigold">
                    {ev.specialOfferLabel || `${ev.specialDiscountPercent || 0}% Special`}
                  </Badge>
                  <Link
                    to={`/events/${ev.publicId || ev.slug || ev._id}`}
                    className="font-display-wide mt-2 block text-lg font-bold text-[var(--text-primary)] no-underline hover:text-[var(--color-accent)]"
                  >
                    {ev.title}
                  </Link>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {ev.city} · {new Date(ev.startDate).toLocaleDateString('en-IN')}
                  </p>
                  <p className="mt-2 text-base font-extrabold text-[var(--color-accent)]">
                    {ev.discountedPrice > 0 ? formatInr(ev.discountedPrice, 0) : 'Free'}
                    {ev.specialDiscountPercent > 0 && ev.ticketPrice > ev.discountedPrice && (
                      <span className="ml-2 text-xs text-[var(--text-muted)] line-through">
                        {formatInr(ev.ticketPrice, 0)}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      addItem(ev, 1)
                      showToast(`Added "${ev.title}" to cart.`, 'success')
                    }}
                  >
                    Add to Cart
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      addItem(ev, 1)
                      navigate('/cart')
                    }}
                  >
                    Order Now
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}

export default CustomerOffers
