import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { rupees } from '../../lib/format'
import { Button, Modal, useToast } from '../../shared/ui'
import { getPublicSpecials } from '../discover/api'
import { AdminIcon } from './AdminIcons'
import { getAdminEvents, updateEventSpecial } from './api'

function AdminSpecials() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [onlySpecials, setOnlySpecials] = useState(false)
  const [editingEvent, setEditingEvent] = useState(null)
  const [offerLabel, setOfferLabel] = useState('')
  const [discountPercent, setDiscountPercent] = useState(15)

  const eventsQuery = useQuery({
    queryKey: ['admin-specials-events', page, search, onlySpecials],
    queryFn: async () =>
      (
        await getAdminEvents({
          page,
          limit: 20,
          search: search || undefined,
          isFeatured: onlySpecials ? 'true' : undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const publicSpecialsQuery = useQuery({
    queryKey: ['public-specials', 'admin-count'],
    queryFn: async () => (await getPublicSpecials(30)).data.data || [],
  })

  const specialMutation = useMutation({
    mutationFn: ({ id, payload }) => updateEventSpecial(id, payload),
    onSuccess: (res) => {
      setEditingEvent(null)
      queryClient.invalidateQueries({ queryKey: ['admin-specials-events'] })
      queryClient.invalidateQueries({ queryKey: ['admin-events'] })
      queryClient.invalidateQueries({ queryKey: ['public-specials'] })
      showToast(res.data?.message || "Today's Special updated.", 'success')
    },
    onError: (err) => {
      showToast(err.response?.data?.message || "Unable to update Today's Special.", 'danger')
    },
  })

  const allEvents = eventsQuery.data?.data || []
  const displayedEvents = allEvents
  const activeCount = publicSpecialsQuery.data?.length ?? allEvents.filter((e) => e.isFeatured).length
  const pagination = eventsQuery.data?.pagination || { page: 1, totalPages: 1 }

  function openConfigModal(ev) {
    setEditingEvent(ev)
    setOfferLabel(ev.specialOfferLabel || "Today's Special")
    setDiscountPercent(Number(ev.specialDiscountPercent || 0))
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Promotions &amp; Featured Carousel</p>
          <h1>Today&apos;s Special Management</h1>
          <p className="page-sub">
            Select active events to highlight in the scrolling Today&apos;s Specials section on the Customer Dashboard and configure special flash discounts.
          </p>
        </div>
        <div className="header-actions flex flex-wrap gap-2">
          <button
            type="button"
            className={onlySpecials ? 'button' : 'secondary-button'}
            onClick={() => {
              setOnlySpecials((prev) => !prev)
              setPage(1)
            }}
          >
            {onlySpecials ? `Showing Active Specials (${activeCount})` : `Active Specials (${activeCount})`}
          </button>
          <Link className="secondary-button" to="/events/new">
            + Create Event
          </Link>
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Active Specials</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">{activeCount}</strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                Auto-scrolling on Customer Dashboard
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
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Discounted Events</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {allEvents.filter((e) => Number(e.specialDiscountPercent || 0) > 0).length}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                Special % discount active
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="coupons" />
            </span>
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">Catalog Total</p>
              <strong className="tabular-nums mt-2 block text-2xl font-extrabold">
                {pagination.total || allEvents.length}
              </strong>
              <small className="mt-1 block text-xs text-[var(--text-muted)]">
                Live sync via WebSocket
              </small>
            </div>
            <span className="admin-kpi-icon">
              <AdminIcon name="events" />
            </span>
          </div>
        </div>
      </div>

      <div className="history-filters">
        <input
          type="search"
          aria-label="Search events for specials"
          placeholder="Search event title, city, or venue"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {eventsQuery.isLoading ? (
        <Loader label="Loading catalog events" />
      ) : eventsQuery.isError ? (
        <QueryError query={eventsQuery} label="Unable to load catalog events." />
      ) : displayedEvents.length === 0 ? (
        <div className="empty-box">No events match this view.</div>
      ) : (
        <div className="attendee-table-wrap">
          <table className="attendee-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Base Price &amp; Special</th>
                <th>Status</th>
                <th>Featured</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {displayedEvents.map((ev) => {
                const disc = Number(ev.specialDiscountPercent || 0)
                const base = Number(ev.ticketPrice || 0)
                const finalPrice =
                  base > 0 && disc > 0 ? Math.round(base * (1 - disc / 100) * 100) / 100 : base

                return (
                  <tr key={ev._id}>
                    <td>
                      <strong>{ev.title}</strong>
                      <small>
                        {ev.city || 'India'} · {new Date(ev.startDate).toLocaleDateString('en-IN')}
                      </small>
                    </td>
                    <td>
                      <strong>{finalPrice > 0 ? rupees(finalPrice) : 'Free'}</strong>
                      <small>
                        {disc > 0 ? `${disc}% OFF · ${ev.specialOfferLabel || "Today's Special"}` : 'No flash discount'}
                      </small>
                    </td>
                    <td>
                      <StatusBadge status={ev.status} />
                    </td>
                    <td>
                      <StatusBadge status={ev.isFeatured ? 'active' : 'inactive'} />
                    </td>
                    <td>
                      <div className="row-actions flex-wrap">
                        <button
                          type="button"
                          className="button"
                          disabled={specialMutation.isPending}
                          onClick={() => openConfigModal(ev)}
                        >
                          {ev.isFeatured ? 'Edit Special' : 'Make Special'}
                        </button>
                        {ev.isFeatured && (
                          <button
                            type="button"
                            className="danger-button"
                            disabled={specialMutation.isPending}
                            onClick={() =>
                              specialMutation.mutate({
                                id: ev._id,
                                payload: { isFeatured: false, specialDiscountPercent: 0 },
                              })
                            }
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />

      <Modal
        open={Boolean(editingEvent)}
        onClose={() => setEditingEvent(null)}
        title={editingEvent ? `Configure Special · ${editingEvent.title}` : "Today's Special"}
      >
        {editingEvent && (
          <div className="space-y-4">
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Special Offer Label
              <input
                value={offerLabel}
                onChange={(e) => setOfferLabel(e.target.value)}
                placeholder="e.g. Today's Special · 20% OFF"
                className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border-subtle)] p-2.5 text-sm"
              />
            </label>
            <label className="block text-xs font-bold text-[var(--text-muted)]">
              Special Discount (%)
              <input
                type="number"
                min={0}
                max={90}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(Number(e.target.value) || 0)}
                className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border-subtle)] p-2.5 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditingEvent(null)}>
                Cancel
              </Button>
              <Button
                loading={specialMutation.isPending}
                onClick={() =>
                  specialMutation.mutate({
                    id: editingEvent._id,
                    payload: {
                      isFeatured: true,
                      specialOfferLabel: offerLabel.trim() || "Today's Special",
                      specialDiscountPercent: Math.min(90, Math.max(0, Number(discountPercent) || 0)),
                    },
                  })
                }
              >
                Save &amp; Publish Special
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  )
}

export default AdminSpecials
