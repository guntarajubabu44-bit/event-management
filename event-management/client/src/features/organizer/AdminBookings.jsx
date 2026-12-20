import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { getAdminEvents } from '../admin/api'
import {
  completeAdminRefund,
  exportAdminBookingsCsvBlob,
  forceCancelAdminBooking,
  getAdminBookingDetail,
  getAdminBookings,
  getAdminPayments,
  getEvents,
  rejectAdminPayment,
  toggleBookingFraudFlag,
  updateAdminBookingStatus,
  updateBookingFulfillment,
  verifyAdminPayment,
} from './api'

const statuses = [
  '',
  'pending',
  'advance_pending',
  'advance_paid',
  'confirmed',
  'rejected',
  'completed',
  'cancellation_requested',
  'cancelled',
  'refunded',
]

function AdminBookings() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [urlParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [eventId, setEventId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState(() => urlParams.get('search') || '')

  const [paymentPage, setPaymentPage] = useState(1)
  const [paymentStatus, setPaymentStatus] = useState('submitted')
  const [paymentSearch, setPaymentSearch] = useState('')

  const [detailBookingId, setDetailBookingId] = useState('')
  const [confirmState, setConfirmState] = useState(null)
  const [busyId, setBusyId] = useState('')
  const [exportingCsv, setExportingCsv] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const eventsQuery = useQuery({
    queryKey: ['booking-filter-events', user?.role],
    queryFn: async () =>
      (await (isAdmin ? getAdminEvents({ limit: 50 }) : getEvents({ limit: 50 }))).data.data || [],
    enabled: Boolean(user),
  })

  const bookingsQuery = useQuery({
    queryKey: ['admin-bookings', page, status, eventId, paymentMethod, from, to, search],
    queryFn: async () =>
      (
        await getAdminBookings({
          page,
          limit: 20,
          status: status || undefined,
          eventId: eventId || undefined,
          paymentMethod: paymentMethod || undefined,
          from: from || undefined,
          to: to || undefined,
          search: search || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const paymentsQuery = useQuery({
    queryKey: ['admin-payments', paymentPage, paymentStatus, paymentSearch],
    queryFn: async () =>
      (
        await getAdminPayments({
          page: paymentPage,
          limit: 10,
          status: paymentStatus || undefined,
          search: paymentSearch || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const detailQuery = useQuery({
    queryKey: ['admin-booking-detail', detailBookingId],
    queryFn: async () => (await getAdminBookingDetail(detailBookingId)).data.data,
    enabled: Boolean(detailBookingId),
  })

  const eventsList = eventsQuery.data || []
  const bookings = bookingsQuery.data?.data || []
  const pagination = bookingsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const payments = paymentsQuery.data?.data || []
  const paymentPagination = paymentsQuery.data?.pagination || { page: 1, totalPages: 1 }

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-bookings'] })
    queryClient.invalidateQueries({ queryKey: ['admin-payments'] })
    queryClient.invalidateQueries({ queryKey: ['admin-booking-detail'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const verifyPaymentMutation = useMutation({
    mutationFn: (paymentId) => verifyAdminPayment(paymentId),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Payment verified.')
      invalidateAll()
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to verify this payment.')
    },
    onSettled: () => setBusyId(''),
  })

  const rejectPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason }) => rejectAdminPayment(paymentId, reason),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Payment rejected.')
      setConfirmState(null)
      invalidateAll()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmState(null)
      setError(requestError.response?.data?.message || 'Unable to reject this payment.')
    },
    onSettled: () => setBusyId(''),
  })

  const changeStatusMutation = useMutation({
    mutationFn: ({ bookingId, nextStatus }) => updateAdminBookingStatus(bookingId, nextStatus),
    onSuccess: (_, vars) => {
      setError('')
      setMessage(`Booking ${vars.bookingRef} updated.`)
      setConfirmState(null)
      invalidateAll()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmState(null)
      setError(requestError.response?.data?.message || 'Unable to update booking.')
    },
    onSettled: () => setBusyId(''),
  })

  const fulfillmentMutation = useMutation({
    mutationFn: ({ bookingId, fulfillmentStatus }) =>
      updateBookingFulfillment(bookingId, fulfillmentStatus),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Order tracking status updated.')
      invalidateAll()
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to update order stage.')
    },
    onSettled: () => setBusyId(''),
  })

  const refundMutation = useMutation({
    mutationFn: (bookingId) => completeAdminRefund(bookingId),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Refund completed.')
      setConfirmState(null)
      invalidateAll()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmState(null)
      setError(requestError.response?.data?.message || 'Unable to complete this refund.')
    },
    onSettled: () => setBusyId(''),
  })

  const forceCancelMutation = useMutation({
    mutationFn: ({ id, reason }) => forceCancelAdminBooking(id, reason),
    onSuccess: (response) => {
      setConfirmState(null)
      setMessage(response.data.message || 'Booking force-cancelled.')
      invalidateAll()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmState(null)
      setError(requestError.response?.data?.message || 'Unable to force-cancel booking.')
    },
    onSettled: () => setBusyId(''),
  })

  const fraudFlagMutation = useMutation({
    mutationFn: ({ id, flagged, reason }) => toggleBookingFraudFlag(id, flagged, reason),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Fraud flag updated.')
      queryClient.invalidateQueries({ queryKey: ['admin-bookings'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to update fraud flag.')
    },
    onSettled: () => setBusyId(''),
  })

  async function exportReport() {
    setExportingCsv(true)
    setError('')
    setMessage('')
    try {
      const response = await exportAdminBookingsCsvBlob({
        status: status || undefined,
        eventId: eventId || undefined,
        paymentMethod: paymentMethod || undefined,
        from: from || undefined,
        to: to || undefined,
        search: search || undefined,
      })
      const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-bookings-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to export bookings CSV.')
    } finally {
      setExportingCsv(false)
    }
  }

  function changeStatus(booking, nextStatus) {
    if (['cancelled', 'rejected'].includes(nextStatus)) {
      setConfirmState({
        kind: 'booking_status',
        bookingId: booking._id,
        bookingRef: booking.bookingRef,
        nextStatus,
        title: `${nextStatus === 'rejected' ? 'Reject' : 'Cancel'} booking ${booking.bookingRef}?`,
        message: 'Any unverified holds will be closed and seats restored to event availability.',
        confirmLabel: nextStatus === 'rejected' ? 'Reject booking' : 'Cancel booking',
      })
      return
    }
    setBusyId(booking._id)
    setError('')
    setMessage('')
    changeStatusMutation.mutate({
      bookingId: booking._id,
      bookingRef: booking.bookingRef,
      nextStatus,
    })
  }

  function completeRefund(booking) {
    const refundAmount =
      Number(booking.eligibleRefundAmount || 0) > 0
        ? Number(booking.eligibleRefundAmount)
        : booking.bookingStatus === 'cancellation_requested'
          ? Number(booking.advancePaid || 0)
          : 0
    setConfirmState({
      kind: 'refund',
      bookingId: booking._id,
      title: `Confirm refund for ${booking.bookingRef}?`,
      message: `Process or confirm the eligible refund of ${rupees(refundAmount)}. For manual UPI or cash payments, transfer this amount before confirming.`,
      confirmLabel: 'Complete refund',
    })
  }

  const queryError =
    bookingsQuery.error?.response?.data?.message ||
    paymentsQuery.error?.response?.data?.message ||
    ''

  return (
    <section className="page admin-bookings">
      <div className="page-head">
        <div>
          <p className="eyebrow">Operations &amp; Ledger</p>
          <h1>Bookings, Tickets &amp; Payments</h1>
          <p className="page-sub">
            Verify UPI references, inspect issued QR passes, process refunds, and export filtered CSV records.
          </p>
        </div>
        <div className="header-actions">
          <button
            className="secondary-button"
            type="button"
            disabled={exportingCsv || !bookings.length}
            onClick={exportReport}
          >
            {exportingCsv ? 'Exporting CSV...' : 'Download CSV report'}
          </button>
        </div>
      </div>

      {(error || queryError) && (
        <div className="notice error" role="alert">
          {error || queryError}
        </div>
      )}
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}

      {/* Payment & Transaction Management Ledger */}
      <section className="panel admin-payment-queue">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Payment &amp; Transaction Management</p>
            <h2>Transactions &amp; Manual UPI Verification</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label="Search payment transactions"
              placeholder="Search payment ID, booking ref, UTR..."
              value={paymentSearch}
              onChange={(e) => {
                setPaymentSearch(e.target.value)
                setPaymentPage(1)
              }}
              className="rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs"
            />
            <select
              aria-label="Filter payments by status"
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value)
                setPaymentPage(1)
              }}
              className="rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs"
            >
              <option value="submitted">Submitted for verification</option>
              <option value="">All transactions</option>
              <option value="verified">Verified</option>
              <option value="pending">Pending gateway</option>
              <option value="failed">Failed / Rejected</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>
        {paymentsQuery.isLoading ? (
          <Loader label="Loading transactions" />
        ) : payments.length ? (
          <>
            <div className="attendee-table-wrap">
              <table className="attendee-table">
                <thead>
                  <tr>
                    <th>Payment</th>
                    <th>Booking</th>
                    <th>Customer</th>
                    <th>Amount</th>
                    <th>Method / Reference</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.paymentId}>
                      <td>
                        <strong>{payment.paymentId}</strong>
                        <small>{new Date(payment.createdAt).toLocaleString('en-IN')}</small>
                      </td>
                      <td>
                        {payment.booking?.bookingRef}
                        <small>{payment.booking?.event?.title}</small>
                      </td>
                      <td>
                        {payment.booking?.name}
                        <small>{payment.booking?.email}</small>
                      </td>
                      <td>{rupees(payment.amount)}</td>
                      <td>
                        <strong>{payment.method?.replaceAll('_', ' ')}</strong>
                        <small>{payment.gatewayReference || payment.gatewayPaymentId || '—'}</small>
                      </td>
                      <td>
                        <StatusBadge status={payment.status} />
                      </td>
                      <td>
                        {payment.status === 'submitted' ? (
                          <div className="row-actions">
                            <button
                              className="button"
                              type="button"
                              disabled={busyId === payment.paymentId}
                              onClick={() => {
                                setBusyId(payment.paymentId)
                                setError('')
                                verifyPaymentMutation.mutate(payment.paymentId)
                              }}
                            >
                              {busyId === payment.paymentId ? 'Verifying…' : 'Verify'}
                            </button>
                            <button
                              className="danger-button"
                              type="button"
                              disabled={busyId === payment.paymentId}
                              onClick={() =>
                                setConfirmState({
                                  kind: 'reject_payment',
                                  paymentId: payment.paymentId,
                                  title: `Reject payment reference ${payment.paymentId}?`,
                                  message: `Mark reference "${payment.gatewayReference || '—'}" as invalid so the customer can submit a valid payment.`,
                                  confirmLabel: 'Reject reference',
                                })
                              }
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {paymentPagination.totalPages > 1 && (
              <Pagination
                page={paymentPagination.page}
                totalPages={paymentPagination.totalPages}
                onChange={setPaymentPage}
              />
            )}
          </>
        ) : (
          <p className="empty-inline">No transactions match this payment filter.</p>
        )}
      </section>

      {/* Bookings & Ticket Management */}
      <section className="panel admin-booking-list">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Booking &amp; Ticket Management</p>
            <h2>All Bookings</h2>
          </div>
          {(search || eventId || paymentMethod || status || from || to) && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setSearch('')
                setEventId('')
                setPaymentMethod('')
                setStatus('')
                setFrom('')
                setTo('')
                setPage(1)
              }}
            >
              Reset filters
            </button>
          )}
        </div>
        <div className="admin-booking-filters">
          <input
            aria-label="Search bookings"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder="Search booking ref, customer, email, or phone"
          />
          <select
            aria-label="Filter bookings by event"
            value={eventId}
            onChange={(event) => {
              setEventId(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All events</option>
            {eventsList.map((ev) => (
              <option key={ev._id} value={ev._id}>
                {ev.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter bookings by method"
            value={paymentMethod}
            onChange={(event) => {
              setPaymentMethod(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All payment methods</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="netbanking">Netbanking</option>
            <option value="wallet">Wallet</option>
            <option value="cash">Cash / Pay at venue</option>
          </select>
          <select
            aria-label="Filter bookings by status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value)
              setPage(1)
            }}
          >
            {statuses.map((item) => (
              <option key={item} value={item}>
                {item ? item.replaceAll('_', ' ') : 'All statuses'}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Bookings start date"
            max={to || undefined}
            value={from}
            onChange={(event) => {
              setFrom(event.target.value)
              setPage(1)
            }}
          />
          <input
            type="date"
            aria-label="Bookings end date"
            min={from || undefined}
            value={to}
            onChange={(event) => {
              setTo(event.target.value)
              setPage(1)
            }}
          />
        </div>

        {bookingsQuery.isLoading ? (
          <Loader label="Loading bookings" />
        ) : bookings.length ? (
          <>
            <div className="attendee-table-wrap">
              <table className="attendee-table">
                <thead>
                  <tr>
                    <th>Booking ID</th>
                    <th>Customer</th>
                    <th>Event</th>
                    <th>Seats</th>
                    <th>Total / Paid</th>
                    <th>Payment</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((booking) => (
                    <tr key={booking._id}>
                      <td className="whitespace-nowrap">
                        <strong className="font-mono text-xs">{booking.bookingRef}</strong>
                        <small>{new Date(booking.createdAt).toLocaleDateString('en-IN')}</small>
                      </td>
                      <td>
                        <strong className="block font-semibold">{booking.name}</strong>
                        <small>
                          {booking.email} · {booking.phone}
                        </small>
                      </td>
                      <td>
                        <strong className="block font-medium">{booking.event?.title || 'Event'}</strong>
                        <small>{booking.event?.city || 'TBD'}</small>
                      </td>
                      <td className="tabular-nums text-center font-semibold">{booking.quantity}</td>
                      <td className="tabular-nums whitespace-nowrap">
                        <strong>{rupees(booking.totalAmount)}</strong>
                        <small>
                          Paid {rupees(booking.advancePaid)} · Bal {rupees(booking.remainingAmount)}
                        </small>
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={booking.paymentStatus} />
                          <small className="uppercase tracking-wide text-[11px]">
                            {booking.paymentMethod?.replaceAll('_', ' ')}
                          </small>
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1.5">
                          <StatusBadge status={booking.bookingStatus} />
                          <select
                            aria-label={`Order stage for ${booking.bookingRef}`}
                            value={booking.fulfillmentStatus || 'new_order'}
                            disabled={
                              busyId === booking._id ||
                              ['cancelled', 'rejected', 'refunded', 'completed'].includes(
                                booking.bookingStatus,
                              )
                            }
                            onChange={(e) => {
                              setBusyId(booking._id)
                              fulfillmentMutation.mutate({
                                bookingId: booking._id,
                                fulfillmentStatus: e.target.value,
                              })
                            }}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
                          >
                            <option value="new_order">New Order</option>
                            <option value="pending">Pending</option>
                            <option value="accepted">Accepted</option>
                            <option value="preparing">Preparing</option>
                            <option value="ready">Ready</option>
                            {(booking.bookingStatus === 'confirmed' ||
                              booking.fulfillmentStatus === 'completed') && (
                              <option value="completed">Completed</option>
                            )}
                            {(Number(booking.advancePaid || 0) <= 0 ||
                              booking.fulfillmentStatus === 'cancelled') && (
                              <option value="cancelled">Cancelled</option>
                            )}
                          </select>
                          {booking.fraudFlagged && (
                            <span className="inline-flex rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 uppercase">
                              Fraud flag{booking.fraudReason ? `: ${booking.fraudReason}` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="booking-admin-actions">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => setDetailBookingId(booking._id)}
                          >
                            Tickets
                          </button>
                          {booking.bookingStatus === 'cancellation_requested' && (
                            <button
                              className="danger-button"
                              type="button"
                              disabled={busyId === booking._id}
                              onClick={() => completeRefund(booking)}
                            >
                              Refund
                            </button>
                          )}
                          {['pending', 'advance_pending', 'advance_paid'].includes(
                            booking.bookingStatus,
                          ) && (
                            <>
                              <button
                                className="button"
                                type="button"
                                disabled={busyId === booking._id}
                                onClick={() => changeStatus(booking, 'confirmed')}
                              >
                                Accept
                              </button>
                              {Number(booking.advancePaid || 0) <= 0 && (
                                <button
                                  className="danger-button"
                                  type="button"
                                  disabled={busyId === booking._id}
                                  onClick={() => changeStatus(booking, 'rejected')}
                                >
                                  Reject
                                </button>
                              )}
                            </>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              className={booking.fraudFlagged ? 'secondary-button' : 'danger-button'}
                              disabled={busyId === booking._id}
                              onClick={() =>
                                {
                              setBusyId(booking._id)
                              setError('')
                              setMessage('')
                              fraudFlagMutation.mutate({
                                id: booking._id,
                                flagged: !booking.fraudFlagged,
                                reason: booking.fraudFlagged
                                  ? ''
                                  : 'Suspicious activity flagged by admin',
                              })
                                }
                              }
                            >
                              {booking.fraudFlagged ? 'Clear flag' : 'Flag fraud'}
                            </button>
                          )}
                          {isAdmin &&
                            !['cancelled', 'refunded', 'completed', 'rejected'].includes(
                              booking.bookingStatus,
                            ) && (
                              <button
                                type="button"
                                className="danger-button"
                                disabled={busyId === booking._id}
                                onClick={() =>
                                  setConfirmState({
                                    kind: 'force_cancel',
                                    bookingId: booking._id,
                                    title: `Force-cancel ${booking.bookingRef}?`,
                                    message:
                                      'Admin force-cancel closes the booking immediately and queues paid amounts for refund.',
                                    confirmLabel: 'Force cancel',
                                  })
                                }
                              >
                                Force cancel
                              </button>
                            )}
                          {!['completed', 'cancelled', 'rejected', 'refunded'].includes(
                            booking.bookingStatus,
                          ) && (
                            <select
                              aria-label="Update booking status"
                              value=""
                              disabled={busyId === booking._id}
                              onChange={(event) =>
                                event.target.value && changeStatus(booking, event.target.value)
                              }
                            >
                              <option value="">Update</option>
                              {['completed', 'cancelled']
                                .filter(
                                  (item) =>
                                    item !== booking.bookingStatus &&
                                    (item !== 'completed' ||
                                      booking.bookingStatus === 'confirmed') &&
                                    (item !== 'cancelled' ||
                                      Number(booking.advancePaid || 0) <= 0),
                                )
                                .map((item) => (
                                  <option key={item} value={item}>
                                    {item}
                                  </option>
                                ))}
                            </select>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pagination.totalPages > 1 && (
              <Pagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                onChange={setPage}
              />
            )}
          </>
        ) : (
          <p className="empty-inline">No bookings match these filters.</p>
        )}
      </section>

      {/* Booking & Issued QR Tickets Detail Modal */}
      {detailBookingId ? (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Booking and ticket details"
          onClick={() => setDetailBookingId('')}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="page-head">
              <div>
                <p className="eyebrow">Booking &amp; Ticket Pass</p>
                <h2>{detailQuery.data?.booking?.bookingRef || 'Loading booking...'}</h2>
                <p className="page-sub">
                  {detailQuery.data?.booking?.event?.title} · {detailQuery.data?.booking?.name}
                </p>
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setDetailBookingId('')}
              >
                Close
              </button>
            </div>
            {detailQuery.isLoading ? (
              <Loader label="Loading tickets & payments" />
            ) : detailQuery.isError ? (
              <div className="notice error" role="alert">
                {detailQuery.error?.response?.data?.message || 'Unable to load booking details.'}
              </div>
            ) : (
              <div className="space-y-5">
                <div>
                  <h3 className="mb-2 text-xs font-bold text-[var(--text-muted)] uppercase">
                    Issued QR Tickets ({(detailQuery.data?.tickets || []).length})
                  </h3>
                  {!(detailQuery.data?.tickets || []).length ? (
                    <p className="empty-inline">No QR tickets issued for this booking yet.</p>
                  ) : (
                    <div className="attendee-table-wrap">
                      <table className="attendee-table">
                        <thead>
                          <tr>
                            <th>Ticket Code</th>
                            <th>Holder</th>
                            <th>Package</th>
                            <th>Status</th>
                            <th>Checked In At</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailQuery.data.tickets.map((t) => (
                            <tr key={t._id}>
                              <td>
                                <strong>{t.ticketCode}</strong>
                              </td>
                              <td>{t.holderName}</td>
                              <td>{t.packageName}</td>
                              <td>
                                <StatusBadge status={t.status} />
                              </td>
                              <td>
                                {t.checkedInAt
                                  ? new Date(t.checkedInAt).toLocaleString('en-IN')
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-bold text-[var(--text-muted)] uppercase">
                    Payment History ({(detailQuery.data?.payments || []).length})
                  </h3>
                  {!(detailQuery.data?.payments || []).length ? (
                    <p className="empty-inline">No payment transactions recorded yet.</p>
                  ) : (
                    <div className="attendee-table-wrap">
                      <table className="attendee-table">
                        <thead>
                          <tr>
                            <th>Payment ID</th>
                            <th>Method</th>
                            <th>Amount</th>
                            <th>Reference</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailQuery.data.payments.map((p) => (
                            <tr key={p._id}>
                              <td>{p.paymentId}</td>
                              <td>{p.method}</td>
                              <td>{rupees(p.amount)}</td>
                              <td>{p.gatewayReference || p.gatewayPaymentId || '—'}</td>
                              <td>
                                <StatusBadge status={p.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        busy={
          rejectPaymentMutation.isPending ||
          changeStatusMutation.isPending ||
          refundMutation.isPending ||
          forceCancelMutation.isPending
        }
        onConfirm={() => {
          if (!confirmState) return
          setError('')
          setMessage('')
          if (confirmState.kind === 'reject_payment') {
            setBusyId(confirmState.paymentId)
            rejectPaymentMutation.mutate({ paymentId: confirmState.paymentId, reason: 'Invalid reference' })
          } else if (confirmState.kind === 'booking_status') {
            setBusyId(confirmState.bookingId)
            changeStatusMutation.mutate({
              bookingId: confirmState.bookingId,
              bookingRef: confirmState.bookingRef,
              nextStatus: confirmState.nextStatus,
            })
          } else if (confirmState.kind === 'refund') {
            setBusyId(confirmState.bookingId)
            refundMutation.mutate(confirmState.bookingId)
          } else if (confirmState.kind === 'force_cancel') {
            setBusyId(confirmState.bookingId)
            setError('')
            setMessage('')
            forceCancelMutation.mutate({
              id: confirmState.bookingId,
              reason: 'Force-cancelled by platform admin',
            })
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
    </section>
  )
}

export default AdminBookings
