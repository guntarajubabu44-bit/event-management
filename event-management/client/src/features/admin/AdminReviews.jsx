import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { Button, Modal, useToast } from '../../shared/ui'
import { AdminIcon } from './AdminIcons'
import { getAdminReviews, moderateReview, respondToAdminReview } from './api'

function AdminReviews() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('pending')
  const [rating, setRating] = useState('')
  const [sort, setSort] = useState('newest')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [replyTarget, setReplyTarget] = useState(null)
  const [replyText, setReplyText] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const reviewsQuery = useQuery({
    queryKey: ['admin-reviews', page, status, rating, sort, search, from, to],
    queryFn: async () =>
      (
        await getAdminReviews({
          page,
          limit: 15,
          status: status || undefined,
          rating: rating || undefined,
          sort,
          search: search || undefined,
          from: from || undefined,
          to: to || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const mutation = useMutation({
    mutationFn: ({ id, nextStatus }) => moderateReview(id, nextStatus),
    onSuccess: (_, vars) => {
      setError('')
      setMessage(`Review marked ${vars.nextStatus}.`)
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to update review.')
    },
  })

  const replyMutation = useMutation({
    mutationFn: ({ id, adminResponse }) => respondToAdminReview(id, adminResponse),
    onSuccess: (res) => {
      setReplyTarget(null)
      setReplyText('')
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] })
      showToast(res.data?.message || 'Response sent to customer.', 'success')
    },
    onError: (err) => {
      showToast(err.response?.data?.message || 'Unable to save response.', 'danger')
    },
  })

  const reviews = reviewsQuery.data?.data || []
  const pagination = reviewsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const ratingStats = reviewsQuery.data?.ratingStats || {
    averageRating: 0,
    totalReviews: 0,
    positiveReviews: 0,
    pendingReplies: 0,
    distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Ratings &amp; Feedback Management</p>
          <h1>Customer Ratings &amp; Reviews</h1>
          <p className="page-sub">
            Monitor average customer ratings, filter by stars or date, moderate public reviews, and
            respond directly to customers.
          </p>
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Average Rating</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {ratingStats.averageRating ? `${ratingStats.averageRating} / 5.0` : '0.0 / 5.0'}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                Across {ratingStats.totalReviews} reviews
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="reviews" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">5-Star Reviews</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {ratingStats.distribution?.[5] || 0}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                4★: {ratingStats.distribution?.[4] || 0} · 3★: {ratingStats.distribution?.[3] || 0}
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="checkin" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">
                Low Ratings (1–2★)
              </p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {(ratingStats.distribution?.[1] || 0) + (ratingStats.distribution?.[2] || 0)}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                Prioritize admin replies
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="support" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Positive Reviews</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {ratingStats.positiveReviews || 0}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">4★ and 5★</small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="reviews" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Pending Replies</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {ratingStats.pendingReplies || 0}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                Reviews without an Admin reply
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="support" />
            </span>
          </div>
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

      <div className="admin-booking-filters">
        <input
          type="search"
          aria-label="Search reviews"
          placeholder="Search title, details, customer, or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter reviews by rating"
          value={rating}
          onChange={(e) => {
            setRating(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All ratings</option>
          <option value="5">5 Stars</option>
          <option value="4">4 Stars</option>
          <option value="3">3 Stars</option>
          <option value="2">2 Stars</option>
          <option value="1">1 Star</option>
        </select>
        <select
          aria-label="Sort reviews"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value)
            setPage(1)
          }}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="highest">Highest rated</option>
          <option value="lowest">Lowest rated</option>
        </select>
        <select
          aria-label="Filter reviews by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="pending">Pending moderation</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="">All statuses</option>
        </select>
        <input
          type="date"
          aria-label="Review start date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
        />
        <input
          type="date"
          aria-label="Review end date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {reviewsQuery.isLoading ? (
        <Loader label="Loading reviews" />
      ) : reviewsQuery.isError ? (
        <QueryError query={reviewsQuery} label="Unable to load reviews." />
      ) : reviews.length === 0 ? (
        <div className="empty-box">No reviews match this filter.</div>
      ) : (
        <div className="review-grid admin-review-grid">
          {reviews.map((review) => (
            <article key={review._id} className="review-card">
              <div className="flex items-center justify-between gap-2">
                <div className="review-stars">
                  {'★'.repeat(Math.round(review.rating || 5))}
                  <span className="ml-1.5 text-xs font-bold text-[var(--text-muted)]">
                    ({Number(review.rating || 0).toFixed(1)}/5)
                  </span>
                </div>
                <StatusBadge status={review.status} />
              </div>
              <strong>{review.title || review.event?.title || 'Event review'}</strong>
              <p>{review.description || review.comment}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                <span>Experience: {review.experienceRating || review.rating}/5</span>
                <span>Venue: {review.venueRating || review.rating}/5</span>
                <span>Organization: {review.organizationRating || review.rating}/5</span>
                <span className="font-bold text-peacock">Verified booking</span>
              </div>
              <small>
                <strong>{review.customer?.name || review.customerName || 'Customer'}</strong>
                {review.customer?.email ? ` (${review.customer.email})` : ''} ·{' '}
                {review.event?.title || 'Ordered Event'}
                {review.booking?.packageName ? ` (${review.booking.packageName})` : ''}
                {review.booking?.bookingRef ? ` · ${review.booking.bookingRef}` : ''} ·{' '}
                {new Date(review.createdAt).toLocaleDateString('en-IN')}
              </small>
              {review.adminResponse && (
                <div className="rounded-lg border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/10 p-2.5 text-xs">
                  <strong className="text-[var(--color-accent)]">Admin Response:</strong>{' '}
                  {review.adminResponse}
                </div>
              )}
              <div className="review-actions flex-wrap">
                <button
                  type="button"
                  className="button"
                  disabled={mutation.isPending || review.status === 'approved'}
                  onClick={() => mutation.mutate({ id: review._id, nextStatus: 'approved' })}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={mutation.isPending || review.status === 'rejected'}
                  onClick={() => mutation.mutate({ id: review._id, nextStatus: 'rejected' })}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setReplyTarget(review)
                    setReplyText(review.adminResponse || '')
                  }}
                >
                  {review.adminResponse ? 'Edit Reply' : 'Respond'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      <Modal
        open={Boolean(replyTarget)}
        onClose={() => setReplyTarget(null)}
        title={`Respond to ${replyTarget?.customer?.name || 'Customer'}`}
      >
        {replyTarget && (
          <div className="space-y-4">
            <p className="rounded-xl bg-[var(--surface-quiet)] p-3 text-xs text-[var(--text-muted)]">
              <strong>{replyTarget.title || replyTarget.event?.title || 'Event review'}</strong>
              <br />
              &ldquo;{replyTarget.description || replyTarget.comment}&rdquo;
            </p>
            <textarea
              rows={4}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write a helpful response to the customer..."
              className="w-full rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setReplyTarget(null)}>
                Cancel
              </Button>
              <Button
                loading={replyMutation.isPending}
                disabled={replyText.trim().length < 2}
                onClick={() =>
                  replyMutation.mutate({ id: replyTarget._id, adminResponse: replyText.trim() })
                }
              >
                Save Response
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  )
}

export default AdminReviews
