import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import { escapeHtml, money } from '../../lib/format'
import { downloadBookingInvoiceBlob } from '../tickets/api'
import { getPaymentHistory } from './api'

function printReceipt(payment) {
  const booking = payment.booking || {}
  const event = booking.event || {}
  const receipt = window.open('', '_blank', 'width=760,height=820')
  if (!receipt) return
  const rows = [
    ['Booking ID', booking.bookingRef],
    ['Customer', booking.name],
    ['Event', event.title],
    [
      'Event date',
      booking.eventDate || event.startDate
        ? new Date(booking.eventDate || event.startDate).toLocaleString('en-IN')
        : 'Not available',
    ],
    ['Venue', booking.venue],
    ['Package', booking.packageName],
    ['Services', booking.selectedServices?.map((service) => service.name).join(', ')],
    ['Total amount', money(booking.totalAmount)],
    ['Advance paid', money(booking.advancePaid)],
    ['Remaining amount', money(booking.remainingAmount)],
    ['Payment ID', payment.paymentId],
    ['Payment method', payment.method?.replaceAll('_', ' ')],
    ['Payment date', new Date(payment.createdAt).toLocaleString('en-IN')],
    ['Payment status', payment.status],
  ]
    .map(
      ([label, value]) =>
        `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value || 'Not available')}</td></tr>`,
    )
    .join('')
  receipt.document.write(
    `<!doctype html><html><head><title>Receipt ${escapeHtml(payment.paymentId)}</title><meta charset="utf-8"><style>body{font:16px Arial,sans-serif;color:#192621;margin:48px}main{max-width:680px;margin:auto;border:1px solid #dce5df;border-radius:18px;padding:36px}h1{margin:0 0 4px;color:#225b44}.sub{color:#607068;margin:0 0 28px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:13px;border-bottom:1px solid #e7ece8}th{width:38%;color:#65736b}.foot{margin-top:24px;color:#68756e;font-size:13px}@media print{body{margin:0}main{border:0}}</style></head><body><main><h1>Tickety</h1><p class="sub">Event booking payment receipt</p><table>${rows}</table><p class="foot">Keep this receipt for your records. Tickety does not store card or banking credentials.</p></main><script>window.onload=()=>window.print()</script></body></html>`,
  )
  receipt.document.close()
}

function PaymentHistory() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [downloadingRef, setDownloadingRef] = useState('')
  const [downloadError, setDownloadError] = useState('')

  async function handleDownloadInvoice(bookingRef) {
    if (!bookingRef) return
    setDownloadingRef(bookingRef)
    setDownloadError('')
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
      setDownloadError(requestError.response?.data?.message || 'Unable to download GST invoice PDF.')
    } finally {
      setDownloadingRef('')
    }
  }

  const paymentsQuery = useQuery({
    queryKey: ['payments-history', page],
    queryFn: async () => (await getPaymentHistory({ page, limit: 20 })).data,
    placeholderData: keepPreviousData,
  })

  const payments = useMemo(() => paymentsQuery.data?.data || [], [paymentsQuery.data])
  const pagination = paymentsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const loading = paymentsQuery.isLoading
  const error =
    downloadError ||
    (paymentsQuery.error
      ? paymentsQuery.error.response?.data?.message || 'Unable to load payments.'
      : '')

  const filtered = useMemo(
    () =>
      payments.filter((payment) => {
        const matchesQuery = `${payment.paymentId} ${payment.booking?.bookingRef || ''} ${payment.booking?.event?.title || ''}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
        return matchesQuery && (status === 'all' || payment.status === status)
      }),
    [payments, query, status],
  )

  return (
    <main className="page-shell history-shell">
      <p className="eyebrow">Your account</p>
      <h1>Payment history</h1>
      <p className="lede">Search transactions, check verification status, and print receipts.</p>
      {!loading && payments.length > 0 && (
        <div className="history-filters">
          <input
            aria-label="Search payments"
            placeholder="Search payment ID, booking ID, or event"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            aria-label="Filter payments by status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">All payments</option>
            <option value="pending">Pending</option>
            <option value="submitted">Submitted for review</option>
            <option value="verified">Verified</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
      )}
      {loading && <Loader />}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && !payments.length && (
        <div className="empty-state">
          <h2>No payments yet</h2>
          <p>Payment transactions will appear here after you book an event.</p>
        </div>
      )}
      {!loading && !error && payments.length > 0 && !filtered.length && (
        <p className="empty-inline">No payments match these filters.</p>
      )}
      {!!filtered.length && (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Transaction</th>
                <th>Booking / event</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Status</th>
                <th>Receipt</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((payment) => (
                <tr key={payment._id}>
                  <td>
                    <strong>{payment.paymentId}</strong>
                    <small>{new Date(payment.createdAt).toLocaleString('en-IN')}</small>
                  </td>
                  <td>
                    {payment.booking?.bookingRef}
                    <small>{payment.booking?.event?.title || 'Event'}</small>
                  </td>
                  <td>{money(payment.amount)}</td>
                  <td>{payment.method?.replaceAll('_', ' ')}</td>
                  <td>{payment.status}</td>
                  <td>
                    {payment.status === 'verified' ? (
                      <div className="flex flex-wrap gap-3">
                        <button
                          className="text-link"
                          type="button"
                          onClick={() => printReceipt(payment)}
                        >
                          Print receipt
                        </button>
                        {payment.booking?.bookingRef && (
                          <button
                            className="text-link"
                            type="button"
                            disabled={downloadingRef === payment.booking.bookingRef}
                            onClick={() => handleDownloadInvoice(payment.booking.bookingRef)}
                          >
                            {downloadingRef === payment.booking.bookingRef
                              ? 'Downloading...'
                              : 'GST Invoice'}
                          </button>
                        )}
                      </div>
                    ) : (
                      'Available after verification'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && pagination.totalPages > 1 && (
        <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
      )}
    </main>
  )
}

export default PaymentHistory
