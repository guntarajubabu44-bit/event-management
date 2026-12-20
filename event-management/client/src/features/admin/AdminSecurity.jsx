import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { useSocket } from '../../lib/useSocket'
import { changePassword } from '../auth/api'
import { useAuth } from '../../app/AuthContext'
import AdminEmailSettingsPanel from './AdminEmailSettingsPanel'
import { getAdminSecurity, revokeAdminSessions } from './api'

const PERMISSION_MATRIX = [
  { role: 'admin', scope: 'Full Platform', rules: 'All /admin/* APIs, event/user/organizer moderation, reports, security controls, finance & CMS' },
  { role: 'organizer', scope: 'Own Events', rules: 'Own event CRUD, attendee export, own coupons, staff accounts, own bookings & manual UPI verify (post-approval)' },
  { role: 'staff', scope: 'Gate Check-in Only', rules: 'QR ticket lookup, check-in, and check-in undo strictly for employer organizer events' },
  { role: 'customer', scope: 'Self-Service', rules: 'Browse public events, own bookings/tickets/payments, save events, waitlist, reviews after check-in' },
]

function AdminSecurity() {
  const { updateAccessToken } = useAuth()
  const queryClient = useQueryClient()
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false)
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const { connected: socketConnected, isFallbackPolling } = useSocket({
    rooms: ['admin'],
    events: {
      'admin:security': () => {
        queryClient.invalidateQueries({ queryKey: ['admin-security'] })
        queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      },
      'admin:email': () => {
        queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
      },
      'admin:metrics': () => {
        queryClient.invalidateQueries({ queryKey: ['admin-security'] })
        queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
      },
    },
    onReconnect: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-security'] })
      queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
    },
  })

  const securityQuery = useQuery({
    queryKey: ['admin-security'],
    queryFn: async () => (await getAdminSecurity()).data.data,
    refetchInterval: isFallbackPolling ? 10000 : false,
  })

  const revokeMutation = useMutation({
    mutationFn: () => revokeAdminSessions({}),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Active user sessions revoked.')
      setConfirmRevokeAll(false)
      queryClient.invalidateQueries({ queryKey: ['admin-security'] })
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    },
    onError: (err) => {
      setMessage('')
      setConfirmRevokeAll(false)
      setError(err.response?.data?.message || 'Unable to revoke active sessions.')
    },
  })

  const passwordMutation = useMutation({
    mutationFn: (payload) => changePassword(payload),
    onSuccess: (response) => {
      updateAccessToken(response.data?.data?.token)
      setError('')
      setMessage(response.data.message || 'Admin password updated.')
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to update password.')
    },
  })

  const data = securityQuery.data

  function handlePasswordSubmit(e) {
    e.preventDefault()
    setError('')
    setMessage('')
    if (pwForm.newPassword.length < 8) {
      setError('New password must be at least 8 characters.')
      return
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError('New password and confirmation do not match.')
      return
    }
    passwordMutation.mutate({
      currentPassword: pwForm.currentPassword,
      newPassword: pwForm.newPassword,
    })
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            Governance &amp; Hardening ·{' '}
            <span className={socketConnected ? 'text-emerald-600' : 'text-[var(--text-muted)]'}>
              {socketConnected ? '● Live real-time feed' : '○ Polling fallback'}
            </span>
          </p>
          <h1>Security &amp; Access Control</h1>
          <p className="page-sub">
            Monitor session posture, review role permissions, update your admin password, or force-sign-out sessions.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="danger-button"
            onClick={() => setConfirmRevokeAll(true)}
          >
            Revoke All Other Sessions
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

      {securityQuery.isLoading ? (
        <Loader label="Loading security telemetry" />
      ) : securityQuery.isError ? (
        <QueryError query={securityQuery} label="Unable to load security telemetry." />
      ) : (
        <>
          <div className="customer-metrics">
            <article>
              <span>Active refresh sessions</span>
              <strong>{data?.activeRefreshTokens || 0}</strong>
            </article>
            <article>
              <span>Active admins</span>
              <strong>{data?.adminCount || 0}</strong>
            </article>
            <article>
              <span>Suspended accounts</span>
              <strong>{data?.suspendedCount || 0}</strong>
            </article>
            <article>
              <span>HTTP / CSRF / Helmet</span>
              <strong>
                {data?.posture && Object.values(data.posture).every(Boolean) ? 'Enforced' : 'Review'}
              </strong>
            </article>
          </div>

          <div className="admin-lower-grid">
            <section className="panel">
              <div className="tickety-panel-heading mb-4">
                <div>
                  <p className="eyebrow">RBAC Matrix</p>
                  <h2>User Roles &amp; Permissions</h2>
                </div>
              </div>
              <div className="attendee-table-wrap">
                <table className="attendee-table">
                  <thead>
                    <tr>
                      <th>Role</th>
                      <th>Scope</th>
                      <th>Enforced Permissions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PERMISSION_MATRIX.map((row) => (
                      <tr key={row.role}>
                        <td>
                          <StatusBadge status={row.role} />
                        </td>
                        <td>
                          <strong>{row.scope}</strong>
                        </td>
                        <td className="text-xs text-[var(--text-muted)]">{row.rules}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <form className="panel form-grid" onSubmit={handlePasswordSubmit}>
              <div className="full-span">
                <p className="eyebrow">Credentials</p>
                <h2>Change Admin Password</h2>
              </div>
              <label className="full-span">
                Current password
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                />
              </label>
              <label>
                New password
                <input
                  required
                  minLength={8}
                  type="password"
                  autoComplete="new-password"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                />
              </label>
              <label>
                Confirm new password
                <input
                  required
                  minLength={8}
                  type="password"
                  autoComplete="new-password"
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                />
              </label>
              <div className="event-form-actions full-span">
                <button type="submit" className="button" disabled={passwordMutation.isPending}>
                  {passwordMutation.isPending ? 'Updating...' : 'Update password'}
                </button>
              </div>
            </form>
          </div>

          <AdminEmailSettingsPanel />

          <section className="panel">
            <div className="tickety-panel-heading mb-4">
              <div>
                <p className="eyebrow">Security Events</p>
                <h2>Recent Access &amp; Moderation Events</h2>
              </div>
            </div>
            {!(data?.recentSecurityLogs || []).length ? (
              <div className="empty-inline">No security-sensitive audit events recorded yet.</div>
            ) : (
              <div className="attendee-table-wrap">
                <table className="attendee-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Actor</th>
                      <th>Target</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentSecurityLogs.map((log) => (
                      <tr key={log._id}>
                        <td>
                          <StatusBadge status={log.action} />
                        </td>
                        <td>{log.actor?.email || log.actorRole || 'system'}</td>
                        <td>
                          {log.targetType} {log.targetId ? `#${String(log.targetId).slice(-6)}` : ''}
                        </td>
                        <td>{new Date(log.createdAt).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirmRevokeAll}
        title="Revoke all other active sessions?"
        message="Every signed-in non-current user (customers, organizers, and staff) will be required to sign in again."
        confirmLabel="Revoke sessions"
        busy={revokeMutation.isPending}
        onConfirm={() => revokeMutation.mutate()}
        onCancel={() => setConfirmRevokeAll(false)}
      />
    </section>
  )
}

export default AdminSecurity
