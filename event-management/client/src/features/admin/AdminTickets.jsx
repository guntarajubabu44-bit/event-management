import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { Modal } from '../../shared/ui'
import { AdminIcon } from './AdminIcons'
import {
  cancelAdminTicket,
  checkInAdminTicket,
  downloadAdminTicketPdfBlob,
  getAdminEvents,
  getAdminTickets,
  undoAdminTicketCheckIn,
} from './api'

function AdminTickets() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [eventId, setEventId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [qrInspect, setQrInspect] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [downloadingCode, setDownloadingCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const eventsQuery = useQuery({
    queryKey: ['admin-ticket-filter-events'],
    queryFn: async () => (await getAdminEvents({ limit: 50 })).data.data || [],
  })

  const ticketsQuery = useQuery({
    queryKey: ['admin-tickets', page, search, status, eventId, from, to],
    queryFn: async () =>
      (
        await getAdminTickets({
          page,
          limit: 15,
          search: search || undefined,
          status: status || undefined,
          eventId: eventId || undefined,
          from: from || undefined,
          to: to || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-tickets'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const checkInMutation = useMutation({
    mutationFn: (ticketCode) => checkInAdminTicket(ticketCode),
    onSuccess: (res) => {
      setError('')
      setMessage(res.data.message || 'Ticket checked in.')
      setQrInspect((prev) =>
        prev?.ticketCode === res.data.data.ticketCode ? { ...prev, ...res.data.data } : prev,
      )
      invalidateAll()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to check in ticket.')
    },
  })

  const undoMutation = useMutation({
    mutationFn: (ticketCode) => undoAdminTicketCheckIn(ticketCode),
    onSuccess: (res) => {
      setError('')
      setMessage(res.data.message || 'Check-in reverted.')
      setQrInspect((prev) =>
        prev?.ticketCode === res.data.data.ticketCode ? { ...prev, ...res.data.data } : prev,
      )
      invalidateAll()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to revert check-in.')
    },
  })

  const cancelMutation = useMutation({
    mutationFn: (ticketCode) => cancelAdminTicket(ticketCode),
    onSuccess: (res) => {
      setError('')
      setCancelTarget(null)
      setMessage(res.data.message || 'Ticket cancelled.')
      invalidateAll()
    },
    onError: (err) => {
      setMessage('')
      setCancelTarget(null)
      setError(err.response?.data?.message || 'Unable to cancel ticket.')
    },
  })

  async function handleDownloadPdf(ticketCode) {
    setDownloadingCode(ticketCode)
    setError('')
    try {
      const response = await downloadAdminTicketPdfBlob(ticketCode)
      const url = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-pass-${ticketCode}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to download ticket PDF.')
    } finally {
      setDownloadingCode('')
    }
  }

  const tickets = ticketsQuery.data?.data || []
  const pagination = ticketsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const summary = ticketsQuery.data?.summary || { total: 0, valid: 0, checkedIn: 0, cancelled: 0 }
  const busy = checkInMutation.isPending || undoMutation.isPending || cancelMutation.isPending

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Access Control</p>
          <h1>Ticket &amp; QR Management</h1>
          <p className="page-sub">
            Inspect issued passes, verify cryptographic QR signatures, trigger manual gate check-in, or void tickets.
          </p>
        </div>
        <div className="header-actions flex flex-wrap gap-2">
          <Link className="button" to="/scanner">
            Open Gate QR Scanner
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
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Issued Tickets</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">{summary.total}</strong>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="tickets" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Ready / Valid</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">{summary.valid}</strong>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="qr" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Checked In</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">{summary.checkedIn}</strong>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="checkin" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Void / Cancelled</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">{summary.cancelled}</strong>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="refunds" />
            </span>
          </div>
        </div>
      </div>

      <div className="history-filters">
        <input
          type="search"
          aria-label="Search issued tickets"
          placeholder="Search ticket code, attendee, email, or booking ref"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter tickets by event"
          value={eventId}
          onChange={(e) => {
            setEventId(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All events</option>
          {(eventsQuery.data || []).map((ev) => (
            <option key={ev._id} value={ev._id}>
              {ev.title}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter tickets by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          <option value="valid">Valid</option>
          <option value="checked_in">Checked in</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <input
          type="date"
          aria-label="Ticket issue start date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Ticket issue end date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {ticketsQuery.isLoading ? (
        <Loader label="Loading issued tickets" />
      ) : ticketsQuery.isError ? (
        <QueryError query={ticketsQuery} label="Unable to load issued tickets." />
      ) : tickets.length === 0 ? (
        <div className="empty-box">No issued tickets match the selected filters.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Ticket Code</th>
                <th>Holder</th>
                <th>Event &amp; Tier</th>
                <th>Booking Ref</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((ticket) => (
                <tr key={ticket._id}>
                  <td>
                    <strong className="font-mono">{ticket.ticketCode}</strong>
                    <small>Sig: {String(ticket.qrSignature || '').slice(0, 10)}…</small>
                  </td>
                  <td>
                    <strong>{ticket.holderName}</strong>
                    <small>{ticket.holderEmail}</small>
                  </td>
                  <td>
                    <strong>{ticket.event?.title || 'Event'}</strong>
                    <small>
                      {ticket.packageName || 'Standard'} · {ticket.event?.city || 'TBD'}
                    </small>
                  </td>
                  <td>
                    <strong className="font-mono">{ticket.booking?.bookingRef || '—'}</strong>
                    <small>
                      {ticket.checkedInAt
                        ? `In at ${new Date(ticket.checkedInAt).toLocaleTimeString('en-IN')}`
                        : new Date(ticket.createdAt).toLocaleDateString('en-IN')}
                    </small>
                  </td>
                  <td>
                    <StatusBadge status={ticket.status} />
                  </td>
                  <td>
                    <div className="row-actions flex-wrap">
                      <button type="button" onClick={() => setQrInspect(ticket)}>
                        QR Details
                      </button>
                      <button
                        type="button"
                        disabled={downloadingCode === ticket.ticketCode}
                        onClick={() => handleDownloadPdf(ticket.ticketCode)}
                      >
                        {downloadingCode === ticket.ticketCode ? 'Saving…' : 'PDF'}
                      </button>
                      {ticket.status === 'valid' && (
                        <button
                          type="button"
                          className="checkin-button"
                          disabled={busy}
                          onClick={() => checkInMutation.mutate(ticket.ticketCode)}
                        >
                          Check In
                        </button>
                      )}
                      {ticket.status === 'checked_in' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => undoMutation.mutate(ticket.ticketCode)}
                        >
                          Undo Check-In
                        </button>
                      )}
                      {ticket.status !== 'cancelled' && (
                        <button
                          type="button"
                          className="danger-button"
                          disabled={busy}
                          onClick={() => setCancelTarget(ticket)}
                        >
                          Void Ticket
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      <Modal
        open={Boolean(qrInspect)}
        onClose={() => setQrInspect(null)}
        title={qrInspect ? `QR Pass · ${qrInspect.ticketCode}` : 'QR Pass'}
        size="lg"
      >
        {qrInspect && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4 sm:grid-cols-[220px_minmax(0,1fr)]">
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg bg-white p-3 text-center">
                {qrInspect.qrDataUrl ? (
                  <img
                    src={qrInspect.qrDataUrl}
                    alt={`Scannable QR code for ticket ${qrInspect.ticketCode}`}
                    className="h-[200px] w-[200px] max-w-full object-contain"
                  />
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">QR image unavailable.</p>
                )}
                <span className="font-mono text-xs font-bold text-[#1E1B4B]">
                  {qrInspect.ticketCode}
                </span>
              </div>
              <div className="min-w-0">
                <p className="m-0 text-xs font-bold tracking-wide text-[var(--color-accent)] uppercase">
                  Signed QR Verification Payload
                </p>
                <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 font-mono text-xs text-[var(--text-primary)]">
                  {qrInspect.qrPayload}
                </pre>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[var(--text-muted)]">Holder</span>
                <strong className="mt-0.5 block">{qrInspect.holderName}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Status</span>
                <div className="mt-1">
                  <StatusBadge status={qrInspect.status} />
                </div>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">HMAC Signature</span>
                <strong className="mt-0.5 block font-mono">{qrInspect.qrSignature}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Checked-in Timestamp</span>
                <strong className="mt-0.5 block">
                  {qrInspect.checkedInAt
                    ? new Date(qrInspect.checkedInAt).toLocaleString('en-IN')
                    : 'Not scanned yet'}
                </strong>
              </div>
            </div>
            {qrInspect.status === 'valid' && (
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => checkInMutation.mutate(qrInspect.ticketCode)}
              >
                {checkInMutation.isPending ? 'Checking in…' : 'Check In'}
              </button>
            )}
            {qrInspect.status === 'checked_in' && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => undoMutation.mutate(qrInspect.ticketCode)}
              >
                {undoMutation.isPending ? 'Undoing…' : 'Undo Check-In'}
              </button>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Void this issued ticket?"
        message={
          cancelTarget
            ? `Voiding ${cancelTarget.ticketCode} (${cancelTarget.holderName}) will immediately block QR entry at the gate.`
            : ''
        }
        confirmLabel="Void Ticket"
        tone="danger"
        busy={cancelMutation.isPending}
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => cancelMutation.mutate(cancelTarget.ticketCode)}
      />
    </section>
  )
}

export default AdminTickets
