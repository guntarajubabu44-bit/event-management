import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { Button, Modal } from '../../shared/ui'
import { getAdminPaymentDetail, getAdminPaymentProofBlob } from './api'

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Payment proof could not be displayed.'))
    reader.onerror = () => reject(reader.error || new Error('Payment proof could not be read.'))
    reader.readAsDataURL(blob)
  })
}

export function PaymentDetailModal({
  payment,
  onClose,
  onVerify,
  onReject,
  busy = false,
}) {
  const paymentId = payment?.paymentId || ''

  const detailQuery = useQuery({
    queryKey: ['admin-payment-detail', paymentId],
    queryFn: async () => (await getAdminPaymentDetail(paymentId)).data.data,
    enabled: Boolean(paymentId),
  })
  const proofQuery = useQuery({
    queryKey: ['admin-payment-proof', paymentId],
    queryFn: async () => blobToDataUrl((await getAdminPaymentProofBlob(paymentId)).data),
    enabled: Boolean(paymentId && detailQuery.data?.proofAvailable),
  })
  const proofUrl = proofQuery.data

  const fullPayment = detailQuery.data?.payment || payment
  const tickets = detailQuery.data?.tickets || []
  const booking = fullPayment?.booking || null
  const customerName = booking?.customer?.name || booking?.name || 'Guest'
  const customerEmail = booking?.customer?.email || booking?.email || '—'
  const customerPhone = booking?.customer?.phone || booking?.phone || '—'

  return (
    <Modal
      open={Boolean(payment)}
      onClose={onClose}
      title={fullPayment ? `Payment Details · ${fullPayment.paymentId}` : 'Payment Details'}
    >
      {!fullPayment ? null : (
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4">
            <div>
              <p className="m-0 font-mono text-sm font-extrabold text-[var(--text-primary)]">
                {fullPayment.paymentId}
              </p>
              <p className="m-0 mt-1 text-[var(--text-muted)]">
                Recorded {new Date(fullPayment.createdAt).toLocaleString('en-IN')}
              </p>
            </div>
            <div className="text-right">
              <strong className="tabular-nums block text-lg font-extrabold text-[var(--color-accent)]">
                {rupees(fullPayment.amount)}
              </strong>
              <StatusBadge status={fullPayment.status} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3">
              <span className="block text-[var(--text-muted)]">Method</span>
              <strong className="mt-1 block uppercase text-[var(--text-primary)]">
                {fullPayment.method?.replaceAll('_', ' ') || 'UPI'}
              </strong>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3">
              <span className="block text-[var(--text-muted)]">Platform Commission</span>
              <strong className="tabular-nums mt-1 block text-[var(--text-primary)]">
                {rupees(fullPayment.platformCommission || 0)}
              </strong>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3">
              <span className="block text-[var(--text-muted)]">Organizer Net Payout</span>
              <strong className="tabular-nums mt-1 block text-[var(--text-primary)]">
                {rupees(fullPayment.organizerNetAmount || fullPayment.amount)}
              </strong>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] p-4">
            <p className="m-0 font-bold tracking-wider text-[var(--color-accent)] uppercase">
              Gateway &amp; Verification Info
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <span className="text-[var(--text-muted)]">Reference / UTR:</span>{' '}
                <strong className="font-mono">{fullPayment.gatewayReference || '—'}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Gateway Order ID:</span>{' '}
                <strong className="font-mono">{fullPayment.gatewayOrderId || '—'}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Gateway Payment ID:</span>{' '}
                <strong className="font-mono">{fullPayment.gatewayPaymentId || '—'}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Refund ID:</span>{' '}
                <strong className="font-mono">{fullPayment.refundId || '—'}</strong>
              </div>
              {fullPayment.status === 'refunded' && (
                <div>
                  <span className="text-[var(--text-muted)]">Refunded Amount:</span>{' '}
                  <strong>{rupees(fullPayment.refundedAmount ?? fullPayment.amount)}</strong>
                </div>
              )}
              <div>
                <span className="text-[var(--text-muted)]">Verified By:</span>{' '}
                <strong>
                  {fullPayment.verifiedBy?.name || fullPayment.verifiedBy?.email || 'System / Gateway'}
                </strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Verified At:</span>{' '}
                <strong>
                  {fullPayment.verifiedAt
                    ? new Date(fullPayment.verifiedAt).toLocaleString('en-IN')
                    : 'Not yet verified'}
                </strong>
              </div>
            </div>
            {fullPayment.rejectionReason && (
              <p className="m-0 mt-2 rounded-lg bg-[var(--color-danger)]/10 p-2 text-[var(--color-danger)]">
                Rejection reason: {fullPayment.rejectionReason}
              </p>
            )}
          </div>

          {detailQuery.data?.proofAvailable ? (
            <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] p-4">
              <p className="m-0 font-bold tracking-wider text-[var(--color-accent)] uppercase">
                Submitted Payment Proof
              </p>
              {proofQuery.isError ? (
                <QueryError query={proofQuery} label="Unable to load payment proof." />
              ) : proofQuery.isLoading ? (
                <Loader label="Loading payment proof" />
              ) : proofUrl ? (
                <img
                  src={proofUrl}
                  alt={`Payment proof for ${fullPayment.paymentId}`}
                  className="max-h-96 w-full rounded-lg bg-[var(--surface-quiet)] object-contain"
                />
              ) : null}
            </div>
          ) : null}

          {booking && (
            <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] p-4">
              <p className="m-0 font-bold tracking-wider text-[var(--color-accent)] uppercase">
                Booking &amp; Customer Breakdown
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <span className="text-[var(--text-muted)]">Booking Ref:</span>{' '}
                  <strong className="font-mono">{booking.bookingRef}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Event:</span>{' '}
                  <strong>{booking.event?.title || 'Event'}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Customer:</span>{' '}
                  <strong>{customerName}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Contact:</span>{' '}
                  <strong>
                    {customerEmail} · {customerPhone}
                  </strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Seats / Package:</span>{' '}
                  <strong>
                    {booking.quantity || 1} ({booking.packageName || 'Standard'})
                  </strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Booking Total / Paid:</span>{' '}
                  <strong>
                    {rupees(booking.totalAmount)} (Paid {rupees(booking.advancePaid)})
                  </strong>
                </div>
              </div>
            </div>
          )}

          {detailQuery.isError ? (
            <QueryError query={detailQuery} label="Unable to load payment details." />
          ) : detailQuery.isLoading ? (
            <Loader label="Loading linked passes" />
          ) : tickets.length > 0 ? (
            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] p-3">
              <span className="font-bold text-[var(--text-muted)]">
                Issued Passes ({tickets.length})
              </span>
              <div className="flex flex-wrap gap-2">
                {tickets.map((t) => (
                  <span
                    key={t.ticketCode}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-2.5 py-1 font-mono text-[11px]"
                  >
                    {t.ticketCode} · {t.status}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Link
              to={`/admin/bookings?search=${encodeURIComponent(fullPayment.bookingRef || '')}`}
              className="panel-link"
              onClick={onClose}
            >
              Open Booking Record →
            </Link>
            <div className="flex flex-wrap gap-2">
              {fullPayment.status === 'submitted' && onVerify && (
                <Button size="sm" loading={busy} onClick={() => onVerify(fullPayment.paymentId)}>
                  Verify UPI Payment
                </Button>
              )}
              {fullPayment.status === 'submitted' && onReject && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => onReject(fullPayment)}
                >
                  Reject Payment
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
