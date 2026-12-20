import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import heroImg from '../../assets/hero.png'
import venueHallImg from '../../assets/venue-hall.jpg'
import venuePavilionImg from '../../assets/venue-pavilion.jpg'
import venuePoolsideImg from '../../assets/venue-poolside.jpg'
import { indianLocations } from '../../lib/constants'
import { requestLoginOtp } from './api'

function requestErrorMessage(error, fallback) {
  if (error.response?.status === 429) {
    const retryAfter = Number(error.response.headers?.['retry-after'])
    return retryAfter > 0
      ? `Too many requests. Try again in ${retryAfter} seconds.`
      : 'Too many requests. Please wait before trying again.'
  }
  if (
    !error.response?.data?.message &&
    error.request &&
    (!error.response || error.response.status >= 500)
  ) {
    return 'Cannot reach the API server on port 5000. Make sure the backend server is running and try again.'
  }
  return error.response?.data?.message || fallback
}

function EyeIcon({ visible }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      {visible ? (
        <>
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="m1 1 22 22" />
        </>
      ) : (
        <>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  )
}

function VenueCollageTile({ src, alt, className = '', objectPosition = 'center' }) {
  return (
    <div
      className={`overflow-hidden border-[3.5px] border-white bg-white shadow-[0_8px_22px_rgba(68,54,10,0.18)] ${className}`}
    >
      <img
        src={src}
        alt={alt}
        style={{ objectPosition }}
        className="h-full w-full object-cover"
      />
    </div>
  )
}

function Login({ initialTab = 'user' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const rawRedirect = searchParams.get('redirect') || ''
  const safeRedirect = /^\/(?!\/)/.test(rawRedirect) ? rawRedirect : ''
  const { login, loginWithOtp, register, logout } = useAuth()

  // Single-page portal tabs: 'user' (default, Admin Login hidden from public UI), 'admin' (via /admin/login or ?portal=admin), 'register'
  const requestedAdmin = initialTab === 'admin' || searchParams.get('portal') === 'admin'
  const [portalTab, setPortalTab] = useState(requestedAdmin ? 'admin' : initialTab)
  const [mode, setMode] = useState('password') // 'password' | 'otp'
  const [channel, setChannel] = useState('email')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [otp, setOtp] = useState('')
  const [step, setStep] = useState('request')
  const [rememberMe, setRememberMe] = useState(false)
  const [serverError, setServerError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Registration state
  const [regForm, setRegForm] = useState({
    name: '',
    email: '',
    phone: '',
    state: '',
    city: '',
    role: 'customer',
    password: '',
    confirmation: '',
    marketingConsent: false,
  })
  const [regErrors, setRegErrors] = useState({})
  const [approvalPending, setApprovalPending] = useState(false)
  const [showRegPassword, setShowRegPassword] = useState(false)

  const isAdminPortal = portalTab === 'admin'
  const isRegisterTab = portalTab === 'register'

  function switchPortalTab(nextTab) {
    setPortalTab(nextTab)
    setStep('request')
    setOtp('')
    setServerError('')
    setStatusMessage('')
    setRegErrors({})
    setApprovalPending(false)
  }

  function switchToPassword() {
    setMode('password')
    setStep('request')
    setOtp('')
    setServerError('')
    setStatusMessage('')
  }

  function changeChannel(nextChannel) {
    setMode('otp')
    setChannel(nextChannel)
    setStep('request')
    setIdentifier('')
    setOtp('')
    setServerError('')
    setStatusMessage('')
  }

  function validateOtpIdentifier() {
    if (channel === 'email') {
      return /^\S+@\S+\.\S+$/.test(identifier.trim()) ? '' : 'Enter a valid email address.'
    }
    return /^(?:\+?91[-\s]?)?[6-9]\d{9}$/.test(identifier.trim())
      ? ''
      : 'Enter a valid 10-digit Indian mobile number.'
  }

  function updateRegField(event) {
    const { name, value, type, checked } = event.target
    setRegForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }))
    setRegErrors((current) => ({ ...current, [name]: '' }))
    setServerError('')
  }

  function validateRegister() {
    const nextErrors = {}
    if (regForm.name.trim().length < 2) nextErrors.name = 'Name must be at least 2 characters.'
    if (!/^\S+@\S+\.\S+$/.test(regForm.email)) nextErrors.email = 'Enter a valid email.'
    if (!/^(?:\+?91[-\s]?)?[6-9]\d{9}$/.test(regForm.phone)) {
      nextErrors.phone = 'Enter a valid 10-digit Indian mobile number.'
    }
    if (!regForm.state) nextErrors.state = 'Choose your state or union territory.'
    if (!regForm.city.trim()) nextErrors.city = 'Enter your city or town.'
    if (regForm.password.length < 8) nextErrors.password = 'Password must be at least 8 characters.'
    if (regForm.password !== regForm.confirmation) {
      nextErrors.confirmation = 'Passwords do not match.'
    }
    return nextErrors
  }

  async function finishLoginRedirect(loggedUser) {
    if (isAdminPortal && loggedUser?.role !== 'admin') {
      await logout({ skipRequest: true })
      setServerError(
        `This account has role "${loggedUser?.role || 'customer'}". Please sign in through the User Login page.`,
      )
      return
    }

    const roleHome =
      loggedUser?.role === 'admin'
        ? '/admin'
        : loggedUser?.role === 'organizer'
          ? '/organizer'
          : loggedUser?.role === 'staff'
            ? '/scanner'
            : '/customer'
    const candidate = safeRedirect || location.state?.from?.pathname || ''
    const isCustomerOnly =
      candidate.startsWith('/customer') ||
      ['/bookings', '/tickets', '/cart', '/offers', '/track-orders', '/feedback', '/payments'].some(
        (p) => candidate === p || candidate.startsWith(`${p}/`),
      )
    const isAdminOnly = candidate.startsWith('/admin') && !candidate.startsWith('/admin/bookings')
    const isOrganizerOnly = candidate.startsWith('/organizer')
    const roleAllowed =
      loggedUser?.role === 'admin'
        ? !isCustomerOnly
        : loggedUser?.role === 'organizer'
          ? !isAdminOnly && !isCustomerOnly
          : loggedUser?.role === 'staff'
            ? candidate.startsWith('/scanner') || candidate === '/notifications' || candidate === '/settings'
            : !isAdminOnly && !isOrganizerOnly && !candidate.startsWith('/scanner')
    const canVisitCandidate = Boolean(candidate) && roleAllowed
    navigate(canVisitCandidate ? candidate : roleHome, { replace: true })
  }

  async function handleLoginSubmit(event) {
    event.preventDefault()
    setServerError('')
    setStatusMessage('')
    const portalPayload = isAdminPortal ? { portal: 'admin' } : {}

    if (mode === 'password') {
      const cleanIdentifier = identifier.trim()
      if (!cleanIdentifier) {
        setServerError('Enter your email or mobile number.')
        return
      }
      if (!password) {
        setServerError('Enter your password.')
        return
      }
      setSubmitting(true)
      try {
        const nextUser = await login({
          identifier: cleanIdentifier,
          ...(cleanIdentifier.includes('@') ? { email: cleanIdentifier } : {}),
          password,
          remember: rememberMe,
          ...portalPayload,
        })
        await finishLoginRedirect(nextUser)
      } catch (error) {
        setServerError(requestErrorMessage(error, 'Invalid credentials. Please try again.'))
      } finally {
        setSubmitting(false)
      }
      return
    }

    if (step === 'request') {
      const validationMessage = validateOtpIdentifier()
      if (validationMessage) {
        setServerError(validationMessage)
        return
      }
    }

    setSubmitting(true)
    try {
      if (step === 'request') {
        const response = await requestLoginOtp({
          channel,
          identifier: identifier.trim(),
          ...portalPayload,
        })
        setStep('verify')
        const developmentOtp = response.data.data?.developmentOtp
        setOtp(developmentOtp || '')
        setStatusMessage(
          developmentOtp
            ? `${response.data.message} Code: ${developmentOtp}`
            : response.data.message || `If an account matches, a code was sent by ${channel}.`,
        )
      } else {
        const nextUser = await loginWithOtp(
          { channel, identifier: identifier.trim(), otp, remember: rememberMe, ...portalPayload },
          rememberMe,
        )
        await finishLoginRedirect(nextUser)
      }
    } catch (error) {
      setServerError(requestErrorMessage(error, 'Unable to sign in. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault()
    const nextErrors = validateRegister()
    if (Object.keys(nextErrors).length) {
      setRegErrors(nextErrors)
      return
    }
    setSubmitting(true)
    setServerError('')
    try {
      const { confirmation: _confirmation, ...details } = regForm
      const registeredEmail = regForm.email.trim().toLowerCase()
      const { user: createdUser } = await register({
        ...details,
        name: regForm.name.trim(),
        email: registeredEmail,
        phone: regForm.phone.trim(),
      })
      if (createdUser?.role === 'organizer') {
        setApprovalPending(true)
        return
      }
      // Require an explicit login before entering the dashboard
      await logout()
      setPortalTab('user')
      setMode('password')
      setIdentifier(registeredEmail)
      setPassword('')
      setStatusMessage(
        'Account created successfully! Please sign in with your email and password to open your dashboard.',
      )
    } catch (error) {
      const fieldErrors = error.response?.data?.errors
      if (Array.isArray(fieldErrors)) {
        setRegErrors(Object.fromEntries(fieldErrors.map(({ field, message }) => [field, message])))
      }
      setServerError(
        requestErrorMessage(
          error,
          error.message || 'Unable to create your account. Please try again.',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function resendCode() {
    setSubmitting(true)
    setServerError('')
    setStatusMessage('')
    try {
      const response = await requestLoginOtp({
        channel,
        identifier: identifier.trim(),
        ...(isAdminPortal ? { portal: 'admin' } : {}),
      })
      const developmentOtp = response.data.data?.developmentOtp
      setStatusMessage(
        developmentOtp
          ? `${response.data.message} Code: ${developmentOtp}`
          : response.data.message || `If an account matches, a new code was sent by ${channel}.`,
      )
    } catch (error) {
      setServerError(requestErrorMessage(error, 'Unable to send a new code. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-screen w-full grid-cols-1 overflow-x-hidden bg-white text-[#111827] md:grid-cols-[1.12fr_0.95fr]">
      {/* Left Sunlit Golden Backdrop & Staggered Venue Photo Collage */}
      <section
        aria-label="Featured venues gallery"
        className="relative flex min-h-[200px] items-center justify-center overflow-hidden p-4 md:min-h-screen md:p-8 lg:p-10"
        style={{
          background:
            'radial-gradient(circle at 22% 20%, #fffef0 0%, #fef08a 48%, #facc15 100%)',
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -bottom-16 h-80 w-80 rounded-full bg-[#ca8a04]/15 blur-2xl"
        />

        {/* Mobile compact 3-tile ribbon */}
        <div className="relative z-10 grid w-full max-w-[540px] grid-cols-3 gap-2 md:hidden">
          <VenueCollageTile src={venuePavilionImg} alt="Garden event pavilion" className="h-28" />
          <VenueCollageTile src={venueHallImg} alt="Modern banquet auditorium" className="h-28" />
          <VenueCollageTile src={venuePoolsideImg} alt="Poolside event terrace" className="h-28" />
        </div>

        {/* Tablet & Desktop staggered 4-column mosaic */}
        <div className="relative z-10 hidden w-full max-w-[560px] grid-cols-4 items-center gap-2 md:grid">
          <div className="mt-10 grid gap-2">
            <VenueCollageTile
              src={venuePavilionImg}
              alt="Outdoor lawn pavilion"
              className="aspect-[4/3]"
              objectPosition="left center"
            />
            <VenueCollageTile
              src={venueHallImg}
              alt="Packed convention auditorium"
              className="aspect-square"
              objectPosition="center"
            />
            <VenueCollageTile
              src={heroImg}
              alt="Evening amphitheater venue"
              className="aspect-[4/3]"
            />
          </div>

          <div className="-mt-6 grid gap-2">
            <VenueCollageTile
              src={venueHallImg}
              alt="Warm convention entrance"
              className="aspect-[4/3]"
              objectPosition="left top"
            />
            <VenueCollageTile
              src={venuePavilionImg}
              alt="Sunlit stone pavilion"
              className="aspect-[3/4]"
              objectPosition="center"
            />
            <VenueCollageTile
              src={venuePoolsideImg}
              alt="Garden wedding pergola"
              className="aspect-square"
              objectPosition="right center"
            />
          </div>

          <div className="-mt-2 grid gap-2">
            <VenueCollageTile
              src={venuePoolsideImg}
              alt="Brick event hall exterior"
              className="aspect-[4/3]"
              objectPosition="left center"
            />
            <VenueCollageTile
              src={venuePoolsideImg}
              alt="Resort poolside venue"
              className="aspect-[4/3]"
              objectPosition="center"
            />
            <VenueCollageTile
              src={venuePavilionImg}
              alt="Banquet terrace seating"
              className="aspect-[4/3]"
              objectPosition="right bottom"
            />
          </div>

          <div className="-mt-12 grid gap-2">
            <VenueCollageTile
              src={heroImg}
              alt="Sunset rooftop stage"
              className="aspect-square"
            />
            <VenueCollageTile
              src={venuePavilionImg}
              alt="Main pavilion canopy"
              className="aspect-[4/3]"
              objectPosition="top center"
            />
            <VenueCollageTile
              src={venueHallImg}
              alt="Conference hall seating"
              className="aspect-[4/3]"
              objectPosition="bottom right"
            />
          </div>
        </div>
      </section>

      {/* Right Crisp White Auth Panel: User Login (first!), Admin Login & Registration on ONE page */}
      <section className="flex items-center justify-center bg-white px-6 py-8 sm:px-10">
        <div className="w-full max-w-[390px]">
          {/* Centered Geometric Brand Mark */}
          <div className="mb-3 flex justify-center">
            <Link to="/" aria-label="Tickety home" className="inline-block no-underline">
              <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
                <path d="M12 10h16l10 24L48 10h10L38 52h-8L12 10Z" fill="#116b3b" />
                <path d="M26 44h16l-8 14-8-14Z" fill="#eab308" />
                <path d="M11 33c11-7 31-8 44-1-12 2-32 4-44 1Z" fill="#116b3b" />
              </svg>
            </Link>
          </div>

          <div className="text-center">
            <h1
              className="m-0 font-sans font-extrabold tracking-tight text-[#111827]"
              style={{ fontSize: '24px', lineHeight: '1.22', letterSpacing: '-0.025em' }}
            >
              {isRegisterTab
                ? 'Create Your Account'
                : isAdminPortal
                  ? 'Admin Portal Sign In'
                  : 'Welcome Back to Tickety !'}
            </h1>
            <p className="mt-1 mb-4 text-xs font-medium text-[#6b7280]">
              {isRegisterTab
                ? 'Register to book events, track orders & manage tickets'
                : isAdminPortal
                  ? 'Sign in with verified Administrator credentials'
                  : 'Please Enter Your Details'}
            </p>
          </div>

          {isRegisterTab ? (
            approvalPending ? (
              <div className="space-y-4 rounded-xl border border-[#d1d5db] bg-[#f9fafb] p-5 text-center">
                <p className="m-0 text-xs font-bold tracking-wider text-[#116b3b] uppercase">
                  Application Received
                </p>
                <p className="m-0 text-sm text-[#374151]">
                  An administrator needs to approve your organizer account before you can sign in.
                </p>
                <button
                  type="button"
                  onClick={() => switchPortalTab('user')}
                  className="min-h-10 w-full cursor-pointer rounded-[6px] bg-[#116b3b] text-sm font-bold text-white"
                >
                  Back to Login
                </button>
              </div>
            ) : (
              <form onSubmit={handleRegisterSubmit} noValidate className="space-y-3">
                <div>
                  <label htmlFor="reg-role" className="mb-1 block text-xs font-semibold text-[#374151]">
                    Account Type
                  </label>
                  <select
                    id="reg-role"
                    name="role"
                    value={regForm.role}
                    onChange={updateRegField}
                    className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827]"
                  >
                    <option value="customer">User / Customer (Instant access)</option>
                    <option value="organizer">Event Organizer (Requires Admin approval)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="reg-name" className="mb-1 block text-xs font-semibold text-[#374151]">
                      Full Name
                    </label>
                    <input
                      id="reg-name"
                      name="name"
                      value={regForm.name}
                      onChange={updateRegField}
                      placeholder="Raju Gunta"
                      autoComplete="name"
                      className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827]"
                    />
                    {regErrors.name && <small className="text-red-600">{regErrors.name}</small>}
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="mb-1 block text-xs font-semibold text-[#374151]">
                      Mobile Number
                    </label>
                    <input
                      id="reg-phone"
                      name="phone"
                      type="tel"
                      value={regForm.phone}
                      onChange={updateRegField}
                      placeholder="9876543210"
                      autoComplete="tel-national"
                      className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827]"
                    />
                    {regErrors.phone && <small className="text-red-600">{regErrors.phone}</small>}
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className="mb-1 block text-xs font-semibold text-[#374151]">
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    name="email"
                    type="email"
                    value={regForm.email}
                    onChange={updateRegField}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827]"
                  />
                  {regErrors.email && <small className="text-red-600">{regErrors.email}</small>}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="reg-state" className="mb-1 block text-xs font-semibold text-[#374151]">
                      State
                    </label>
                    <select
                      id="reg-state"
                      name="state"
                      value={regForm.state}
                      onChange={(event) => {
                        updateRegField(event)
                        setRegForm((current) => ({ ...current, state: event.target.value, city: '' }))
                      }}
                      className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-2.5 text-sm text-[#111827]"
                    >
                      <option value="">Choose state</option>
                      {Object.keys(indianLocations)
                        .sort()
                        .map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                    </select>
                    {regErrors.state && <small className="text-red-600">{regErrors.state}</small>}
                  </div>
                  <div>
                    <label htmlFor="reg-city" className="mb-1 block text-xs font-semibold text-[#374151]">
                      City
                    </label>
                    <input
                      id="reg-city"
                      name="city"
                      type="text"
                      list="registration-cities"
                      disabled={!regForm.state}
                      value={regForm.city}
                      onChange={updateRegField}
                      placeholder={regForm.state ? 'Enter city' : 'Select state first'}
                      className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827] disabled:bg-gray-100"
                    />
                    <datalist id="registration-cities">
                      {(indianLocations[regForm.state] || []).map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                    {regErrors.city && <small className="text-red-600">{regErrors.city}</small>}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="reg-password" className="mb-1 block text-xs font-semibold text-[#374151]">
                      Password
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="reg-password"
                        name="password"
                        type={showRegPassword ? 'text' : 'password'}
                        value={regForm.password}
                        onChange={updateRegField}
                        autoComplete="new-password"
                        className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white pr-9 pl-3 text-sm text-[#111827]"
                      />
                      <button
                        type="button"
                        aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowRegPassword((prev) => !prev)}
                        className="absolute right-2 flex h-6 w-6 cursor-pointer items-center justify-center text-[#4b5563]"
                      >
                        <EyeIcon visible={showRegPassword} />
                      </button>
                    </div>
                    {regErrors.password && <small className="text-red-600">{regErrors.password}</small>}
                  </div>
                  <div>
                    <label htmlFor="reg-confirm" className="mb-1 block text-xs font-semibold text-[#374151]">
                      Confirm Password
                    </label>
                    <input
                      id="reg-confirm"
                      name="confirmation"
                      type={showRegPassword ? 'text' : 'password'}
                      value={regForm.confirmation}
                      onChange={updateRegField}
                      autoComplete="new-password"
                      className="min-h-9 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827]"
                    />
                    {regErrors.confirmation && (
                      <small className="text-red-600">{regErrors.confirmation}</small>
                    )}
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2 text-[11px] text-[#4b5563]">
                  <input
                    type="checkbox"
                    name="marketingConsent"
                    checked={Boolean(regForm.marketingConsent)}
                    onChange={updateRegField}
                    className="mt-0.5 accent-[#116b3b]"
                  />
                  <span>Receive event highlights and curated offers (optional).</span>
                </label>

                {serverError && (
                  <p className="m-0 rounded-md bg-red-50 px-3 py-2 text-xs font-semibold text-red-700" role="alert">
                    {serverError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[6px] bg-[#116b3b] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#0d572f] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span>{submitting ? 'Creating account...' : 'Register & Continue'}</span>
                  <span aria-hidden="true">→</span>
                </button>

                <p className="mt-3 text-center text-xs text-[#6b7280]">
                  Already registered?{' '}
                  <button
                    type="button"
                    onClick={() => switchPortalTab('user')}
                    className="cursor-pointer font-bold text-[#116b3b] hover:underline"
                  >
                    User Login
                  </button>
                </p>
              </form>
            )
          ) : (
            <>
              {/* Auth Method Sub-Switch (Password default + Email/Phone OTP preserved) */}
              <div
                className="mb-4 grid grid-cols-3 gap-1 rounded-lg border border-[#e5e7eb] bg-[#f8fafc] p-1 text-[11px] font-bold"
                role="group"
                aria-label="Choose sign-in method"
              >
                <button
                  type="button"
                  onClick={switchToPassword}
                  aria-pressed={mode === 'password'}
                  className={`min-h-8 cursor-pointer rounded-md px-2 transition ${
                    mode === 'password'
                      ? 'bg-[#116b3b] text-white shadow-xs'
                      : 'text-[#6b7280] hover:text-[#111827]'
                  }`}
                >
                  Password
                </button>
                <button
                  type="button"
                  disabled={mode === 'otp' && step === 'verify'}
                  onClick={() => changeChannel('email')}
                  aria-pressed={mode === 'otp' && channel === 'email'}
                  className={`min-h-8 cursor-pointer rounded-md px-2 transition ${
                    mode === 'otp' && channel === 'email'
                      ? 'bg-[#116b3b] text-white shadow-xs'
                      : 'text-[#6b7280] hover:text-[#111827]'
                  }`}
                >
                  Email OTP
                </button>
                <button
                  type="button"
                  disabled={mode === 'otp' && step === 'verify'}
                  onClick={() => changeChannel('phone')}
                  aria-pressed={mode === 'otp' && channel === 'phone'}
                  className={`min-h-8 cursor-pointer rounded-md px-2 transition ${
                    mode === 'otp' && channel === 'phone'
                      ? 'bg-[#116b3b] text-white shadow-xs'
                      : 'text-[#6b7280] hover:text-[#111827]'
                  }`}
                >
                  Phone OTP
                </button>
              </div>

              <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
                {mode === 'password' ? (
                  <>
                    <div>
                      <label
                        htmlFor="identifier"
                        className="mb-1.5 block text-xs font-semibold text-[#374151]"
                      >
                        Username
                      </label>
                      <input
                        id="identifier"
                        name="identifier"
                        type="text"
                        placeholder={isAdminPortal ? 'admin@tickety.app' : 'customer@tickety.app'}
                        value={identifier}
                        onChange={(event) => {
                          setIdentifier(event.target.value)
                          setServerError('')
                        }}
                        autoComplete="username"
                        className="min-h-10 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827] placeholder-[#9ca3af] transition focus:border-[#116b3b] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="password"
                        className="mb-1.5 block text-xs font-semibold text-[#374151]"
                      >
                        Password
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id="password"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(event) => {
                            setPassword(event.target.value)
                            setServerError('')
                          }}
                          autoComplete="current-password"
                          className="min-h-10 w-full rounded-[6px] border border-[#9ca3af] bg-white pr-10 pl-3 text-sm text-[#111827] transition focus:border-[#116b3b] focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-2.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded text-[#4b5563] hover:text-[#111827]"
                        >
                          <EyeIcon visible={showPassword} />
                        </button>
                      </div>
                    </div>
                  </>
                ) : step === 'request' ? (
                  <div>
                    <label
                      htmlFor="identifier"
                      className="mb-1.5 block text-xs font-semibold text-[#374151]"
                    >
                      {channel === 'email' ? 'Email address' : 'Mobile number'}
                    </label>
                    <input
                      id="identifier"
                      name="identifier"
                      type={channel === 'email' ? 'email' : 'tel'}
                      inputMode={channel === 'email' ? 'email' : 'tel'}
                      placeholder={
                        channel === 'email'
                          ? isAdminPortal
                            ? 'admin@tickety.app'
                            : 'you@example.com'
                          : '98765 43210'
                      }
                      value={identifier}
                      onChange={(event) => {
                        setIdentifier(event.target.value)
                        setServerError('')
                      }}
                      autoComplete={channel === 'email' ? 'email' : 'tel-national'}
                      className="min-h-10 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 text-sm text-[#111827] transition focus:border-[#116b3b] focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="otp" className="mb-1.5 block text-xs font-semibold text-[#374151]">
                      Six-digit code
                    </label>
                    <input
                      id="otp"
                      name="otp"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="000000"
                      value={otp}
                      onChange={(event) => {
                        setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))
                        setServerError('')
                      }}
                      className="min-h-10 w-full rounded-[6px] border border-[#9ca3af] bg-white px-3 font-mono text-sm tracking-widest text-[#111827] transition focus:border-[#116b3b] focus:outline-none"
                    />
                    <p className="mt-1.5 text-xs text-[#6b7280]">Code sent to {identifier}</p>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-[#4b5563]">
                    <input
                      name="rememberMe"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) => setRememberMe(event.target.checked)}
                      className="h-3.5 w-3.5 accent-[#116b3b]"
                    />
                    Remember Me
                  </label>
                  <Link
                    to="/forgot-password"
                    className="font-semibold text-[#116b3b] no-underline hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>

                {serverError && (
                  <p
                    className="m-0 rounded-md bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                    role="alert"
                  >
                    {serverError}
                  </p>
                )}
                {statusMessage && (
                  <p
                    className="m-0 rounded-md bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
                    role="status"
                  >
                    {statusMessage}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || (mode === 'otp' && step === 'verify' && otp.length !== 6)}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[6px] bg-[#116b3b] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#0d572f] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    mode === 'password' ? (
                      'Logging in...'
                    ) : step === 'request' ? (
                      'Sending code...'
                    ) : (
                      'Verifying...'
                    )
                  ) : mode === 'password' ? (
                    <>
                      <span>{isAdminPortal ? 'Log in as Admin' : 'Log in'}</span>
                      <span aria-hidden="true">→</span>
                    </>
                  ) : step === 'request' ? (
                    'Send sign-in code'
                  ) : (
                    'Verify and sign in'
                  )}
                </button>
              </form>

              {mode === 'otp' && step === 'verify' && (
                <div className="mt-3 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={resendCode}
                    className="cursor-pointer font-semibold text-[#116b3b] hover:underline"
                  >
                    Resend code
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setStep('request')
                      setOtp('')
                      setStatusMessage('')
                      setServerError('')
                    }}
                    className="cursor-pointer font-semibold text-[#4b5563] hover:underline"
                  >
                    Change {channel === 'email' ? 'email' : 'number'}
                  </button>
                </div>
              )}

              {!isAdminPortal ? (
                <p className="mt-4 text-center text-xs text-[#6b7280]">
                  New here?{' '}
                  <button
                    type="button"
                    onClick={() => switchPortalTab('register')}
                    className="cursor-pointer font-bold text-[#116b3b] hover:underline"
                  >
                    Create an account
                  </button>
                </p>
              ) : (
                <p className="mt-4 text-center text-xs text-[#6b7280]">
                  <Link to="/login" className="font-bold text-[#116b3b] no-underline hover:underline">
                    ← Back to User Login
                  </Link>
                </p>
              )}
            </>
          )}

          <p className="mt-4 text-center text-[11px] leading-relaxed text-[#6b7280]">
            For inquiries, you can contact{' '}
            <a
              href="mailto:support@tickety.app"
              className="font-medium text-[#2563eb] no-underline hover:underline"
            >
              support@tickety.app
            </a>{' '}
            for assistance
          </p>
        </div>
      </section>
    </main>
  )
}

export default Login
