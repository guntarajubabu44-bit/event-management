import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import TicketCard from '../../components/ui/TicketCard'
import { eventTypes, indianLocations } from '../../lib/constants'
import { dateOnlyIndia, money, toInputDate } from '../../lib/format'
import { getPublicCategories } from '../discover/api'

const blankEvent = {
  title: '',
  description: '',
  category: 'wedding',
  location: '',
  venue: '',
  venues: '',
  city: '',
  state: '',
  startDate: '',
  endDate: '',
  unavailableDates: '',
  capacity: 1,
  ticketPrice: 0,
  advanceAmount: 0,
  advancePercentage: 0,
  requiresApproval: false,
  status: 'draft',
  images: '',
  imageFiles: [],
  videos: '',
  videoFiles: [],
  packages: [],
  services: [],
  featuredImage: '',
  termsAndConditions: '',
  cancellationPolicy: '',
}
const emptyInitialData = {}

function parseVideoUrls(value) {
  return String(value || '')
    .split('\n')
    .map((video) => video.trim())
    .filter(Boolean)
}

function isHttpVideoUrl(value) {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname)
  } catch {
    return false
  }
}

function hasServiceDetails(item) {
  const price = item.price
  return Boolean(
    item.name?.trim() ||
    item.description?.trim() ||
    (price !== '' && price !== null && price !== undefined && Number(price) !== 0),
  )
}

function isValidServicePrice(value) {
  return (
    value !== '' &&
    value !== null &&
    value !== undefined &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0
  )
}

function initialForm(data) {
  const price = Number(data.ticketPrice || 0)
  const advancePercentage =
    price > 0 ? Math.round((Number(data.advanceAmount || 0) / price) * 1000) / 10 : 0
  return {
    ...blankEvent,
    ...data,
    capacity: data.capacity ?? (data._id ? '' : blankEvent.capacity),
    requiresApproval: Boolean(data.requiresApproval),
    advancePercentage,
    images: Array.isArray(data.images) ? data.images.join('\n') : data.images || '',
    imageFiles: [],
    videos: Array.isArray(data.videos) ? data.videos.join('\n') : data.videos || '',
    videoFiles: [],
    venues: Array.isArray(data.venues)
      ? data.venues.filter((venue) => venue !== data.venue).join('\n')
      : data.venues || '',
    unavailableDates: Array.isArray(data.unavailableDates)
      ? data.unavailableDates.map(dateOnlyIndia).join('\n')
      : '',
    packages: (data.packages || []).map((pkg) => ({
      ...pkg,
      earlyBirdEndsAt: pkg.earlyBirdEndsAt ? toInputDate(pkg.earlyBirdEndsAt) : '',
    })),
    services: data.services || [],
    startDate: toInputDate(data.startDate),
    endDate: toInputDate(data.endDate),
  }
}

function readAutosave(draftKey) {
  try {
    const raw = localStorage.getItem(draftKey)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function EventForm({ initialData = emptyInitialData, onSubmit, submitting = false, errors = {} }) {
  const { user } = useAuth()
  const draftKey = `tickety_event_autosave_${initialData._id || 'new'}`
  const submitIntentRef = useRef('')
  const [form, setForm] = useState(() => {
    const base = initialForm(initialData)
    if (!initialData._id) {
      const saved = readAutosave(draftKey)
      if (saved && saved.title) {
        return { ...base, ...saved, imageFiles: [], videoFiles: [] }
      }
    }
    return base
  })
  const [autosaveNote, setAutosaveNote] = useState('')
  const [activeStep, setActiveStep] = useState(1)
  const [clientErrors, setClientErrors] = useState({})
  const [submitSummary, setSubmitSummary] = useState('')
  const videoUrls = parseVideoUrls(form.videos)
  const validVideoUrls = videoUrls.filter(isHttpVideoUrl)
  const invalidVideoUrlCount = videoUrls.length - validVideoUrls.length
  const filePreviews = useMemo(
    () =>
      form.imageFiles.map((file) => ({
        name: file.name,
        url: URL.createObjectURL(file),
      })),
    [form.imageFiles],
  )

  const categoriesQuery = useQuery({
    queryKey: ['public-categories'],
    queryFn: async () => (await getPublicCategories()).data.data || [],
    staleTime: 5 * 60 * 1000,
  })
  const categories = categoriesQuery.data?.length
    ? categoriesQuery.data
    : eventTypes.map(([slug, name]) => ({ slug, name }))

  useEffect(
    () => () => filePreviews.forEach((preview) => URL.revokeObjectURL(preview.url)),
    [filePreviews],
  )

  // Debounced autosave to localStorage
  useEffect(() => {
    if (initialData._id) return undefined
    const timer = setTimeout(() => {
      const { imageFiles: _im, videoFiles: _vm, ...serializable } = form
      localStorage.setItem(draftKey, JSON.stringify(serializable))
      setAutosaveNote(`Autosaved ${new Date().toLocaleTimeString('en-IN')}`)
    }, 600)
    return () => clearTimeout(timer)
  }, [form, draftKey, initialData._id])

  function updateField(event) {
    const { name, type, checked, value } = event.target
    const nextValue = type === 'checkbox' ? checked : value
    setForm((current) => ({
      ...current,
      [name]: nextValue,
      ...(name === 'state' ? { city: '' } : {}),
    }))
    setClientErrors((current) => ({ ...current, [name]: '' }))
  }

  function validate({ allowIncomplete = false } = {}) {
    const nextErrors = {}
    if (!allowIncomplete && form.title.trim().length < 3) {
      nextErrors.title = 'Title must be at least 3 characters.'
    }
    if (!allowIncomplete && !form.city.trim()) nextErrors.city = 'Enter the event city or town.'
    if (!allowIncomplete && !form.state) nextErrors.state = 'Choose the event state.'
    if (!allowIncomplete && !form.location.trim()) {
      nextErrors.location = 'Address or location details are required.'
    }
    if (!allowIncomplete && !form.startDate) nextErrors.startDate = 'Start date is required.'
    if (!allowIncomplete && !form.endDate) nextErrors.endDate = 'End date is required.'
    if (form.startDate && form.endDate && new Date(form.endDate) < new Date(form.startDate)) {
      nextErrors.endDate = 'End date must be after the start date.'
    }
    const blockedDates = form.unavailableDates
      .split('\n')
      .map((date) => date.trim())
      .filter(Boolean)
    if (
      blockedDates.length > 365 ||
      blockedDates.some(
        (date) =>
          !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          (form.startDate && date < form.startDate.slice(0, 10)) ||
          (form.endDate && date > form.endDate.slice(0, 10)),
      )
    ) {
      nextErrors.unavailableDates =
        'Blocked dates must be valid dates within the event date range (up to 365).'
    }
    if (
      (!allowIncomplete || form.capacity !== '') &&
      (!Number.isFinite(Number(form.capacity)) || Number(form.capacity) < 1)
    ) {
      nextErrors.capacity = 'Capacity must be at least 1.'
    }
    if (Number(form.ticketPrice) < 0) nextErrors.ticketPrice = 'Total price cannot be negative.'
    if (Number(form.advancePercentage) < 0 || Number(form.advancePercentage) > 100) {
      nextErrors.advancePercentage = 'Advance percentage must be between 0% and 100%.'
    }
    if (
      form.images
        .split('\n')
        .map((image) => image.trim())
        .filter(Boolean).length +
        form.imageFiles.length >
      10
    ) {
      nextErrors.images = 'An event can have up to 10 images.'
    }
    if (validVideoUrls.length + form.videoFiles.length > 5) {
      nextErrors.videos = 'An event can have up to five videos.'
    }
    if (invalidVideoUrlCount > 0) {
      nextErrors.videos = 'Remove invalid lines or enter a full HTTP or HTTPS video URL.'
    }
    if (
      form.venues
        .split('\n')
        .map((venue) => venue.trim())
        .filter(Boolean).length > 19
    ) {
      nextErrors.venues = 'An event can have up to 20 venue options.'
    }
    if (
      form.packages.some(
        (item) =>
          !item.name?.trim() ||
          Number(item.price) < 0 ||
          Number(item.advanceAmount || 0) > Number(item.price),
      )
    ) {
      nextErrors.packages =
        'Each package needs a name, a valid price, and an advance no greater than the package price.'
    }
    if (
      form.services.some(
        (item) =>
          hasServiceDetails(item) && (!item.name?.trim() || !isValidServicePrice(item.price)),
      )
    ) {
      nextErrors.services =
        'Complete or remove each add-on service. A service needs a name and a non-negative price.'
    }
    return nextErrors
  }

  function handleSubmit(event) {
    event.preventDefault()
    const submitterValue =
      event.nativeEvent?.submitter?.value || submitIntentRef.current || form.status
    submitIntentRef.current = ''
    const submitApproval = submitterValue === 'submit_approval'
    const allowIncomplete = submitterValue === 'draft' && !submitApproval
    const nextErrors = validate({ allowIncomplete })
    if (Object.keys(nextErrors).length) {
      setClientErrors(nextErrors)
      const entries = Object.entries(nextErrors)
      setSubmitSummary(
        `Please fix ${entries.length} highlighted field${entries.length === 1 ? '' : 's'}: ${entries
          .map(([, msg]) => msg)
          .join(' ')}`,
      )
      const firstKey = entries[0]?.[0]
      const targetEl =
        (firstKey && document.getElementById(firstKey)) ||
        (firstKey === 'packages' && document.getElementById('wizard-step-2')) ||
        (firstKey === 'services' && document.getElementById('wizard-step-2'))
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
        if (typeof targetEl.focus === 'function') {
          targetEl.focus({ preventScroll: true })
        }
      }
      return
    }
    setSubmitSummary('')
    const images = form.images
      .split('\n')
      .map((image) => image.trim())
      .filter(Boolean)
    const videos = validVideoUrls
    const venues = [
      ...new Set(
        [form.venue.trim(), ...form.venues.split('\n').map((venue) => venue.trim())].filter(
          Boolean,
        ),
      ),
    ]
    const status = submitApproval
      ? form.status === 'published'
        ? 'published'
        : 'draft'
      : submitterValue || form.status
    const unavailableDates = [
      ...new Set(
        form.unavailableDates
          .split('\n')
          .map((date) => date.trim())
          .filter(Boolean),
      ),
    ]
    localStorage.removeItem(draftKey)
    onSubmit({
      ...form,
      status,
      submitApproval,
      images,
      videos,
      venues,
      unavailableDates,
      requiresApproval: Boolean(form.requiresApproval),
      packages: form.packages
        .filter((item) => item.name?.trim())
        .map((item) => ({
          ...item,
          name: item.name.trim(),
          price: Number(item.price),
          advanceAmount: Number(item.advanceAmount || 0),
          earlyBirdPrice:
            item.earlyBirdPrice !== '' &&
            item.earlyBirdPrice !== null &&
            item.earlyBirdPrice !== undefined
              ? Number(item.earlyBirdPrice)
              : null,
          earlyBirdEndsAt: item.earlyBirdEndsAt || null,
        })),
      services: form.services
        .filter((item) => item.name?.trim())
        .map((item) => ({ ...item, name: item.name.trim(), price: Number(item.price) })),
      title: form.title.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      location: form.location.trim(),
      capacity: form.capacity === '' ? '' : Number(form.capacity),
      ticketPrice: Number(form.ticketPrice),
      advanceAmount:
        Math.round(((Number(form.ticketPrice) * Number(form.advancePercentage)) / 100) * 100) / 100,
    })
  }

  function clearAutosaveDraft() {
    localStorage.removeItem(draftKey)
    setForm(initialForm(initialData))
    setClientErrors({})
    setSubmitSummary('')
    setAutosaveNote('Draft cleared')
  }

  const fieldError = (name) => clientErrors[name] || errors[name]
  const previewDate = form.startDate ? new Date(form.startDate) : new Date()
  const previewDay = Number.isNaN(previewDate.getTime())
    ? 'DD'
    : previewDate.toLocaleDateString('en-IN', { day: '2-digit' })
  const previewMonth = Number.isNaN(previewDate.getTime())
    ? 'MMM YYYY'
    : previewDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }).toUpperCase()
  const firstValidImageUrl = form.images
    .split('\n')
    .map((u) => u.trim())
    .find((u) => /^https?:\/\/\S+$/i.test(u))
  const previewImageUrl = filePreviews[0]?.url || firstValidImageUrl || ''
  const couponRoute = user?.role === 'admin' ? '/admin/coupons' : '/organizer/coupons'

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1.35fr_0.65fr]">
      <form className="event-form space-y-6" onSubmit={handleSubmit} noValidate>
        {/* Stepper Header & Autosave Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-4 py-3">
          <div className="flex flex-wrap gap-2" role="navigation" aria-label="Event creation steps">
            {[
              [1, '1. Basics'],
              [2, '2. Tickets'],
              [3, '3. Media'],
              [4, '4. Review'],
            ].map(([stepNum, label]) => (
              <button
                key={stepNum}
                type="button"
                onClick={() => {
                  setActiveStep(stepNum)
                  document
                    .getElementById(`wizard-step-${stepNum}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }}
                className={`cursor-pointer rounded-full border-0 px-3 py-1 text-xs font-bold transition ${
                  activeStep === stepNum
                    ? 'bg-ink text-marigold'
                    : 'bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {!initialData._id && (
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>{autosaveNote || 'Autosave active'}</span>
              <button
                type="button"
                onClick={clearAutosaveDraft}
                className="cursor-pointer font-semibold text-rani hover:underline"
              >
                Reset draft
              </button>
            </div>
          )}
        </div>

        {/* STEP 1: Basics & Schedule */}
        <fieldset
          id="wizard-step-1"
          className="form-grid scroll-mt-24"
          onFocus={() => setActiveStep(1)}
        >
          <legend className="text-xs font-extrabold tracking-widest text-rani uppercase">
            Step 1 · Basics &amp; Schedule
          </legend>
          <div className="form-field form-field-wide">
            <label htmlFor="title">Event title</label>
            <input
              id="title"
              name="title"
              maxLength="120"
              value={form.title}
              onChange={updateField}
            />
            {fieldError('title') && <small className="field-error">{fieldError('title')}</small>}
          </div>
          <div className="form-field">
            <label htmlFor="category">Category</label>
            <select id="category" name="category" value={form.category} onChange={updateField}>
              {categories.map((category) => (
                <option key={category.slug} value={category.slug}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              name="description"
              rows="4"
              maxLength="5000"
              value={form.description}
              onChange={updateField}
            />
          </div>
        </fieldset>

        {/* STEP 1B: Location & Timing */}
        <fieldset className="form-grid" onFocus={() => setActiveStep(1)}>
          <legend className="text-xs font-extrabold tracking-widest text-rani uppercase">
            Venue &amp; Schedule (India IST)
          </legend>
          <div className="form-field">
            <label htmlFor="state">State / union territory</label>
            <select id="state" name="state" value={form.state} onChange={updateField}>
              <option value="">Select state</option>
              {Object.keys(indianLocations)
                .sort()
                .map((state) => (
                  <option key={state} value={state}>
                    {state}
                  </option>
                ))}
            </select>
            {fieldError('state') && <small className="field-error">{fieldError('state')}</small>}
          </div>
          <div className="form-field">
            <label htmlFor="city">City or town</label>
            <input
              id="city"
              name="city"
              type="text"
              list="event-cities"
              maxLength="80"
              placeholder={form.state ? 'Type city or town' : 'Select a state first'}
              value={form.city}
              onChange={updateField}
              disabled={!form.state}
              autoComplete="address-level2"
            />
            <datalist id="event-cities">
              {(indianLocations[form.state] || []).map((city) => (
                <option key={city} value={city} />
              ))}
            </datalist>
            {fieldError('city') && <small className="field-error">{fieldError('city')}</small>}
          </div>
          <div className="form-field">
            <label htmlFor="venue">Venue</label>
            <input
              id="venue"
              name="venue"
              maxLength="160"
              value={form.venue}
              onChange={updateField}
              placeholder="Venue or event space"
            />
          </div>
          <div className="form-field">
            <label htmlFor="venues">Other venue options</label>
            <textarea
              id="venues"
              name="venues"
              rows="2"
              value={form.venues}
              onChange={updateField}
              placeholder="One venue per line"
            />
            {fieldError('venues') && <small className="field-error">{fieldError('venues')}</small>}
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="location">Address and location details</label>
            <input
              id="location"
              name="location"
              value={form.location}
              onChange={updateField}
              placeholder="Street, area, or online location"
            />
            {fieldError('location') && (
              <small className="field-error">{fieldError('location')}</small>
            )}
          </div>
          <div className="form-field">
            <label htmlFor="startDate">Date and start time (Indian local time)</label>
            <input
              id="startDate"
              name="startDate"
              type="datetime-local"
              value={form.startDate}
              onChange={updateField}
            />
            {fieldError('startDate') && (
              <small className="field-error">{fieldError('startDate')}</small>
            )}
          </div>
          <div className="form-field">
            <label htmlFor="endDate">Date and end time (Indian local time)</label>
            <input
              id="endDate"
              name="endDate"
              type="datetime-local"
              value={form.endDate}
              onChange={updateField}
            />
            {fieldError('endDate') && (
              <small className="field-error">{fieldError('endDate')}</small>
            )}
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="unavailableDates">Blocked dates (India date, one per line)</label>
            <textarea
              id="unavailableDates"
              name="unavailableDates"
              rows="2"
              value={form.unavailableDates}
              onChange={updateField}
              placeholder="2026-12-25"
            />
            {fieldError('unavailableDates') && (
              <small className="field-error">{fieldError('unavailableDates')}</small>
            )}
          </div>
        </fieldset>

        {/* STEP 2: Ticket Types, Early-Bird & Pricing */}
        <fieldset
          id="wizard-step-2"
          className="form-grid scroll-mt-24"
          onFocus={() => setActiveStep(2)}
        >
          <legend className="text-xs font-extrabold tracking-widest text-rani uppercase">
            Step 2 · Ticket Types, Early-Bird &amp; Pricing
          </legend>
          <div className="form-field">
            <label htmlFor="capacity">Total capacity</label>
            <input
              id="capacity"
              name="capacity"
              type="number"
              min="1"
              step="1"
              value={form.capacity}
              onChange={updateField}
            />
            {fieldError('capacity') && (
              <small className="field-error">{fieldError('capacity')}</small>
            )}
          </div>
          <div className="form-field">
            <label htmlFor="ticketPrice">Total price (₹)</label>
            <input
              id="ticketPrice"
              name="ticketPrice"
              type="number"
              min="0"
              step="0.01"
              value={form.ticketPrice}
              onChange={updateField}
            />
            {fieldError('ticketPrice') && (
              <small className="field-error">{fieldError('ticketPrice')}</small>
            )}
          </div>
          <div className="form-field">
            <label htmlFor="advancePercentage">Advance percentage (%)</label>
            <input
              id="advancePercentage"
              name="advancePercentage"
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={form.advancePercentage}
              onChange={updateField}
            />
            {fieldError('advancePercentage') && (
              <small className="field-error">{fieldError('advancePercentage')}</small>
            )}
          </div>
          <div className="form-field form-field-wide">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold">
              <input
                type="checkbox"
                name="requiresApproval"
                checked={Boolean(form.requiresApproval)}
                onChange={updateField}
              />
              <span>Require organizer approval before confirming registrations</span>
            </label>
            <div className="mt-2 flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 py-2 text-xs">
              <span className="text-[var(--text-muted)]">
                Offer promo discounts for this event via organizer promo codes.
              </span>
              <Link to={couponRoute} className="font-bold text-rani no-underline hover:underline">
                Manage promo codes →
              </Link>
            </div>
          </div>
          <div className="form-field form-field-wide">
            <div className="section-heading">
              <h2>Ticket types & early-bird tiers</h2>
              <button
                type="button"
                className="text-link cursor-pointer border-0 bg-transparent p-0 font-bold"
                onClick={() => {
                  setClientErrors((c) => ({ ...c, packages: '' }))
                  setForm((current) => ({
                    ...current,
                    packages: [
                      ...current.packages,
                      {
                        name: '',
                        description: '',
                        price: 0,
                        advanceAmount: 0,
                        earlyBirdPrice: '',
                        earlyBirdEndsAt: '',
                      },
                    ],
                  }))
                }}
              >
                + Add ticket type
              </button>
            </div>
            {form.packages.map((item, index) => (
              <div className="event-option-row" key={item._id || `package-${index}`}>
                <input
                  aria-label={`Package ${index + 1} name`}
                  value={item.name || ''}
                  onChange={(event) => {
                    setClientErrors((c) => ({ ...c, packages: '' }))
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.map((entry, row) =>
                        row === index ? { ...entry, name: event.target.value } : entry,
                      ),
                    }))
                  }}
                  placeholder="Tier name"
                />
                <input
                  aria-label={`Package ${index + 1} price`}
                  type="number"
                  min="0"
                  value={item.price ?? 0}
                  onChange={(event) => {
                    setClientErrors((c) => ({ ...c, packages: '' }))
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.map((entry, row) =>
                        row === index ? { ...entry, price: event.target.value } : entry,
                      ),
                    }))
                  }}
                  placeholder="Regular price ₹"
                />
                <input
                  aria-label={`Package ${index + 1} early-bird price`}
                  type="number"
                  min="0"
                  value={item.earlyBirdPrice ?? ''}
                  onChange={(event) => {
                    setClientErrors((c) => ({ ...c, packages: '' }))
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.map((entry, row) =>
                        row === index ? { ...entry, earlyBirdPrice: event.target.value } : entry,
                      ),
                    }))
                  }}
                  placeholder="Early-bird ₹ (optional)"
                />
                <input
                  aria-label={`Package ${index + 1} early-bird end date`}
                  type="datetime-local"
                  value={item.earlyBirdEndsAt || ''}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.map((entry, row) =>
                        row === index ? { ...entry, earlyBirdEndsAt: event.target.value } : entry,
                      ),
                    }))
                  }
                  title="Early-bird end date"
                />
                <input
                  aria-label={`Package ${index + 1} advance`}
                  type="number"
                  min="0"
                  value={item.advanceAmount ?? 0}
                  onChange={(event) => {
                    setClientErrors((c) => ({ ...c, packages: '' }))
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.map((entry, row) =>
                        row === index ? { ...entry, advanceAmount: event.target.value } : entry,
                      ),
                    }))
                  }}
                  placeholder="Advance ₹"
                />
                <input
                  aria-label={`Package ${index + 1} description`}
                  value={item.description || ''}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.map((entry, row) =>
                        row === index ? { ...entry, description: event.target.value } : entry,
                      ),
                    }))
                  }
                  placeholder="Included perks"
                />
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => {
                    setClientErrors((c) => ({ ...c, packages: '' }))
                    setForm((current) => ({
                      ...current,
                      packages: current.packages.filter((_, row) => row !== index),
                    }))
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            {fieldError('packages') && (
              <small className="field-error">{fieldError('packages')}</small>
            )}
          </div>
          <div className="form-field form-field-wide">
            <div className="section-heading">
              <h2>Add-on services</h2>
              <button
                type="button"
                className="text-link cursor-pointer border-0 bg-transparent p-0 font-bold"
                onClick={() => {
                  setClientErrors((c) => ({ ...c, services: '' }))
                  setForm((current) => ({
                    ...current,
                    services: [...current.services, { name: '', description: '', price: 0 }],
                  }))
                }}
              >
                + Add service
              </button>
            </div>
            {form.services.map((item, index) => (
              <div className="event-option-row" key={item._id || `service-${index}`}>
                <input
                  aria-label={`Service ${index + 1} name`}
                  value={item.name || ''}
                  onChange={(event) => {
                    setClientErrors((c) => ({ ...c, services: '' }))
                    setForm((current) => ({
                      ...current,
                      services: current.services.map((entry, row) =>
                        row === index ? { ...entry, name: event.target.value } : entry,
                      ),
                    }))
                  }}
                  placeholder="Service name"
                />
                <input
                  aria-label={`Service ${index + 1} price`}
                  type="number"
                  min="0"
                  value={item.price ?? 0}
                  onChange={(event) => {
                    setClientErrors((c) => ({ ...c, services: '' }))
                    setForm((current) => ({
                      ...current,
                      services: current.services.map((entry, row) =>
                        row === index ? { ...entry, price: event.target.value } : entry,
                      ),
                    }))
                  }}
                  placeholder="Price per guest"
                />
                <input
                  aria-label={`Service ${index + 1} description`}
                  value={item.description || ''}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      services: current.services.map((entry, row) =>
                        row === index ? { ...entry, description: event.target.value } : entry,
                      ),
                    }))
                  }
                  placeholder="Service details"
                />
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => {
                    setClientErrors((c) => ({ ...c, services: '' }))
                    setForm((current) => ({
                      ...current,
                      services: current.services.filter((_, row) => row !== index),
                    }))
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            {fieldError('services') && (
              <small className="field-error">{fieldError('services')}</small>
            )}
          </div>
        </fieldset>

        {/* STEP 3: Media Gallery */}
        <fieldset
          id="wizard-step-3"
          className="form-grid scroll-mt-24"
          onFocus={() => setActiveStep(3)}
        >
          <legend className="text-xs font-extrabold tracking-widest text-rani uppercase">
            Step 3 · Media &amp; Posters
          </legend>
          <div className="form-field form-field-wide">
            <label htmlFor="images">Image URLs</label>
            <textarea
              id="images"
              name="images"
              rows="2"
              value={form.images}
              onChange={updateField}
              placeholder="Add one image URL per line"
            />
            {fieldError('images') && <small className="field-error">{fieldError('images')}</small>}
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="imageFiles">Upload event images</label>
            <input
              id="imageFiles"
              name="imageFiles"
              type="file"
              accept="image/*"
              multiple
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  imageFiles: [
                    ...current.imageFiles,
                    ...Array.from(event.target.files || []),
                  ].slice(0, 10),
                }))
              }
            />
            {filePreviews.length > 0 && (
              <div className="image-preview-list">
                {filePreviews.map((preview) => (
                  <figure key={`${preview.name}-${preview.url}`}>
                    <img src={preview.url} alt={`Preview of ${preview.name}`} />
                    <figcaption>{preview.name}</figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="videos">Event video URLs</label>
            <textarea
              id="videos"
              name="videos"
              rows="2"
              value={form.videos}
              onChange={updateField}
              placeholder="Paste an MP4 or WebM URL, one per line"
              aria-invalid={Boolean(fieldError('videos'))}
            />
            {fieldError('videos') && <small className="field-error">{fieldError('videos')}</small>}
            {invalidVideoUrlCount > 0 && (
              <small className="field-hint" role="status">
                Fix {invalidVideoUrlCount} invalid URL line{invalidVideoUrlCount === 1 ? '' : 's'}{' '}
                before submitting. Use a full URL such as https://example.com/video.mp4, or remove
                the line.
              </small>
            )}
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="videoFiles">Upload event videos</label>
            <input
              id="videoFiles"
              name="videoFiles"
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              multiple
              onChange={(event) => {
                const selectedFiles = Array.from(event.target.files || [])
                setForm((current) => ({
                  ...current,
                  videoFiles: [...current.videoFiles, ...selectedFiles].slice(0, 3),
                }))
                setClientErrors((current) => ({ ...current, videos: '' }))
                setSubmitSummary('')
              }}
            />
          </div>
        </fieldset>

        {/* STEP 4: Review & Policies */}
        <fieldset
          id="wizard-step-4"
          className="form-grid scroll-mt-24"
          onFocus={() => setActiveStep(4)}
        >
          <legend className="text-xs font-extrabold tracking-widest text-rani uppercase">
            Step 4 · Review, Policies &amp; Submit
          </legend>
          <div className="form-field form-field-wide">
            <label htmlFor="termsAndConditions">Terms and conditions</label>
            <textarea
              id="termsAndConditions"
              name="termsAndConditions"
              rows="3"
              maxLength="5000"
              value={form.termsAndConditions}
              onChange={updateField}
            />
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="cancellationPolicy">Cancellation policy</label>
            <textarea
              id="cancellationPolicy"
              name="cancellationPolicy"
              rows="3"
              maxLength="3000"
              value={form.cancellationPolicy}
              onChange={updateField}
              placeholder="Explain cancellation deadlines, fees, and refund rules."
            />
          </div>
        </fieldset>

        {submitSummary && (
          <div className="notice error" role="alert">
            {submitSummary}
          </div>
        )}

        {initialData._id ? (
          <div className="event-form-actions">
            <button
              className="button form-button"
              type="submit"
              value={form.status}
              onClick={() => {
                submitIntentRef.current = form.status
              }}
              disabled={submitting}
            >
              {submitting ? 'Saving...' : 'Update event'}
            </button>
            <button
              className="secondary-button"
              type="submit"
              value="submit_approval"
              onClick={() => {
                submitIntentRef.current = 'submit_approval'
              }}
              disabled={submitting}
            >
              Submit for approval
            </button>
          </div>
        ) : (
          <div className="event-form-actions">
            <button
              className="secondary-button"
              type="submit"
              value="draft"
              onClick={() => {
                submitIntentRef.current = 'draft'
              }}
              disabled={submitting}
            >
              {submitting ? 'Saving...' : 'Save Draft'}
            </button>
            <button
              className="secondary-button"
              type="submit"
              value="submit_approval"
              onClick={() => {
                submitIntentRef.current = 'submit_approval'
              }}
              disabled={submitting}
            >
              Submit for approval
            </button>
            <button
              className="button form-button"
              type="submit"
              value="published"
              onClick={() => {
                submitIntentRef.current = 'published'
              }}
              disabled={submitting}
            >
              {submitting ? 'Saving...' : 'Publish event'}
            </button>
          </div>
        )}
        {!initialData._id && (
          <p className="text-xs text-[var(--text-muted)]">
            Save Draft stores your progress. Complete the required details before publishing.
          </p>
        )}
      </form>

      {/* Live Ticket Stub Preview */}
      <aside className="sticky top-6 space-y-4" aria-label="Live ticket stub preview">
        <p className="text-xs font-bold tracking-widest text-[var(--text-muted)] uppercase">
          Live Ticket Stub Preview
        </p>
        <TicketCard
          eyebrow={form.category?.replaceAll('_', ' ') || 'Featured event'}
          title={form.title.trim() || 'Your Event Title'}
          badge={Number(form.ticketPrice) > 0 ? money(form.ticketPrice) : 'FREE'}
          stubLeftLabel="Event Date"
          stubLeftValue={`${previewDay} ${previewMonth}`}
          stubCenterLabel="Capacity"
          stubCenterValue={`${form.capacity || 1} seats`}
          stubRightLabel="Advance"
          stubRightValue={money(
            Math.round(
              ((Number(form.ticketPrice || 0) * Number(form.advancePercentage || 0)) / 100) * 100,
            ) / 100,
          )}
        >
          <div className="space-y-3 text-xs">
            {previewImageUrl ? (
              <img
                src={previewImageUrl}
                alt="Event cover preview"
                className="h-36 w-full rounded-xl object-cover"
              />
            ) : null}
            <p className="font-semibold text-[var(--text-primary)]">
              {[form.venue, form.city, form.state].filter(Boolean).join(', ') || 'Venue & City'}
            </p>
            <p className="line-clamp-3 text-[var(--text-muted)]">
              {form.description.trim() || 'Event description will appear here as guests preview.'}
            </p>
            {form.requiresApproval && (
              <span className="inline-block rounded bg-marigold px-2 py-0.5 text-[10px] font-extrabold text-ink uppercase">
                Approval required
              </span>
            )}
          </div>
        </TicketCard>
      </aside>
    </div>
  )
}

export default EventForm
