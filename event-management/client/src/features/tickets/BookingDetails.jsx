import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import StatusBadge from '../../components/ui/StatusBadge'
import TicketCard from '../../components/ui/TicketCard'
import { money } from '../../lib/format'
import { Button, Can, Modal, useToast } from '../../shared/ui'
import { WalletPassModal } from './WalletPassModal'
import { cancelBooking, downloadBookingInvoiceBlob, downloadTicketPdfBlob, getBookingDetails, getMyTickets } from './api'
import { OrderStatusStepper } from './OrderTracker'

function BookingDetails() {
  const { bookingRef } = useParams()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [downloadingCode, setDownloadingCode] = useState('')
  const [walletTicket, setWalletTicket] = useState(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  const bookingQuery = useQuery({
    queryKey: ['booking-detail', bookingRef],
    queryFn: async () => (await getBookingDetails(bookingRef)).data.data,
  })

  const ticketsQuery = useQuery({
    queryKey: ['my-tickets'],
    queryFn: async () => (await getMyTickets({ limit: 50 })).data.data || [],
  })

  const cancelMutation = useMutation({
    mutationFn: () => cancelBooking(bookingRef, cancelReason),
    onSuccess: (response) => {
      setCancelOpen(false)
      setCancelReason('')
      setMessage(response.data.message)
      showToast(response.data.message || 'Booking cancellation updated.', 'success')
      queryClient.setQueryData(['booking-detail', bookingRef], response.data.data)
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
      queryClient.invalidateQueries({ queryKey: ['my-tickets'] })
    },
    onError: (requestError) => {
      const msg = requestError.response?.data?.message || 'Unable to request cancellation.'
      setError(msg)
      showToast(msg, 'danger')
    },
  })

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

  async function handleDownloadInvoice() {
    setDownloadingCode('invoice')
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
      setError(requestError.response?.data?.message || 'Unable to download GST invoice PDF.')
    } finally {
      setDownloadingCode('')
    }
  }

  if (bookingQuery.error) {
    return (
      <main className="mx-auto max-w-4xl px-5 py-8">
        <Link className="text-sm font-semibold text-rani no-underline hover:underline" to="/bookings">
          ← Back to My tickets & bookings
        </Link>
        <p className="mt-4 rounded-xl border border-rani/30 bg-rani/10 px-4 py-3 text-sm text-rani" role="alert">
          {bookingQuery.error.response?.data?.message || 'Unable to load this booking.'}
        </p>
      </main>
    )
  }

  if (bookingQuery.isLoading || !bookingQuery.data) {
    return (
      <main className="route-loader">
        <Loader />
      </main>
    )
  }

  const booking = bookingQuery.data
  const eventDate = booking.eventDate || booking.event?.startDate
  const matchingTickets = (ticketsQuery.data || []).filter(
    (t) => t.booking?.bookingRef === booking.bookingRef,
  )
  const day = eventDate
    ? new Date(eventDate).toLocaleDateString('en-IN', { day: '2-digit', timeZone: 'Asia/Kolkata' })
    : 'TBD'
  const monthYear = eventDate
    ? new Date(eventDate)
        .toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
        .toUpperCase()
    : ''

  function requestCancellation() {
    setError('')
    setMessage('')
    setCancelOpen(true)
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-5 py-8 text-[var(--text-primary)]">
      <Link className="inline-block text-sm font-semibold text-rani no-underline hover:underline" to="/bookings">
        ← Back to My tickets & bookings
      </Link>

      {error && (
        <p className="rounded-xl border border-rani/30 bg-rani/10 px-4 py-3 text-sm font-semibold text-rani" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl border border-peacock/30 bg-peacock/10 px-4 py-3 text-sm font-semibold text-peacock" role="status">
          {message}
        </p>
      )}

      <TicketCard
        eyebrow="Booking & Pass Details"
        title={booking.event?.title || 'Your event booking'}
        badge={booking.bookingStatus.replaceAll('_', ' ')}
        stubLeftLabel="Event Date"
        stubLeftValue={`${day} ${monthYear}`}
        stubCenterLabel="Booking Ref"
        stubCenterValue={booking.bookingRef}
        stubRightLabel="Total Amount"
        stubRightValue={money(booking.totalAmount)}
        torn={booking.bookingStatus === 'confirmed'}
        statusBanner={
          <span>
            Payment: {booking.paymentStatus.replaceAll('_', ' ')} · Paid {money(booking.advancePaid)}
          </span>
        }
      >
        <div className="space-y-6">
          <OrderStatusStepper booking={booking} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-xs">
              <span className="block text-[var(--text-muted)]">Booking</span>
              <div className="mt-1">
                <StatusBadge status={booking.bookingStatus} />
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-xs">
              <span className="block text-[var(--text-muted)]">Payment</span>
              <div className="mt-1">
                <StatusBadge status={booking.paymentStatus} />
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-xs">
              <span className="block text-[var(--text-muted)]">Advance paid</span>
              <strong className="mt-1 block text-base text-peacock">
                {money(booking.advancePaid)}
              </strong>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-xs">
              <span className="block text-[var(--text-muted)]">Remaining</span>
              <strong className="mt-1 block text-base">{money(booking.remainingAmount)}</strong>
            </div>
          </div>

          <dl className="grid gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-[var(--text-muted)]">Schedule</dt>
              <dd className="mt-0.5 font-medium">
                {eventDate
                  ? new Date(eventDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                  : 'Not specified'}{' '}
                IST
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--text-muted)]">Venue</dt>
              <dd className="mt-0.5 font-medium">
                {booking.venue || booking.event?.venue || booking.event?.city || 'To be confirmed'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--text-muted)]">Ticket type & seats</dt>
              <dd className="mt-0.5 font-medium">
                {booking.packageName || 'Standard'} · {booking.quantity} seat
                {booking.quantity > 1 ? 's' : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--text-muted)]">Contact</dt>
              <dd className="mt-0.5 font-medium">
                {booking.name} · {booking.email} · {booking.phone}
              </dd>
            </div>
          </dl>

          {matchingTickets.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display-wide text-lg font-bold">Signed QR Entry Passes</h3>
              {matchingTickets.map((ticket) => (
                <div
                  key={ticket._id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4"
                >
                  <div className="flex items-center gap-4">
                    {ticket.qrDataUrl && (
                      <img
                        src={ticket.qrDataUrl}
                        alt={`Signed QR for ${ticket.ticketCode}`}
                        className="h-24 w-24 rounded-lg border border-ink/15 bg-paper p-1"
                      />
                    )}
                    <div className="space-y-1 text-xs">
                      <strong className="block font-mono text-sm">{ticket.ticketCode}</strong>
                      <span className="block text-[var(--text-muted)]">
                        Signature: {ticket.qrSignature}
                      </span>
                      <span className="inline-block font-bold text-peacock uppercase">
                        {ticket.status.replaceAll('_', ' ')}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setWalletTicket(ticket)}
                      className="cursor-pointer rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-rani"
                    >
                      Wallet pass
                    </button>
                    <button
                      type="button"
                      disabled={downloadingCode === ticket.ticketCode}
                      onClick={() => handleDownloadPdf(ticket.ticketCode)}
                      className="cursor-pointer rounded-xl bg-ink px-4 py-2 text-xs font-bold text-paper hover:bg-ink/90 disabled:opacity-50"
                    >
                      {downloadingCode === ticket.ticketCode
                        ? 'Generating PDF...'
                        : 'Download ticket PDF'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 border-t border-[var(--border-subtle)] pt-4">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={downloadingCode === 'invoice'}
              onClick={handleDownloadInvoice}
            >
              {downloadingCode === 'invoice' ? 'Generating Invoice...' : 'Download GST Invoice (PDF)'}
            </Button>
            {booking.event?.publicId && (
              <Link
                className="text-sm font-semibold text-ink no-underline hover:text-rani"
                to={`/public/events/${booking.event.publicId}`}
              >
                Open event page →
              </Link>
            )}
            <Can role="customer">
              {!['cancelled', 'refunded', 'completed', 'rejected', 'cancellation_requested'].includes(
                booking.bookingStatus,
              ) && (
                <Button
                  variant="danger"
                  size="sm"
                  loading={cancelMutation.isPending}
                  disabled={booking.refundPreview?.allowCancellation === false}
                  disabledReason={
                    booking.refundPreview?.allowCancellation === false
                      ? booking.refundPreview?.policyText ||
                        'Cancellation closed per event policy and date.'
                      : ''
                  }
                  onClick={requestCancellation}
                >
                  {cancelMutation.isPending ? 'Sending request...' : 'Request cancellation'}
                </Button>
              )}
            </Can>
            {booking.bookingStatus === 'cancellation_requested' && (
              <p className="text-xs font-semibold text-rani">
                Cancellation requested. The organizer will review any payment for refund.
              </p>
            )}
          </div>
        </div>
      </TicketCard>

      <WalletPassModal
        ticket={walletTicket}
        onClose={() => setWalletTicket(null)}
        onDownloadPdf={handleDownloadPdf}
        downloadingCode={downloadingCode}
      />

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancel ${booking.bookingRef}`}
      >
        <div className="space-y-4 text-sm">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4 text-xs">
            <p className="font-bold text-[var(--text-primary)]">Event Cancellation & Refund Policy</p>
            <p className="mt-1 leading-relaxed text-[var(--text-muted)]">
              {booking.refundPreview?.policyText ||
                booking.event?.cancellationPolicy ||
                'Standard cancellation rules apply.'}
            </p>
            <p className="mt-2 font-bold text-[var(--color-accent)]">
              Eligible refund: {money(booking.refundPreview?.eligibleRefundAmount ?? 0)}
            </p>
          </div>
          <label className="block text-xs font-semibold text-[var(--text-muted)]">
            Reason (optional)
            <input
              type="text"
              value={cancelReason}
              maxLength={300}
              onChange={(e) => setCancelReason(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setCancelOpen(false)}>
              Keep booking
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              {cancelMutation.isPending ? 'Processing...' : 'Confirm Cancellation'}
            </Button>
          </div>
        </div>
      </Modal>
    </main>
  )
}

export default BookingDetails
