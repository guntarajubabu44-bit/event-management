import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useAuth } from '../../app/AuthContext'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { Badge, Button, Card, EmptyState, Skeleton, Modal, useToast } from '../../shared/ui'
import {
  deleteCustomerReview,
  getMyFeedback,
  submitCustomerFeedback,
  submitEventReview,
  updateCustomerReview,
} from './api'

const ratingFields = [
  ['experienceRating', 'Event experience'],
  ['venueRating', 'Venue'],
  ['organizationRating', 'Organization'],
]

const categories = [
  ['events', 'Events'],
  ['booking', 'Booking experience'],
  ['payments', 'Payments'],
  ['accessibility', 'Accessibility'],
  ['feature_request', 'Feature request'],
  ['other', 'Other'],
]
const EMPTY_LIST = []

function RatingInput({ label, value, onChange }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-xs font-bold text-[var(--text-muted)]">{label}</legend>
      <div className="flex flex-wrap gap-1" role="group" aria-label={`${label} rating`}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            aria-label={`${label}: ${star} out of 5 stars`}
            aria-pressed={value === star}
            onClick={() => onChange(star)}
            className={`min-h-10 min-w-10 rounded-lg border px-2 text-lg transition ${
              value >= star
                ? 'border-[var(--color-marigold)] bg-[var(--color-marigold)]/15 text-[var(--color-marigold)]'
                : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--border-strong)]'
            }`}
          >
            ★
          </button>
        ))}
        <span className="self-center pl-1 text-xs text-[var(--text-muted)]">{value}/5</span>
      </div>
    </fieldset>
  )
}

function CustomerFeedback() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [selectedBooking, setSelectedBooking] = useState('')
  const [reviewFields, setReviewFields] = useState({
    experienceRating: 5,
    venueRating: 5,
    organizationRating: 5,
  })
  const [reviewTitle, setReviewTitle] = useState('')
  const [reviewDescription, setReviewDescription] = useState('')
  const [feedbackKind, setFeedbackKind] = useState('suggestion')
  const [feedbackCategory, setFeedbackCategory] = useState('feature_request')
  const [feedbackTitle, setFeedbackTitle] = useState('')
  const [feedbackDescription, setFeedbackDescription] = useState('')
  const [complaintEvent, setComplaintEvent] = useState('')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [ratingFilter, setRatingFilter] = useState('')
  const [sortOrder, setSortOrder] = useState('newest')
  const [editingReview, setEditingReview] = useState(null)
  const [editFields, setEditFields] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const feedbackQuery = useQuery({
    queryKey: ['my-feedback'],
    queryFn: async () => (await getMyFeedback()).data.data,
  })

  const pendingToReview = feedbackQuery.data?.pendingToReview || []
  const awaitingCheckInCount = feedbackQuery.data?.awaitingCheckInCount || 0
  const myReviews = feedbackQuery.data?.reviews || EMPTY_LIST
  const mySuggestions = feedbackQuery.data?.suggestions || EMPTY_LIST
  const myComplaints = feedbackQuery.data?.complaints || EMPTY_LIST
  const complaintEvents = feedbackQuery.data?.complaintEvents || []
  const analytics = feedbackQuery.data?.analytics || {
    totalReviews: myReviews.length,
    averageRating: 0,
    positiveReviews: 0,
    pendingAdminReplies: 0,
  }

  const refreshFeedback = () => queryClient.invalidateQueries({ queryKey: ['my-feedback'] })

  const reviewMutation = useMutation({
    mutationFn: () => {
      const booking =
        pendingToReview.find((item) => item.bookingRef === selectedBooking) || pendingToReview[0]
      if (!booking) throw new Error('Select an eligible completed booking first.')
      const publicId = booking.event?.publicId || booking.event?.slug || booking.event?._id
      return submitEventReview(publicId, {
        bookingRef: booking.bookingRef,
        ...reviewFields,
        title: reviewTitle.trim(),
        description: reviewDescription.trim(),
      })
    },
    onSuccess: () => {
      setReviewTitle('')
      setReviewDescription('')
      setReviewFields({
        experienceRating: 5,
        venueRating: 5,
        organizationRating: 5,
      })
      setSelectedBooking('')
      refreshFeedback()
      showToast('Verified review submitted. Thank you for your feedback.', 'success')
    },
    onError: (error) => {
      showToast(
        error.response?.data?.message || error.message || 'Unable to submit review.',
        'danger',
      )
    },
  })

  const feedbackMutation = useMutation({
    mutationFn: () =>
      submitCustomerFeedback({
        kind: feedbackKind,
        category: feedbackCategory,
        eventPublicId: feedbackKind === 'complaint' ? complaintEvent : undefined,
        name: user?.name || 'Customer',
        email: user?.email,
        phone: user?.phone || undefined,
        subject: feedbackTitle.trim(),
        message: feedbackDescription.trim(),
      }),
    onSuccess: (response) => {
      setFeedbackTitle('')
      setFeedbackDescription('')
      setComplaintEvent('')
      refreshFeedback()
      const referenceId = response.data?.data?.referenceId
      showToast(
        referenceId
          ? `Complaint submitted. Track it with reference ${referenceId}.`
          : 'Feedback sent to the Admin team.',
        'success',
      )
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to submit feedback.', 'danger')
    },
  })

  const editMutation = useMutation({
    mutationFn: ({ id, payload }) => updateCustomerReview(id, payload),
    onSuccess: () => {
      setEditingReview(null)
      setEditFields(null)
      refreshFeedback()
      showToast('Your review was updated.', 'success')
    },
    onError: (error) => {
      showToast(error.response?.data?.message || 'Unable to update review.', 'danger')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => deleteCustomerReview(id),
    onSuccess: () => {
      setDeleteTarget(null)
      refreshFeedback()
      showToast('Your review was deleted.', 'success')
    },
    onError: (error) => {
      setDeleteTarget(null)
      showToast(error.response?.data?.message || 'Unable to delete review.', 'danger')
    },
  })

  const historyItems = useMemo(() => {
    const items = [
      ...myReviews.map((review) => ({ ...review, itemType: 'review' })),
      ...mySuggestions.map((message) => ({ ...message, itemType: 'suggestion' })),
      ...myComplaints.map((message) => ({ ...message, itemType: 'complaint' })),
    ]
    const normalizedSearch = search.trim().toLowerCase()
    const filtered = items.filter((item) => {
      if (typeFilter && item.itemType !== typeFilter) return false
      if (statusFilter && item.status !== statusFilter) return false
      if (
        ratingFilter &&
        (item.itemType !== 'review' || String(Math.round(item.rating)) !== ratingFilter)
      ) {
        return false
      }
      if (!normalizedSearch) return true
      return [
        item.title,
        item.description,
        item.comment,
        item.subject,
        item.message,
        item.referenceId,
        item.category,
        item.event?.title,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedSearch))
    })
    return filtered.sort((a, b) => {
      if (sortOrder === 'highest')
        return (b.rating || 0) - (a.rating || 0) || new Date(b.createdAt) - new Date(a.createdAt)
      if (sortOrder === 'lowest')
        return (a.rating || 6) - (b.rating || 6) || new Date(b.createdAt) - new Date(a.createdAt)
      return sortOrder === 'oldest'
        ? new Date(a.createdAt) - new Date(b.createdAt)
        : new Date(b.createdAt) - new Date(a.createdAt)
    })
  }, [
    myReviews,
    mySuggestions,
    myComplaints,
    search,
    typeFilter,
    statusFilter,
    ratingFilter,
    sortOrder,
  ])

  function startEditing(review) {
    setEditingReview(review)
    setEditFields({
      title: review.title || '',
      description: review.description || review.comment || '',
      experienceRating: review.experienceRating || Math.round(review.rating || 5),
      venueRating: review.venueRating || Math.round(review.rating || 5),
      organizationRating: review.organizationRating || Math.round(review.rating || 5),
    })
  }

  function renderReviewRatings(fields, setFields) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {ratingFields.map(([key, label]) => (
          <RatingInput
            key={key}
            label={label}
            value={fields[key]}
            onChange={(value) => setFields((current) => ({ ...current, [key]: value }))}
          />
        ))}
      </div>
    )
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 text-[var(--text-primary)] sm:px-5 sm:py-8">
      <header>
        <p className="text-xs font-bold tracking-[0.18em] text-[var(--color-accent)] uppercase">
          Your Voice Matters
        </p>
        <h1 className="font-display-wide mt-1 text-3xl font-extrabold sm:text-4xl">
          Rate &amp; Feedback
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--text-muted)]">
          Review completed events you attended, send suggestions or event complaints, and track
          responses from our Admin team.
        </p>
      </header>

      {feedbackQuery.isError && (
        <div
          className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 px-4 py-3 text-sm text-[var(--color-danger)]"
          role="alert"
        >
          {feedbackQuery.error.response?.data?.message || 'Unable to load your feedback history.'}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Feedback analytics">
        {[
          ['Total Reviews', analytics.totalReviews],
          ['Average Rating', `${Number(analytics.averageRating || 0).toFixed(1)} / 5`],
          ['Positive Reviews', analytics.positiveReviews],
          ['Pending Admin Replies', analytics.pendingAdminReplies],
        ].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">{label}</p>
            <strong className="mt-2 block text-2xl font-extrabold tabular-nums">{value}</strong>
          </Card>
        ))}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="font-display-wide m-0 text-lg font-bold">Rate a completed event</h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Reviews unlock after the event and booking are completed and a ticket has been checked
              in. Your verified booking is attached automatically.
            </p>
          </div>
          {feedbackQuery.isLoading ? (
            <Skeleton className="h-36 rounded-xl" />
          ) : pendingToReview.length === 0 ? (
            <EmptyState
              title="No eligible events to review"
              description={
                awaitingCheckInCount
                  ? `${awaitingCheckInCount} completed booking(s) still need a gate check-in before rating.`
                  : 'After a booked event is completed and your ticket is checked in, it will appear here.'
              }
            />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                reviewMutation.mutate()
              }}
            >
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                Completed booking
                <select
                  required
                  value={selectedBooking || pendingToReview[0]?.bookingRef || ''}
                  onChange={(event) => setSelectedBooking(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
                >
                  {pendingToReview.map((booking) => (
                    <option key={booking._id} value={booking.bookingRef}>
                      {booking.event?.title || 'Event'} · {booking.bookingRef}
                    </option>
                  ))}
                </select>
              </label>
              {renderReviewRatings(reviewFields, setReviewFields)}
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                Review title
                <input
                  required
                  minLength={3}
                  maxLength={120}
                  value={reviewTitle}
                  onChange={(event) => setReviewTitle(event.target.value)}
                  placeholder="What stood out?"
                  className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
                />
              </label>
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                Detailed review
                <textarea
                  required
                  minLength={10}
                  maxLength={1500}
                  rows={4}
                  value={reviewDescription}
                  onChange={(event) => setReviewDescription(event.target.value)}
                  placeholder="Share details that may help other Tickety customers."
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-sm text-[var(--text-primary)]"
                />
              </label>
              <Button type="submit" loading={reviewMutation.isPending}>
                Submit verified review
              </Button>
            </form>
          )}
        </Card>

        <Card className="space-y-4 p-5">
          <div>
            <h2 className="font-display-wide m-0 text-lg font-bold">
              Suggestions &amp; complaints
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Feedback is sent to the Admin team and saved to your history.
            </p>
          </div>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              feedbackMutation.mutate()
            }}
          >
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Feedback type
              <select
                value={feedbackKind}
                onChange={(event) => setFeedbackKind(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="suggestion">Suggestion</option>
                <option value="complaint">Event complaint</option>
              </select>
            </label>
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Category
              <select
                value={feedbackCategory}
                onChange={(event) => setFeedbackCategory(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
              >
                {categories.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {feedbackKind === 'complaint' && (
              <label className="block text-xs font-bold text-[var(--text-muted)]">
                Booked event
                <select
                  required
                  value={complaintEvent}
                  onChange={(event) => setComplaintEvent(event.target.value)}
                  disabled={complaintEvents.length === 0}
                  className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)] disabled:opacity-60"
                >
                  <option value="">
                    {complaintEvents.length
                      ? 'Select an event you booked'
                      : 'No booked events available'}
                  </option>
                  {complaintEvents.map((event) => (
                    <option key={event._id} value={event.publicId}>
                      {event.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Title
              <input
                required
                minLength={3}
                maxLength={120}
                value={feedbackTitle}
                onChange={(event) => setFeedbackTitle(event.target.value)}
                placeholder="Briefly describe your feedback"
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm text-[var(--text-primary)]"
              />
            </label>
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Details
              <textarea
                required
                minLength={10}
                maxLength={3000}
                rows={4}
                value={feedbackDescription}
                onChange={(event) => setFeedbackDescription(event.target.value)}
                placeholder="Add enough detail so the Admin team can respond."
                className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-sm text-[var(--text-primary)]"
              />
            </label>
            <Button
              type="submit"
              variant="secondary"
              loading={feedbackMutation.isPending}
              disabled={feedbackKind === 'complaint' && complaintEvents.length === 0}
            >
              {feedbackKind === 'complaint' ? 'Submit complaint' : 'Send suggestion'}
            </Button>
          </form>
        </Card>
      </div>

      <section className="space-y-4">
        <div>
          <h2 className="font-display-wide m-0 text-xl font-bold">Feedback history</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Track reviews, suggestions, complaints, Admin replies, and complaint references.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="search"
            aria-label="Search feedback history"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search title, event, or reference"
            className="min-h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm"
          />
          <select
            aria-label="Filter feedback by type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            className="min-h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm"
          >
            <option value="">All feedback types</option>
            <option value="review">Reviews</option>
            <option value="suggestion">Suggestions</option>
            <option value="complaint">Complaints</option>
          </select>
          <select
            aria-label="Filter feedback by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="min-h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm"
          >
            <option value="">All statuses</option>
            {['pending', 'in_review', 'accepted', 'rejected', 'resolved', 'approved'].map(
              (status) => (
                <option key={status} value={status}>
                  {status.replaceAll('_', ' ')}
                </option>
              ),
            )}
          </select>
          <select
            aria-label="Filter reviews by rating"
            value={ratingFilter}
            onChange={(event) => setRatingFilter(event.target.value)}
            className="min-h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm"
          >
            <option value="">Any rating</option>
            {[5, 4, 3, 2, 1].map((rating) => (
              <option key={rating} value={rating}>
                {rating} stars
              </option>
            ))}
          </select>
          <select
            aria-label="Sort feedback history"
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value)}
            className="min-h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="highest">Highest rating</option>
            <option value="lowest">Lowest rating</option>
          </select>
        </div>

        {feedbackQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-36 rounded-2xl" />
            <Skeleton className="h-36 rounded-2xl" />
          </div>
        ) : historyItems.length === 0 ? (
          <EmptyState
            title={
              search || typeFilter || statusFilter || ratingFilter
                ? 'No matching feedback'
                : 'No feedback submitted yet'
            }
            description={
              search || typeFilter || statusFilter || ratingFilter
                ? 'Try adjusting your search or filters.'
                : 'Your ratings, suggestions, complaints, and Admin responses will appear here.'
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {historyItems.map((item) => (
              <Card key={`${item.itemType}-${item._id}`} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={item.itemType === 'review' ? 'success' : 'marigold'}>
                      {item.itemType}
                    </Badge>
                    {item.itemType === 'review' && (
                      <Badge variant="success">Verified booking</Badge>
                    )}
                    {item.referenceId && (
                      <span className="font-mono text-xs font-bold text-[var(--text-muted)]">
                        {item.referenceId}
                      </span>
                    )}
                  </div>
                  <Badge
                    variant={
                      ['approved', 'accepted', 'resolved'].includes(item.status)
                        ? 'success'
                        : 'neutral'
                    }
                  >
                    {item.status?.replaceAll('_', ' ')}
                  </Badge>
                </div>
                {item.itemType === 'review' ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-sm">
                        {item.title || item.event?.title || 'Event review'}
                      </strong>
                      <span className="text-sm font-bold text-[var(--color-marigold)]">
                        ★ {Number(item.rating || 0).toFixed(1)} / 5
                      </span>
                    </div>
                    <p className="m-0 text-xs text-[var(--text-muted)]">
                      {item.event?.title || 'Event'} ·{' '}
                      {item.booking?.bookingRef || 'Verified booking'}
                    </p>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {ratingFields.map(([key, label]) => (
                        <span key={key} className="rounded-lg bg-[var(--surface-quiet)] p-2">
                          <span className="block text-[var(--text-muted)]">{label}</span>
                          <strong>{item[key] || item.rating}/5</strong>
                        </span>
                      ))}
                    </div>
                    <p className="m-0 whitespace-pre-wrap text-sm">
                      {item.description || item.comment}
                    </p>
                    {item.adminResponse && (
                      <div className="rounded-lg border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/10 p-3 text-sm">
                        <strong className="text-[var(--color-accent)]">Admin reply</strong>
                        <p className="mb-0 mt-1 whitespace-pre-wrap">{item.adminResponse}</p>
                        {item.respondedAt && (
                          <small className="mt-2 block text-[var(--text-muted)]">
                            {new Date(item.respondedAt).toLocaleString('en-IN')}
                          </small>
                        )}
                      </div>
                    )}
                    {item.status === 'pending' && !item.adminResponse && (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" onClick={() => startEditing(item)}>
                          Edit review
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => setDeleteTarget(item)}>
                          Delete review
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <strong className="block text-sm">{item.subject}</strong>
                    {item.event?.title && (
                      <p className="m-0 text-xs text-[var(--text-muted)]">
                        Event: {item.event.title}
                      </p>
                    )}
                    <p className="m-0 whitespace-pre-wrap text-sm text-[var(--text-muted)]">
                      {item.message}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                      <span>Category: {item.category?.replaceAll('_', ' ') || 'other'}</span>
                      <span>{new Date(item.createdAt).toLocaleString('en-IN')}</span>
                    </div>
                    {item.adminNote && (
                      <div className="rounded-lg border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/10 p-3 text-sm">
                        <strong className="text-[var(--color-accent)]">Admin response</strong>
                        <p className="mb-0 mt-1 whitespace-pre-wrap">{item.adminNote}</p>
                      </div>
                    )}
                  </>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(editingReview)}
        onClose={() => {
          setEditingReview(null)
          setEditFields(null)
        }}
        title="Edit your review"
      >
        {editingReview && editFields && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              editMutation.mutate({ id: editingReview._id, payload: editFields })
            }}
          >
            <p className="text-sm text-[var(--text-muted)]">
              {editingReview.event?.title || 'Completed event'} · verified booking
            </p>
            {renderReviewRatings(editFields, setEditFields)}
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Review title
              <input
                required
                minLength={3}
                maxLength={120}
                value={editFields.title}
                onChange={(event) =>
                  setEditFields((current) => ({ ...current, title: event.target.value }))
                }
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 text-sm"
              />
            </label>
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Details
              <textarea
                required
                minLength={10}
                maxLength={1500}
                rows={4}
                value={editFields.description}
                onChange={(event) =>
                  setEditFields((current) => ({ ...current, description: event.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-3 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEditingReview(null)
                  setEditFields(null)
                }}
              >
                Cancel
              </Button>
              <Button type="submit" loading={editMutation.isPending}>
                Save review
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this review?"
        message="Reviews can only be deleted while they are awaiting Admin moderation and have not received a reply."
        confirmLabel="Delete review"
        tone="danger"
        busy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget._id)}
      />
    </main>
  )
}

export default CustomerFeedback
