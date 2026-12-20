import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { Button, Card, EmptyState, formatInr, useToast } from '../../shared/ui'
import { submitBookingPayment } from '../checkout/api'
import { getPublicOffers } from '../discover/api'
import { createQuickBooking, validatePublicCoupon } from './api'
import { useCart } from './cartContextValue'

function CartPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { items, subtotal, updateQuantity, removeItem, clearCart } = useCart()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const exploreHref = user?.role === 'customer' ? '/customer/explore' : '/explore'

  const [name, setName] = useState(user?.name || '')
  const [email, setEmail] = useState(user?.email || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [upiReference, setUpiReference] = useState('')
  const [couponCode, setCouponCode] = useState('')
  const [appliedCoupon, setAppliedCoupon] = useState(null)
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState('')
  const [placedOrders, setPlacedOrders] = useState([])

  const offersQuery = useQuery({
    queryKey: ['public-offers-cart'],
    queryFn: async () => (await getPublicOffers()).data.data || [],
  })

  const discountAmount = appliedCoupon?.discountAmount || 0
  const finalTotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100)

  async function handleApplyCoupon(codeToApply = couponCode) {
    const clean = String(codeToApply || '').trim().toUpperCase()
    if (!clean) return
    setError('')
    try {
      const res = await validatePublicCoupon({ code: clean, subtotal })
      setAppliedCoupon(res.data.data)
      setCouponCode(clean)
      showToast(`Offer ${clean} applied! Saved ${formatInr(res.data.data?.discountAmount || 0, 0)}.`, 'success')
    } catch (err) {
      setAppliedCoupon(null)
      setError(err.response?.data?.message || 'Unable to apply this promo code.')
    }
  }

  async function handleCheckout(e) {
    e.preventDefault()
    if (!items.length) return
    setError('')
    setPlacing(true)
    const results = []
    try {
      let couponConsumed = false
      for (const item of [...items]) {
        const itemSubtotal = Number(item.unitPrice || 0) * (item.quantity || 1)
        const couponValidForItem =
          !couponConsumed &&
          Boolean(appliedCoupon?.code) &&
          (!appliedCoupon.event ||
            String(appliedCoupon.event._id || appliedCoupon.event) === String(item.eventId)) &&
          itemSubtotal >= Number(appliedCoupon.minimumAmount || 0)

        const res = await createQuickBooking(item.publicId, {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          quantity: item.quantity,
          packageId: item.packageId || undefined,
          couponCode: couponValidForItem ? appliedCoupon.code : undefined,
          paymentMethod: 'upi',
        })
        let created = res.data.data
        if (upiReference.trim().length >= 4 && created?.bookingRef && Number(created?.totalAmount || 0) > 0) {
          const payRes = await submitBookingPayment(created.bookingRef, upiReference.trim())
          created = payRes.data?.data || { ...created, paymentStatus: 'submitted' }
        }
        if (couponValidForItem) couponConsumed = true
        results.push(created)
        removeItem(item.publicId)
      }
      setPlacedOrders(results)
      clearCart()
      setAppliedCoupon(null)
      setUpiReference('')
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      showToast(`Placed ${results.length} order(s)! Proceed to My Tickets & Track Orders.`, 'success')
    } catch (err) {
      if (results.length > 0) {
        setPlacedOrders(results)
      }
      setError(err.response?.data?.message || 'Could not place cart order. Check phone number & seat availability.')
    } finally {
      setPlacing(false)
    }
  }

  if (placedOrders.length > 0) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-5 py-10 text-[var(--text-primary)]">
        <Card className="space-y-4 border-[var(--color-success)]/40 p-6">
          <p className="m-0 text-xs font-extrabold tracking-[0.18em] text-[var(--color-success)] uppercase">
            Order Confirmation
          </p>
          <h1 className="font-display-wide m-0 text-3xl font-extrabold">
            Order placed successfully!
          </h1>
          <p className="m-0 text-sm text-[var(--text-muted)]">
            Your order request has been sent to the Admin dashboard. Track live acceptance, preparation, and QR ticket readiness below.
          </p>
          <div className="space-y-3 pt-2">
            {placedOrders.map((ord) => (
              <div
                key={ord.bookingRef}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4"
              >
                <div>
                  <strong className="font-mono text-sm">{ord.bookingRef}</strong>
                  <p className="m-0 text-xs text-[var(--text-muted)]">
                    {ord.event?.title} · {ord.quantity} pass(es) · {formatInr(ord.totalAmount, 0)}
                  </p>
                </div>
                <Link
                  to={`/bookings/${ord.bookingRef}`}
                  className="rounded-lg bg-[var(--color-accent)] px-3.5 py-2 text-xs font-bold text-white no-underline"
                >
                  Open Ticket &amp; Pay →
                </Link>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to="/bookings"
              className="rounded-[12px] bg-[var(--color-accent)] px-4 py-2.5 text-sm font-bold text-white no-underline"
            >
              My Tickets + QR Code →
            </Link>
            <Link
              to="/track-orders"
              className="rounded-[12px] bg-[var(--color-ink)] px-4 py-2.5 text-sm font-bold text-[var(--color-paper)] no-underline"
            >
              Track My Orders →
            </Link>
            <Link
              to={exploreHref}
              className="rounded-[12px] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-bold text-[var(--text-primary)] no-underline"
            >
              Browse More Events
            </Link>
          </div>
        </Card>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-8 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--color-accent)] uppercase">
            Simple Ordering
          </p>
          <h1 className="font-display-wide mt-1 text-3xl font-extrabold">Shopping Cart</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Adjust ticket quantities, apply offers, and place your order in seconds.
          </p>
        </div>
        <Link to={exploreHref} className="text-sm font-bold text-[var(--color-accent)] no-underline">
          + Add more events
        </Link>
      </div>

      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          title="Your cart is empty"
          description="Pick an event or a Today's Special deal to start ordering."
          action={
            <Link
              to={exploreHref}
              className="rounded-[12px] bg-[var(--color-accent)] px-4 py-2.5 text-sm font-bold text-white no-underline"
            >
              Browse Events
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-4">
            {items.map((item) => (
              <Card key={item.publicId} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-quiet)]">
                    {item.coverImage ? (
                      <img src={item.coverImage} alt={item.title} className="h-full w-full object-cover" />
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <Link
                      to={`/customer/events/${encodeURIComponent(item.publicId)}`}
                      className="font-display-wide block truncate text-base font-bold text-[var(--text-primary)] no-underline hover:text-[var(--color-accent)]"
                    >
                      {item.title}
                    </Link>
                    <p className="m-0 text-xs text-[var(--text-muted)]">
                      {item.city} · {item.packageName || 'Standard'} · {formatInr(item.unitPrice, 0)} each
                      {item.offerLabel ? ` · ${item.offerLabel}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)]">
                    <button
                      type="button"
                      aria-label={`Decrease quantity for ${item.title}`}
                      onClick={() => updateQuantity(item.publicId, item.quantity - 1)}
                      className="min-h-9 px-3 text-sm font-bold"
                    >
                      -
                    </button>
                    <span className="tabular-nums px-2 text-sm font-extrabold">{item.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Increase quantity for ${item.title}`}
                      onClick={() => updateQuantity(item.publicId, item.quantity + 1)}
                      className="min-h-9 px-3 text-sm font-bold"
                    >
                      +
                    </button>
                  </div>
                  <strong className="tabular-nums min-w-20 text-right text-sm font-extrabold">
                    {formatInr(item.unitPrice * item.quantity, 0)}
                  </strong>
                  <button
                    type="button"
                    onClick={() => removeItem(item.publicId)}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10"
                  >
                    Remove
                  </button>
                </div>
              </Card>
            ))}

            {(offersQuery.data || []).length > 0 && (
              <Card className="space-y-3 p-4">
                <p className="m-0 text-xs font-bold tracking-wider text-[var(--color-accent)] uppercase">
                  Available Offers
                </p>
                <div className="flex flex-wrap gap-2">
                  {offersQuery.data.slice(0, 5).map((offer) => (
                    <button
                      key={offer._id}
                      type="button"
                      onClick={() => handleApplyCoupon(offer.code)}
                      className="rounded-lg border border-dashed border-[var(--color-accent)]/50 bg-[var(--color-accent)]/8 px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--color-accent)]"
                    >
                      {offer.code} ·{' '}
                      {offer.discountType === 'percentage'
                        ? `${offer.discountValue}% OFF`
                        : `₹${offer.discountValue} OFF`}
                    </button>
                  ))}
                </div>
              </Card>
            )}
          </div>

          <Card className="h-fit space-y-4 p-5">
            <h2 className="font-display-wide m-0 text-xl font-extrabold">Fast Checkout</h2>

            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Promo coupon code"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Enter promo code"
                className="min-h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm"
              />
              <Button variant="secondary" size="sm" onClick={() => handleApplyCoupon()}>
                Apply
              </Button>
            </div>

            <div className="space-y-1.5 border-y border-[var(--border-subtle)] py-3 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Subtotal</span>
                <strong className="tabular-nums">{formatInr(subtotal, 0)}</strong>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[var(--color-success)]">
                  <span>Offer ({appliedCoupon?.code})</span>
                  <strong className="tabular-nums">-{formatInr(discountAmount, 0)}</strong>
                </div>
              )}
              <div className="flex justify-between pt-1 text-base font-extrabold">
                <span>Total</span>
                <strong className="tabular-nums text-[var(--color-accent)]">
                  {formatInr(finalTotal, 0)}
                </strong>
              </div>
            </div>

            <form onSubmit={handleCheckout} className="space-y-3">
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                Full Name
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
                />
              </label>
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                Email Address
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
                />
              </label>
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                10-digit Mobile Number
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9876543210"
                  className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
                />
              </label>
              {items.length === 1 && (
                <Button
                  type="button"
                  fullWidth
                  onClick={() => {
                    const item = items[0]
                    const checkoutBase = user?.role === 'customer' ? '/customer/checkout' : '/checkout'
                    const qs = new URLSearchParams({
                      qty: String(item.quantity || 1),
                      ...(item.packageId ? { packageId: item.packageId } : {}),
                      ...(item.packageName ? { packageName: item.packageName } : {}),
                      ...(appliedCoupon?.code ? { coupon: appliedCoupon.code } : {}),
                      fromCart: '1',
                    })
                    navigate(`${checkoutBase}/${encodeURIComponent(item.publicId)}?${qs.toString()}`)
                  }}
                >
                  Proceed to Payment ({formatInr(finalTotal, 0)}) →
                </Button>
              )}
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                UPI Transaction Ref (optional for quick order)
                <input
                  value={upiReference}
                  onChange={(e) => setUpiReference(e.target.value)}
                  placeholder="Enter UPI UTR if already paid"
                  className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
                />
              </label>
              <Button
                type="submit"
                variant={items.length === 1 ? 'secondary' : 'primary'}
                fullWidth
                loading={placing}
              >
                {items.length === 1 ? 'Place Quick Order' : `Place Order (${formatInr(finalTotal, 0)})`}
              </Button>
            </form>
          </Card>
        </div>
      )}
    </main>
  )
}

export default CartPage
