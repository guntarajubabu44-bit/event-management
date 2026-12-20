import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { Button, Modal } from '../../shared/ui'
import { getAdminPayments, rejectAdminPayment, verifyAdminPayment } from '../organizer/api'
import { AdminIcon } from './AdminIcons'
import { PaymentDetailModal } from './PaymentDetailModal'
import { exportAdminReportsCsvBlob } from './api'

function AdminPayments() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [event, setEvent] = useState('')
  const [status, setStatus] = useState('')
  const [method, setMethod] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [detailTarget, setDetailTarget] = useState(null)
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const paymentsQuery = useQuery({
    queryKey: ['admin-payments-page', page, search, event, status, method, from, to],
    queryFn: async () =>
      (
        await getAdminPayments({
          page,
          limit: 15,
          search: search || undefined,
          event: event || undefined,
          status: status || undefined,
          method: method || undefined,
          from: from || undefined,
          to: to || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-payments-page'] })
    queryClient.invalidateQueries({ queryKey: ['admin-payments'] })
    queryClient.invalidateQueries({ queryKey: ['admin-bookings'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const verifyMutation = useMutation({
    mutationFn: (paymentId) => verifyAdminPayment(paymentId),
    onSuccess: (res) => {
      setError('')
      setDetailTarget(null)
      setMessage(res.data.message || 'Payment verified.')
      refreshAll()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to verify payment.')
    },
  })

  const rejectMutation = useMutation({
    mutationFn: ({ paymentId, reason }) => rejectAdminPayment(paymentId, reason),
    onSuccess: (res) => {
      setError('')
      setRejectTarget(null)
      setRejectReason('')
      setMessage(res.data.message || 'Payment rejected.')
      refreshAll()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to reject payment.')
    },
  })

  async function handleExport() {
    setExporting(true)
    setError('')
    try {
      const response = await exportAdminReportsCsvBlob({
        type: 'payments',
        search: search || undefined,
        event: event || undefined,
        status: status || undefined,
        method: method || undefined,
        from: from || undefined,
        to: to || undefined,
      })
      const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-payments-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to export payments CSV.')
    } finally {
      setExporting(false)
    }
  }

  const payments = paymentsQuery.data?.data || []
  const pagination = paymentsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const summary = paymentsQuery.data?.summary || {}
  const busy = verifyMutation.isPending || rejectMutation.isPending
  const paymentMetric = (value, currency = false) => {
    if (paymentsQuery.isLoading) return 'Loading…'
    if (paymentsQuery.isError) return 'Unavailable'
    return currency ? rupees(value || 0) : value || 0
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Ledger &amp; Treasury</p>
          <h1>Payment Management</h1>
          <p className="page-sub">
            Monitor Razorpay &amp; manual UPI transactions, verify pending UTR references, and export payment ledgers.
          </p>
        </div>
        <div className="header-actions flex flex-wrap gap-2">
          <button type="button" className="secondary-button" disabled={exporting} onClick={handleExport}>
            {exporting ? 'Exporting…' : 'Export Payments CSV'}
          </button>
          <Link className="button" to="/admin/finance">
            Commission &amp; GST
          </Link>
        </div>
      </div>

      {message ? (
        <div className="notice" role="status">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Verified Collections</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {paymentMetric(summary.verifiedAmount, true)}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                {paymentMetric(summary.verifiedCount)} settled transactions
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="payments" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Pending Manual UPI</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {paymentMetric(summary.submittedCount)}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                {paymentMetric(summary.submittedAmount, true)} awaiting verification
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="checkin" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Refunded Volume</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {paymentMetric(summary.refundedAmount, true)}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                {paymentMetric(summary.refundedCount)} refunded entries
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="refunds" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Total Ledger Rows</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {paymentMetric(summary.totalCount)}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                {paymentMetric(summary.failedCount)} failed attempts
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="reports" />
            </span>
          </div>
        </div>
      </div>

      <div className="history-filters">
        <input
          type="search"
          aria-label="Search payments"
          placeholder="Search customer, payment ID, booking ref, or UTR"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="search"
          aria-label="Filter payments by event"
          placeholder="Event name, city, or public ID"
          value={event}
          onChange={(e) => {
            setEvent(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter payments by method"
          value={method}
          onChange={(e) => {
            setMethod(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All methods</option>
          <option value="upi">UPI</option>
          <option value="card">Card</option>
          <option value="netbanking">Netbanking</option>
          <option value="wallet">Wallet</option>
          <option value="bank_transfer">Bank transfer</option>
          <option value="cash">Cash</option>
        </select>
        <select
          aria-label="Filter payments by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          <option value="submitted">Pending UPI verification</option>
          <option value="verified">Verified</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
        <input
          type="date"
          aria-label="Payment start date"
          max={to || undefined}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Payment end date"
          min={from || undefined}
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
        {(search || event || status || method || from || to) && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setSearch('')
              setEvent('')
              setStatus('')
              setMethod('')
              setFrom('')
              setTo('')
              setPage(1)
            }}
          >
            Reset filters
          </button>
        )}
      </div>

      {paymentsQuery.isLoading ? (
        <Loader label="Loading payments" />
      ) : paymentsQuery.isError ? (
        <QueryError query={paymentsQuery} label="Unable to load payments." />
      ) : payments.length === 0 ? (
        <div className="empty-box">No payments match the selected filters.</div>
      ) : (
        <>
          {paymentsQuery.isFetching ? (
            <p className="text-xs text-[var(--text-muted)]" role="status">
              Updating payment results…
            </p>
          ) : null}
          <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Payment ID</th>
                <th>Booking &amp; Customer</th>
                <th>Method &amp; Reference</th>
                <th>Amount</th>
                <th>Commission / Net</th>
                <th>Status</th>
                <th>Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr key={payment._id}>
                  <td>
                    <strong className="font-mono">{payment.paymentId}</strong>
                    <small>{payment.gatewayPaymentId || payment.gatewayOrderId || 'Manual / Direct'}</small>
                  </td>
                  <td>
                    <strong className="font-mono">{payment.bookingRef}</strong>
                    <small>
                      {payment.booking?.customer?.name || payment.booking?.name || 'Guest'} ·{' '}
                      {payment.booking?.event?.title || 'Event'}
                    </small>
                  </td>
                  <td>
                    <strong className="uppercase">{payment.method}</strong>
                    <small>{payment.gatewayReference || '—'}</small>
                  </td>
                  <td className="tabular-nums">
                    <strong>{rupees(payment.amount)}</strong>
                    {payment.status === 'refunded' && (
                      <small>
                        Refunded: {rupees(payment.refundedAmount ?? payment.amount)}
                      </small>
                    )}
                  </td>
                  <td className="tabular-nums">
                    <small>Fee: {rupees(payment.platformCommission || 0)}</small>
                    <small>Net: {rupees(payment.organizerNetAmount || payment.amount)}</small>
                  </td>
                  <td>
                    <StatusBadge status={payment.status} />
                  </td>
                  <td>{new Date(payment.createdAt).toLocaleDateString('en-IN')}</td>
                  <td>
                    <div className="row-actions flex-wrap">
                      <button type="button" onClick={() => setDetailTarget(payment)}>
                        Details
                      </button>
                      {payment.status === 'submitted' && (
                        <>
                          <button
                            type="button"
                            className="checkin-button"
                            disabled={busy}
                            onClick={() => verifyMutation.mutate(payment.paymentId)}
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            className="danger-button"
                            disabled={busy}
                            onClick={() => {
                              setRejectTarget(payment)
                              setRejectReason('')
                            }}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      <Link
                        className="panel-link"
                        to={`/admin/bookings?search=${encodeURIComponent(payment.bookingRef)}`}
                      >
                        Booking →
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      <PaymentDetailModal
        payment={detailTarget}
        busy={busy}
        onClose={() => setDetailTarget(null)}
        onVerify={(id) => verifyMutation.mutate(id)}
        onReject={(p) => {
          setDetailTarget(null)
          setRejectTarget(p)
          setRejectReason('')
        }}
      />

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject payment ${rejectTarget?.paymentId || ''}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Provide a reason so the customer knows why their UPI / manual transaction could not be verified.
          </p>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. UTR mismatch or transaction not found in settlement"
            className="w-full rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={rejectMutation.isPending}
              onClick={() =>
                rejectMutation.mutate({
                  paymentId: rejectTarget.paymentId,
                  reason: rejectReason.trim() || 'Reference could not be verified',
                })
              }
            >
              Reject Payment
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  )
}

export default AdminPayments
