import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { ActionButton, Button, useToast } from '../../shared/ui'
import EmailVerificationCard from '../auth/EmailVerificationCard'
import { changePassword, deleteMe, logoutEverywhere, updateMe } from '../auth/api'

const providers = [
  ['upi', 'UPI ID'],
  ['phonepe', 'PhonePe number or ID'],
  ['googlepay', 'Google Pay number or ID'],
]
const blankAccount = { provider: 'upi', label: '', value: '', details: '', enabled: true }

function Settings() {
  const { user, setUser, logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.name || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [marketingConsent, setMarketingConsent] = useState(Boolean(user?.marketingConsent))
  const [notifPrefs, setNotifPrefs] = useState({
    inApp: user?.notificationPreferences?.inApp !== false,
    emailBooking: user?.notificationPreferences?.emailBooking !== false,
    emailPayment: user?.notificationPreferences?.emailPayment !== false,
    emailReminders: user?.notificationPreferences?.emailReminders !== false,
  })
  const [locationConsent, setLocationConsent] = useState(Boolean(user?.location?.locationConsent))
  const [location, setLocation] = useState({
    country: user?.location?.country || '',
    state: user?.location?.state || '',
    district: user?.location?.district || '',
    city: user?.location?.city || '',
    area: user?.location?.area || '',
    pincode: user?.location?.pincode || '',
    gps: user?.location?.gps?.latitude != null ? user.location.gps : null,
  })
  const [locationMessage, setLocationMessage] = useState('')
  const [accounts, setAccounts] = useState(user?.paymentAccounts || [])
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const saveMutation = useMutation({
    mutationFn: (payload) => updateMe(payload),
    onSuccess: (response) => {
      setUser(response.data.data)
      setName(response.data.data.name || '')
      setPhone(response.data.data.phone || '')
      setAccounts(response.data.data.paymentAccounts || [])
      setMarketingConsent(Boolean(response.data.data.marketingConsent))
      if (response.data.data.notificationPreferences) {
        setNotifPrefs(response.data.data.notificationPreferences)
      }
      setLocationConsent(Boolean(response.data.data.location?.locationConsent))
      setLocation(response.data.data.location || {})
      setMessage(response.data.message)
      setError('')
      showToast(response.data.message || 'Settings saved.', 'success')
    },
    onError: (requestError) => {
      const msg = requestError.response?.data?.message || 'Unable to save settings.'
      setError(msg)
      showToast(msg, 'danger')
    },
  })

  const passwordMutation = useMutation({
    mutationFn: (payload) => changePassword(payload),
    onSuccess: (response) => {
      if (response.data?.data?.token) {
        const target = sessionStorage.getItem('token') ? sessionStorage : localStorage
        target.setItem('token', response.data.data.token)
      }
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordError('')
      const msg = response.data?.message || 'Password updated successfully.'
      setPasswordMessage(msg)
      showToast(msg, 'success')
    },
    onError: (err) => {
      const msg = err.response?.data?.message || 'Unable to update password.'
      setPasswordMessage('')
      setPasswordError(msg)
      showToast(msg, 'danger')
    },
  })

  function resetProfileForm() {
    setName(user?.name || '')
    setPhone(user?.phone || '')
    setAccounts(user?.paymentAccounts || [])
    setMarketingConsent(Boolean(user?.marketingConsent))
    setNotifPrefs({
      inApp: user?.notificationPreferences?.inApp !== false,
      emailBooking: user?.notificationPreferences?.emailBooking !== false,
      emailPayment: user?.notificationPreferences?.emailPayment !== false,
      emailReminders: user?.notificationPreferences?.emailReminders !== false,
    })
    setLocationConsent(Boolean(user?.location?.locationConsent))
    setLocation(user?.location || {})
    setError('')
    setMessage('')
    showToast('Unsaved profile edits reverted.', 'info')
  }

  const deleteAccountMutation = useMutation({
    mutationFn: (payload) => deleteMe(payload),
    onSuccess: async () => {
      await logout()
      navigate('/', { replace: true })
    },
    onError: (err) => {
      setDeleteError(err.response?.data?.message || 'Unable to delete account.')
    },
  })

  function updateAccount(index, field, value) {
    setAccounts((current) =>
      current.map((account, accountIndex) =>
        accountIndex === index ? { ...account, [field]: value } : account,
      ),
    )
  }

  function submit(event) {
    event.preventDefault()
    setMessage('')
    setError('')
    saveMutation.mutate({
      ...(name.trim().length >= 2 ? { name: name.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      marketingConsent,
      notificationPreferences: notifPrefs,
      ...(user?.role === 'customer'
        ? { locationConsent, location: locationConsent ? location : undefined }
        : {}),
      ...(user?.role !== 'customer' ? { paymentAccounts: accounts } : {}),
    })
  }

  return (
    <main className="page-shell settings-shell">
      <p className="eyebrow">Account</p>
      <h1>Settings</h1>
      <p className="lede">
        {user?.role === 'customer'
          ? 'Keep your contact details and communication preferences current.'
          : 'Keep your contact details current and configure how customers can pay you.'}
      </p>
      <form className="settings-form" onSubmit={submit}>
        <section className="settings-section">
          <h2>Profile &amp; Contact</h2>
          <div className="form-field">
            <label htmlFor="settings-name">Full name</label>
            <input
              id="settings-name"
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your full name"
            />
          </div>
          <div className="form-field mt-3">
            <label htmlFor="settings-phone">Phone number</label>
            <input
              id="settings-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+91 98765 43210"
            />
          </div>
          <EmailVerificationCard />
        </section>
        {user?.role !== 'customer' && (
          <section className="settings-section">
            <div className="section-heading">
              <h2>Payment accounts</h2>
              <button
                type="button"
                className="text-link"
                onClick={() => setAccounts((current) => [...current, { ...blankAccount }])}
              >
                + Add account
              </button>
            </div>
            <p className="settings-note">
              Add at least one UPI ID, PhonePe, or Google Pay account. Customers see these payment
              instructions after booking. Bank account numbers, passwords, PINs, and OTPs are not
              accepted here.
            </p>
            {!accounts.length && <p className="empty-inline">No payment accounts yet.</p>}
            {accounts.map((account, index) => (
              <div className="account-row" key={`${index}-${account.provider}`}>
                <select
                  aria-label="Payment provider"
                  value={account.provider}
                  onChange={(event) => updateAccount(index, 'provider', event.target.value)}
                >
                  {providers.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Account label"
                  value={account.label || ''}
                  onChange={(event) => updateAccount(index, 'label', event.target.value)}
                  placeholder="Label, e.g. Event Desk"
                />
                <input
                  aria-label="Account value"
                  value={account.value || ''}
                  onChange={(event) => updateAccount(index, 'value', event.target.value)}
                  placeholder={
                    account.provider === 'upi' ? 'yourname@bank' : 'Phone number or payment ID'
                  }
                  required
                />
                <input
                  aria-label="Account details"
                  value={account.details || ''}
                  onChange={(event) => updateAccount(index, 'details', event.target.value)}
                  placeholder="Optional payment note"
                />
                <button
                  type="button"
                  className="danger-button"
                  onClick={() =>
                    setAccounts((current) =>
                      current.filter((_, accountIndex) => accountIndex !== index),
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </section>
        )}
        {user?.role === 'customer' && (
          <section className="settings-section">
            <h2>Location and booking preferences</h2>
            <p className="settings-note">
              Location is optional and used for location-based event discovery and aggregate platform
              analytics. Tick consent before saving. Tickety does not track location in the background.
            </p>
            <label className="flex items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={locationConsent}
                onChange={(event) => {
                  setLocationConsent(event.target.checked)
                  setLocationMessage('')
                  if (!event.target.checked) setLocation((current) => ({ ...current, gps: null }))
                }}
              />
              <span>I consent to Tickety saving the location details I provide.</span>
            </label>
            {locationConsent && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mt-4">
                  {[
                    ['country', 'Country'], ['state', 'State'], ['district', 'District'],
                    ['city', 'City'], ['area', 'Area / locality'], ['pincode', 'Pincode'],
                  ].map(([field, label]) => (
                    <div className="form-field" key={field}>
                      <label htmlFor={`location-${field}`}>{label}</label>
                      <input
                        id={`location-${field}`}
                        value={location[field] || ''}
                        maxLength={field === 'area' ? 120 : 80}
                        onChange={(event) => setLocation((current) => ({ ...current, [field]: event.target.value }))}
                      />
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="secondary-button mt-3"
                  onClick={() => {
                    setLocationMessage('')
                    if (!navigator.geolocation) {
                      setLocationMessage('This browser does not provide location access.')
                      return
                    }
                    navigator.geolocation.getCurrentPosition(
                      ({ coords }) => {
                        setLocation((current) => ({
                          ...current,
                          gps: { latitude: coords.latitude, longitude: coords.longitude },
                        }))
                        setLocationMessage('Location captured once. Save settings to store it.')
                      },
                      () => setLocationMessage('Location was not shared. You can enter your area manually.'),
                      { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 },
                    )
                  }}
                >
                  Use my current location once
                </button>
                {location.gps?.latitude != null && (
                  <div className="flex flex-wrap items-center gap-3 mt-2">
                    <p className="settings-note">
                      GPS coordinates are ready to save ({Number(location.gps.latitude).toFixed(4)}, {Number(location.gps.longitude).toFixed(4)}).
                    </p>
                    <button type="button" className="text-link" onClick={() => setLocation((current) => ({ ...current, gps: null }))}>
                      Clear GPS coordinates
                    </button>
                  </div>
                )}
                {locationMessage && <p className="settings-note mt-2" role="status">{locationMessage}</p>}
              </>
            )}
          </section>
        )}
        {user?.role === 'customer' && (
          <section className="settings-section">
            <h2>Payment details</h2>
            <p className="settings-note">
              Payment instructions are provided by each event organizer and appear after you reserve
              a seat. If you organize events, sign up or sign in with an organizer account to add
              your UPI details here.
            </p>
          </section>
        )}
        <section className="settings-section">
          <h2>Notification preferences</h2>
          <p className="settings-note">
            Control real-time in-app alerts and email updates for your account.
          </p>
          <div className="mt-3 space-y-2.5 text-sm font-medium">
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={notifPrefs.inApp}
                onChange={(e) => setNotifPrefs({ ...notifPrefs, inApp: e.target.checked })}
              />
              <span>In-app real-time notifications &amp; bell alerts</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={notifPrefs.emailBooking}
                onChange={(e) => setNotifPrefs({ ...notifPrefs, emailBooking: e.target.checked })}
              />
              <span>Booking &amp; ticket confirmation emails</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={notifPrefs.emailPayment}
                onChange={(e) => setNotifPrefs({ ...notifPrefs, emailPayment: e.target.checked })}
              />
              <span>Payment &amp; refund status emails</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={notifPrefs.emailReminders}
                onChange={(e) => setNotifPrefs({ ...notifPrefs, emailReminders: e.target.checked })}
              />
              <span>Upcoming event reminder emails</span>
            </label>
          </div>
        </section>
        <section className="settings-section">
          <h2>Marketing messages &amp; consent</h2>
          <label className="flex items-center gap-2.5 text-sm font-medium">
            <input
              type="checkbox"
              checked={marketingConsent}
              onChange={(event) => setMarketingConsent(event.target.checked)}
            />
            <span>Receive promotional event highlights and recommendations</span>
          </label>
          <p className="settings-note">
            You can opt out at any time. Essential booking confirmations and ticket passes are always
            delivered.
          </p>
        </section>
        {message && <p className="success-message">{message}</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving...' : 'Save settings'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={saveMutation.isPending}
            onClick={resetProfileForm}
          >
            Cancel changes
          </Button>
        </div>
      </form>

      <section className="settings-section mt-6">
        <h2>Change password</h2>
        <p className="settings-note">
          Update your password. This rotates your session and revokes other signed-in devices.
        </p>
        <form
          className="mt-4 max-w-md space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            setPasswordError('')
            setPasswordMessage('')
            if (newPassword.length < 8) {
              setPasswordError('New password must be at least 8 characters.')
              return
            }
            if (newPassword !== confirmPassword) {
              setPasswordError('New password and confirmation do not match.')
              return
            }
            passwordMutation.mutate({ currentPassword, newPassword })
          }}
        >
          <div className="form-field">
            <label htmlFor="current-password">Current password</label>
            <input
              id="current-password"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="confirm-new-password">Confirm new password</label>
            <input
              id="confirm-new-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          {passwordMessage && (
            <p className="success-message" role="status">
              {passwordMessage}
            </p>
          )}
          {passwordError && (
            <p className="form-error" role="alert">
              {passwordError}
            </p>
          )}
          <Button type="submit" variant="secondary" loading={passwordMutation.isPending}>
            {passwordMutation.isPending ? 'Updating...' : 'Update password'}
          </Button>
        </form>
      </section>

      <section className="settings-section mt-6">
        <h2>Sessions &amp; security</h2>
        <p className="settings-note">
          Sign out from all browsers and mobile sessions across all devices immediately.
        </p>
        <div className="mt-3">
          <ActionButton
            variant="danger"
            confirm={{
              title: 'Sign out from all devices?',
              message:
                'Every active session and refresh token on your other browsers and devices will be revoked immediately.',
              confirmLabel: 'Logout everywhere',
              tone: 'danger',
            }}
            action={() => logoutEverywhere()}
            onSuccess={async () => {
              await logout({ skipRequest: true })
              navigate('/login', { replace: true })
            }}
          >
            Logout everywhere
          </ActionButton>
        </div>
      </section>

      <section className="settings-section settings-danger-section">
        <p className="eyebrow">Danger zone</p>
        <h2>Delete my account</h2>
        <p className="settings-note">
          Permanently removes your account and revokes all active sessions. Unpaid seat holds will
          be cancelled and returned to event availability.
        </p>
        <form
          autoComplete="off"
          className="mt-4 max-w-md space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            setDeleteError('')
            deleteAccountMutation.mutate({
              confirm: deleteConfirm.trim(),
              ...(deletePassword ? { password: deletePassword } : {}),
            })
          }}
        >
          <div className="form-field">
            <label htmlFor="delete-confirm">Type DELETE to confirm</label>
            <input
              id="delete-confirm"
              name="account-deletion-phrase"
              type="text"
              required
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="DELETE"
            />
          </div>
          <div className="form-field">
            <label htmlFor="delete-password">Current password (if set)</label>
            <input
              id="delete-password"
              name="current-password-verification"
              type="password"
              autoComplete="new-password"
              data-lpignore="true"
              data-1p-ignore="true"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
            />
          </div>
          {deleteError && (
            <p className="form-error" role="alert">
              {deleteError}
            </p>
          )}
          <button
            type="submit"
            className="danger-button"
            disabled={deleteAccountMutation.isPending || deleteConfirm.trim() !== 'DELETE'}
          >
            {deleteAccountMutation.isPending ? 'Deleting account...' : 'Permanently delete account'}
          </button>
        </form>
      </section>
    </main>
  )
}

export default Settings
