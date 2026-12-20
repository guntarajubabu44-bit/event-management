import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import heroImage from '../../assets/hero.png'
import TicketCard from '../../components/ui/TicketCard'
import { useEventRoom } from '../../lib/useEventRoom'
import { PublicLayout } from '../../shared/layouts'
import { Button, EmptyState, Skeleton, useToast } from '../../shared/ui'
import { useCart } from '../tickets/cartContextValue'
import { PublicEventStub } from '../discover/PublicEventStub'
import {
  buildGoogleCalendarUrl,
  buildImageSrcSet,
  buildMapsUrl,
  dateOnlyIndia,
  downloadEventIcs,
  money,
  optimizeImageUrl,
} from '../../lib/format'
import { useSeo } from '../../lib/seo'
import {
  createPublicBooking,
  createRazorpayOrder,
  getPaymentsConfig,
  loadRazorpayCheckout,
  submitBookingPayment,
  validateCoupon,
  verifyRazorpayPayment,
} from '../checkout/api'
import { getSavedEvents, toggleSavedEvent } from '../discover/api'
import {
  getPublicEvent,
  getPublicEventReviews,
  getReviewEligibility,
  joinEventWaitlist,
  submitPublicEventReview,
} from './api'

const methods = [
  ['upi', 'UPI (PhonePe / Google Pay)'],
  ['cash', 'Pay at venue'],
]
const accountLabels = { upi: 'UPI', phonepe: 'PhonePe', googlepay: 'Google Pay' }
const GUEST_SAVED_KEY = 'tickety_saved_events'

function readGuestSaved() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GUEST_SAVED_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function formatCountdown(targetIso, nowMs) {
  if (!targetIso) return ''
  const diff = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowMs) / 1000))
  const mins = String(Math.floor(diff / 60)).padStart(2, '0')
  const secs = String(diff % 60).padStart(2, '0')
  return diff > 0 ? `${mins}:${secs}` : 'Expired'
}

function PublicEvent({ embedded = false }) {
  const { publicId: routePublicId, slug } = useParams()
  const publicId = slug || routePublicId
  const navigate = useNavigate()
  const { user } = useAuth()
  const { addItem } = useCart()
  const { showToast } = useToast()
  const wrapLayout = (node) => (embedded ? node : <PublicLayout>{node}</PublicLayout>)
  const exploreHref = embedded || user?.role === 'customer' ? '/customer/explore' : '/explore'
  const { connected: socketLive, isFallbackPolling, liveAvailability } = useEventRoom(publicId)
  const queryClient = useQueryClient()
  const [booking, setBooking] = useState(null)
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentProofFile, setPaymentProofFile] = useState(null)
  const [paymentFailed, setPaymentFailed] = useState('')
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState(null)
  const [couponMessage, setCouponMessage] = useState('')
  const [shareNote, setShareNote] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [guestSavedIds, setGuestSavedIds] = useState(() => readGuestSaved())
  const [waitlistForm, setWaitlistForm] = useState({
    name: '',
    email: '',
    phone: '',
    quantity: 1,
  })
  const [waitlistConfirmation, setWaitlistConfirmation] = useState('')
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    quantity: 1,
    paymentMethod: 'upi',
    eventDate: '',
    venue: '',
    packageId: '',
    serviceIds: [],
    specialRequirements: '',
  })
  const [message, setMessage] = useState('')
  const [activeImage, setActiveImage] = useState(0)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [reviewForm, setReviewForm] = useState({
    bookingRef: '',
    title: '',
    description: '',
    experienceRating: 5,
    venueRating: 5,
    organizationRating: 5,
  })
  const [reviewMessage, setReviewMessage] = useState('')

  const eventQuery = useQuery({
    queryKey: ['public-event', publicId],
    queryFn: async () => (await getPublicEvent(publicId)).data.data,
    refetchInterval: isFallbackPolling ? 15_000 : false,
  })
  const event = eventQuery.data || null

  const paymentConfigQuery = useQuery({
    queryKey: ['payments-config'],
    queryFn: async () => Boolean((await getPaymentsConfig()).data.data?.razorpayEnabled),
    staleTime: 5 * 60 * 1000,
  })
  const razorpayEnabled = Boolean(paymentConfigQuery.data)

  const reviewsQuery = useQuery({
    queryKey: ['public-event-reviews', publicId],
    queryFn: async () => (await getPublicEventReviews(publicId)).data,
    enabled: Boolean(event),
  })
  const reviews = reviewsQuery.data?.data || []
  const ratingSummary = reviewsQuery.data?.ratingSummary || { average: 0, count: 0 }

  useSeo({
    title: event ? `${event.title}${event.city ? ` in ${event.city}` : ''}` : 'Event Details',
    description: event?.description?.slice(0, 155),
    canonicalPath: slug ? `/events/${slug}` : `/public/events/${publicId}`,
    ogImage: event?.featuredImage || event?.images?.[0],
    jsonLd: event
      ? {
          '@context': 'https://schema.org',
          '@type': 'Event',
          name: event.title,
          description: event.description || undefined,
          startDate: event.startDate,
          endDate: event.endDate,
          eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
          eventStatus:
            event.status === 'cancelled'
              ? 'https://schema.org/EventCancelled'
              : 'https://schema.org/EventScheduled',
          image: event.featuredImage || event.images?.[0] || undefined,
          location: {
            '@type': 'Place',
            name: event.venue || event.location,
            address: {
              '@type': 'PostalAddress',
              streetAddress: event.location,
              addressLocality: event.city || '',
              addressRegion: event.state || '',
              addressCountry: 'IN',
            },
          },
          organizer: {
            '@type': 'Organization',
            name: event.organizerProfile?.name || event.owner?.name || 'Tickety Organizer',
          },
          offers: {
            '@type': 'Offer',
            price: String(Number(event.ticketPrice || 0)),
            priceCurrency: 'INR',
            availability:
              Number(event.availableSeats ?? event.capacity) > 0
                ? 'https://schema.org/InStock'
                : 'https://schema.org/SoldOut',
          },
        }
      : null,
  })

  const eligibilityQuery = useQuery({
    queryKey: ['review-eligibility', publicId, user?._id],
    queryFn: async () => (await getReviewEligibility(publicId)).data.data,
    enabled: Boolean(event && user?.role === 'customer'),
  })

  const savedQuery = useQuery({
    queryKey: ['saved-events', user?._id || 'guest'],
    queryFn: async () => (await getSavedEvents()).data.data,
    enabled: Boolean(user),
  })

  const saveMutation = useMutation({
    mutationFn: () => toggleSavedEvent(publicId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['saved-events'] }),
  })

  const isSaved = user
    ? (savedQuery.data?.savedPublicIds || []).includes(publicId)
    : guestSavedIds.includes(publicId)

  // Live hold timer countdown when reservation is awaiting payment
  useEffect(() => {
    if (!booking?.holdExpiresAt || booking.bookingStatus !== 'advance_pending') return undefined
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [booking?.holdExpiresAt, booking?.bookingStatus])

  const bookingMutation = useMutation({
    mutationFn: (payload) => createPublicBooking(publicId, payload),
    onSuccess: (response) => {
      setBooking(response.data.data)
      setMessage(response.data.message)
      setPaymentFailed('')
      queryClient.invalidateQueries({ queryKey: ['public-event', publicId] })
      queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
    },
    onError: (error) => {
      setMessage(error.response?.data?.message || 'Unable to complete booking.')
    },
  })

  const waitlistMutation = useMutation({
    mutationFn: (payload) => joinEventWaitlist(publicId, payload),
    onSuccess: (response) => {
      setMessage('')
      setWaitlistConfirmation(response.data.message || 'Added to waitlist.')
      queryClient.invalidateQueries({ queryKey: ['public-event', publicId] })
    },
    onError: (error) => {
      setMessage(error.response?.data?.message || 'Unable to join waitlist.')
    },
  })

  const manualPaymentMutation = useMutation({
    mutationFn: () =>
      submitBookingPayment(
        booking.bookingRef,
        paymentReference,
        booking.bookingAccessToken,
        paymentProofFile,
      ),
    onSuccess: (response) => {
      setBooking((current) => ({ ...current, ...response.data.data, paymentStatus: 'submitted' }))
      setMessage(response.data.message)
      setPaymentFailed('')
      setPaymentProofFile(null)
    },
    onError: (error) => {
      setMessage(error.response?.data?.message || 'Unable to submit payment reference.')
    },
  })

  const razorpayMutation = useMutation({
    mutationFn: async () => {
      setPaymentFailed('')
      const orderResponse = await createRazorpayOrder(
        booking.bookingRef,
        booking.bookingAccessToken,
      )
      await loadRazorpayCheckout()
      const order = orderResponse.data.data
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'Tickety',
        description: event.title,
        order_id: order.orderId,
        prefill: { name: booking.name, email: booking.email, contact: booking.phone },
        theme: { color: '#C2185B' },
        handler: async (details) => {
          try {
            const response = await verifyRazorpayPayment(
              booking.bookingRef,
              booking.bookingAccessToken,
              details,
            )
            setBooking((current) => ({
              ...current,
              ...response.data.data,
              status: response.data.data.bookingStatus,
              paymentStatus: response.data.data.paymentStatus,
            }))
            setPaymentFailed('')
            setMessage(response.data.message || 'Payment successful.')
          } catch (error) {
            const errMsg =
              error.response?.data?.message ||
              'We could not verify the payment. You can retry checkout below.'
            setPaymentFailed(errMsg)
            setMessage('')
          }
        },
      })
      checkout.on('payment.failed', (details) => {
        setPaymentFailed(
          details.error?.description || 'Payment did not complete. Retry when ready.',
        )
        setMessage('')
      })
      checkout.open()
    },
    onError: (error) => {
      setPaymentFailed(
        error.response?.data?.message || error.message || 'Unable to start secure checkout.',
      )
    },
  })

  const reviewMutation = useMutation({
    mutationFn: (payload) => submitPublicEventReview(publicId, payload),
    onSuccess: (response) => {
      setReviewMessage(response.data.message)
      setReviewForm({
        bookingRef: '',
        title: '',
        description: '',
        experienceRating: 5,
        venueRating: 5,
        organizationRating: 5,
      })
      queryClient.invalidateQueries({ queryKey: ['public-event-reviews', publicId] })
      queryClient.invalidateQueries({ queryKey: ['review-eligibility', publicId] })
    },
    onError: (error) => {
      setReviewMessage(error.response?.data?.message || 'Unable to submit your review.')
    },
  })

  if (eventQuery.isLoading) {
    return wrapLayout(
      <div className="mx-auto max-w-6xl px-5 py-10">
        <Link className="text-sm font-semibold text-rani hover:underline" to={exploreHref}>
          Back to events
        </Link>
        <p className="mt-4 text-sm text-[var(--text-muted)]" role="status">
          Loading event...
        </p>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <Skeleton variant="card" className="h-80" />
          <Skeleton variant="card" className="h-80" />
        </div>
      </div>,
    )
  }

  if (!event) {
    return wrapLayout(
      <div className="mx-auto max-w-6xl px-5 py-12">
        <EmptyState
          title="Event unavailable"
          description={
            eventQuery.error?.response?.data?.message ||
            'This event is no longer public or could not be found.'
          }
          actionLabel="Browse all events"
          actionHref={exploreHref}
        />
      </div>,
    )
  }

  const images = event.images?.length ? event.images : []
  const safeImageIndex = activeImage < images.length ? activeImage : 0
  const coverImage = event.featuredImage || images[safeImageIndex] || heroImage
  const venueOptions = [...new Set([event.venue, ...(event.venues || [])].filter(Boolean))]
  const effectiveEventDate = form.eventDate || dateOnlyIndia(event.startDate)
  const effectiveVenue = form.venue || venueOptions[0] || ''
  const effectivePackageId = form.packageId || event.packages?.[0]?._id || ''

  const quantity = Math.max(1, Math.min(20, Number(form.quantity) || 1))
  const selectedPackage = event.packages?.find((item) => item._id === effectivePackageId)
  const selectedServices =
    event.services?.filter((item) => form.serviceIds.includes(item._id)) || []
  const packagePrice = Number(selectedPackage?.price ?? event.ticketPrice ?? 0)
  const servicesPrice = selectedServices.reduce(
    (sum, service) => sum + Number(service.price || 0),
    0,
  )
  const ticketsSubtotal = packagePrice * quantity
  const servicesSubtotal = servicesPrice * quantity
  const total = ticketsSubtotal + servicesSubtotal
  const discount = Number(coupon?.subtotal === total ? coupon.discountAmount : 0)
  const discountedTotal = Math.max(0, total - discount)
  const advancePerTicket = Math.min(
    packagePrice + servicesPrice,
    (Number(selectedPackage?.advanceAmount) || Number(event.advanceAmount) || packagePrice) +
      servicesPrice,
  )
  const advance = total
    ? Math.min(
        discountedTotal,
        Math.round(((advancePerTicket * quantity * discountedTotal) / total) * 100) / 100,
      )
    : 0
  const isPaid = packagePrice + servicesPrice > 0
  const submitting =
    bookingMutation.isPending ||
    manualPaymentMutation.isPending ||
    razorpayMutation.isPending ||
    waitlistMutation.isPending

  function submit(eventSubmit) {
    eventSubmit.preventDefault()
    setMessage('')
    const { packageId: _ignored, eventDate: _ed, venue: _v, ...rest } = form
    bookingMutation.mutate({
      ...rest,
      eventDate: effectiveEventDate,
      venue: effectiveVenue,
      quantity,
      ...(effectivePackageId ? { packageId: effectivePackageId } : {}),
      ...(coupon?.code ? { couponCode: coupon.code } : {}),
    })
  }

  async function applyCoupon() {
    setCouponMessage('')
    try {
      const response = await validateCoupon({ code: couponInput, subtotal: total })
      setCoupon({ ...response.data.data, subtotal: total })
      setCouponMessage(response.data.message || 'Coupon applied.')
    } catch (error) {
      setCoupon(null)
      setCouponMessage(error.response?.data?.message || 'Unable to apply coupon.')
    }
  }

  function submitPayment(eventSubmit) {
    eventSubmit.preventDefault()
    manualPaymentMutation.mutate()
  }

  function submitReview(e) {
    e.preventDefault()
    setReviewMessage('')
    const targetRef = reviewForm.bookingRef || eligibilityQuery.data?.eligibleBookingRefs?.[0] || ''
    reviewMutation.mutate({ ...reviewForm, bookingRef: targetRef })
  }

  async function handleCopyLink() {
    const shareUrl = window.location.href
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl)
        setShareNote('Link copied!')
      }
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleShare() {
    const shareUrl = window.location.href
    try {
      if (navigator.share) {
        await navigator.share({
          title: event.title,
          text: `${event.title} on Tickety`,
          url: shareUrl,
        })
        setShareNote('Shared!')
      } else {
        await handleCopyLink()
      }
    } catch {
      // User dismissed share sheet
    }
  }

  const shareUrl = typeof window !== 'undefined' ? window.location.href : ''
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Check out ${event.title}${event.city ? ` in ${event.city}` : ''} on Tickety: ${shareUrl}`,
  )}`
  const relatedEvents = Array.isArray(event.relatedEvents) ? event.relatedEvents : []

  function handleSaveToggle() {
    if (user) {
      saveMutation.mutate()
      return
    }
    setGuestSavedIds((prev) => {
      const next = prev.includes(publicId)
        ? prev.filter((id) => id !== publicId)
        : [...prev, publicId]
      localStorage.setItem(GUEST_SAVED_KEY, JSON.stringify(next))
      return next
    })
  }

  const available = Number(
    liveAvailability?.availableSeats ?? event.availableSeats ?? event.capacity,
  )
  const selectedDateUnavailable = (event.unavailableDates || []).some(
    (date) => dateOnlyIndia(date) === effectiveEventDate,
  )

  const stubDateSource = booking?.eventDate || effectiveEventDate || event.startDate
  const stubDate = new Date(stubDateSource)
  const stubDay = stubDate.toLocaleDateString('en-IN', { day: '2-digit', timeZone: 'Asia/Kolkata' })
  const stubMonthYear = stubDate
    .toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    .toUpperCase()
  const stubTorn = Boolean(
    booking && (booking.paymentStatus === 'submitted' || booking.bookingStatus === 'confirmed'),
  )
  const stubPriceAmount = booking
    ? booking.bookingStatus === 'confirmed'
      ? booking.totalAmount
      : Math.max(0, booking.advanceAmount - booking.advancePaid) || booking.totalAmount
    : advance

  const holdRemaining = formatCountdown(booking?.holdExpiresAt, nowMs)
  const eligibleRefs = eligibilityQuery.data?.eligibleBookingRefs || []
  const mapsUrl = buildMapsUrl(event)

  const inputClass =
    'w-full min-w-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 focus:border-ink focus:outline-none focus:ring-2 focus:ring-rani/25'
  const labelClass = 'block text-xs font-semibold tracking-wide text-[var(--text-muted)]'

  return wrapLayout(
    <div className={embedded ? 'pb-20 md:pb-8' : 'pb-24 md:pb-14'}>
      {/* Poster Hero */}
      <section className={embedded ? 'mx-auto max-w-6xl' : 'mx-auto mt-6 max-w-6xl px-5'}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-muted)]">
          <Link className="text-rani no-underline hover:underline" to={exploreHref}>
            ← Back to all events
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
                socketLive
                  ? 'border-[#1F9D55]/40 bg-[#1F9D55]/10 text-[#1F9D55]'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-quiet)] text-[var(--text-muted)]'
              }`}
              aria-live="polite"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  socketLive ? 'animate-pulse bg-[#1F9D55]' : 'bg-[var(--text-muted)]'
                }`}
              />
              {socketLive
                ? `Live · ${available} seats left`
                : `Auto-sync · ${available} seats left`}
            </span>
            <button
              type="button"
              onClick={handleSaveToggle}
              aria-pressed={isSaved}
              className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                isSaved
                  ? 'bg-rani text-white'
                  : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-rani'
              }`}
            >
              {isSaved ? 'Saved event' : 'Save event'}
            </button>
          </div>
        </div>
        <div className="overflow-hidden rounded-2xl border-2 border-ink bg-ink text-paper shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-marigold px-5 py-2 text-xs font-bold tracking-widest text-ink uppercase">
            <span>
              {event.category?.replaceAll('_', ' ') || 'Featured event'} · {event.city || 'India'}
            </span>
            <span>
              {stubDay} {stubMonthYear} ·{' '}
              {available > 0 ? `${available} SEATS LEFT` : 'SOLD OUT · WAITLIST OPEN'}
            </span>
          </div>

          <div className="grid md:grid-cols-[1.15fr_0.85fr]">
            <div className="flex flex-col justify-between p-6 md:p-9">
              <div>
                <p className="text-xs font-semibold tracking-[0.2em] text-marigold uppercase">
                  Official Event Broadside
                </p>
                <h1 className="font-display-wide mt-3 text-4xl leading-[0.96] font-extrabold tracking-tight text-paper md:text-6xl">
                  {event.title}
                </h1>
                <p className="mt-4 max-w-xl text-sm leading-relaxed text-paper/80 md:text-base">
                  {event.description || 'An experience worth showing up for.'}
                </p>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-2.5 border-t border-white/15 pt-4 text-xs font-medium text-paper/85">
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-white/25 bg-[#1F9D55]/25 px-3.5 py-1.5 font-semibold text-paper no-underline hover:border-marigold"
                >
                  WhatsApp share
                </a>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 font-semibold text-paper hover:border-marigold"
                >
                  {shareNote || 'Copy link'}
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 font-semibold text-paper hover:border-marigold"
                >
                  Share
                </button>
                <button
                  type="button"
                  onClick={() => downloadEventIcs(event)}
                  className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 font-semibold text-paper hover:border-marigold"
                >
                  Add to calendar (.ics)
                </button>
                <a
                  href={buildGoogleCalendarUrl(event)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-white/25 px-3.5 py-1.5 font-semibold text-paper no-underline hover:border-marigold"
                >
                  Google Calendar ↗
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              aria-label="Open event image gallery"
              className="group relative min-h-[250px] cursor-zoom-in overflow-hidden border-t-2 border-marigold/30 bg-night p-0 md:min-h-[340px] md:border-t-0 md:border-l-2"
            >
              <img
                src={optimizeImageUrl(coverImage, 1200)}
                srcSet={buildImageSrcSet(coverImage)}
                sizes="(max-width: 768px) 100vw, 45vw"
                alt={event.title}
                fetchPriority="high"
                decoding="async"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <span className="absolute right-3 bottom-3 rounded-full bg-ink/85 px-3 py-1 text-[11px] font-semibold text-paper">
                View poster gallery
              </span>
            </button>
          </div>
        </div>

        {images.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2.5" aria-label="Event images">
            {images.map((image, index) => (
              <button
                key={image}
                type="button"
                aria-label={`Show image ${index + 1}`}
                aria-pressed={safeImageIndex === index}
                onClick={() => setActiveImage(index)}
                className={`h-16 w-24 cursor-pointer overflow-hidden rounded-lg border-2 p-0 transition ${
                  safeImageIndex === index
                    ? 'border-rani ring-2 ring-rani/25'
                    : 'border-[var(--border-subtle)] opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={optimizeImageUrl(image, 240)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </section>

      {!!event.videos?.length && (
        <section className="mx-auto mt-10 max-w-6xl px-5">
          <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
            Event preview
          </p>
          <h2 className="font-display-wide mt-1 text-2xl font-bold">Watch the preview</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {event.videos.map((video, index) => (
              <video
                key={video}
                src={video}
                controls
                preload="metadata"
                playsInline
                aria-label={`${event.title} video ${index + 1}`}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-night"
              />
            ))}
          </div>
        </section>
      )}

      {/* Main Content Grid: Schedule / Venue Map / Organizer Profile / Refund Policy + Signature Ticket Stub */}
      <section className="mx-auto mt-10 grid max-w-6xl items-start gap-10 px-5 lg:grid-cols-[1.05fr_0.95fr]">
        {/* Quiet Event Details Left Column */}
        <div className="space-y-6">
          {/* Schedule & Venue Map */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-6">
            <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
              Schedule & Venue
            </p>
            <h2 className="font-display-wide mt-2 text-2xl font-bold tracking-tight md:text-3xl">
              {new Intl.DateTimeFormat('en-IN', {
                dateStyle: 'full',
                timeZone: 'Asia/Kolkata',
              }).format(new Date(event.startDate))}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
              Starts{' '}
              {new Intl.DateTimeFormat('en-IN', {
                timeStyle: 'short',
                timeZone: 'Asia/Kolkata',
              }).format(new Date(event.startDate))}{' '}
              IST · Ends{' '}
              {new Intl.DateTimeFormat('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Kolkata',
              }).format(new Date(event.endDate))}{' '}
              IST
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3 text-sm">
              <div>
                <strong className="block text-[var(--text-primary)]">
                  {event.venue || 'Venue to be confirmed'}
                </strong>
                <span className="text-xs text-[var(--text-muted)]">
                  {[event.location, event.city, event.state].filter(Boolean).join(', ')}
                </span>
              </div>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-bold text-ink no-underline hover:border-rani hover:text-rani"
              >
                Open map ↗
              </a>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[var(--border-subtle)] pt-5 text-sm">
              <div>
                <span className="block text-xs text-[var(--text-muted)]">Base ticket</span>
                <strong className="font-display-wide text-lg font-bold">
                  {isPaid ? money(event.ticketPrice) : 'Free'}
                </strong>
              </div>
              {isPaid && (
                <div>
                  <span className="block text-xs text-[var(--text-muted)]">Advance / seat</span>
                  <strong className="font-display-wide text-lg font-bold">
                    {money(advancePerTicket)}
                  </strong>
                </div>
              )}
              <div>
                <span className="block text-xs text-[var(--text-muted)]">Seats open</span>
                <strong className="font-display-wide text-lg font-bold">{available}</strong>
              </div>
            </div>
          </div>

          {/* Ticket Types Overview */}
          {(event.ticketTypes?.length || event.packages?.length) > 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
              <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
                Ticket tiers
              </p>
              <div className="mt-3 space-y-2.5">
                {(event.ticketTypes?.length ? event.ticketTypes : event.packages).map((tier) => (
                  <div
                    key={tier._id || tier.name}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-4 py-3 text-sm"
                  >
                    <div>
                      <strong className="block text-[var(--text-primary)]">{tier.name}</strong>
                      {tier.description ? (
                        <small className="text-xs text-[var(--text-muted)]">
                          {tier.description}
                        </small>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <strong className="font-display-wide text-base font-extrabold text-rani">
                        {money(tier.price)}
                      </strong>
                      {tier.advanceAmount > 0 && (
                        <small className="block text-[11px] text-[var(--text-muted)]">
                          Advance {money(tier.advanceAmount)}
                        </small>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Organizer Profile Card */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
            <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
              Organiser profile
            </p>
            <div className="mt-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-ink font-display-wide text-base font-extrabold text-marigold">
                  {(event.organizerProfile?.name || event.owner?.name || 'T')
                    .slice(0, 1)
                    .toUpperCase()}
                </span>
                <div>
                  <strong className="block text-base text-[var(--text-primary)]">
                    {event.organizerProfile?.name || event.owner?.name || 'Verified Organiser'}
                  </strong>
                  <small className="text-xs text-[var(--text-muted)]">
                    {[event.organizerProfile?.city, event.organizerProfile?.state]
                      .filter(Boolean)
                      .join(', ') || 'Verified host'}
                  </small>
                </div>
              </div>
              {event.organizerProfile?.hostedEventsCount ? (
                <span className="rounded-full bg-[var(--surface-quiet)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]">
                  {event.organizerProfile.hostedEventsCount} hosted event
                  {event.organizerProfile.hostedEventsCount > 1 ? 's' : ''}
                </span>
              ) : null}
            </div>
          </div>

          {/* Refund & Cancellation Policy (always visible) */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm">
            <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
              Refund & cancellation policy
            </p>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-[var(--text-muted)]">
              {event.cancellationPolicy ||
                'Cancellations requested prior to verification or event check-in are reviewed by the organiser for full advance refund. If an event is cancelled by the organiser, paid bookings are refunded.'}
            </p>
            {event.termsAndConditions && (
              <details className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                <summary className="cursor-pointer font-semibold text-[var(--text-primary)]">
                  Terms and conditions
                </summary>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed text-[var(--text-muted)]">
                  {event.termsAndConditions}
                </p>
              </details>
            )}
          </div>
        </div>

        {/* SIGNATURE ELEMENT: Ticket-Shaped Booking Card */}
        <div id="ticket-booking-pass" className="space-y-3">
          {available > 0 && !booking && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5 text-xs">
              <span className="text-[var(--text-muted)]">
                Want multi-tier selection, itemized GST & UPI-first checkout?
              </span>
              <Link
                to={`/checkout/${encodeURIComponent(event.slug || publicId)}`}
                className="font-bold text-rani no-underline hover:underline"
              >
                Open full checkout →
              </Link>
            </div>
          )}
          <TicketCard
            ariaLabel="Ticket booking pass"
            eyebrow={
              booking
                ? 'Admit · Reservation Pass'
                : available < 1
                  ? 'Sold Out · Join Waitlist'
                  : 'Admit · Book Your Pass'
            }
            title={
              booking
                ? booking.bookingStatus === 'confirmed'
                  ? 'See you there.'
                  : 'Your seat is held.'
                : available < 1
                  ? 'Join the waitlist.'
                  : 'Make it yours.'
            }
            badge={
              available < 1 && !booking ? 'SOLD OUT' : isPaid ? money(event.ticketPrice) : 'FREE'
            }
            stubLeftLabel="Event Date"
            stubLeftValue={`${stubDay} ${stubMonthYear}`}
            stubCenterLabel={booking ? 'Pass ID' : 'Seats'}
            stubCenterValue={
              booking ? booking.bookingRef : `${quantity} × ${selectedPackage?.name || 'Std'}`
            }
            stubRightLabel={booking?.bookingStatus === 'confirmed' ? 'Confirmed Total' : 'Pay Now'}
            stubRightValue={money(stubPriceAmount)}
            torn={stubTorn}
            statusBanner={
              stubTorn ? (
                <>
                  <span>
                    {booking.bookingStatus === 'confirmed'
                      ? '✓ Stub validated · Entry granted'
                      : '✓ Stub detached · Verification pending'}
                  </span>
                  <span className="rounded bg-peacock/12 px-2 py-0.5 text-peacock">
                    {booking.bookingStatus}
                  </span>
                </>
              ) : null
            }
          >
            {booking ? (
              <div className="space-y-4">
                {message && (
                  <p
                    className="rounded-lg border border-peacock/25 bg-peacock/10 px-3.5 py-2.5 text-sm font-medium text-peacock"
                    role="status"
                  >
                    {message}
                  </p>
                )}

                {paymentFailed && (
                  <div
                    className="space-y-2 rounded-lg border border-rani/35 bg-rani/10 p-3.5 text-xs text-rani"
                    role="alert"
                  >
                    <p className="font-bold">Payment could not be completed</p>
                    <p>{paymentFailed}</p>
                    {razorpayEnabled && (
                      <button
                        type="button"
                        onClick={() => razorpayMutation.mutate()}
                        className="cursor-pointer rounded-lg bg-rani px-3.5 py-1.5 text-xs font-bold text-white"
                      >
                        Retry payment
                      </button>
                    )}
                  </div>
                )}

                <div className="booking-summary rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
                      Booking Ref
                    </span>
                    <strong className="font-display-wide text-lg font-extrabold tracking-wider text-[var(--text-primary)]">
                      {booking.bookingRef}
                    </strong>
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-[var(--text-primary)]">
                    {booking.quantity} seat{booking.quantity > 1 ? 's' : ''} ·{' '}
                    {money(booking.totalAmount)}
                  </p>
                  <small className="mt-1 block text-xs text-[var(--text-muted)]">
                    {booking.eventDate
                      ? new Date(booking.eventDate).toLocaleDateString('en-IN')
                      : ''}{' '}
                    · {booking.venue || 'Venue to be confirmed'} ·{' '}
                    {booking.packageName || 'Standard'}
                    {booking.selectedServices?.length
                      ? ` · ${booking.selectedServices.map((service) => service.name).join(', ')}`
                      : ''}
                  </small>
                </div>

                {/* Live Hold Timer */}
                {booking.holdExpiresAt && booking.bookingStatus === 'advance_pending' && (
                  <div
                    className="flex items-center justify-between rounded-lg border border-marigold/60 bg-marigold/15 px-3.5 py-2.5 text-xs font-bold text-[var(--text-primary)]"
                    aria-live="polite"
                  >
                    <span>Seat hold countdown</span>
                    <span className="font-mono text-sm text-rani">{holdRemaining}</span>
                  </div>
                )}

                <div className="space-y-2 border-y border-[var(--border-subtle)] py-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Platform convenience fee</span>
                    <strong className="text-peacock">₹0 (included)</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Advance due</span>
                    <strong className="text-[var(--text-primary)]">
                      {money(Math.max(0, booking.advanceAmount - booking.advancePaid))}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Balance after advance</span>
                    <strong className="text-[var(--text-primary)]">
                      {money(booking.remainingAmount)}
                    </strong>
                  </div>
                </div>

                {razorpayEnabled &&
                  ['pending', 'partially_paid'].includes(booking.paymentStatus) &&
                  booking.remainingAmount > 0 &&
                  ['card', 'netbanking', 'wallet'].includes(booking.paymentMethod) && (
                    <button
                      className="w-full cursor-pointer rounded-xl bg-rani px-4 py-3 text-sm font-bold text-white transition hover:bg-rani-hover disabled:cursor-not-allowed disabled:opacity-50"
                      type="button"
                      onClick={() => razorpayMutation.mutate()}
                      disabled={submitting}
                    >
                      {submitting
                        ? 'Opening secure checkout...'
                        : `Pay ${money(
                            booking.advancePaid < booking.advanceAmount
                              ? booking.advanceAmount - booking.advancePaid
                              : booking.remainingAmount,
                          )} securely`}
                    </button>
                  )}

                {booking.paymentStatus === 'pending' &&
                  booking.paymentMethod === 'upi' &&
                  booking.paymentInstructions?.accounts?.length > 0 && (
                    <form onSubmit={submitPayment} className="space-y-3 pt-1">
                      <div className="space-y-2">
                        {booking.paymentInstructions.accounts.map((account, index) => (
                          <div
                            className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 py-2 text-xs"
                            key={`${account.provider}-${index}`}
                          >
                            <strong>{account.label || accountLabels[account.provider]}</strong>
                            <span className="font-mono">{account.value}</span>
                          </div>
                        ))}
                      </div>
                      <div>
                        <label htmlFor="payment-reference" className={labelClass}>
                          UPI transaction reference
                        </label>
                        <input
                          id="payment-reference"
                          className={`${inputClass} mt-1`}
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="Enter the UPI transaction reference"
                          required
                          minLength="4"
                          maxLength="160"
                        />
                      </div>
                      <label className="block space-y-1 text-xs text-[var(--text-muted)]">
                        <span>Payment proof image (optional, max 5 MB)</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          onChange={(e) => setPaymentProofFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      <button
                        className="w-full cursor-pointer rounded-xl bg-rani px-4 py-3 text-sm font-bold text-white transition hover:bg-rani-hover disabled:cursor-not-allowed disabled:opacity-50"
                        type="submit"
                        disabled={submitting}
                      >
                        {submitting ? 'Submitting...' : 'Send payment for verification'}
                      </button>
                      <small className="block text-xs leading-relaxed text-[var(--text-muted)]">
                        After paying the advance, send the UPI reference. The organizer will verify
                        it and update your booking.
                      </small>
                    </form>
                  )}

                {booking.paymentStatus === 'pending' &&
                  booking.paymentMethod === 'upi' &&
                  !booking.paymentInstructions?.accounts?.length && (
                    <p className="text-xs font-medium text-rani" role="status">
                      The organizer has not added UPI payment details yet. Contact the organizer
                      before sending your advance.
                    </p>
                  )}

                {booking.paymentStatus === 'pending' && booking.paymentMethod === 'cash' && (
                  <form onSubmit={submitPayment} className="space-y-3 pt-1">
                    <div>
                      <label htmlFor="payment-reference" className={labelClass}>
                        Cash receipt or confirmation reference
                      </label>
                      <input
                        id="payment-reference"
                        className={`${inputClass} mt-1`}
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder="Enter the receipt reference from the organizer"
                        required
                        minLength="4"
                        maxLength="160"
                      />
                    </div>
                    <button
                      className="w-full cursor-pointer rounded-xl bg-rani px-4 py-3 text-sm font-bold text-white transition hover:bg-rani-hover disabled:cursor-not-allowed disabled:opacity-50"
                      type="submit"
                      disabled={submitting}
                    >
                      {submitting ? 'Submitting...' : 'Send for verification'}
                    </button>
                    <small className="block text-xs text-[var(--text-muted)]">
                      Your organizer will verify the advance and update your booking.
                    </small>
                  </form>
                )}

                {booking.paymentStatus === 'submitted' && (
                  <p
                    className="rounded-lg border border-peacock/30 bg-peacock/10 px-3.5 py-2.5 text-sm font-semibold text-peacock"
                    role="status"
                  >
                    Payment reference received. Waiting for organiser verification.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-semibold">
                  {user?.role === 'customer' && (
                    <>
                      <Link className="text-ink hover:text-rani" to="/bookings">
                        View My Tickets & QR →
                      </Link>
                      <Link className="text-peacock hover:underline" to="/track-orders">
                        Track Orders →
                      </Link>
                    </>
                  )}
                  <Link className="text-rani hover:underline" to={exploreHref}>
                    Continue exploring events →
                  </Link>
                </div>
              </div>
            ) : available < 1 ? (
              <div className="space-y-4">
                {waitlistConfirmation ? (
                  <p
                    className="rounded-lg border border-peacock/30 bg-peacock/10 p-4 text-sm font-semibold text-peacock"
                    role="status"
                  >
                    {waitlistConfirmation}
                  </p>
                ) : (
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault()
                      setMessage('')
                      waitlistMutation.mutate(waitlistForm)
                    }}
                  >
                    <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                      This event is currently sold out. Join the waitlist and receive priority
                      notice if any held seats expire or open up.
                      {event.waitlistCount > 0
                        ? ` (${event.waitlistCount} currently waiting.)`
                        : ''}
                    </p>
                    {message && (
                      <p className="text-xs font-semibold text-rani" role="alert">
                        {message}
                      </p>
                    )}
                    <div>
                      <label htmlFor="waitlist-name" className={labelClass}>
                        Full name
                      </label>
                      <input
                        id="waitlist-name"
                        className={`${inputClass} mt-1`}
                        required
                        minLength={2}
                        value={waitlistForm.name}
                        onChange={(e) => setWaitlistForm({ ...waitlistForm, name: e.target.value })}
                      />
                    </div>
                    <div>
                      <label htmlFor="waitlist-email" className={labelClass}>
                        Email
                      </label>
                      <input
                        id="waitlist-email"
                        type="email"
                        className={`${inputClass} mt-1`}
                        required
                        value={waitlistForm.email}
                        onChange={(e) =>
                          setWaitlistForm({ ...waitlistForm, email: e.target.value })
                        }
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="waitlist-phone" className={labelClass}>
                          Indian mobile number
                        </label>
                        <input
                          id="waitlist-phone"
                          type="tel"
                          className={`${inputClass} mt-1`}
                          value={waitlistForm.phone}
                          onChange={(e) =>
                            setWaitlistForm({ ...waitlistForm, phone: e.target.value })
                          }
                          placeholder="+91 98765 43210"
                        />
                      </div>
                      <div>
                        <label htmlFor="waitlist-seats" className={labelClass}>
                          Seats needed
                        </label>
                        <input
                          id="waitlist-seats"
                          type="number"
                          min={1}
                          max={10}
                          className={`${inputClass} mt-1`}
                          value={waitlistForm.quantity}
                          onChange={(e) =>
                            setWaitlistForm({
                              ...waitlistForm,
                              quantity: Number(e.target.value || 1),
                            })
                          }
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full cursor-pointer rounded-xl bg-rani px-4 py-3 text-sm font-bold text-white hover:bg-rani-hover disabled:opacity-50"
                    >
                      {submitting ? 'Joining waitlist...' : 'Join waitlist'}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-3.5">
                {message && (
                  <p
                    className="rounded-lg border border-rani/30 bg-rani/10 px-3 py-2 text-xs font-semibold text-rani"
                    role="alert"
                  >
                    {message}
                  </p>
                )}

                <div>
                  <label htmlFor="public-name" className={labelClass}>
                    Full name
                  </label>
                  <input
                    id="public-name"
                    className={`${inputClass} mt-1`}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    autoComplete="name"
                    minLength="2"
                    maxLength="100"
                    required
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="public-email" className={labelClass}>
                      Email
                    </label>
                    <input
                      id="public-email"
                      type="email"
                      className={`${inputClass} mt-1`}
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      autoComplete="email"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="public-phone" className={labelClass}>
                      Indian mobile number
                    </label>
                    <input
                      id="public-phone"
                      type="tel"
                      inputMode="tel"
                      className={`${inputClass} mt-1`}
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+91 98765 43210"
                      autoComplete="tel"
                      required
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="event-date" className={labelClass}>
                      Event date
                    </label>
                    <input
                      id="event-date"
                      type="date"
                      className={`${inputClass} mt-1`}
                      value={effectiveEventDate}
                      min={dateOnlyIndia(event.startDate)}
                      max={dateOnlyIndia(event.endDate)}
                      onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    {venueOptions.length > 1 ? (
                      <>
                        <label htmlFor="booking-venue" className={labelClass}>
                          Choose a venue
                        </label>
                        <select
                          id="booking-venue"
                          className={`${inputClass} mt-1`}
                          value={effectiveVenue}
                          onChange={(e) => setForm({ ...form, venue: e.target.value })}
                          required
                        >
                          {venueOptions.map((venue) => (
                            <option key={venue} value={venue}>
                              {venue}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : (
                      <>
                        <label htmlFor="booking-venue" className={labelClass}>
                          Venue
                        </label>
                        <input
                          id="booking-venue"
                          className={`${inputClass} mt-1`}
                          value={effectiveVenue || 'Venue to be confirmed'}
                          readOnly
                        />
                      </>
                    )}
                  </div>
                </div>

                {event.unavailableDates?.length > 0 && (
                  <small className="block text-xs text-[var(--text-muted)]">
                    Unavailable dates:{' '}
                    {event.unavailableDates.map((date) => dateOnlyIndia(date)).join(', ')}
                  </small>
                )}
                {selectedDateUnavailable && (
                  <p className="text-xs font-semibold text-rani" role="alert">
                    This event is unavailable on the selected date. Choose another date.
                  </p>
                )}

                {event.packages?.length > 0 && (
                  <fieldset className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3">
                    <legend className="px-1 text-xs font-bold text-[var(--text-primary)]">
                      Choose a ticket type
                    </legend>
                    {event.packages.map((item) => (
                      <label
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs"
                        key={item._id}
                      >
                        <span className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="event-package"
                            className="accent-rani"
                            checked={effectivePackageId === item._id}
                            onChange={() => setForm({ ...form, packageId: item._id })}
                          />
                          <span>
                            <strong className="block text-[var(--text-primary)]">
                              {item.name}
                            </strong>
                            {item.description && (
                              <small className="text-[var(--text-muted)]">{item.description}</small>
                            )}
                          </span>
                        </span>
                        <b className="whitespace-nowrap text-[var(--text-primary)]">
                          {money(item.price)}
                        </b>
                      </label>
                    ))}
                  </fieldset>
                )}

                {event.services?.length > 0 && (
                  <fieldset className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3">
                    <legend className="px-1 text-xs font-bold text-[var(--text-primary)]">
                      Add services
                    </legend>
                    {event.services.map((item) => (
                      <label
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs"
                        key={item._id}
                      >
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            className="accent-rani"
                            checked={form.serviceIds.includes(item._id)}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                serviceIds: e.target.checked
                                  ? [...form.serviceIds, item._id]
                                  : form.serviceIds.filter((id) => id !== item._id),
                              })
                            }
                          />
                          <span>
                            <strong className="block text-[var(--text-primary)]">
                              {item.name}
                            </strong>
                            {item.description && (
                              <small className="text-[var(--text-muted)]">{item.description}</small>
                            )}
                          </span>
                        </span>
                        <b className="whitespace-nowrap text-[var(--text-primary)]">
                          +{money(item.price)}
                        </b>
                      </label>
                    ))}
                  </fieldset>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="quantity" className={labelClass}>
                      Seats
                    </label>
                    <input
                      id="quantity"
                      type="number"
                      min="1"
                      max={Math.min(20, Math.max(1, available))}
                      className={`${inputClass} mt-1`}
                      value={form.quantity}
                      onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                      required
                    />
                  </div>
                  {isPaid && (
                    <div>
                      <label htmlFor="payment-method" className={labelClass}>
                        Payment method
                      </label>
                      <select
                        id="payment-method"
                        className={`${inputClass} mt-1`}
                        value={form.paymentMethod}
                        onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                      >
                        {[
                          ...methods,
                          ...(razorpayEnabled
                            ? [
                                ['card', 'Card'],
                                ['netbanking', 'Net banking'],
                                ['wallet', 'Wallet'],
                              ]
                            : []),
                        ].map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="requirements" className={labelClass}>
                    Special requirements (optional)
                  </label>
                  <textarea
                    id="requirements"
                    rows={2}
                    maxLength="1000"
                    className={`${inputClass} mt-1`}
                    value={form.specialRequirements}
                    onChange={(e) => setForm({ ...form, specialRequirements: e.target.value })}
                  />
                </div>

                <div>
                  <label htmlFor="coupon-code" className={labelClass}>
                    Coupon code
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      id="coupon-code"
                      className={inputClass}
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value)
                        setCoupon(null)
                        setCouponMessage('')
                      }}
                      placeholder="Enter coupon code"
                      maxLength={32}
                    />
                    <button
                      type="button"
                      onClick={applyCoupon}
                      disabled={!couponInput.trim()}
                      className="cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--surface-quiet)] px-4 text-xs font-bold text-[var(--text-primary)] hover:border-ink disabled:opacity-45"
                    >
                      Apply
                    </button>
                  </div>
                  {couponMessage && (
                    <small className="mt-1 block text-xs text-peacock" role="status">
                      {couponMessage}
                    </small>
                  )}
                  {coupon && coupon.subtotal !== total && (
                    <small className="mt-1 block text-xs text-[var(--text-muted)]">
                      Booking options changed. Apply the coupon again to recalculate the discount.
                    </small>
                  )}
                </div>

                {/* Transparent Full Price Breakdown */}
                <div
                  className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3.5 text-xs"
                  aria-label="Full price breakdown"
                >
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>
                      Tickets ({quantity} × {money(packagePrice)})
                    </span>
                    <strong className="text-[var(--text-primary)]">{money(ticketsSubtotal)}</strong>
                  </div>
                  {servicesSubtotal > 0 && (
                    <div className="flex justify-between text-[var(--text-muted)]">
                      <span>Add-on services</span>
                      <strong className="text-[var(--text-primary)]">
                        {money(servicesSubtotal)}
                      </strong>
                    </div>
                  )}
                  {discount > 0 && (
                    <div className="flex justify-between text-peacock">
                      <span>Discount ({coupon.code})</span>
                      <strong>−{money(discount)}</strong>
                    </div>
                  )}
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Platform convenience fee</span>
                    <strong className="text-peacock">₹0 (included)</strong>
                  </div>
                  <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1.5 font-semibold text-[var(--text-primary)]">
                    <span>Total payable</span>
                    <strong>{money(discountedTotal)}</strong>
                  </div>
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Pay now (advance)</span>
                    <strong className="text-rani">{money(advance)}</strong>
                  </div>
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Balance at venue / later</span>
                    <strong className="text-[var(--text-primary)]">
                      {money(Math.max(0, discountedTotal - advance))}
                    </strong>
                  </div>
                </div>

                <Button
                  type="submit"
                  fullWidth
                  size="lg"
                  loading={submitting}
                  disabled={available < 1 || selectedDateUnavailable}
                  disabledReason={
                    available < 1
                      ? 'This event is currently sold out'
                      : selectedDateUnavailable
                        ? 'Selected date is unavailable'
                        : ''
                  }
                >
                  {selectedDateUnavailable
                    ? 'Choose another date'
                    : submitting
                      ? 'Reserving...'
                      : isPaid
                        ? 'Reserve and pay advance'
                        : 'Reserve my seat'}
                </Button>
                {available > 0 && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => {
                        addItem(event, quantity, selectedPackage)
                        showToast(`Added ${quantity} ticket(s) to Shopping Cart.`, 'success')
                        if (user?.role === 'customer') navigate('/cart')
                      }}
                    >
                      Add to Shopping Cart
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => {
                        const checkoutBase =
                          user?.role === 'customer' ? '/customer/checkout' : '/checkout'
                        const slugId = event.publicId || event.slug || publicId
                        const qs = new URLSearchParams({
                          qty: String(quantity),
                          ...(effectivePackageId ? { packageId: effectivePackageId } : {}),
                          ...(selectedPackage?.name ? { packageName: selectedPackage.name } : {}),
                          ...(coupon?.code ? { coupon: coupon.code } : {}),
                        })
                        navigate(`${checkoutBase}/${encodeURIComponent(slugId)}?${qs.toString()}`)
                      }}
                    >
                      Checkout &amp; Pay →
                    </Button>
                  </div>
                )}
                {!user && (
                  <div className="pt-1 text-center">
                    <Link
                      to={`/login?redirect=${encodeURIComponent(`/public/events/${publicId}`)}`}
                      className="inline-flex min-h-[44px] items-center justify-center text-xs font-semibold text-ink underline-offset-4 hover:text-rani hover:underline"
                    >
                      Sign in to book with your account →
                    </Link>
                  </div>
                )}
              </form>
            )}
          </TicketCard>
        </div>
      </section>

      {/* Reviews Section (Checked-in guests only) */}
      <section className="mx-auto mt-16 max-w-6xl px-5">
        <div className="border-t border-[var(--border-subtle)] pt-10">
          <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
            Verified attendee notes
          </p>
          <h2 className="font-display-wide mt-1 text-3xl font-extrabold">
            Reviews{' '}
            {ratingSummary.count > 0 && (
              <span className="text-base font-medium text-[var(--text-muted)]">
                · {ratingSummary.average} / 5 ({ratingSummary.count})
              </span>
            )}
          </h2>
          {ratingSummary.count > 0 && (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Experience {ratingSummary.experience || '—'} / 5 · Venue {ratingSummary.venue || '—'}{' '}
              / 5 · Organization {ratingSummary.organization || '—'} / 5
            </p>
          )}
        </div>

        {reviews.length ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {reviews.map((review) => (
              <article
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
                key={review._id}
              >
                <div
                  aria-label={`${review.rating} out of 5 stars`}
                  className="inline-block rounded bg-ink px-2 py-0.5 text-xs tracking-wider text-marigold"
                >
                  {'★'.repeat(Math.round(review.rating))}
                  {'☆'.repeat(5 - Math.round(review.rating))}
                </div>
                <h3 className="mb-1 mt-3 text-base font-bold text-[var(--text-primary)]">
                  {review.title || 'Verified attendee review'}
                </h3>
                <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                  {review.description || review.comment}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Experience {review.experienceRating || review.rating}/5 · Venue{' '}
                  {review.venueRating || review.rating}/5 · Organization{' '}
                  {review.organizationRating || review.rating}/5
                </p>
                {review.adminResponse && (
                  <div className="rounded-lg bg-[var(--surface-quiet)] p-3 text-xs">
                    <strong>Admin reply</strong>
                    <p className="mb-0 mt-1">{review.adminResponse}</p>
                  </div>
                )}
                <small className="mt-3 block text-xs text-[var(--text-muted)]">
                  <span className="font-bold text-peacock">Verified booking</span> ·{' '}
                  {review.customer?.name || 'Checked-in guest'} ·{' '}
                  {new Date(review.createdAt).toLocaleDateString('en-IN')}
                </small>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-[var(--text-muted)]">
            No reviews yet. Only completed bookings with a checked-in ticket can leave a verified
            review.
          </p>
        )}

        {user?.role === 'customer' && (
          <form
            className="mt-8 max-w-xl space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-6"
            onSubmit={submitReview}
          >
            <h3 className="font-display-wide text-xl font-bold">Share your experience</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Reviews are limited to completed bookings with a checked-in ticket.
            </p>
            {eligibilityQuery.isLoading ? (
              <p className="text-sm text-[var(--text-muted)]">Checking review eligibility…</p>
            ) : eligibleRefs.length > 0 ? (
              <>
                <label className={labelClass}>
                  Eligible completed booking
                  <select
                    className={`${inputClass} mt-1`}
                    value={reviewForm.bookingRef || eligibleRefs[0]}
                    onChange={(e) => setReviewForm({ ...reviewForm, bookingRef: e.target.value })}
                  >
                    {eligibleRefs.map((ref) => (
                      <option key={ref} value={ref}>
                        {ref}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ['experienceRating', 'Event experience'],
                    ['venueRating', 'Venue'],
                    ['organizationRating', 'Organization'],
                  ].map(([key, label]) => (
                    <fieldset key={key}>
                      <legend className={labelClass}>{label}</legend>
                      <div className="mt-1 flex gap-1">
                        {[1, 2, 3, 4, 5].map((value) => (
                          <button
                            key={value}
                            type="button"
                            aria-label={`${label}: ${value} out of 5 stars`}
                            aria-pressed={reviewForm[key] === value}
                            onClick={() => setReviewForm({ ...reviewForm, [key]: value })}
                            className={`cursor-pointer border-0 bg-transparent p-0 text-xl ${
                              reviewForm[key] >= value
                                ? 'text-marigold'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                </div>
                <label className={labelClass}>
                  Review title
                  <input
                    className={`${inputClass} mt-1`}
                    value={reviewForm.title}
                    onChange={(e) => setReviewForm({ ...reviewForm, title: e.target.value })}
                    minLength={3}
                    maxLength={120}
                    required
                  />
                </label>
                <label className={labelClass}>
                  Detailed review
                  <textarea
                    className={`${inputClass} mt-1`}
                    value={reviewForm.description}
                    onChange={(e) => setReviewForm({ ...reviewForm, description: e.target.value })}
                    minLength={10}
                    maxLength={1500}
                    required
                    rows={4}
                  />
                </label>
              </>
            ) : (
              <p className="text-sm text-[var(--text-muted)]">
                A completed booking and checked-in ticket are required before you can review this
                event.
              </p>
            )}
            {reviewMessage && (
              <p className="text-sm font-medium text-peacock" role="status">
                {reviewMessage}
              </p>
            )}
            <button
              className="cursor-pointer rounded-xl bg-rani px-5 py-2.5 text-sm font-bold text-white hover:bg-rani-hover disabled:opacity-50"
              type="submit"
              disabled={reviewMutation.isPending}
            >
              Submit review
            </button>
          </form>
        )}
      </section>

      {relatedEvents.length > 0 && (
        <section className="mx-auto mt-14 max-w-6xl border-t border-[var(--border-subtle)] px-5 pt-10">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-[0.18em] text-rani uppercase">
                Keep exploring
              </p>
              <h2 className="font-display-wide mt-1 text-2xl font-extrabold text-[var(--text-primary)]">
                Related events you may like
              </h2>
            </div>
            <Link
              to="/events"
              className="text-sm font-semibold text-rani no-underline hover:underline"
            >
              View all events →
            </Link>
          </div>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {relatedEvents.map((related) => (
              <PublicEventStub key={related._id || related.publicId} event={related} />
            ))}
          </div>
        </section>
      )}

      {/* Fixed Mobile "Book" Bar */}
      {!booking && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-4 border-t border-[var(--border-strong)] bg-[var(--surface-card)]/95 px-5 py-3 shadow-[0_-8px_24px_rgba(18,16,38,0.12)] backdrop-blur md:hidden"
          role="region"
          aria-label="Mobile quick book bar"
        >
          <div>
            <span className="block text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
              {available < 1 ? 'Waitlist open' : `${available} seats open`}
            </span>
            <strong className="font-display-wide text-lg font-extrabold text-[var(--text-primary)]">
              {isPaid ? money(advance) : 'Free entry'}
            </strong>
          </div>
          <a
            href="#ticket-booking-pass"
            className="rounded-xl bg-rani px-6 py-2.5 font-display-wide text-sm font-bold text-white no-underline hover:bg-rani-hover"
          >
            {available < 1 ? 'Join waitlist' : 'Book'}
          </a>
        </div>
      )}

      {galleryOpen && (
        <div
          className="gallery-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Event image gallery"
          onClick={() => setGalleryOpen(false)}
        >
          <button
            type="button"
            className="gallery-close"
            aria-label="Close gallery"
            onClick={() => setGalleryOpen(false)}
          >
            ×
          </button>
          <button
            type="button"
            className="gallery-arrow gallery-prev"
            aria-label="Previous image"
            onClick={(e) => {
              e.stopPropagation()
              setActiveImage(
                (safeImageIndex + Math.max(images.length, 1) - 1) % Math.max(images.length, 1),
              )
            }}
          >
            ‹
          </button>
          <img
            src={images[safeImageIndex] || coverImage}
            alt={`${event.title} gallery image ${safeImageIndex + 1}`}
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            className="gallery-arrow gallery-next"
            aria-label="Next image"
            onClick={(e) => {
              e.stopPropagation()
              setActiveImage((safeImageIndex + 1) % Math.max(images.length, 1))
            }}
          >
            ›
          </button>
        </div>
      )}
    </div>,
  )
}

export default PublicEvent
