import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import {
  createOrganizerCoupon,
  deleteOrganizerCoupon,
  getEvents,
  getOrganizerCoupons,
  updateOrganizerCoupon,
} from './api'

const blankForm = {
  code: '',
  discountType: 'percentage',
  discountValue: '15',
  minimumAmount: '0',
  maximumDiscount: '0',
  startsAt: '',
  expiresAt: '',
  usageLimit: '0',
  event: '',
}

function OrganizerCoupons() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [form, setForm] = useState(blankForm)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const couponsQuery = useQuery({
    queryKey: ['organizer-coupons', page],
    queryFn: async () => (await getOrganizerCoupons({ page, limit: 15 })).data,
    placeholderData: keepPreviousData,
  })

  const eventsQuery = useQuery({
    queryKey: ['organizer-events', 'coupon-dropdown'],
    queryFn: async () => (await getEvents({ limit: 50 })).data.data || [],
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['organizer-coupons'] })

  const createMutation = useMutation({
    mutationFn: (payload) => createOrganizerCoupon(payload),
    onSuccess: () => {
      setError('')
      setMessage('Coupon created.')
      setForm(blankForm)
      invalidate()
    },
    onError: (err) => {
      setMessage('')
      setError(err.response?.data?.message || 'Unable to create coupon.')
    },
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, active }) => updateOrganizerCoupon(id, { active }),
    onSuccess: () => {
      setError('')
      setMessage('Coupon updated.')
      invalidate()
    },
    onError: (err) => setError(err.response?.data?.message || 'Unable to update coupon.'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => deleteOrganizerCoupon(id),
    onSuccess: () => {
      setError('')
      setMessage('Coupon removed.')
      invalidate()
    },
    onError: (err) => setError(err.response?.data?.message || 'Unable to remove coupon.'),
  })

  const coupons = couponsQuery.data?.data || []
  const pagination = couponsQuery.data?.pagination || { page: 1, totalPages: 1 }
  const events = eventsQuery.data || []

  function handleSubmit(e) {
    e.preventDefault()
    const nowIso = new Date().toISOString()
    createMutation.mutate({
      code: form.code.trim().toUpperCase(),
      discountType: form.discountType,
      discountValue: Number(form.discountValue),
      minimumAmount: Number(form.minimumAmount || 0),
      maximumDiscount: Number(form.maximumDiscount || 0),
      usageLimit: Number(form.usageLimit || 0),
      startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : nowIso,
      expiresAt: new Date(form.expiresAt).toISOString(),
      ...(form.event ? { event: form.event } : {}),
    })
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Promotions</p>
          <h1>Organizer Coupons</h1>
          <p className="page-sub">
            Create promo codes across all your events or scoped to a single event.
          </p>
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

      <form className="panel form-grid" onSubmit={handleSubmit}>
        <label>
          Coupon code
          <input
            required
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            placeholder="FESTIVAL15"
          />
        </label>
        <label>
          Apply to event (optional)
          <select value={form.event} onChange={(e) => setForm({ ...form, event: e.target.value })}>
            <option value="">All my events</option>
            {events.map((ev) => (
              <option key={ev._id} value={ev._id}>
                {ev.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Discount type
          <select
            value={form.discountType}
            onChange={(e) => setForm({ ...form, discountType: e.target.value })}
          >
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed ₹</option>
          </select>
        </label>
        <label>
          Discount value
          <input
            required
            type="number"
            min="1"
            value={form.discountValue}
            onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
          />
        </label>
        <label>
          Minimum order (₹)
          <input
            type="number"
            min="0"
            value={form.minimumAmount}
            onChange={(e) => setForm({ ...form, minimumAmount: e.target.value })}
          />
        </label>
        <label>
          Max discount cap (₹, 0 = none)
          <input
            type="number"
            min="0"
            value={form.maximumDiscount}
            onChange={(e) => setForm({ ...form, maximumDiscount: e.target.value })}
          />
        </label>
        <label>
          Usage limit (0 = unlimited)
          <input
            type="number"
            min="0"
            value={form.usageLimit}
            onChange={(e) => setForm({ ...form, usageLimit: e.target.value })}
          />
        </label>
        <label>
          Starts on (optional)
          <input
            type="datetime-local"
            value={form.startsAt}
            onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
          />
        </label>
        <label>
          Expires on
          <input
            required
            type="datetime-local"
            value={form.expiresAt}
            onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
          />
        </label>
        <div className="event-form-actions">
          <button type="submit" className="button" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Saving...' : 'Create coupon'}
          </button>
        </div>
      </form>

      {couponsQuery.isLoading ? (
        <Loader label="Loading coupons" />
      ) : coupons.length === 0 ? (
        <div className="empty-box">No organizer coupons created yet.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Scope</th>
                <th>Discount</th>
                <th>Redemptions</th>
                <th>Expires</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {coupons.map((c) => (
                <tr key={c._id}>
                  <td>
                    <strong>{c.code}</strong>
                  </td>
                  <td>{c.event?.title || 'All organizer events'}</td>
                  <td>
                    {c.discountType === 'percentage' ? `${c.discountValue}%` : rupees(c.discountValue)}
                  </td>
                  <td>
                    {c.usedCount} / {c.usageLimit || '∞'}
                  </td>
                  <td>{new Date(c.expiresAt).toLocaleDateString('en-IN')}</td>
                  <td>
                    <StatusBadge status={c.active ? 'active' : 'inactive'} />
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => toggleMutation.mutate({ id: c._id, active: !c.active })}
                      >
                        {c.active ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => deleteMutation.mutate(c._id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
    </section>
  )
}

export default OrganizerCoupons
