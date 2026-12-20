import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { ActionButton } from '../../shared/ui'
import { getAdminOrganizers, moderateOrganizer, updateUserStatus } from './api'

function AdminOrganizers() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('pending')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [confirmReject, setConfirmReject] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const organizersQuery = useQuery({
    queryKey: ['admin-organizers', page, status, search, from, to],
    queryFn: async () =>
      (
        await getAdminOrganizers({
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

  const mutation = useMutation({
    mutationFn: ({ id, nextStatus }) => moderateOrganizer(id, nextStatus),
    onSuccess: (response) => {
      setError('')
      setConfirmReject(null)
      setMessage(response.data.message || 'Organizer status updated.')
      queryClient.invalidateQueries({ queryKey: ['admin-organizers'] })
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmReject(null)
      setError(requestError.response?.data?.message || 'Unable to update organizer status.')
    },
  })

  const organizers = organizersQuery.data?.data || []
  const pagination = organizersQuery.data?.pagination || { page: 1, totalPages: 1 }
  const counts = organizersQuery.data?.counts || { total: 0, pending: 0, approved: 0, rejected: 0 }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Moderation</p>
          <h1>Organizer Management</h1>
          <p className="page-sub">
            Approve or reject organizer applications and monitor events &amp; collections per organizer.
          </p>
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
          <span>Total organizers</span>
          <strong>{counts.total}</strong>
        </article>
        <article>
          <span>Pending review</span>
          <strong>{counts.pending}</strong>
        </article>
        <article>
          <span>Approved</span>
          <strong>{counts.approved}</strong>
        </article>
        <article>
          <span>Rejected</span>
          <strong>{counts.rejected}</strong>
        </article>
      </div>

      <div className="history-filters">
        <input
          type="search"
          aria-label="Search organizers"
          placeholder="Search organizer name, email, or city"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
        <input
          type="date"
          aria-label="Organizer registration start date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Organizer registration end date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {organizersQuery.isLoading ? (
        <Loader label="Loading organizers" />
      ) : organizersQuery.isError ? (
        <QueryError query={organizersQuery} label="Unable to load organizer applications." />
      ) : organizers.length === 0 ? (
        <div className="empty-box">No organizer accounts match your filters.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Organizer</th>
                <th>Email</th>
                <th>City</th>
                <th>Portfolio</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {organizers.map((org) => (
                <tr key={org._id}>
                  <td>
                    <strong>{org.name}</strong>
                    <div className="cell-sub">{org.phone || '—'}</div>
                  </td>
                  <td>{org.email}</td>
                  <td>{[org.city, org.state].filter(Boolean).join(', ') || '—'}</td>
                  <td>
                    <strong>{org.eventsCount || 0} events</strong>
                    <div className="cell-sub">
                      {org.bookingsCount || 0} bookings · {rupees(org.revenue || 0)}
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={org.organizerStatus} />
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="button"
                        disabled={mutation.isPending || org.organizerStatus === 'approved'}
                        onClick={() => mutation.mutate({ id: org._id, nextStatus: 'approved' })}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={mutation.isPending || org.organizerStatus === 'rejected'}
                        onClick={() => setConfirmReject(org)}
                      >
                        Reject
                      </button>
                      <ActionButton
                        variant={org.isActive === false ? 'success' : 'danger'}
                        size="sm"
                        confirm={{
                          title: `${org.isActive === false ? 'Reactivate' : 'Suspend'} ${org.name}?`,
                          message:
                            org.isActive === false
                              ? `Reactivating ${org.email} restores dashboard access.`
                              : `Suspending ${org.email} revokes active sessions and blocks sign-in.`,
                          confirmLabel: org.isActive === false ? 'Reactivate' : 'Suspend',
                          tone: org.isActive === false ? 'primary' : 'danger',
                        }}
                        invalidateKeys={[['admin-organizers'], ['admin-users'], ['dashboard-stats']]}
                        action={() => updateUserStatus(org._id, org.isActive === false)}
                      >
                        {org.isActive === false ? 'Reactivate' : 'Suspend'}
                      </ActionButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      <ConfirmDialog
        open={Boolean(confirmReject)}
        title={`Reject ${confirmReject?.name}?`}
        message={`Rejecting ${confirmReject?.email} disables sign-in and revokes any active organizer sessions.`}
        confirmLabel="Reject organizer"
        busy={mutation.isPending}
        onConfirm={() =>
          confirmReject && mutation.mutate({ id: confirmReject._id, nextStatus: 'rejected' })
        }
        onCancel={() => setConfirmReject(null)}
      />
    </section>
  )
}

export default AdminOrganizers
