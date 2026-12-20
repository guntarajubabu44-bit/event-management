import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { getAdminContactMessages, updateContactStatus } from './api'

function AdminContact() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [kind, setKind] = useState('')
  const [search, setSearch] = useState('')
  const [replyDrafts, setReplyDrafts] = useState({})
  const [statusDrafts, setStatusDrafts] = useState({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const inboxQuery = useQuery({
    queryKey: ['admin-contact', page, status, kind, search],
    queryFn: async () =>
      (
        await getAdminContactMessages({
          page,
          limit: 15,
          status: status || undefined,
          kind: kind || undefined,
          search: search || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const mutation = useMutation({
    mutationFn: ({ id, nextStatus, adminNote }) =>
      updateContactStatus(id, { status: nextStatus, ...(adminNote ? { adminNote } : {}) }),
    onSuccess: (response, vars) => {
      setError('')
      setReplyDrafts((prev) => ({ ...prev, [vars.id]: '' }))
      setStatusDrafts((prev) => ({
        ...prev,
        [vars.id]: response.data.data?.status || vars.nextStatus,
      }))
      setMessage(
        vars.adminNote
          ? 'Reply sent and ticket status updated.'
          : `Ticket marked ${response.data.data?.status || vars.nextStatus}.`,
      )
      queryClient.invalidateQueries({ queryKey: ['admin-contact'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to update message status.')
    },
  })

  const messages = inboxQuery.data?.data || []
  const pagination = inboxQuery.data?.pagination || { page: 1, totalPages: 1 }
  const counts = inboxQuery.data?.counts || { total: 0, new: 0, complaints: 0, resolved: 0 }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Support &amp; Escalations</p>
          <h1>Customer Support &amp; Complaints</h1>
          <p className="page-sub">
            Review inquiries and complaints, send email responses, and track ticket resolution.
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
          <span>Total tickets</span>
          <strong>{counts.total}</strong>
        </article>
        <article>
          <span>Open / New</span>
          <strong>{counts.new}</strong>
        </article>
        <article>
          <span>Open complaints</span>
          <strong>{counts.complaints}</strong>
        </article>
        <article>
          <span>Resolved</span>
          <strong>{counts.resolved}</strong>
        </article>
      </div>

      <div className="admin-booking-filters">
        <input
          type="search"
          aria-label="Search support tickets"
          placeholder="Search name, email, or subject"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter inquiries by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All messages</option>
          <option value="new">New / Open</option>
          <option value="pending">Pending</option>
          <option value="in_review">In Review</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
          <option value="resolved">Resolved</option>
        </select>
        <select
          aria-label="Filter inquiries by type"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All types</option>
          <option value="inquiry">Inquiries</option>
          <option value="complaint">Complaints</option>
          <option value="suggestion">Suggestions</option>
        </select>
      </div>

      {inboxQuery.isLoading ? (
        <Loader label="Loading support inbox" />
      ) : inboxQuery.isError ? (
        <QueryError query={inboxQuery} label="Unable to load the support inbox." />
      ) : messages.length === 0 ? (
        <div className="empty-box">No contact submissions match these filters.</div>
      ) : (
        <div className="contact-inbox">
          {messages.map((item) => (
            <article key={item._id} className="contact-message">
              <div className="min-w-0 flex-1 space-y-2">
                <p className="eyebrow">
                  {item.kind} · <StatusBadge status={item.status} />
                </p>
                <h2>{item.subject}</h2>
                <p>{item.message}</p>
                <small className="block text-[var(--text-muted)]">
                  Category: {item.category?.replaceAll('_', ' ') || 'other'}
                  {item.referenceId ? ` · Ref: ${item.referenceId}` : ''}
                  {item.event?.title ? ` · Event: ${item.event.title}` : ''}
                </small>
                {item.adminNote ? (
                  <div className="rounded-lg border border-peacock/25 bg-peacock/5 px-3 py-2 text-xs text-ink">
                    <strong>Admin reply / note:</strong> {item.adminNote}
                  </div>
                ) : null}
                <small className="block">
                  From {item.name} (<a href={`mailto:${item.email}`}>{item.email}</a>)
                  {item.phone ? ` · ${item.phone}` : ''} ·{' '}
                  {new Date(item.createdAt).toLocaleString('en-IN')}
                </small>

                {!['resolved', 'accepted', 'rejected'].includes(item.status) ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <select
                      aria-label={`Set status for ${item.subject}`}
                      value={statusDrafts[item._id] || item.status}
                      onChange={(e) =>
                        setStatusDrafts((prev) => ({ ...prev, [item._id]: e.target.value }))
                      }
                      className="min-h-9 rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs"
                    >
                      {['new', 'pending', 'in_review', 'accepted', 'rejected', 'resolved'].map(
                        (nextStatus) => (
                          <option key={nextStatus} value={nextStatus}>
                            {nextStatus.replaceAll('_', ' ')}
                          </option>
                        ),
                      )}
                    </select>
                    <input
                      type="text"
                      aria-label={`Reply to ${item.subject}`}
                      placeholder="Write a response for the customer (optional)"
                      value={replyDrafts[item._id] || ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [item._id]: e.target.value }))
                      }
                      className="min-w-[220px] flex-1 rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      className="button"
                      disabled={mutation.isPending}
                      onClick={() =>
                        mutation.mutate({
                          id: item._id,
                          nextStatus: statusDrafts[item._id] || item.status,
                          adminNote: replyDrafts[item._id] || '',
                        })
                      }
                    >
                      {replyDrafts[item._id]?.trim() ? 'Send reply & save' : 'Update status'}
                    </button>
                  </div>
                ) : null}
                {['resolved', 'accepted', 'rejected'].includes(item.status) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <select
                      aria-label={`Set status for ${item.subject}`}
                      value={statusDrafts[item._id] || item.status}
                      onChange={(e) =>
                        setStatusDrafts((prev) => ({ ...prev, [item._id]: e.target.value }))
                      }
                      className="min-h-9 rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs"
                    >
                      {['new', 'pending', 'in_review', 'accepted', 'rejected', 'resolved'].map(
                        (nextStatus) => (
                          <option key={nextStatus} value={nextStatus}>
                            {nextStatus.replaceAll('_', ' ')}
                          </option>
                        ),
                      )}
                    </select>
                    <input
                      type="text"
                      aria-label={`Reply to ${item.subject}`}
                      placeholder="Write or update a customer response"
                      value={replyDrafts[item._id] || ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [item._id]: e.target.value }))
                      }
                      className="min-w-[220px] flex-1 rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      className="button"
                      disabled={mutation.isPending}
                      onClick={() =>
                        mutation.mutate({
                          id: item._id,
                          nextStatus: statusDrafts[item._id] || item.status,
                          adminNote: replyDrafts[item._id] || '',
                        })
                      }
                    >
                      Save response
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
    </section>
  )
}

export default AdminContact
