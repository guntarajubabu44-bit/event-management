import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { useCart } from '../tickets/cartContextValue'
import { dateOnlyIndia } from '../../lib/format'
import { useSeo } from '../../lib/seo'
import { useEventRoom } from '../../lib/useEventRoom'
import { PublicLayout } from '../../shared/layouts'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Textarea,
  TicketCard,
  formatInr,
} from '../../shared/ui'
import { getPublicEvent } from '../event/api'
import {
  createOrderRazorpayPayment,
  getPaymentsConfig,
  loadRazorpayCheckout,
  reserveOrder,
  submitBookingPayment,
  validateCoupon,
  verifyOrderRazorpayPayment,
} from './api'

function formatTimer(targetIso, nowMs) {
  if (!targetIso) return { text: '00:00', expired: false, seconds: 0 }
  const diff = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowMs) / 1000))
  const mins = String(Math.floor(diff / 60)).padStart(2, '0')
  const secs = String(diff % 60).padStart(2, '0')
  return { text: `${mins}:${secs}`, expired: diff <= 0, seconds: diff }
}

function getTierPrice(tier, referenceNowMs) {
  const earlyBirdValid =
    tier.earlyBirdPrice !== null &&
    tier.earlyBirdPrice !== undefined &&
    (!tier.earlyBirdEndsAt || referenceNowMs <= new Date(tier.earlyBirdEndsAt).getTime())
  return {
    unitPrice: earlyBirdValid ? Number(tier.earlyBirdPrice) : Number(tier.price || 0),
    isEarlyBird: earlyBirdValid,
  }
}

export default function CheckoutPage({ embedded = false }) {
  const { slug } = useParams()
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  const { removeItem } = useCart()
  const queryClient = useQueryClient()
  const { connected: socketLive, isFallbackPolling, liveAvailability } = useEventRoom(slug)
  const [referenceNowMs] = useState(() => Date.now())
  const [nowMs, setNowMs] = useState(() => Date.now())
  const wrapLayout = (node) => (embedded ? node : <PublicLayout>{node}</PublicLayout>)
  const fromCart = searchParams.get('fromCart') === '1'
  const prefillQty = Math.max(1, Math.min(20, Number(searchParams.get('qty') || 1)))
  const prefillPackageId = searchParams.get('packageId') || ''
  const prefillPackageName = searchParams.get('packageName') || ''
  const prefillCoupon = searchParams.get('coupon') || ''

  const eventQuery = useQuery({
    queryKey: ['public-event', slug],
    queryFn: async () => (await getPublicEvent(slug)).data.data,
    enabled: Boolean(slug),
    refetchInterval: isFallbackPolling ? 15_000 : false,
  })

  const configQuery = useQuery({
    queryKey: ['payments-config'],
    queryFn: async () => Boolean((await getPaymentsConfig()).data.data?.razorpayEnabled),
    staleTime: 5 * 60 * 1000,
  })

  const event = eventQuery.data || null
  const razorpayEnabled = Boolean(configQuery.data)

  useSeo({
    title: event ? `Checkout — ${event.title}` : 'Event Checkout',
    description: event
      ? `Complete your reservation and UPI/card payment for ${event.title}.`
      : 'Secure 10-minute seat hold and Razorpay checkout.',
    canonicalPath: slug ? `/checkout/${slug}` : '/checkout',
  })

  const [quantities, setQuantities] = useState({})
  const [attendee, setAttendee] = useState(() => ({
    name: user?.name || '',
    email: user?.email || '',
    phone: user?.phone || '',
    eventDate: '',
    venue: '',
    specialRequirements: '',
  }))
  const [couponInput, setCouponInput] = useState(prefillCoupon)
  const [appliedCoupon, setAppliedCoupon] = useState(null)
  const [couponFeedback, setCouponFeedback] = useState('')

  const [reservation, setReservation] = useState(null)
  const [paymentError, setPaymentError] = useState('')
  const [paymentSuccess, setPaymentSuccess] = useState('')
  const [manualUpiRef, setManualUpiRef] = useState('')
  const [manualProofFile, setManualProofFile] = useState(null)
  const [reserveError, setReserveError] = useState('')

  const activeHoldIso =
    reservation && reservation.status === 'pending' ? reservation.holdExpiresAt : null

  useEffect(() => {
    if (!activeHoldIso) return undefined
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [activeHoldIso])

  const ticketTypes = event?.ticketTypes || []
  const effectiveQuantities = (() => {
    if (Object.keys(quantities).length > 0) return quantities
    const matchedTier =
      (prefillPackageId &&
        ticketTypes.find(
          (t) =>
            String(t._id) === prefillPackageId ||
            String(t.name).toLowerCase() === prefillPackageId.toLowerCase(),
        )) ||
      (prefillPackageName &&
        ticketTypes.find(
          (t) => String(t.name).toLowerCase() === prefillPackageName.toLowerCase(),
        )) ||
      ticketTypes.find((t) => Number(t.availableSeats || 0) > 0)
    if (!matchedTier || Number(matchedTier.availableSeats || 0) <= 0) return {}
    const clampedQty = Math.min(prefillQty, Math.max(1, Number(matchedTier.availableSeats || 1)))
    return { [matchedTier._id]: clampedQty }
  })()

  const selectedItems = ticketTypes
    .map((tier) => {
      const qty = Math.max(0, Number(effectiveQuantities[tier._id] || 0))
      if (!qty) return null
      const { unitPrice, isEarlyBird } = getTierPrice(tier, referenceNowMs)
      return {
        ticketTypeId: tier._id,
        name: tier.name,
        quantity: qty,
        unitPrice,
        isEarlyBird,
        totalPrice: Math.round(unitPrice * qty * 100) / 100,
      }
    })
    .filter(Boolean)

  const totalSeats = selectedItems.reduce((sum, item) => sum + item.quantity, 0)
  const previewSubtotal =
    Math.round(selectedItems.reduce((sum, item) => sum + item.totalPrice, 0) * 100) / 100
  const previewDiscount =
    appliedCoupon && appliedCoupon.subtotal === previewSubtotal
      ? Number(appliedCoupon.discountAmount || 0)
      : 0
  const discountedSubtotal = Math.max(
    0,
    Math.round((previewSubtotal - previewDiscount) * 100) / 100,
  )
  const previewPlatformFee =
    discountedSubtotal > 0 ? Math.round(discountedSubtotal * 2) / 100 : 0
  const previewGst = previewPlatformFee > 0 ? Math.round(previewPlatformFee * 18) / 100 : 0
  const previewTotal =
    Math.round((discountedSubtotal + previewPlatformFee + previewGst) * 100) / 100

  const activePricing = reservation?.pricing || {
    currency: 'INR',
    subtotal: previewSubtotal,
    discountAmount: previewDiscount,
    platformFee: previewPlatformFee,
    gstAmount: previewGst,
    totalAmount: previewTotal,
    amountPaise: Math.round(previewTotal * 100),
    couponCode: appliedCoupon?.code || '',
  }

  const holdClock = formatTimer(reservation?.holdExpiresAt, nowMs)
  const holdExpired = Boolean(
    reservation && reservation.status === 'pending' && holdClock.expired,
  )

  const reserveMutation = useMutation({
    mutationFn: (payload) => reserveOrder(payload),
    onSuccess: (response) => {
      const resData = response.data.data
      setReserveError('')
      setPaymentError('')
      setPaymentSuccess(
        resData?.status === 'paid'
          ? 'Reservation confirmed! Your signed QR ticket passes are ready.'
          : '',
      )
      setNowMs(Date.now())
      setReservation(resData)
      if (resData?.status === 'paid') {
        if (fromCart || event?.publicId || slug) removeItem(event?.publicId || slug)
        queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
        queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
        queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      }
    },
    onError: (err) => {
      setReserveError(
        err.response?.data?.message || 'Could not hold seats right now. Please try again.',
      )
    },
  })

  const razorpayMutation = useMutation({
    mutationFn: async () => {
      await loadRazorpayCheckout()
      const orderRes = await createOrderRazorpayPayment({
        orderRef: reservation.orderRef,
        bookingRef: reservation.bookingRef,
        bookingAccessToken: reservation.bookingAccessToken,
      })
      return orderRes.data.data
    },
    onSuccess: (gwOrder) => {
      setPaymentError('')
      const checkout = new window.Razorpay({
        key: gwOrder.keyId,
        amount: gwOrder.amount,
        currency: gwOrder.currency || 'INR',
        name: 'Tickety',
        description: `${event?.title || 'Event'} · Order ${reservation.orderRef}`,
        order_id: gwOrder.orderId,
        prefill: {
          name: attendee.name || user?.name || '',
          email: attendee.email || user?.email || '',
          contact: attendee.phone || user?.phone || '',
        },
        // Prioritize UPI first in Razorpay checkout
        config: {
          display: {
            blocks: {
              upi: {
                name: 'Pay via UPI (Recommended)',
                instruments: [{ method: 'upi' }],
              },
            },
            sequence: ['block.upi'],
            preferences: { show_default_blocks: true },
          },
        },
        theme: { color: '#F2542D' },
        modal: {
          ondismiss: () => {
            setPaymentError(
              'Checkout was closed before payment completed. Your seat hold is still active — click Retry Payment below.',
            )
          },
        },
        handler: async (gwResponse) => {
          try {
            const verifyRes = await verifyOrderRazorpayPayment({
              orderRef: reservation.orderRef,
              bookingRef: reservation.bookingRef,
              bookingAccessToken: reservation.bookingAccessToken,
              ...gwResponse,
            })
            const updated = verifyRes.data.data
            setReservation((prev) => ({
              ...prev,
              status: 'paid',
              bookingStatus: updated.bookingStatus || 'confirmed',
              paymentStatus: updated.paymentStatus || 'fully_paid',
              holdExpiresAt: null,
            }))
            setPaymentError('')
            setPaymentSuccess(
              verifyRes.data.message || 'Payment verified! Your signed QR tickets are ready.',
            )
            if (fromCart || event?.publicId || slug) removeItem(event?.publicId || slug)
            queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
            queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
            queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
          } catch (err) {
            setPaymentError(
              err.response?.data?.message ||
                'Payment verification failed. Please retry or check your bank/UPI app.',
            )
          }
        },
      })
      checkout.on('payment.failed', (failure) => {
        setPaymentError(
          failure.error?.description ||
            'Payment declined or failed. Your hold remains active — retry with UPI or another card.',
        )
      })
      checkout.open()
    },
    onError: (err) => {
      setPaymentError(
        err.response?.data?.message || err.message || 'Unable to launch Razorpay checkout.',
      )
    },
  })

  const manualPayMutation = useMutation({
    mutationFn: () =>
      submitBookingPayment(
        reservation.bookingRef,
        manualUpiRef,
        reservation.bookingAccessToken,
        manualProofFile,
      ),
    onSuccess: (response) => {
      setPaymentError('')
      setManualProofFile(null)
      setReservation((prev) => (prev ? { ...prev, paymentStatus: 'submitted' } : prev))
      setPaymentSuccess(
        response.data.message ||
          'UPI reference submitted for verification. Track live approval status or open My Tickets.',
      )
      if (fromCart || event?.publicId || slug) removeItem(event?.publicId || slug)
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
    onError: (err) => {
      setPaymentError(err.response?.data?.message || 'Unable to submit UPI reference.')
    },
  })

  async function handleApplyPromo() {
    setCouponFeedback('')
    if (!couponInput.trim()) return
    try {
      const response = await validateCoupon({
        code: couponInput.trim(),
        subtotal: previewSubtotal,
        eventId: event?._id,
      })
      setAppliedCoupon({ ...response.data.data, subtotal: previewSubtotal })
      setCouponFeedback(response.data.message || 'Promo code applied.')
    } catch (err) {
      setAppliedCoupon(null)
      setCouponFeedback(err.response?.data?.message || 'Invalid or ineligible promo code.')
    }
  }

  function handleStepQty(tier, delta) {
    const current = Number(effectiveQuantities[tier._id] || 0)
    const maxAllowed = Math.min(20, Number(tier.availableSeats || 0))
    const next = Math.max(0, Math.min(maxAllowed, current + delta))
    setQuantities({ ...effectiveQuantities, [tier._id]: next })
  }

  function handleReserveSubmit(e) {
    e.preventDefault()
    setReserveError('')
    if (!selectedItems.length) {
      setReserveError('Choose at least one ticket tier before reserving.')
      return
    }
    const venueOptions = [...new Set([event.venue, ...(event.venues || [])].filter(Boolean))]
    reserveMutation.mutate({
      eventId: event._id,
      items: selectedItems.map((i) => ({ ticketTypeId: i.ticketTypeId, quantity: i.quantity })),
      name: (attendee.name || user?.name || '').trim(),
      email: (attendee.email || user?.email || '').trim(),
      phone: (attendee.phone || user?.phone || '').trim(),
      eventDate: attendee.eventDate || dateOnlyIndia(event.startDate),
      venue: attendee.venue || venueOptions[0] || '',
      specialRequirements: attendee.specialRequirements,
      ...(appliedCoupon?.code ? { couponCode: appliedCoupon.code } : {}),
    })
  }

  if (eventQuery.isLoading) {
    return wrapLayout(
      <div className="mx-auto max-w-6xl space-y-6 px-5 py-10">
        <Skeleton variant="text" className="h-8 w-64" />
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton variant="card" className="h-96" />
          <Skeleton variant="card" className="h-96" />
        </div>
      </div>,
    )
  }

  if (!event) {
    return wrapLayout(
      <div className="mx-auto max-w-4xl px-5 py-12">
        <EmptyState
          title="Event unavailable for checkout"
          description="This event may have ended or is no longer open for reservations."
          actionLabel="Browse events"
          actionHref={embedded || user?.role === 'customer' ? '/customer/explore' : '/events'}
        />
      </div>,
    )
  }

  const venueOptions = [...new Set([event.venue, ...(event.venues || [])].filter(Boolean))]
  const eventDate = event.startDate ? new Date(event.startDate) : new Date()
  const day = eventDate.toLocaleDateString('en-IN', { day: '2-digit', timeZone: 'Asia/Kolkata' })
  const monthYear = eventDate
    .toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    .toUpperCase()
  const backEventPath =
    embedded || user?.role === 'customer'
      ? `/customer/events/${encodeURIComponent(event.slug || event.publicId)}`
      : `/events/${encodeURIComponent(event.slug || event.publicId)}`

  return wrapLayout(
    <div className={embedded ? 'mx-auto max-w-6xl py-2' : 'mx-auto max-w-6xl px-5 py-8'}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={backEventPath}
            className="text-xs font-semibold text-[var(--color-accent)] no-underline hover:underline"
          >
            ← Back to event page
          </Link>
            <h1 className="font-display-wide mt-1 text-3xl font-extrabold tracking-tight">
              Checkout · {event.title}
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              {event.venue || event.city} · Seats held atomically for 10 minutes once reserved
            </p>
          </div>
          {reservation && reservation.status === 'pending' && (
            <div
              className={`rounded-[14px] border px-4 py-2.5 text-right ${
                holdExpired
                  ? 'border-[var(--color-danger)] bg-[var(--color-danger)]/10 text-[var(--color-danger)]'
                  : 'border-[var(--color-marigold)] bg-[var(--color-marigold)]/15 text-[var(--text-primary)]'
              }`}
              role="status"
            >
              <span className="block text-[10px] font-bold tracking-wider uppercase">
                {holdExpired ? 'Hold Expired' : '10-Min Seat Hold Timer'}
              </span>
              <strong className="font-mono text-xl font-extrabold tabular-nums">
                {holdClock.text}
              </strong>
            </div>
          )}
        </div>

        <div className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          {/* Left Column: Ticket Types + Attendee Form OR Active Payment Panel */}
          <div className="space-y-6">
            {!reservation ? (
              <form onSubmit={handleReserveSubmit} className="space-y-6">
                <Card padding="lg" className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display-wide text-xl font-bold">1. Choose Tickets</h2>
                    <Badge tone={socketLive ? 'success' : 'neutral'}>
                      {socketLive ? 'Live · ' : ''}
                      {liveAvailability?.availableSeats ?? event.availableSeats} event seats left
                    </Badge>
                  </div>
                  {!ticketTypes.length ? (
                    <p className="text-sm text-[var(--text-muted)]">
                      No active ticket tiers found for this event.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {ticketTypes.map((tier) => {
                        const qty = Number(effectiveQuantities[tier._id] || 0)
                        const { unitPrice, isEarlyBird } = getTierPrice(tier, referenceNowMs)
                        const tierAvailable = Number(tier.availableSeats || 0)
                        return (
                          <div
                            key={tier._id}
                            className="flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <strong className="font-display-wide text-base">{tier.name}</strong>
                                {isEarlyBird && <Badge tone="warning">Early Bird</Badge>}
                                {tierAvailable < 1 && <Badge tone="danger">Sold out</Badge>}
                              </div>
                              {tier.description && (
                                <p className="text-xs text-[var(--text-muted)]">{tier.description}</p>
                              )}
                              <div className="flex items-center gap-2 text-sm font-bold">
                                <span className="tabular-nums">
                                  {unitPrice === 0 ? 'Free' : formatInr(unitPrice)}
                                </span>
                                {isEarlyBird && Number(tier.price) > unitPrice && (
                                  <span className="text-xs font-normal text-[var(--text-muted)] line-through">
                                    {formatInr(tier.price)}
                                  </span>
                                )}
                                <span className="text-xs font-normal text-[var(--text-muted)]">
                                  · {tierAvailable} left
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`Remove one ${tier.name}`}
                                disabled={qty <= 0}
                                onClick={() => handleStepQty(tier, -1)}
                                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] font-bold disabled:opacity-40"
                              >
                                −
                              </button>
                              <span
                                className="w-8 text-center text-sm font-bold tabular-nums"
                                data-testid={`qty-${tier.name}`}
                              >
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Add one ${tier.name}`}
                                disabled={tierAvailable < 1 || qty >= Math.min(20, tierAvailable)}
                                onClick={() => handleStepQty(tier, 1)}
                                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] font-bold disabled:opacity-40"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </Card>

                <Card padding="lg" className="space-y-4">
                  <h2 className="font-display-wide text-xl font-bold">2. Attendee Details</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Attendee full name"
                      required
                      minLength={2}
                      maxLength={100}
                      value={attendee.name}
                      onChange={(e) => setAttendee({ ...attendee, name: e.target.value })}
                    />
                    <Input
                      label="Email address"
                      type="email"
                      required
                      value={attendee.email}
                      onChange={(e) => setAttendee({ ...attendee, email: e.target.value })}
                    />
                    <Input
                      label="Indian mobile number"
                      placeholder="9876543210"
                      required
                      pattern="^(?:\+91[\-\s]?)?[6-9]\d{9}$"
                      value={attendee.phone}
                      onChange={(e) => setAttendee({ ...attendee, phone: e.target.value })}
                    />
                    <Input
                      label="Event date"
                      type="date"
                      value={attendee.eventDate || dateOnlyIndia(event.startDate)}
                      min={dateOnlyIndia(event.startDate)}
                      max={dateOnlyIndia(event.endDate)}
                      onChange={(e) => setAttendee({ ...attendee, eventDate: e.target.value })}
                    />
                  </div>
                  {venueOptions.length > 1 && (
                    <Select
                      label="Venue"
                      value={attendee.venue || venueOptions[0]}
                      onChange={(e) => setAttendee({ ...attendee, venue: e.target.value })}
                    >
                      {venueOptions.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Textarea
                    label="Special requirements (optional)"
                    rows={2}
                    maxLength={500}
                    value={attendee.specialRequirements}
                    onChange={(e) =>
                      setAttendee({ ...attendee, specialRequirements: e.target.value })
                    }
                  />
                </Card>

                <Card padding="lg" className="space-y-3">
                  <h2 className="font-display-wide text-xl font-bold">3. Promo Code</h2>
                  <div className="flex flex-wrap gap-2">
                    <div className="min-w-[200px] flex-1">
                      <Input
                        aria-label="Promo code"
                        placeholder="Enter promo code (e.g. WELCOME10)"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      />
                    </div>
                    <Button type="button" variant="outline" onClick={handleApplyPromo}>
                      Apply promo
                    </Button>
                  </div>
                  {couponFeedback && (
                    <p
                      className={`text-xs font-semibold ${
                        appliedCoupon ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'
                      }`}
                    >
                      {couponFeedback}
                    </p>
                  )}
                </Card>

                {reserveError && (
                  <p
                    className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
                    role="alert"
                  >
                    {reserveError}
                  </p>
                )}

                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={reserveMutation.isPending || totalSeats < 1}
                >
                  {reserveMutation.isPending
                    ? 'Reserving seats...'
                    : previewTotal === 0
                      ? 'Confirm Free Reservation'
                      : `Reserve ${totalSeats} Seat${totalSeats > 1 ? 's' : ''} · Hold for 10 min`}
                </Button>
              </form>
            ) : (
              <Card padding="lg" className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Badge tone={reservation.status === 'paid' ? 'success' : 'warning'}>
                      {reservation.status === 'paid' ? 'PAID & CONFIRMED' : 'SEAT HOLD ACTIVE'}
                    </Badge>
                    <h2 className="font-display-wide mt-2 text-2xl font-bold">
                      {reservation.status === 'paid'
                        ? 'Tickets Issued!'
                        : holdExpired
                          ? 'Your 10-minute hold expired'
                          : 'Complete UPI / Card Payment'}
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    Order: {reservation.orderRef}
                  </span>
                </div>

                {paymentSuccess && (
                  <div
                    className="rounded-xl border border-[var(--color-success)]/40 bg-[var(--color-success)]/10 p-4 text-sm font-semibold text-[var(--color-success)]"
                    role="status"
                  >
                    {paymentSuccess}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link
                        to="/bookings"
                        className="rounded-lg bg-[var(--color-success)] px-4 py-2 text-xs font-bold text-[#FFFFFF] no-underline"
                      >
                        Open My Tickets &amp; QR Passes →
                      </Link>
                      <Link
                        to="/track-orders"
                        className="rounded-lg bg-[#14121A] px-4 py-2 text-xs font-bold text-[#FFFFFF] no-underline"
                      >
                        Track Order →
                      </Link>
                      <Link
                        to={`/bookings/${encodeURIComponent(reservation.bookingRef)}`}
                        className="rounded-lg border border-[var(--color-success)] px-4 py-2 text-xs font-bold text-[var(--color-success)] no-underline"
                      >
                        View Booking Summary
                      </Link>
                    </div>
                  </div>
                )}

                {paymentError && (
                  <div
                    className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 p-4 text-sm font-semibold text-[var(--color-danger)]"
                    role="alert"
                  >
                    {paymentError}
                  </div>
                )}

                {reservation.status === 'pending' && holdExpired && (
                  <div className="space-y-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-quiet)] p-4">
                    <p className="text-sm text-[var(--text-muted)]">
                      Reserved seats were released back to inventory when the 10-minute timer ended.
                    </p>
                    <Button
                      type="button"
                      onClick={() => {
                        setReservation(null)
                        setPaymentError('')
                      }}
                    >
                      Start fresh reservation
                    </Button>
                  </div>
                )}

                {reservation.status === 'pending' && !holdExpired && (
                  <div className="space-y-4">
                    {razorpayEnabled ? (
                      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4">
                        <p className="text-xs font-semibold text-[var(--text-muted)]">
                          UPI-first Razorpay checkout (PhonePe, Google Pay, BHIM, or Cards/Netbanking)
                        </p>
                        <Button
                          type="button"
                          size="lg"
                          className="w-full"
                          disabled={razorpayMutation.isPending}
                          onClick={() => razorpayMutation.mutate()}
                        >
                          {razorpayMutation.isPending
                            ? 'Opening Razorpay UPI...'
                            : paymentError
                              ? `Retry Payment · ${formatInr(activePricing.totalAmount)}`
                              : `Pay ${formatInr(activePricing.totalAmount)} via UPI / Card`}
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4">
                        <p className="text-xs text-[var(--text-muted)]">
                          Razorpay test keys are not active on this server. Submit a UPI transaction
                          reference to complete your hold.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <div className="min-w-[200px] flex-1">
                            <Input
                              aria-label="UPI transaction reference"
                              placeholder="Enter UPI UTR / reference"
                              value={manualUpiRef}
                              onChange={(e) => setManualUpiRef(e.target.value)}
                            />
                          </div>
                          <Button
                            type="button"
                            disabled={manualPayMutation.isPending || manualUpiRef.trim().length < 4}
                            onClick={() => manualPayMutation.mutate()}
                          >
                            {manualPayMutation.isPending ? 'Submitting...' : 'Submit UPI Ref'}
                          </Button>
                        </div>
                        <label className="block space-y-1 text-xs text-[var(--text-muted)]">
                          <span>Payment proof image (optional, max 5 MB)</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            onChange={(e) => setManualProofFile(e.target.files?.[0] || null)}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            )}
          </div>

          {/* Right Column: Ticket Stub Summary + INR Price Breakdown */}
          <div className="lg:sticky lg:top-24">
            <TicketCard
              eyebrow={reservation ? `Order ${reservation.orderRef}` : 'Order Summary'}
              title={event.title}
              badge={reservation?.status === 'paid' ? 'CONFIRMED' : `${totalSeats || 0} SEATS`}
              stubLeftLabel="Event Date"
              stubLeftValue={`${day} ${monthYear}`}
              stubCenterLabel="Booking Ref"
              stubCenterValue={reservation?.bookingRef || 'PENDING'}
              stubRightLabel="Total INR"
              stubRightValue={formatInr(activePricing.totalAmount)}
              torn={reservation?.status === 'paid'}
              statusBanner={
                <span>
                  {reservation?.status === 'pending' && !holdExpired
                    ? `Expires in ${holdClock.text}`
                    : reservation?.status === 'paid'
                      ? 'Payment verified · QR pass ready'
                      : 'GST & platform fee included before payment'}
                </span>
              }
            >
              <div className="space-y-4 text-sm">
                <div className="space-y-1.5 border-b border-dashed border-[var(--border-strong)] pb-3">
                  {(reservation?.items || selectedItems).length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No tickets selected yet.</p>
                  ) : (
                    (reservation?.items || selectedItems).map((item) => (
                      <div
                        key={item.ticketTypeId || item.ticketType || item.name}
                        className="flex items-center justify-between text-xs"
                      >
                        <span>
                          {item.name} × {item.quantity}
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatInr(item.totalPrice)}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[var(--text-muted)]">Subtotal</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatInr(activePricing.subtotal)}
                    </dd>
                  </div>
                  {Number(activePricing.discountAmount) > 0 && (
                    <div className="flex justify-between text-[var(--color-success)]">
                      <dt>
                        Promo discount
                        {activePricing.couponCode ? ` (${activePricing.couponCode})` : ''}
                      </dt>
                      <dd className="font-semibold tabular-nums">
                        − {formatInr(activePricing.discountAmount)}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <dt className="text-[var(--text-muted)]">Platform convenience fee (2%)</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatInr(activePricing.platformFee)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--text-muted)]">GST (18% on platform fee)</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatInr(activePricing.gstAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-[var(--border-strong)] pt-2.5 text-base font-extrabold">
                    <dt>Total Payable</dt>
                    <dd className="text-[var(--color-accent)] tabular-nums">
                      {formatInr(activePricing.totalAmount)}
                    </dd>
                  </div>
                </dl>

                {event.cancellationPolicy && (
                  <p className="rounded-lg bg-[var(--surface-quiet)] p-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
                    <strong className="block text-[var(--text-primary)]">Refund policy</strong>
                    {event.cancellationPolicy}
                  </p>
                )}
              </div>
            </TicketCard>
          </div>
        </div>
      </div>
  )
}
