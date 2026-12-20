import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { getAdminEvents, getAuditLogs, sendAdminAnnouncement } from './api'

function AdminAnnouncements() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [form, setForm] = useState({
    audience: 'all_users',
    eventId: '',
    title: '',
    message: '',
    sendEmail: false,
  })
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')

  const eventsQuery = useQuery({
    queryKey: ['admin-events', 'announcement-dropdown'],
    queryFn: async () => (await getAdminEvents({ limit: 50 })).data.data || [],
  })

  const historyQuery = useQuery({
    queryKey: ['admin-audit-logs', 'announcements', page],
    queryFn: async () =>
      (await getAuditLogs({ page, limit: 10, action: 'announcement.broadcast' })).data,
    placeholderData: keepPreviousData,
  })

  const broadcastMutation = useMutation({
    mutationFn: (payload) => sendAdminAnnouncement(payload),
    onSuccess: (response) => {
      setError('')
      setStatusMessage(response.data.message || 'Announcement dispatched.')
      setForm((prev) => ({ ...prev, title: '', message: '' }))
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
    onError: (err) => {
      setStatusMessage('')
      setError(err.response?.data?.message || 'Unable to dispatch announcement.')
    },
  })

  const events = eventsQuery.data || []
  const logs = historyQuery.data?.data || []
  const pagination = historyQuery.data?.pagination || { page: 1, totalPages: 1 }

  function handleSubmit(e) {
    e.preventDefault()
    setStatusMessage('')
    setError('')
    broadcastMutation.mutate({
      audience: form.audience,
      ...(form.audience === 'event_attendees' && form.eventId ? { eventId: form.eventId } : {}),
      title: form.title.trim(),
      message: form.message.trim(),
      sendEmail: form.sendEmail,
    })
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Communications</p>
          <h1>Notifications &amp; Broadcast Announcements</h1>
          <p className="page-sub">
            Send real-time in-app alerts and optional email updates to customers, organizers, or event attendees.
          </p>
        </div>
      </div>

      {statusMessage ? (
        <div className="notice" role="status">
          {statusMessage}
        </div>
      ) : null}
      {error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : null}

      <QueryError query={eventsQuery} label="Unable to load the event list." />
      <form className="panel form-grid" onSubmit={handleSubmit}>
        <label>
          Target audience
          <select
            value={form.audience}
            onChange={(e) => setForm({ ...form, audience: e.target.value })}
          >
            <option value="all_users">All active users</option>
            <option value="customers">All customers</option>
            <option value="organizers">All organizers</option>
            <option value="event_attendees">Attendees of a specific event</option>
          </select>
        </label>

        {form.audience === 'event_attendees' ? (
          <label>
            Select event
            <select
              required
              value={form.eventId}
              onChange={(e) => setForm({ ...form, eventId: e.target.value })}
            >
              <option value="">Choose an event</option>
              {events.map((ev) => (
                <option key={ev._id} value={ev._id}>
                  {ev.title} ({ev.city || 'TBD'})
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="full-span">
          Announcement title
          <input
            required
            minLength={3}
            maxLength={120}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Schedule update or platform notice"
          />
        </label>

        <label className="full-span">
          Message
          <textarea
            required
            minLength={5}
            maxLength={1500}
            rows={4}
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
            placeholder="Write a clear message delivered to in-app notifications (and optionally email)."
          />
        </label>

        <div className="full-span flex items-center gap-2.5 text-sm font-semibold">
          <input
            id="announcement-email"
            type="checkbox"
            checked={form.sendEmail}
            onChange={(e) => setForm({ ...form, sendEmail: e.target.checked })}
          />
          <label htmlFor="announcement-email">Also send email to recipients with an email address</label>
        </div>

        <div className="event-form-actions">
          <button
            type="submit"
            className="button"
            disabled={broadcastMutation.isPending || (form.audience === 'event_attendees' && (eventsQuery.isLoading || eventsQuery.isError))}
          >
            {broadcastMutation.isPending ? 'Broadcasting...' : 'Send announcement'}
          </button>
        </div>
      </form>

      <section className="panel">
        <div className="tickety-panel-heading mb-4">
          <div>
            <p className="eyebrow">Dispatch History</p>
            <h2>Recent Broadcasts</h2>
          </div>
        </div>
        {historyQuery.isLoading ? (
          <Loader label="Loading announcement history" />
        ) : historyQuery.isError ? (
          <QueryError query={historyQuery} label="Unable to load announcement history." />
        ) : logs.length === 0 ? (
          <div className="empty-inline">No announcements sent yet.</div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Audience</th>
                  <th>In-App Sent</th>
                  <th>Emails Sent</th>
                  <th>Sent By</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => (
                  <tr key={entry._id}>
                    <td>
                      <strong>{entry.details?.title || 'Broadcast'}</strong>
                    </td>
                    <td>
                      <StatusBadge status={entry.details?.audience || 'all'} />
                    </td>
                    <td>{entry.details?.inAppCount ?? 0}</td>
                    <td>{entry.details?.emailsSent ?? 0}</td>
                    <td>{entry.actor?.email || 'admin'}</td>
                    <td>{new Date(entry.createdAt).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
      </section>
    </section>
  )
}

export default AdminAnnouncements
