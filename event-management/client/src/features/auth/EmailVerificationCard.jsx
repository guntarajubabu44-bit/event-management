import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useAuth } from '../../app/AuthContext'
import { Badge, Button, useToast } from '../../shared/ui'
import { resendVerification, verifyEmail } from './api'

function EmailVerificationCard({ compact = false }) {
  const { user, setUser } = useAuth()
  const { showToast } = useToast()
  const [otp, setOtp] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const resendMutation = useMutation({
    mutationFn: () => resendVerification({ email: user?.email }),
    onSuccess: (response) => {
      setErrorMessage('')
      setCodeSent(true)
      const devToken = response.data?.data?.verificationToken
      const msg = devToken
        ? `Email server not yet connected. Development code: ${devToken}`
        : `Verification code sent to ${user?.email}. Check your Inbox or Spam folder.`
      setStatusMessage(msg)
      if (devToken) setOtp(devToken)
      showToast(devToken ? 'Development verification code ready.' : 'Verification email sent!', 'success')
    },
    onError: (err) => {
      const msg = err.response?.data?.message || 'Unable to send verification email right now.'
      setStatusMessage('')
      setErrorMessage(msg)
      showToast(msg, 'danger')
    },
  })

  const verifyMutation = useMutation({
    mutationFn: () => verifyEmail({ email: user?.email, otp }),
    onSuccess: (response) => {
      setErrorMessage('')
      const updatedUser = response.data?.data?.user || { ...user, emailVerified: true }
      setUser(updatedUser)
      setOtp('')
      setCodeSent(false)
      setStatusMessage('Email verified!')
      showToast('Email address verified!', 'success')
    },
    onError: (err) => {
      const msg = err.response?.data?.message || 'Invalid or expired verification code.'
      setErrorMessage(msg)
      showToast(msg, 'danger')
    },
  })

  if (!user) return null
  if (compact && user.emailVerified) return null

  return (
    <div
      className={
        compact
          ? 'rounded-2xl border border-[var(--color-accent)]/35 bg-[var(--surface-card)] p-4 sm:p-5'
          : 'mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 p-4'
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-[var(--text-primary)]">{user.email}</span>
            <Badge variant={user.emailVerified ? 'success' : 'warning'}>
              {user.emailVerified ? 'Email verified' : 'Verification needed'}
            </Badge>
          </div>
          <p className="m-0 mt-1 text-xs text-[var(--text-muted)]">
            {user.emailVerified
              ? 'Your email receives OTP sign-in codes, booking stubs, and event reminders.'
              : 'Verify your email so booking QR tickets, password resets, and email OTP sign-in reach your inbox.'}
          </p>
        </div>
        {!user.emailVerified && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={resendMutation.isPending}
            onClick={() => resendMutation.mutate()}
          >
            {codeSent ? 'Resend code' : 'Send verification code'}
          </Button>
        )}
      </div>

      {!user.emailVerified && (
        <div className="mt-3 flex flex-wrap items-end gap-2.5">
          <div className="min-w-[180px]">
            <label
              htmlFor={compact ? 'dashboard-verify-otp' : 'settings-verify-otp'}
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              6-digit email verification code
            </label>
            <input
              id={compact ? 'dashboard-verify-otp' : 'settings-verify-otp'}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="min-h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm tracking-[0.2em] text-[var(--text-primary)]"
            />
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!/^\d{6}$/.test(otp)}
            loading={verifyMutation.isPending}
            onClick={() => verifyMutation.mutate()}
          >
            Verify email
          </Button>
        </div>
      )}

      {statusMessage ? (
        <p className="m-0 mt-2.5 text-xs font-semibold text-[var(--color-success)]" role="status">
          {statusMessage}
        </p>
      ) : null}
      {errorMessage ? (
        <p className="m-0 mt-2.5 text-xs font-semibold text-[var(--color-danger)]" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  )
}

export default EmailVerificationCard
