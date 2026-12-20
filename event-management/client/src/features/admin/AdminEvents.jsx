import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { Button, Modal } from '../../shared/ui'
import { deleteEvent, updateEventStatus } from '../organizer/api'
import { getAdminEvents, moderateAdminEvent } from './api'

function AdminEvents() {
  const queryClient = useQueryClient()
  const [urlParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState(() => urlParams.get('search') || '')
  const [lifecycleStatus, setLifecycleStatus] = useState('')
  const [moderationStatus, setModerationStatus] = useState('')
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pendingQueueOnly, setPendingQueueOnly] = useState(false)
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const eventsQuery = useQuery({
    queryKey: [
      'admin-events',
      page,
      search,
      lifecycleStatus,
      moderationStatus,
      category,
      from,
      to,
      pendingQueueOnly,
    ],
    queryFn: async () =>
      (
        await getAdminEvents({
          page,
          limit: 15,
          search: search || undefined,
          status: lifecycleStatus || undefined,
          moderationStatus: moderationStatus || undefined,
          category: category || undefined,
          from: from || undefined,
          to: to || undefined,
          pendingQueue: pendingQueueOnly ? 'true' : undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const refreshEvents = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-events'] })
    queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const moderationMutation = useMutation({
    mutationFn: ({ id, payload }) => moderateAdminEvent(id, payload),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Event controls updated.')
      refreshEvents()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to update event moderation status.')
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => updateEventStatus(id, status),
    onSuccess: (response) => {
      setError('')
      setMessage(`Event status changed to ${response.data.data?.status || 'updated'}.`)
      refreshEvents()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to update event status.')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => deleteEvent(id),
    onSuccess: (response) => {
      setError('')
      setConfirmDelete(null)
      setMessage(response.data.message || 'Event removed or archived.')
      refreshEvents()
    },
    onError: (err) => {
      setMessage('')
      setConfirmDelete(null)
      setError(err.response?.data?.message || 'Unable to delete event.')
    },
  })

  const events = eventsQuery.data?.data || []
  const pagination = eventsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const busy = moderationMutation.isPending || statusMutation.isPending || deleteMutation.isPending

  function handleDelete(ev) {
    setConfirmDelete(ev)
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Events &amp; Moderation</p>
          <h1>Platform Events &amp; Controls</h1>
          <p className="page-sub">
            Create events, publish drafts, edit details, approve listings, or archive/take down violations.
          </p>
        </div>
        <div className="header-actions flex flex-wrap gap-2">
          <button
            type="button"
            className={pendingQueueOnly ? 'button' : 'secondary-button'}
            onClick={() => {
              setPendingQueueOnly((prev) => !prev)
              setPage(1)
            }}
          >
            {pendingQueueOnly ? 'Showing Moderation Queue' : 'Moderation queue (Pending)'}
          </button>
          <Link className="button" to="/events/new">
            + Create event
          </Link>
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

      <div className="history-filters">
        <input
          type="search"
          aria-label="Search events"
          placeholder="Search event title, city, or venue"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter by lifecycle status"
          value={lifecycleStatus}
          onChange={(e) => {
            setLifecycleStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All lifecycle states</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="ongoing">Ongoing</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="archived">Archived</option>
        </select>
        <select
          aria-label="Filter by moderation status"
          value={moderationStatus}
          onChange={(e) => {
            setModerationStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All moderation states</option>
          <option value="approved">Approved</option>
          <option value="pending">Pending review</option>
          <option value="taken_down">Taken down</option>
        </select>
        <input
          type="text"
          aria-label="Filter events by category"
          placeholder="Category slug (e.g. music)"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Events created from date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Events created to date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {eventsQuery.isLoading ? (
        <Loader label="Loading platform events" />
      ) : eventsQuery.isError ? (
        <QueryError query={eventsQuery} label="Unable to load platform events." />
      ) : events.length === 0 ? (
        <div className="empty-box">No events match your filters.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>City &amp; Price</th>
                <th>Seats</th>
                <th>Lifecycle</th>
                <th>Moderation</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev._id}>
                  <td>
                    <Link className="font-bold text-ink hover:text-rani" to={`/events/${ev._id}`}>
                      {ev.title}
                    </Link>
                    <div className="cell-sub">
                      {new Date(ev.startDate).toLocaleDateString('en-IN')} ·{' '}
                      {ev.owner?.email || ev.owner?.name || 'Admin'}
                    </div>
                  </td>
                  <td>
                    <strong>{Number(ev.ticketPrice) > 0 ? rupees(ev.ticketPrice) : 'Free'}</strong>
                    <div className="cell-sub">
                      {ev.city || '—'} · {ev.category}
                    </div>
                  </td>
                  <td>
                    {ev.availableSeats} / {ev.capacity}
                  </td>
                  <td>
                    <StatusBadge status={ev.status} />
                  </td>
                  <td>
                    <StatusBadge status={ev.moderationStatus || 'approved'} />
                  </td>
                  <td>
                    <div className="row-actions flex-wrap">
                      <Link className="secondary-button" to={`/events/${ev._id}/edit`}>
                        Edit
                      </Link>
                      {ev.status === 'draft' && (
                        <button
                          type="button"
                          className="button"
                          disabled={busy}
                          onClick={() => statusMutation.mutate({ id: ev._id, status: 'published' })}
                        >
                          Publish
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy}
                        onClick={() =>
                          moderationMutation.mutate({
                            id: ev._id,
                            payload: { isFeatured: !ev.isFeatured },
                          })
                        }
                      >
                        {ev.isFeatured ? 'Unfeature' : 'Feature'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy || (ev.moderationStatus === 'approved' && ev.approvalStatus === 'approved')}
                        onClick={() =>
                          moderationMutation.mutate({
                            id: ev._id,
                            payload: { moderationStatus: 'approved', approvalStatus: 'approved' },
                          })
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="danger-button"
                        disabled={busy || ev.moderationStatus === 'taken_down'}
                        onClick={() => {
                          setRejectReason('')
                          setRejectTarget(ev)
                        }}
                      >
                        Reject / Take down
                      </button>
                      {!['cancelled', 'archived', 'completed'].includes(ev.status) && (
                        <button
                          type="button"
                          className="danger-button"
                          disabled={busy}
                          onClick={() => statusMutation.mutate({ id: ev._id, status: 'cancelled' })}
                        >
                          Force cancel
                        </button>
                      )}
                      <button
                        type="button"
                        className="danger-button"
                        disabled={busy}
                        onClick={() => handleDelete(ev)}
                      >
                        Delete
                      </button>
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
        open={Boolean(confirmDelete)}
        title={`Delete "${confirmDelete?.title}"?`}
        message="Events with existing bookings will be cancelled or archived automatically so booking and payment records remain intact."
        confirmLabel="Delete / Archive"
        busy={deleteMutation.isPending}
        onConfirm={() => confirmDelete && deleteMutation.mutate(confirmDelete._id)}
        onCancel={() => setConfirmDelete(null)}
      />

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject / Take down "${rejectTarget?.title || ''}"`}
      >
        <div className="space-y-4 text-sm">
          <p className="text-xs text-[var(--text-muted)]">
            Provide a moderation reason. The organizer will receive a real-time notification with your reason, and any active public bookings will be closed.
          </p>
          <label className="block text-xs font-semibold text-[var(--text-muted)]">
            Rejection / takedown reason (required)
            <textarea
              required
              rows={3}
              maxLength={500}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Incomplete venue permits, misleading pricing, or policy violation..."
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={!rejectReason.trim()}
              disabledReason="Enter a rejection reason before rejecting this event"
              loading={moderationMutation.isPending}
              onClick={() => {
                if (!rejectTarget || !rejectReason.trim()) return
                moderationMutation.mutate(
                  {
                    id: rejectTarget._id,
                    payload: {
                      moderationStatus: 'taken_down',
                      approvalStatus: 'rejected',
                      reason: rejectReason.trim(),
                    },
                  },
                  { onSuccess: () => setRejectTarget(null) },
                )
              }}
            >
              Confirm Reject &amp; Notify
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  )
}

export default AdminEvents
