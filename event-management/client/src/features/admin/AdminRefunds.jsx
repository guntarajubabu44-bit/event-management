import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { Button, Modal } from '../../shared/ui'
import { completeAdminRefund, rejectAdminCancellation } from '../organizer/api'
import { getAdminRefunds } from './api'

function AdminRefunds() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [confirmRefund, setConfirmRefund] = useState(null)
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const refundsQuery = useQuery({
    queryKey: ['admin-refunds', page, status, search, from, to],
    queryFn: async () =>
      (
        await getAdminRefunds({
          page,
          limit: 15,
          status: status || undefined,
          search: search || undefined,
          from: from || undefined,
          to: to || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const refundMutation = useMutation({
    mutationFn: (bookingId) => completeAdminRefund(bookingId),
    onSuccess: (response) => {
      setError('')
      setConfirmRefund(null)
      setMessage(response.data.message || 'Refund marked completed.')
      queryClient.invalidateQueries({ queryKey: ['admin-refunds'] })
      queryClient.invalidateQueries({ queryKey: ['admin-bookings'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
    onError: (err) => {
      setMessage('')
      setConfirmRefund(null)
      setError(err.response?.data?.message || 'Unable to process refund.')
    },
  })

  const rejectMutation = useMutation({
    mutationFn: ({ bookingId, reason }) => rejectAdminCancellation(bookingId, reason),
    onSuccess: (response) => {
      setError('')
      setRejectTarget(null)
      setRejectReason('')
      setMessage(response.data.message || 'Cancellation request rejected.')
      queryClient.invalidateQueries({ queryKey: ['admin-refunds'] })
      queryClient.invalidateQueries({ queryKey: ['admin-bookings'] })
      queryClient.invalidateQueries({ queryKey: ['admin-payments'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to reject cancellation request.')
    },
  })

  const rows = refundsQuery.data?.data || []
  const pagination = refundsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const summary = refundsQuery.data?.summary || {
    requestedCount: 0,
    pendingRefundAmount: 0,
    refundedCount: 0,
    totalRefundedAmount: 0,
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Treasury</p>
          <h1>Refunds Overview</h1>
          <p className="page-sub">Track cancellation requests, pending refunds, and completed payouts.</p>
        </div>
      </div>

      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}

      <div className="customer-metrics">
        <article className="panel metric-card">
          <span>Pending refund requests</span>
          <strong>{summary.requestedCount}</strong>
        </article>
        <article className="panel metric-card">
          <span>Pending refund total</span>
          <strong>{rupees(summary.pendingRefundAmount)}</strong>
        </article>
        <article className="panel metric-card">
          <span>Completed refunds</span>
          <strong>{summary.refundedCount}</strong>
        </article>
        <article className="panel metric-card">
          <span>Total refunded</span>
          <strong>{rupees(summary.totalRefundedAmount)}</strong>
        </article>
      </div>

      <div className="admin-booking-filters">
        <input
          type="search"
          aria-label="Search refunds"
          placeholder="Search booking ref, customer name, or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter refunds by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All refund &amp; cancelled bookings</option>
          <option value="cancellation_requested">Cancellation requested</option>
          <option value="cancelled">Cancelled</option>
          <option value="refunded">Refunded</option>
        </select>
        <input
          type="date"
          aria-label="Refund start date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Refund end date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {refundsQuery.isLoading ? (
        <Loader label="Loading refunds overview" />
      ) : refundsQuery.isError ? (
        <QueryError query={refundsQuery} label="Unable to load refund records." />
      ) : rows.length === 0 ? (
        <div className="empty-box">No cancellation or refund records found.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Booking</th>
                <th>Customer</th>
                <th>Event</th>
                <th>Refund amount</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const eligibleRefundAmount =
                  Number(b.eligibleRefundAmount || 0) > 0
                    ? Number(b.eligibleRefundAmount)
                    : b.bookingStatus === 'cancellation_requested'
                      ? Number(b.advancePaid || 0)
                      : 0
                const refundAmount =
                  b.bookingStatus === 'refunded'
                    ? (b.refundedAmount ?? b.advancePaid)
                    : eligibleRefundAmount

                return (
                  <tr key={b._id}>
                    <td>
                      <strong>{b.bookingRef}</strong>
                    </td>
                    <td>
                      {b.name}
                      <div className="cell-sub">{b.email}</div>
                    </td>
                    <td>{b.event?.title || 'Event'}</td>
                    <td>{rupees(refundAmount)}</td>
                    <td>{b.cancellationReason || '—'}</td>
                    <td>
                      <StatusBadge status={b.bookingStatus} />
                    </td>
                    <td>
                      {['cancellation_requested', 'cancelled'].includes(b.bookingStatus) &&
                      eligibleRefundAmount > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="button"
                            disabled={refundMutation.isPending || rejectMutation.isPending}
                            onClick={() => setConfirmRefund(b)}
                          >
                            Complete refund
                          </button>
                          {b.bookingStatus === 'cancellation_requested' &&
                          !/^event cancelled by organizer/i.test(b.cancellationReason || '') ? (
                            <button
                              type="button"
                              className="danger-button"
                              disabled={refundMutation.isPending || rejectMutation.isPending}
                              onClick={() => {
                                setRejectTarget(b)
                                setRejectReason('')
                              }}
                            >
                              Reject request
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      <ConfirmDialog
        open={Boolean(confirmRefund)}
        title={`Complete refund for ${confirmRefund?.bookingRef}?`}
        message={`Confirm that ${rupees(
          Number(confirmRefund?.eligibleRefundAmount || 0) > 0
            ? confirmRefund.eligibleRefundAmount
            : confirmRefund?.bookingStatus === 'cancellation_requested'
              ? confirmRefund?.advancePaid
              : 0,
        )} has been refunded. This releases the booked seats.`}
        confirmLabel="Confirm refund"
        busy={refundMutation.isPending}
        onConfirm={() => confirmRefund && refundMutation.mutate(confirmRefund._id)}
        onCancel={() => setConfirmRefund(null)}
      />

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject cancellation for ${rejectTarget?.bookingRef || ''}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Explain why the refund request is declined. The booking will remain active.
          </p>
          <textarea
            rows={3}
            maxLength={500}
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
            placeholder="Enter the reason for rejecting this request"
            className="w-full rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={rejectMutation.isPending}
              disabled={rejectReason.trim().length < 3}
              onClick={() =>
                rejectTarget &&
                rejectMutation.mutate({
                  bookingId: rejectTarget._id,
                  reason: rejectReason.trim(),
                })
              }
            >
              Reject request
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  )
}

export default AdminRefunds
