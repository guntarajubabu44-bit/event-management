import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { createCoupon, deleteCoupon, getAdminCoupons, updateCoupon } from './api'

const toLocalInputValue = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

function AdminCoupons() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [form, setForm] = useState(() => ({
    code: '',
    discountType: 'percentage',
    discountValue: '10',
    minimumAmount: '0',
    maximumDiscount: '0',
    startsAt: toLocalInputValue(new Date()),
    expiresAt: toLocalInputValue(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
    usageLimit: '0',
  }))
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const couponsQuery = useQuery({
    queryKey: ['admin-coupons', page],
    queryFn: async () => (await getAdminCoupons({ page, limit: 20 })).data,
    placeholderData: keepPreviousData,
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['admin-coupons'] })

  const createMutation = useMutation({
    mutationFn: (payload) => createCoupon(payload),
    onSuccess: () => {
      setError('')
      setMessage('Coupon created.')
      setForm({
        code: '',
        discountType: 'percentage',
        discountValue: '10',
        minimumAmount: '0',
        maximumDiscount: '0',
        startsAt: toLocalInputValue(new Date()),
        expiresAt: toLocalInputValue(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
        usageLimit: '0',
      })
      invalidate()
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to create coupon.')
    },
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, active }) => updateCoupon(id, { active }),
    onSuccess: () => {
      setError('')
      setMessage('Coupon status updated.')
      invalidate()
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to update coupon.')
    },
  })

  const removeMutation = useMutation({
    mutationFn: (id) => deleteCoupon(id),
    onSuccess: () => {
      setError('')
      setConfirmDelete(null)
      setMessage('Coupon removed.')
      invalidate()
    },
    onError: (requestError) => {
      setMessage('')
      setConfirmDelete(null)
      setError(requestError.response?.data?.message || 'Unable to delete coupon.')
    },
  })

  const coupons = couponsQuery.data?.data || []
  const pagination = couponsQuery.data?.pagination || { page: 1, totalPages: 1 }

  function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    const startMs = new Date(form.startsAt).getTime()
    const expiryMs = new Date(form.expiresAt).getTime()
    if (!Number.isFinite(startMs) || !Number.isFinite(expiryMs) || expiryMs <= startMs) {
      setError('Coupon expiry must be after its start date and time.')
      return
    }
    if (form.discountType === 'percentage' && Number(form.discountValue) > 100) {
      setError('Percentage discounts cannot exceed 100%.')
      return
    }
    createMutation.mutate({
      code: form.code.trim().toUpperCase(),
      discountType: form.discountType,
      discountValue: Number(form.discountValue),
      minimumAmount: Number(form.minimumAmount || 0),
      maximumDiscount: Number(form.maximumDiscount || 0),
      usageLimit: Number(form.usageLimit || 0),
      startsAt: new Date(form.startsAt).toISOString(),
      expiresAt: new Date(form.expiresAt).toISOString(),
    })
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Promotions</p>
          <h1>Discount Coupons</h1>
          <p className="page-sub">Create promotional codes and monitor redemption limits.</p>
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
            placeholder="EARLYBIRD20"
          />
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
          Starts on
          <input
            required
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
            {createMutation.isPending ? 'Creating...' : 'Create coupon'}
          </button>
        </div>
      </form>

      {couponsQuery.isLoading ? (
        <Loader label="Loading coupons" />
      ) : couponsQuery.isError ? (
        <QueryError query={couponsQuery} label="Unable to load coupons." />
      ) : coupons.length === 0 ? (
        <div className="empty-box">No coupons created yet.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Discount</th>
                <th>Redemptions</th>
                <th>Expires</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {coupons.map((coupon) => (
                <tr key={coupon._id}>
                  <td>
                    <strong>{coupon.code}</strong>
                  </td>
                  <td>
                    {coupon.discountType === 'percentage'
                      ? `${coupon.discountValue}%`
                      : rupees(coupon.discountValue)}
                  </td>
                  <td>
                    {coupon.usedCount} / {coupon.usageLimit || '∞'}
                  </td>
                  <td>{new Date(coupon.expiresAt).toLocaleDateString('en-IN')}</td>
                  <td>
                    <StatusBadge status={coupon.active ? 'active' : 'inactive'} />
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() =>
                          toggleMutation.mutate({ id: coupon._id, active: !coupon.active })
                        }
                      >
                        {coupon.active ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        className="danger-button"
                        onClick={() => setConfirmDelete(coupon)}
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

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`Delete coupon ${confirmDelete?.code}?`}
        message="Customers will no longer be able to apply this promotional code at checkout."
        confirmLabel="Delete coupon"
        busy={removeMutation.isPending}
        onConfirm={() => confirmDelete && removeMutation.mutate(confirmDelete._id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </section>
  )
}

export default AdminCoupons
