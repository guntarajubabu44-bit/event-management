import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import EmptyState from '../../components/ui/EmptyState'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import StatusBadge from '../../components/ui/StatusBadge'
import Tabs from '../../components/ui/Tabs'
import TicketCard from '../../components/ui/TicketCard'
import { escapeHtml, money } from '../../lib/format'
import { Button, Can, Modal } from '../../shared/ui'
import { WalletPassModal } from './WalletPassModal'
import {
  createRazorpayOrder,
  getPaymentsConfig,
  loadRazorpayCheckout,
  submitBookingPayment,
  verifyRazorpayPayment,
} from '../checkout/api'
import { cancelBooking, downloadBookingInvoiceBlob, downloadTicketPdfBlob, getBookingHistory, getMyTickets } from './api'

const paymentLabels = {
  pending: 'Awaiting payment',
  advance_pending: 'Advance pending',
  advance_paid: 'Advance paid',
  submitted: 'Submitted for verification',
  partially_paid: 'Partially paid',
  fully_paid: 'Fully paid',
  failed: 'Payment failed',
  refunded: 'Refunded',
}

function printBookingReceipt(booking) {
  const rows = [
    ['Booking ID', booking.bookingRef],
    ['Customer', `${booking.name} · ${booking.email} · ${booking.phone}`],
    ['Event', booking.event?.title],
    [
      'Date',
      new Date(booking.eventDate || booking.event?.startDate || booking.createdAt).toLocaleString(
        'en-IN',
      ),
    ],
    ['Venue', booking.venue || booking.event?.venue || booking.event?.city],
    ['Package', booking.packageName || 'Standard'],
    ['Services', booking.selectedServices?.map((service) => service.name).join(', ') || 'None'],
    ...(booking.couponCode
      ? [
          ['Coupon', booking.couponCode],
          ['Discount', money(booking.discountAmount)],
        ]
      : []),
    ['Booking status', booking.bookingStatus],
    ['Payment status', booking.paymentStatus],
    ['Total amount', money(booking.totalAmount)],
    ['Advance paid', money(booking.advancePaid)],
    ['Balance due', money(booking.remainingAmount)],
  ]
  const receipt = window.open('', '_blank', 'width=760,height=820')
  if (!receipt) return
  receipt.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>Booking ${escapeHtml(booking.bookingRef)}</title><style>body{font:16px Arial,sans-serif;color:#1E1B4B;margin:40px}main{max-width:680px;margin:auto;border:2px solid #1E1B4B;border-radius:18px;padding:36px}h1{color:#C2185B}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:12px;border-bottom:1px solid #e2e0ef}th{color:#524f7a;width:38%}@media print{body{margin:0}main{border:0}}</style></head><body><main><h1>Tickety booking receipt</h1><table>${rows.map(([key, value]) => `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}</table><p>Print this page or choose Save as PDF in the print dialog.</p></main><script>window.onload=()=>window.print()</script></body></html>`,
  )
  receipt.document.close()
}

function BookingHistory() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [scopeTab, setScopeTab] = useState('upcoming')
  const [error, setError] = useState('')
  const [retryBooking, setRetryBooking] = useState(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [busyRef, setBusyRef] = useState('')
  const [downloadingCode, setDownloadingCode] = useState('')
  const [walletTicket, setWalletTicket] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancelReason, setCancelReason] = useState('')
  const [paymentReferences, setPaymentReferences] = useState({})
  const [paymentProofFiles, setPaymentProofFiles] = useState({})
  const [referenceNowMs] = useState(() => Date.now())

  const bookingsQuery = useQuery({
    queryKey: ['bookings-history', page],
    queryFn: async () => (await getBookingHistory({ page, limit: 20 })).data,
    placeholderData: keepPreviousData,
  })

  const ticketsQuery = useQuery({
    queryKey: ['my-tickets'],
    queryFn: async () => (await getMyTickets({ limit: 50 })).data.data || [],
    enabled: user?.role === 'customer',
  })

  const paymentConfigQuery = useQuery({
    queryKey: ['payments-config'],
    queryFn: async () => Boolean((await getPaymentsConfig()).data.data?.razorpayEnabled),
    staleTime: 5 * 60 * 1000,
  })

  const bookings = useMemo(() => bookingsQuery.data?.data || [], [bookingsQuery.data])
  const issuedTickets = useMemo(() => ticketsQuery.data || [], [ticketsQuery.data])
  const pagination = bookingsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const loading = bookingsQuery.isLoading
  const razorpayEnabled = Boolean(paymentConfigQuery.data)
  const displayError = error || bookingsQuery.error?.response?.data?.message || ''

  const ticketsByBookingRef = useMemo(() => {
    const map = new Map()
    for (const t of issuedTickets) {
      const ref = t.booking?.bookingRef
      if (!ref) continue
      if (!map.has(ref)) map.set(ref, [])
      map.get(ref).push(t)
    }
    return map
  }, [issuedTickets])

  const filtered = useMemo(() => {
    return bookings.filter((booking) => {
      const eventDateMs = new Date(
        booking.eventDate || booking.event?.startDate || booking.createdAt,
      ).getTime()
      const isCancelledOrRefunded = [
        'cancelled',
        'refunded',
        'rejected',
        'cancellation_requested',
      ].includes(booking.bookingStatus)
      const isPast =
        !isCancelledOrRefunded && (eventDateMs < referenceNowMs || booking.bookingStatus === 'completed')
      const isUpcoming = !isCancelledOrRefunded && !isPast

      const matchesTab =
        scopeTab === 'all' ||
        (scopeTab === 'upcoming' && isUpcoming) ||
        (scopeTab === 'past' && isPast) ||
        (scopeTab === 'cancelled' && isCancelledOrRefunded)

      const matchesQuery = `${booking.bookingRef} ${booking.name} ${booking.event?.title || ''} ${booking.event?.city || ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase())

      const matchesStatus =
        status === 'all' ||
        booking.bookingStatus === status ||
        (status === 'payment_due' &&
          ['pending', 'partially_paid', 'failed'].includes(booking.paymentStatus))

      return matchesTab && matchesQuery && matchesStatus
    })
  }, [bookings, scopeTab, query, status, referenceNowMs])

  const tabCounts = useMemo(() => {
    let upcoming = 0
    let past = 0
    let cancelled = 0
    for (const b of bookings) {
      const dateMs = new Date(b.eventDate || b.event?.startDate || b.createdAt).getTime()
      if (['cancelled', 'refunded', 'rejected', 'cancellation_requested'].includes(b.bookingStatus)) {
        cancelled += 1
      } else if (dateMs < referenceNowMs || b.bookingStatus === 'completed') {
        past += 1
      } else {
        upcoming += 1
      }
    }
    return { upcoming, past, cancelled, all: bookings.length }
  }, [bookings, referenceNowMs])

  const cancelMutation = useMutation({
    mutationFn: ({ bookingRef, reason }) => cancelBooking(bookingRef, reason),
    onSuccess: () => {
      setCancelTarget(null)
      setCancelReason('')
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
    },
    onError: (requestError) => {
      setError(requestError.response?.data?.message || 'Unable to cancel this booking.')
    },
    onSettled: () => setBusyRef(''),
  })

  const manualPaymentMutation = useMutation({
    mutationFn: ({ bookingRef, reference, proofFile }) =>
      submitBookingPayment(bookingRef, reference, undefined, proofFile),
    onSuccess: (_, vars) => {
      setPaymentReferences((current) => ({ ...current, [vars.bookingRef]: '' }))
      setPaymentProofFiles((current) => ({ ...current, [vars.bookingRef]: null }))
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
    },
    onError: (requestError) => {
      setError(requestError.response?.data?.message || 'Unable to submit this payment reference.')
    },
    onSettled: () => setBusyRef(''),
  })

  function cancel(booking) {
    setError('')
    setCancelReason('')
    setCancelTarget(booking)
  }

  function confirmCancelBooking() {
    if (!cancelTarget) return
    setBusyRef(cancelTarget.bookingRef)
    setError('')
    cancelMutation.mutate({ bookingRef: cancelTarget.bookingRef, reason: cancelReason })
  }

  async function handleDownloadPdf(ticketCode) {
    setDownloadingCode(ticketCode)
    setError('')
    try {
      const response = await downloadTicketPdfBlob(ticketCode)
      const blobUrl = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }))
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = `${ticketCode}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(blobUrl)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to download ticket PDF.')
    } finally {
      setDownloadingCode('')
    }
  }

  async function payBalance(booking) {
    setBusyRef(booking.bookingRef)
    setError('')
    setRetryBooking(null)
    try {
      const result = await createRazorpayOrder(booking.bookingRef)
      await loadRazorpayCheckout()
      const order = result.data.data
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'Tickety',
        description: booking.event?.title || `Booking ${booking.bookingRef}`,
        order_id: order.orderId,
        prefill: { name: booking.name, email: booking.email, contact: booking.phone },
        theme: { color: '#C2185B' },
        handler: async (details) => {
          try {
            await verifyRazorpayPayment(booking.bookingRef, undefined, details)
            setRetryBooking(null)
            queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
            queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
          } catch (requestError) {
            setError(
              requestError.response?.data?.message ||
                'Payment was received but could not be verified. Contact the organizer.',
            )
            setRetryBooking(booking)
          }
        },
      })
      checkout.on('payment.failed', (details) => {
        setError(details.error?.description || 'Payment failed. Please retry checkout.')
        setRetryBooking(booking)
      })
      checkout.open()
    } catch (requestError) {
      setError(
        requestError.response?.data?.message || requestError.message || 'Unable to start payment.',
      )
      setRetryBooking(booking)
    } finally {
      setBusyRef('')
    }
  }

  function submitManualPayment(event, booking) {
    event.preventDefault()
    setBusyRef(booking.bookingRef)
    setError('')
    manualPaymentMutation.mutate({
      bookingRef: booking.bookingRef,
      reference: paymentReferences[booking.bookingRef] || '',
      proofFile: paymentProofFiles[booking.bookingRef],
    })
  }

  async function handleDownloadInvoice(bookingRef) {
    setDownloadingCode(`inv-${bookingRef}`)
    setError('')
    try {
      const response = await downloadBookingInvoiceBlob(bookingRef)
      const blobUrl = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }))
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = `INV-${bookingRef}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(blobUrl)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to download GST invoice.')
    } finally {
      setDownloadingCode('')
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-5 py-8 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
            {user?.role === 'customer' ? 'Your ticket wallet' : 'Bookings'}
          </p>
          <h1 className="font-display-wide mt-1 text-3xl font-extrabold tracking-tight md:text-4xl">
            {user?.role === 'customer' ? 'My tickets & bookings' : 'Booking history'}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            View upcoming and past passes, signed QR codes, downloadable PDFs, and refund status.
          </p>
        </div>
        <Link
          className="rounded-full bg-rani px-5 py-2.5 text-xs font-bold text-white no-underline hover:bg-rani-hover"
          to={user?.role === 'customer' ? '/customer/explore' : '/explore'}
        >
          Explore events →
        </Link>
      </div>

      {/* Upcoming / Past / Cancelled Tabs */}
      {!loading && bookings.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <Tabs
            activeTab={scopeTab}
            onChange={setScopeTab}
            tabs={[
              { id: 'upcoming', label: 'Upcoming', count: tabCounts.upcoming },
              { id: 'past', label: 'Past', count: tabCounts.past },
              { id: 'cancelled', label: 'Cancelled & Refunds', count: tabCounts.cancelled },
              { id: 'all', label: 'All', count: tabCounts.all },
            ]}
          />

          <div className="flex flex-wrap gap-2.5">
            <input
              aria-label="Search bookings"
              placeholder="Search ref, event, or city"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <select
              aria-label="Filter bookings by status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="all">All statuses</option>
              <option value="payment_due">Payment due</option>
              <option value="confirmed">Confirmed</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>
      )}

      {loading && <Loader />}
      {displayError && (
        <div
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rani/35 bg-rani/10 px-4 py-3 text-sm font-semibold text-rani"
          role="alert"
        >
          <span>{displayError}</span>
          {retryBooking && (
            <button
              type="button"
              onClick={() => payBalance(retryBooking)}
              className="cursor-pointer rounded-lg bg-rani px-3.5 py-1.5 text-xs font-bold text-white"
            >
              Retry payment
            </button>
          )}
        </div>
      )}

      {!loading && !displayError && !bookings.length && (
        <div className="mt-8">
          <EmptyState
            title="No tickets yet"
            description="Explore upcoming concerts, comedy nights, and workshops to reserve your first ticket stub."
            action={
              <Link
                className="inline-block rounded-xl bg-rani px-5 py-2.5 text-xs font-bold text-white no-underline"
                to="/explore"
              >
                Explore events
              </Link>
            }
          />
        </div>
      )}

      {!loading && !displayError && bookings.length > 0 && !filtered.length && (
        <p className="mt-6 text-sm text-[var(--text-muted)]">
          No tickets or bookings match this tab or filter.
        </p>
      )}

      {/* Ticket Stub Cards Grid */}
      {!!filtered.length && (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {filtered.map((booking) => {
            const eventDate = new Date(
              booking.eventDate || booking.event?.startDate || booking.createdAt,
            )
            const day = eventDate.toLocaleDateString('en-IN', {
              day: '2-digit',
              timeZone: 'Asia/Kolkata',
            })
            const monthYear = eventDate
              .toLocaleDateString('en-IN', {
                month: 'short',
                year: 'numeric',
                timeZone: 'Asia/Kolkata',
              })
              .toUpperCase()
            const tickets = ticketsByBookingRef.get(booking.bookingRef) || []
            const isTorn = booking.bookingStatus === 'confirmed' || booking.paymentStatus === 'fully_paid'
            const refundState =
              booking.bookingStatus === 'refunded' || booking.paymentStatus === 'refunded'
                ? 'Refund processed'
                : booking.bookingStatus === 'cancellation_requested'
                  ? 'Cancellation requested · Refund under review'
                  : booking.bookingStatus === 'cancelled'
                    ? booking.advancePaid > 0
                      ? 'Cancelled · Refund pending'
                      : 'Cancelled'
                    : null

            return (
              <div key={booking._id} className="min-w-0 space-y-4">
                <TicketCard
                  eyebrow={`${booking.packageName || 'Standard Pass'} · ${booking.quantity} seat${
                    booking.quantity > 1 ? 's' : ''
                  }`}
                  title={booking.event?.title || 'Event Pass'}
                  badge={booking.bookingStatus.replaceAll('_', ' ')}
                  stubLeftLabel="Event Date"
                  stubLeftValue={`${day} ${monthYear}`}
                  stubCenterLabel="Booking Ref"
                  stubCenterValue={booking.bookingRef}
                  stubRightLabel={
                    Number(booking.remainingAmount) > 0 ? 'Balance Due' : 'Total Paid'
                  }
                  stubRightValue={
                    Number(booking.remainingAmount) > 0
                      ? money(booking.remainingAmount)
                      : money(booking.totalAmount)
                  }
                  torn={isTorn}
                  statusBanner={
                    refundState ? (
                      <span className="text-rani">{refundState}</span>
                    ) : (
                      <span>
                        Payment: {paymentLabels[booking.paymentStatus] || booking.paymentStatus}
                      </span>
                    )
                  }
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span className="min-w-0 break-words">
                        {booking.venue || booking.event?.venue || booking.event?.city || 'Venue TBD'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={booking.bookingStatus} />
                        <StatusBadge status={booking.paymentStatus} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-xs sm:grid-cols-3">
                      <div>
                        <span className="block text-[10px] text-[var(--text-muted)] uppercase">
                          Total
                        </span>
                        <strong>{money(booking.totalAmount)}</strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-muted)] uppercase">
                          Paid
                        </span>
                        <strong className="text-peacock">{money(booking.advancePaid)}</strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-muted)] uppercase">
                          Due
                        </span>
                        <strong>{money(booking.remainingAmount)}</strong>
                      </div>
                    </div>

                    {refundState && (
                      <div className="rounded-lg border border-rani/30 bg-rani/10 px-3 py-2 text-xs font-semibold text-rani">
                        {refundState}
                        {booking.cancellationReason ? ` — ${booking.cancellationReason}` : ''}
                      </div>
                    )}

                    {/* Signed QR Code Passes & PDF Download */}
                    {tickets.length > 0 && (
                      <div className="space-y-2.5 border-t border-dashed border-[var(--border-strong)] pt-3">
                        <p className="text-[11px] font-bold tracking-wider text-[var(--text-muted)] uppercase">
                          Issued Entry QR Passes ({tickets.length})
                        </p>
                        <div className="grid gap-3">
                          {tickets.map((ticket) => (
                            <div
                              key={ticket._id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3"
                            >
                              <div className="flex items-center gap-3">
                                {ticket.qrDataUrl && (
                                  <img
                                    src={ticket.qrDataUrl}
                                    alt={`Signed QR for ${ticket.ticketCode}`}
                                    className="h-20 w-20 rounded-lg border border-ink/15 bg-paper p-1"
                                  />
                                )}
                                <div className="space-y-1 text-xs">
                                  <strong className="block font-mono text-[var(--text-primary)]">
                                    {ticket.ticketCode}
                                  </strong>
                                  <span className="block text-[var(--text-muted)]">
                                    Holder: {ticket.holderName}
                                  </span>
                                  <span className="inline-block rounded bg-ink px-2 py-0.5 font-mono text-[10px] text-marigold">
                                    SIG: {ticket.qrSignature}
                                  </span>
                                  <span className="ml-2 text-[11px] font-bold text-peacock uppercase">
                                    {ticket.status.replaceAll('_', ' ')}
                                  </span>
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => setWalletTicket(ticket)}
                                  className="cursor-pointer rounded-lg border border-ink/25 bg-[var(--surface-card)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-rani"
                                >
                                  Wallet pass
                                </button>
                                <button
                                  type="button"
                                  disabled={downloadingCode === ticket.ticketCode}
                                  onClick={() => handleDownloadPdf(ticket.ticketCode)}
                                  className="cursor-pointer rounded-lg bg-ink px-3.5 py-2 text-xs font-bold text-paper hover:bg-ink/90 disabled:opacity-50"
                                >
                                  {downloadingCode === ticket.ticketCode
                                    ? 'Generating PDF...'
                                    : 'Download PDF'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Action Row */}
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-semibold">
                      <Link
                        className="text-ink no-underline hover:text-rani"
                        to={`/bookings/${encodeURIComponent(booking.bookingRef)}`}
                      >
                        View booking
                      </Link>
                      <Link
                        className="text-[var(--color-accent)] no-underline hover:underline"
                        to="/track-orders"
                      >
                        Track order →
                      </Link>
                      {booking.event?.publicId && (
                        <Link
                          className="text-[var(--text-muted)] no-underline hover:text-ink"
                          to={
                            user?.role === 'customer'
                              ? `/customer/events/${booking.event.publicId}`
                              : `/public/events/${booking.event.publicId}`
                          }
                        >
                          View event
                        </Link>
                      )}
                      <button
                        type="button"
                        className="cursor-pointer text-ink hover:text-rani"
                        onClick={() => printBookingReceipt(booking)}
                      >
                        Download receipt
                      </button>
                      <button
                        type="button"
                        disabled={downloadingCode === `inv-${booking.bookingRef}`}
                        className="cursor-pointer text-peacock hover:underline disabled:opacity-50"
                        onClick={() => handleDownloadInvoice(booking.bookingRef)}
                      >
                        {downloadingCode === `inv-${booking.bookingRef}`
                          ? 'Generating invoice...'
                          : 'GST Invoice (PDF)'}
                      </button>

                      <Can role="customer">
                        {razorpayEnabled &&
                          Number(booking.remainingAmount) > 0 &&
                          !['cancelled', 'refunded', 'completed'].includes(
                            booking.bookingStatus,
                          ) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              loading={busyRef === booking.bookingRef}
                              onClick={() => payBalance(booking)}
                            >
                              {busyRef === booking.bookingRef
                                ? 'Opening checkout...'
                                : 'Pay remaining amount'}
                            </Button>
                          )}

                        {!['cancelled', 'refunded', 'completed', 'rejected', 'cancellation_requested'].includes(
                          booking.bookingStatus,
                        ) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            loading={busyRef === booking.bookingRef}
                            disabled={booking.refundPreview?.allowCancellation === false}
                            disabledReason={
                              booking.refundPreview?.allowCancellation === false
                                ? booking.refundPreview?.policyText ||
                                  'Cancellation is closed by event policy or cutoff.'
                                : ''
                            }
                            onClick={() => cancel(booking)}
                          >
                            {busyRef === booking.bookingRef
                              ? 'Cancelling...'
                              : Number(booking.advancePaid) > 0
                                ? 'Cancel / Refund'
                                : 'Cancel booking'}
                          </Button>
                        )}
                      </Can>
                    </div>

                    {/* Manual UPI / Cash Follow-up Form if balance pending */}
                    {user?.role === 'customer' &&
                      ['upi', 'cash'].includes(booking.paymentMethod) &&
                      Number(booking.remainingAmount) > 0 &&
                      !booking.manualPaymentPending &&
                      !['cancelled', 'refunded', 'completed'].includes(booking.bookingStatus) && (
                        <form
                          onSubmit={(event) => submitManualPayment(event, booking)}
                          className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5 text-xs"
                        >
                          <p className="font-bold text-[var(--text-primary)]">
                            {booking.advancePaid > 0
                              ? 'Submit balance payment reference'
                              : 'Submit advance payment reference'}
                          </p>
                          {booking.paymentMethod === 'upi' &&
                            booking.paymentInstructions?.accounts?.map((account, index) => (
                              <div
                                className="flex justify-between rounded bg-[var(--surface-card)] px-2.5 py-1.5 font-mono"
                                key={`${account.provider}-${index}`}
                              >
                                <strong>{account.label || account.provider}</strong>
                                <span>{account.value}</span>
                              </div>
                            ))}
                          <div className="flex gap-2">
                            <input
                              aria-label={`Transaction reference for ${booking.bookingRef}`}
                              placeholder="Enter UPI / receipt reference"
                              value={paymentReferences[booking.bookingRef] || ''}
                              onChange={(event) =>
                                setPaymentReferences((current) => ({
                                  ...current,
                                  [booking.bookingRef]: event.target.value,
                                }))
                              }
                              required
                              minLength="4"
                              maxLength="160"
                              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
                            />
                            <button
                              className="cursor-pointer rounded-lg bg-rani px-3.5 py-2 text-xs font-bold text-white"
                              type="submit"
                              disabled={busyRef === booking.bookingRef}
                            >
                              {busyRef === booking.bookingRef ? 'Sending...' : 'Send for verification'}
                            </button>
                          </div>
                          {booking.paymentMethod === 'upi' ? (
                            <label className="block space-y-1 text-xs text-[var(--text-muted)]">
                              <span>Payment proof image (optional, max 5 MB)</span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/gif"
                                onChange={(event) =>
                                  setPaymentProofFiles((current) => ({
                                    ...current,
                                    [booking.bookingRef]: event.target.files?.[0] || null,
                                  }))
                                }
                              />
                            </label>
                          ) : null}
                        </form>
                      )}

                    {user?.role === 'customer' && booking.manualPaymentPending && (
                      <p className="text-xs font-semibold text-peacock">
                        A payment reference is waiting for organizer verification.
                      </p>
                    )}
                  </div>
                </TicketCard>
              </div>
            )
          })}
        </div>
      )}

      {!loading && pagination.totalPages > 1 && (
        <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
      )}

      <WalletPassModal
        ticket={walletTicket}
        onClose={() => setWalletTicket(null)}
        onDownloadPdf={handleDownloadPdf}
        downloadingCode={downloadingCode}
      />

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel ${cancelTarget?.bookingRef || 'booking'}`}
      >
        {cancelTarget && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4 text-xs">
              <p className="font-bold text-[var(--text-primary)]">Event Cancellation & Refund Policy</p>
              <p className="mt-1 leading-relaxed text-[var(--text-muted)]">
                {cancelTarget.refundPreview?.policyText ||
                  cancelTarget.event?.cancellationPolicy ||
                  'Standard event cancellation policy applies.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--border-strong)] pt-2.5">
                <span className="text-[var(--text-muted)]">
                  Paid amount: <strong>{money(cancelTarget.advancePaid)}</strong>
                </span>
                <span className="font-bold text-[var(--color-accent)]">
                  Eligible refund: {money(cancelTarget.refundPreview?.eligibleRefundAmount ?? 0)}
                  {cancelTarget.refundPreview?.refundPercent
                    ? ` (${cancelTarget.refundPreview.refundPercent}%)`
                    : ''}
                </span>
              </div>
            </div>

            <label className="block text-xs font-semibold text-[var(--text-muted)]">
              Cancellation reason (optional)
              <input
                type="text"
                value={cancelReason}
                maxLength={300}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Plans changed"
                className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </label>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
                Keep booking
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={cancelMutation.isPending || cancelTarget.refundPreview?.allowCancellation === false}
                onClick={confirmCancelBooking}
              >
                {cancelMutation.isPending
                  ? 'Processing...'
                  : Number(cancelTarget.refundPreview?.eligibleRefundAmount || 0) > 0
                    ? 'Confirm Cancel & Refund'
                    : 'Confirm Cancellation'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </main>
  )
}

export default BookingHistory
