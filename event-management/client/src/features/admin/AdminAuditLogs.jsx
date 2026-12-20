import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { getAuditLogs } from './api'

const TARGET_TYPES = ['', 'User', 'Event', 'Booking', 'Payment', 'Coupon', 'Review', 'ContactMessage', 'City', 'PlatformSettings', 'SiteContent', 'Announcement', 'Security']

function formatDetails(details) {
  if (!details || typeof details !== 'object') return '—'
  const entries = Object.entries(details)
  if (!entries.length) return '—'
  return entries
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ')
}

function AdminAuditLogs() {
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const [targetType, setTargetType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const logsQuery = useQuery({
    queryKey: ['admin-audit-logs', 'full', page, action, targetType, from, to],
    queryFn: async () =>
      (
        await getAuditLogs({
          page,
          limit: 20,
          action: action || undefined,
          targetType: targetType || undefined,
          from: from || undefined,
          to: to || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const logs = logsQuery.data?.data || []
  const pagination = logsQuery.data?.pagination || { page: 1, totalPages: 1 }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Compliance &amp; Traceability</p>
          <h1>Admin Activity Logs</h1>
          <p className="page-sub">
            Inspect every moderation action, status change, refund, role update, and security event across Tickety.
          </p>
        </div>
      </div>

      <div className="history-filters">
        <input
          type="search"
          aria-label="Filter by action keyword"
          placeholder="Search action (e.g. refund, suspended, organizer, coupon)"
          value={action}
          onChange={(e) => {
            setAction(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter by entity type"
          value={targetType}
          onChange={(e) => {
            setTargetType(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All entities</option>
          {TARGET_TYPES.filter(Boolean).map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="From date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="To date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {logsQuery.isLoading ? (
        <Loader label="Loading audit logs" />
      ) : logsQuery.isError ? (
        <QueryError query={logsQuery} label="Unable to load audit logs." />
      ) : logs.length === 0 ? (
        <div className="empty-box">No activity logs match these filters.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Action</th>
                <th>Actor &amp; Role</th>
                <th>From where</th>
                <th>Target</th>
                <th>Summary</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((entry) => (
                <tr key={entry._id}>
                  <td>
                    <StatusBadge status={entry.action} />
                  </td>
                  <td>
                    <strong>{entry.actor?.email || entry.actorRole || 'system'}</strong>
                    <div className="cell-sub">{entry.actorRole}</div>
                  </td>
                  <td className="max-w-[150px] break-words text-xs text-[var(--text-muted)]">
                    <span className="block font-mono text-[var(--text-primary)]">
                      {entry.ipAddress || 'local'}
                    </span>
                    {entry.userAgent && (
                      <span className="block truncate" title={entry.userAgent}>
                        {entry.userAgent}
                      </span>
                    )}
                  </td>
                  <td>
                    {entry.targetType}
                    <div className="cell-sub">
                      {entry.targetId ? `#${String(entry.targetId).slice(-8)}` : ''}
                    </div>
                  </td>
                  <td className="max-w-[220px] break-words text-xs text-[var(--text-muted)]">
                    {formatDetails(entry.details)}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {new Date(entry.createdAt).toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
    </section>
  )
}

export default AdminAuditLogs
