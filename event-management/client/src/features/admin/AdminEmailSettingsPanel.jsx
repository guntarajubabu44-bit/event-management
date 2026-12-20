import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useAuth } from '../../app/AuthContext'
import StatusBadge from '../../components/ui/StatusBadge'
import {
  getAdminEmailSettings,
  retryAdminEmailJob,
  saveAdminEmailSettings,
  sendAdminTestEmail,
} from './api'

function AdminEmailSettingsPanel() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(null)
  const [passwordInput, setPasswordInput] = useState('')
  const [testTo, setTestTo] = useState('')
  const [feedback, setFeedback] = useState({ type: '', text: '' })

  const emailQuery = useQuery({
    queryKey: ['admin-email-settings'],
    queryFn: async () => (await getAdminEmailSettings()).data.data,
  })

  const remote = emailQuery.data
  const form = {
    enabled: draft?.enabled ?? remote?.enabled ?? false,
    provider: draft?.provider ?? remote?.provider ?? 'gmail',
    host: draft?.host ?? remote?.host ?? 'smtp.gmail.com',
    port: draft?.port ?? remote?.port ?? 587,
    secure: draft?.secure ?? remote?.secure ?? false,
    user: draft?.user ?? remote?.user ?? '',
    from: draft?.from ?? remote?.from ?? '',
  }

  const saveMutation = useMutation({
    mutationFn: (payload) => saveAdminEmailSettings(payload),
    onSuccess: (response) => {
      setDraft(null)
      setPasswordInput('')
      setFeedback({
        type: 'success',
        text: response.data?.message || 'Gmail / SMTP settings saved.',
      })
      queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Unable to save email settings.',
      })
    },
  })

  const testMutation = useMutation({
    mutationFn: (payload) => sendAdminTestEmail(payload),
    onSuccess: (response) => {
      setFeedback({
        type: 'success',
        text: response.data?.message || 'Test email delivered! Check your inbox.',
      })
      queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Test email failed. Check your Gmail App Password.',
      })
    },
  })

  const retryMutation = useMutation({
    mutationFn: (jobId) => retryAdminEmailJob(jobId),
    onSuccess: (response) => {
      setFeedback({
        type: response.data?.data?.result?.delivered ? 'success' : 'error',
        text: response.data?.message || 'Email retry completed.',
      })
      queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] })
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Unable to retry email delivery.',
      })
    },
  })

  function applyGmailPreset() {
    setDraft((current) => ({
      ...form,
      ...current,
      enabled: true,
      provider: 'gmail',
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
    }))
    setFeedback({ type: '', text: '' })
  }

  function handleSave(event) {
    event.preventDefault()
    setFeedback({ type: '', text: '' })
    saveMutation.mutate({
      ...form,
      port: Number(form.port || 587),
      ...(passwordInput.trim() ? { password: passwordInput.trim() } : {}),
    })
  }

  const targetTestEmail = (testTo || user?.email || form.user || '').trim()
  const isEnvManaged = remote?.source === 'env' || remote?.source === 'resend'

  return (
    <section className="panel space-y-5">
      <div className="tickety-panel-heading">
        <div>
          <p className="eyebrow">Email Delivery (OTP, Verification &amp; Tickets)</p>
          <h2>Gmail &amp; SMTP Configuration</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Connect your real Gmail account with a Google App Password so Login OTPs, email verification,
            password resets, and booking QR stubs go directly to users&apos; inboxes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={remote?.configured ? 'active' : 'pending'} />
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            {remote?.configured
              ? `Connected (${String(remote.source || 'smtp').toUpperCase()})`
              : 'Not configured'}
          </span>
        </div>
      </div>

      {feedback.text ? (
        <div className={feedback.type === 'error' ? 'notice error' : 'notice'} role="status">
          {feedback.text}
        </div>
      ) : null}

      {emailQuery.isError ? (
        <div className="notice error" role="alert">
          {emailQuery.error?.response?.data?.message || 'Unable to load email delivery settings.'}
          <button type="button" className="text-link ml-2" onClick={() => emailQuery.refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      {isEnvManaged ? (
        <div className="notice" role="status">
          Server environment variables currently supply{' '}
          <strong>{remote?.source === 'resend' ? 'RESEND_API_KEY' : 'SMTP_*'}</strong>. You can still
          test email delivery below or manage `.env` overrides directly.
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">Sent</span>
          <strong className="mt-1 block text-lg tabular-nums">{remote?.summary?.sent || 0}</strong>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">Pending</span>
          <strong className="mt-1 block text-lg tabular-nums">{remote?.summary?.pending || 0}</strong>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">Failed</span>
          <strong className="mt-1 block text-lg tabular-nums">{remote?.summary?.failed || 0}</strong>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">Skipped (No SMTP)</span>
          <strong className="mt-1 block text-lg tabular-nums">{remote?.summary?.skipped || 0}</strong>
        </div>
      </div>

      <form className="form-grid" onSubmit={handleSave}>
        <div className="full-span flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer flex-row items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setDraft((c) => ({ ...form, ...c, enabled: e.target.checked }))}
            />
            <span>Enable real email delivery</span>
          </label>
          <button type="button" className="secondary-button" onClick={applyGmailPreset}>
            Fill Gmail Preset (smtp.gmail.com)
          </button>
        </div>

        <label>
          Provider
          <select
            value={form.provider}
            onChange={(e) => {
              const nextProvider = e.target.value
              setDraft((c) => ({
                ...form,
                ...c,
                provider: nextProvider,
                ...(nextProvider === 'gmail'
                  ? { host: 'smtp.gmail.com', port: 587, secure: false }
                  : {}),
              }))
            }}
          >
            <option value="gmail">Gmail (App Password)</option>
            <option value="smtp">Custom SMTP</option>
          </select>
        </label>

        <label>
          SMTP Host
          <input
            required={form.enabled}
            value={form.host}
            onChange={(e) => setDraft((c) => ({ ...form, ...c, host: e.target.value }))}
            placeholder="smtp.gmail.com"
          />
        </label>

        <label>
          SMTP Port
          <input
            required={form.enabled}
            type="number"
            min={1}
            max={65535}
            value={form.port}
            onChange={(e) => {
              const nextPort = Number(e.target.value || 587)
              setDraft((c) => ({ ...form, ...c, port: nextPort, secure: nextPort === 465 }))
            }}
          />
        </label>

        <label>
          Gmail / SMTP Email Address
          <input
            required={form.enabled}
            type="email"
            value={form.user}
            onChange={(e) => setDraft((c) => ({ ...form, ...c, user: e.target.value }))}
            placeholder="yourname@gmail.com"
          />
        </label>

        <label>
          {form.provider === 'gmail' ? 'Google App Password (16 chars)' : 'SMTP Password'}
          <input
            type="password"
            autoComplete="new-password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder={
              remote?.hasPassword
                ? 'Saved securely (enter new password to replace)'
                : 'xxxx xxxx xxxx xxxx'
            }
          />
        </label>

        <label>
          Sender From Header (optional)
          <input
            value={form.from}
            onChange={(e) => setDraft((c) => ({ ...form, ...c, from: e.target.value }))}
            placeholder={form.user ? `Tickety <${form.user}>` : 'Tickety <yourname@gmail.com>'}
          />
        </label>

        <div className="full-span rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5 text-xs text-[var(--text-muted)]">
          <strong>Gmail setup tip:</strong> Enable <strong>2-Step Verification</strong> on your Google
          Account, open <strong>Google Account → Security → App passwords</strong>, create an app
          password for <strong>Mail</strong>, and paste the 16-character code above. Your regular Gmail
          password will be rejected by Google SMTP.
        </div>

        <div className="event-form-actions full-span flex flex-wrap items-center gap-3">
          <button type="submit" className="button" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving...' : 'Save Gmail / SMTP Settings'}
          </button>
        </div>
      </form>

      <div className="border-t border-[var(--border-subtle)] pt-4">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Verify Connection &amp; Send Test Email
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[240px] flex-1 flex-col gap-1.5 text-xs font-bold text-[var(--text-primary)]">
            Recipient email
            <input
              type="email"
              value={targetTestEmail}
              onChange={(e) => setTestTo(e.target.value)}
              placeholder="recipient@gmail.com"
              className="w-full"
            />
          </label>
          <button
            type="button"
            className="button"
            disabled={testMutation.isPending || !remote?.configured}
            onClick={() => testMutation.mutate({ to: targetTestEmail })}
          >
            {testMutation.isPending ? 'Sending test...' : 'Send Test Email'}
          </button>
        </div>
      </div>

      <div className="border-t border-[var(--border-subtle)] pt-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="m-0 text-sm font-bold">Recent Email Delivery Log</h3>
          <button
            type="button"
            className="text-link text-xs"
            onClick={() => emailQuery.refetch()}
          >
            Refresh
          </button>
        </div>
        {!(remote?.recentJobs || []).length ? (
          <div className="empty-inline">
            No emails queued yet. Sign up, request an Email OTP, or send a test email above.
          </div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>To</th>
                  <th>Subject</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Time</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {remote.recentJobs.map((job) => (
                  <tr key={job._id}>
                    <td className="text-xs">{job.to}</td>
                    <td className="text-xs font-semibold">{job.subject}</td>
                    <td className="text-xs text-[var(--text-muted)]">{job.category || 'general'}</td>
                    <td>
                      <StatusBadge status={job.status} />
                      {job.lastError ? (
                        <div className="mt-1 max-w-[220px] truncate text-[11px] text-[var(--color-danger)]" title={job.lastError}>
                          {job.lastError}
                        </div>
                      ) : null}
                    </td>
                    <td className="text-xs">{new Date(job.createdAt).toLocaleString('en-IN')}</td>
                    <td>
                      {job.status !== 'sent' ? (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={retryMutation.isPending}
                          onClick={() => retryMutation.mutate(job._id)}
                        >
                          Retry
                        </button>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">
                          {job.provider || 'smtp'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

export default AdminEmailSettingsPanel
