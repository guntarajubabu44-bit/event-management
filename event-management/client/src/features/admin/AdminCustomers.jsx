import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import {
  exportAdminReportsCsvBlob,
  getAdminUserDetails,
  getAdminUsers,
  getCustomerAnalytics,
  updateUserRole,
  updateUserStatus,
} from './api'

function AdminCustomers() {
  const queryClient = useQueryClient()
  const [urlParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const [roleFilter, setRoleFilter] = useState(() =>
    urlParams.get('allRoles') === 'true' ? '' : 'customer',
  )
  const [statusFilter, setStatusFilter] = useState('')
  const [includeAdmins, setIncludeAdmins] = useState(() => urlParams.get('allRoles') === 'true')
  const [search, setSearch] = useState(() => urlParams.get('search') || '')
  const [sortBy, setSortBy] = useState('registered')
  const [sortOrder, setSortOrder] = useState('desc')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selectedUserId, setSelectedUserId] = useState(() => urlParams.get('userId') || '')
  const [paymentPage, setPaymentPage] = useState(1)
  const [bookingPage, setBookingPage] = useState(1)
  const [confirmState, setConfirmState] = useState(null)
  const [exportingCsv, setExportingCsv] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const usersQuery = useQuery({
    queryKey: [
      'admin-users',
      page,
      roleFilter,
      statusFilter,
      includeAdmins,
      search,
      sortBy,
      sortOrder,
      from,
      to,
    ],
    queryFn: async () =>
      (
        await getAdminUsers({
          page,
          limit: 15,
          role: roleFilter || undefined,
          includeAdmins: includeAdmins ? 'true' : undefined,
          isActive:
            statusFilter === 'active'
              ? 'true'
              : statusFilter === 'suspended'
                ? 'false'
                : undefined,
          search: search || undefined,
          sortBy,
          sortOrder,
          from: from || undefined,
          to: to || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const analyticsQuery = useQuery({
    queryKey: ['admin-customer-analytics'],
    queryFn: async () => (await getCustomerAnalytics()).data.data,
  })

  const detailQuery = useQuery({
    queryKey: ['admin-user-details', selectedUserId, paymentPage, bookingPage],
    queryFn: async () => (await getAdminUserDetails(selectedUserId, { paymentPage, bookingPage })).data.data,
    enabled: Boolean(selectedUserId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    queryClient.invalidateQueries({ queryKey: ['admin-organizers'] })
    queryClient.invalidateQueries({ queryKey: ['admin-user-details'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }) => updateUserStatus(id, isActive),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'User account updated.')
      setConfirmState(null)
      invalidate()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmState(null)
      setError(requestError.response?.data?.message || 'Unable to update user status.')
    },
  })

  const roleMutation = useMutation({
    mutationFn: ({ id, role }) => updateUserRole(id, role),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'User role updated.')
      setConfirmState(null)
      invalidate()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmState(null)
      setError(requestError.response?.data?.message || 'Unable to update user role.')
    },
  })

  const users = usersQuery.data?.data || []
  const pagination = usersQuery.data?.pagination || { page: 1, totalPages: 1 }
  async function exportUsersCsv() {
    setExportingCsv(true)
    setError('')
    try {
      const response = await exportAdminReportsCsvBlob({ type: 'users' })
      const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-users-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to export users CSV.')
    } finally {
      setExportingCsv(false)
    }
  }

  function handleToggleStatus(account) {
    if (account.isActive) {
      setConfirmState({
        kind: 'suspend',
        id: account._id,
        isActive: false,
        title: `Suspend ${account.name}?`,
        message: `Suspending ${account.email} revokes all active sessions and prevents sign-in until reactivated.`,
        confirmLabel: 'Suspend account',
      })
      return
    }
    statusMutation.mutate({ id: account._id, isActive: true })
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Directory &amp; Governance</p>
          <h1>Users, Customers &amp; Role Management</h1>
          <p className="page-sub">
            Inspect customer lifetime spend &amp; bookings, assign roles, or suspend access.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={exportingCsv}
            onClick={exportUsersCsv}
          >
            {exportingCsv ? 'Exporting CSV...' : 'Export Users CSV'}
          </button>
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

      <div className="customer-metrics">
        <article>
          <span>Registered customers</span>
          <strong>{analyticsQuery.data?.totalCustomers ?? '—'}</strong>
        </article>
        <article>
          <span>Active customers</span>
          <strong>{analyticsQuery.data?.activeCustomers ?? '—'}</strong>
        </article>
        <article>
          <span>Customer bookings</span>
          <strong>{analyticsQuery.data?.totalBookings ?? '—'}</strong>
        </article>
        <article>
          <span>UPI transactions</span>
          <strong>{analyticsQuery.data?.totalUpiTransactions ?? 0}</strong>
        </article>
        <article>
          <span>Successful payments</span>
          <strong>{analyticsQuery.data?.successfulPayments ?? '—'}</strong>
        </article>
        <article>
          <span>Failed payments</span>
          <strong>{analyticsQuery.data?.failedPayments ?? '—'}</strong>
        </article>
        <article>
          <span>Pending payments</span>
          <strong>{analyticsQuery.data?.pendingPayments ?? '—'}</strong>
        </article>
        <article>
          <span>Total verified revenue</span>
          <strong>{analyticsQuery.data ? rupees(analyticsQuery.data.verifiedRevenue) : '—'}</strong>
        </article>
        <article>
          <span>Pending / failed / refunded counts</span>
          <strong>
            {analyticsQuery.data
              ? `${analyticsQuery.data.pendingPayments} / ${analyticsQuery.data.failedPayments} / ${analyticsQuery.data.refundedPayments}`
              : '—'}
          </strong>
        </article>
        <article>
          <span>Refund amount</span>
          <strong>{analyticsQuery.data ? rupees(analyticsQuery.data.refundAmount) : '—'}</strong>
        </article>
      </div>

      {analyticsQuery.isError ? (
        <QueryError query={analyticsQuery} label="Unable to load customer and payment analytics." />
      ) : (
        <section className="panel mt-5">
          <div className="page-head">
            <div>
              <h2>Customer locations</h2>
              <p className="page-sub">
                Consent-based address analytics. {analyticsQuery.data?.location?.consentedCustomers ?? '—'} customers shared a location; {analyticsQuery.data?.location?.gpsCustomers ?? '—'} explicitly shared GPS.
              </p>
            </div>
          </div>
          {analyticsQuery.isLoading ? <Loader label="Loading location analytics" /> :
            analyticsQuery.data?.location?.byArea?.length ? (
              <div className="attendee-table-wrap">
                <table className="attendee-table">
                  <thead><tr><th>Country</th><th>State</th><th>District</th><th>City</th><th>Customers</th></tr></thead>
                  <tbody>{analyticsQuery.data.location.byArea.map((area, index) => (
                    <tr key={`${area.country}-${area.state}-${area.district}-${area.city}-${index}`}>
                      <td>{area.country}</td><td>{area.state || '—'}</td><td>{area.district || '—'}</td><td>{area.city || '—'}</td><td>{area.customers}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="empty-inline">No customers have consented to location analytics yet.</p>}
        </section>
      )}

      <div className="history-filters">
        <input
          type="search"
          aria-label="Search users"
          placeholder="Search name, email, or phone"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter users by role"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">{includeAdmins ? 'All roles' : 'All non-admin roles'}</option>
          <option value="customer">Customers</option>
          <option value="organizer">Organizers</option>
          <option value="staff">Gate Staff</option>
          {includeAdmins ? <option value="admin">Admins</option> : null}
        </select>
        <select aria-label="Sort customer directory" value={`${sortBy}:${sortOrder}`} onChange={(event) => {
          const [nextSort, nextOrder] = event.target.value.split(':')
          setSortBy(nextSort)
          setSortOrder(nextOrder)
          setPage(1)
        }}>
          <option value="registered:desc">Newest registered</option>
          <option value="registered:asc">Oldest registered</option>
          <option value="name:asc">Name A to Z</option>
          <option value="name:desc">Name Z to A</option>
          <option value="email:asc">Email A to Z</option>
          <option value="email:desc">Email Z to A</option>
        </select>
        <select
          aria-label="Filter users by account status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All account statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <input
          type="date"
          aria-label="Users registered from date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Users registered to date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
        <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
          <input
            type="checkbox"
            checked={includeAdmins}
            onChange={(e) => {
              setIncludeAdmins(e.target.checked)
              setRoleFilter(e.target.checked ? '' : 'customer')
              setPage(1)
            }}
          />
          Include admin accounts
        </label>
      </div>

      {usersQuery.isLoading ? (
        <Loader label="Loading users" />
      ) : usersQuery.isError ? (
        <QueryError query={usersQuery} label="Unable to load user accounts." />
      ) : users.length === 0 ? (
        <div className="empty-box">No user accounts found.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Name &amp; City</th>
                <th>Customer ID</th>
                <th>Role</th>
                <th>Contact</th>
                <th>Activity</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((account) => (
                <tr key={account._id}>
                  <td>
                    <strong>{account.name}</strong>
                    <div className="cell-sub">
                      {[account.city, account.state].filter(Boolean).join(', ') || '—'} · Joined{' '}
                      {new Date(account.createdAt).toLocaleDateString('en-IN')}
                    </div>
                  </td>
                  <td><span className="cell-sub max-w-[140px] break-all">{account.customerId || `CUS-${String(account._id).toUpperCase()}`}</span></td>
                  <td>
                    <StatusBadge status={account.role} />
                  </td>
                  <td className="max-w-[190px] break-words">
                    {account.email}
                    <div className="cell-sub">{account.phone || '—'}</div>
                  </td>
                  <td>
                    <strong>{account.bookingCount || 0} bookings</strong>
                    <div className="cell-sub">{rupees(account.totalSpent || 0)} spent</div>
                  </td>
                  <td>
                    <StatusBadge status={account.isActive ? 'active' : 'suspended'} />
                  </td>
                  <td>
                    <div className="row-actions flex-wrap">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => { setPaymentPage(1); setBookingPage(1); setSelectedUserId(account._id) }}
                      >
                        View history
                      </button>
                      {account.role !== 'admin' ? (
                        <>
                          <select
                            aria-label={`Change role for ${account.email}`}
                            value={account.role}
                            onChange={(e) => {
                              const nextRole = e.target.value
                              if (nextRole && nextRole !== account.role) {
                                setConfirmState({
                                  kind: 'role',
                                  id: account._id,
                                  role: nextRole,
                                  title: `Change role for ${account.name}?`,
                                  message: `Update role from "${account.role}" to "${nextRole}". Their active sessions will be revoked.`,
                                  confirmLabel: `Set as ${nextRole}`,
                                })
                              }
                            }}
                            className="rounded-lg border border-[#CBD5E1] px-2 py-1 text-xs"
                          >
                            <option value="customer">customer</option>
                            <option value="organizer">organizer</option>
                            <option value="staff">staff</option>
                            <option value="admin">admin</option>
                          </select>
                          <button
                            type="button"
                            className={account.isActive ? 'danger-button' : 'secondary-button'}
                            disabled={statusMutation.isPending}
                            onClick={() => handleToggleStatus(account)}
                          >
                            {account.isActive ? 'Suspend' : 'Activate'}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      {selectedUserId ? (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Customer history details"
          onClick={() => setSelectedUserId('')}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="page-head">
              <div>
                <p className="eyebrow">Customer profile · {detailQuery.data?.user?.customerId || ''}</p>
                <h2>{detailQuery.data?.user?.name || 'Loading user...'}</h2>
                  <p className="page-sub">
                  {detailQuery.data?.user?.email}{' '}
                  {detailQuery.data?.user?.phone ? `· ${detailQuery.data.user.phone}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setSelectedUserId('')}
              >
                Close
              </button>
            </div>

            {detailQuery.isLoading ? (
              <Loader label="Loading customer history" />
            ) : detailQuery.isError ? (
              <div className="notice error" role="alert">
                {detailQuery.error?.response?.data?.message || 'Unable to load customer details.'}
              </div>
            ) : (
              <div className="space-y-5">
                <div className="customer-metrics">
                  <article>
                    <span>Total bookings</span>
                    <strong>{detailQuery.data?.summary?.totalBookings || 0}</strong>
                  </article>
                  <article>
                    <span>Verified spend</span>
                    <strong>{rupees(detailQuery.data?.summary?.totalSpent || 0)}</strong>
                  </article>
                  <article>
                    <span>Hosted events</span>
                    <strong>{detailQuery.data?.summary?.hostedEventsCount || 0}</strong>
                  </article>
                </div>

                <div>
                  {detailQuery.data?.user?.location?.locationConsent && (
                    <p className="empty-inline mb-4">
                      Consented location: {[detailQuery.data.user.location.area, detailQuery.data.user.location.city, detailQuery.data.user.location.district, detailQuery.data.user.location.state, detailQuery.data.user.location.country, detailQuery.data.user.location.pincode].filter(Boolean).join(', ') || 'No address provided'}
                      {detailQuery.data.user.location.gps?.latitude != null ? ` · GPS ${Number(detailQuery.data.user.location.gps.latitude).toFixed(4)}, ${Number(detailQuery.data.user.location.gps.longitude).toFixed(4)}` : ''}
                    </p>
                  )}
                  <h3 className="mb-2 text-sm font-bold text-slate-700 uppercase">Payment History</h3>
                  {!(detailQuery.data?.payments || []).length ? <p className="empty-inline mb-4">No payment transactions recorded for this customer.</p> : (
                    <div className="attendee-table-wrap mb-5"><table className="attendee-table">
                      <thead><tr><th>Transaction</th><th>Booking</th><th>Amount</th><th>Method</th><th>Status</th><th>Reference</th></tr></thead>
                      <tbody>{detailQuery.data.payments.map((payment) => (
                        <tr key={payment.paymentId}><td>{payment.paymentId}<div className="cell-sub">{new Date(payment.createdAt).toLocaleString('en-IN')}</div></td><td>{payment.bookingRef}</td><td>{rupees(payment.amount)}</td><td>{payment.method?.replaceAll('_', ' ')}</td><td><StatusBadge status={payment.status} /></td><td>{payment.gatewayReference || payment.gatewayPaymentId || '—'}</td></tr>
                      ))}</tbody>
                    </table></div>
                  )}
                  {(detailQuery.data?.paymentPagination?.totalPages || 1) > 1 && (
                    <Pagination
                      page={detailQuery.data.paymentPagination.page}
                      totalPages={detailQuery.data.paymentPagination.totalPages}
                      onChange={setPaymentPage}
                    />
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-bold text-slate-700 uppercase">
                    Booking History
                  </h3>
                  {!(detailQuery.data?.bookings || []).length ? (
                    <p className="empty-inline">No bookings recorded for this account yet.</p>
                  ) : (
                    <div className="attendee-table-wrap">
                      <table className="attendee-table">
                        <thead>
                          <tr>
                            <th>Booking</th>
                            <th>Event</th>
                            <th>Seats</th>
                            <th>Amount</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailQuery.data.bookings.map((b) => (
                            <tr key={b._id}>
                              <td>
                                <strong>{b.bookingRef}</strong>
                                <div className="cell-sub">
                                  {new Date(b.createdAt).toLocaleDateString('en-IN')}
                                </div>
                              </td>
                              <td>{b.event?.title || 'Event'}</td>
                              <td>{b.quantity}</td>
                              <td>{rupees(b.totalAmount)}</td>
                              <td>
                                <StatusBadge status={b.bookingStatus} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {(detailQuery.data?.bookingPagination?.totalPages || 1) > 1 && (
                    <Pagination
                      page={detailQuery.data.bookingPagination.page}
                      totalPages={detailQuery.data.bookingPagination.totalPages}
                      onChange={setBookingPage}
                    />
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
        tone={confirmState?.kind === 'role' ? 'primary' : 'danger'}
        busy={statusMutation.isPending || roleMutation.isPending}
        onConfirm={() => {
          if (!confirmState) return
          if (confirmState.kind === 'suspend') {
            statusMutation.mutate({ id: confirmState.id, isActive: false })
          } else if (confirmState.kind === 'role') {
            roleMutation.mutate({ id: confirmState.id, role: confirmState.role })
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
    </section>
  )
}

export default AdminCustomers
