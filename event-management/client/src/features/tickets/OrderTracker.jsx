import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Badge, Card, EmptyState, Skeleton, formatInr } from '../../shared/ui'
import { getBookingHistory } from './api'

const STEPS = [
  { key: 'new_order', label: 'New Order' },
  { key: 'pending', label: 'Pending' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
]

export function OrderStatusStepper({ booking }) {
  const current = booking?.fulfillmentStatus || 'new_order'
  const isCancelled = current === 'cancelled' || ['cancelled', 'rejected', 'refunded'].includes(booking?.bookingStatus)
  const activeIdx = STEPS.findIndex((s) => s.key === current)

  if (isCancelled) {
    return (
      <div className="rounded-xl border border-[var(--color-danger)]/35 bg-[var(--color-danger)]/10 px-3.5 py-2.5 text-xs font-bold text-[var(--color-danger)]">
        Order Cancelled / Closed {booking?.cancellationReason ? `· ${booking.cancellationReason}` : ''}
      </div>
    )
  }

  return (
    <div className="space-y-2" aria-label="Order tracking steps">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {STEPS.map((step, index) => {
          const reached = activeIdx >= index
          const isCurrent = activeIdx === index
          return (
            <div
              key={step.key}
              className={`rounded-lg border px-2 py-2 text-center text-[11px] font-bold transition ${
                isCurrent
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                  : reached
                    ? 'border-[var(--color-success)]/40 bg-[var(--color-success)]/10 text-[var(--color-success)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-quiet)] text-[var(--text-muted)]'
              }`}
            >
              <span className="block text-[10px] opacity-80">{reached ? '✓' : `${index + 1}`}</span>
              <span>{step.label}</span>
            </div>
          )
        })}
      </div>
      {(booking?.fulfillmentHistory || []).length > 0 && (
        <p className="m-0 text-[11px] text-[var(--text-muted)]">
          Latest update:{' '}
          {
            booking.fulfillmentHistory[booking.fulfillmentHistory.length - 1]?.note ||
            STEPS[Math.max(0, activeIdx)]?.label
          }{' '}
          ·{' '}
          {new Date(
            booking.fulfillmentHistory[booking.fulfillmentHistory.length - 1]?.updatedAt ||
              booking.updatedAt,
          ).toLocaleString('en-IN')}
        </p>
      )}
    </div>
  )
}

function OrderTracker() {
  const bookingsQuery = useQuery({
    queryKey: ['bookings-history', 'tracker'],
    queryFn: async () => (await getBookingHistory({ limit: 20 })).data.data || [],
    refetchInterval: 20_000,
  })

  const orders = bookingsQuery.data || []

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-8 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--color-accent)] uppercase">
            Live Order Progress
          </p>
          <h1 className="font-display-wide mt-1 text-3xl font-extrabold tracking-tight">
            Track My Orders
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Real-time order acceptance, pass preparation, and gate-ready confirmation updates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/bookings"
            className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 py-2 text-xs font-bold text-[var(--text-primary)] no-underline hover:border-[var(--color-accent)]"
          >
            My Tickets + QR →
          </Link>
          <Link
            to="/customer/explore"
            className="rounded-[10px] bg-[var(--color-accent)] px-4 py-2 text-xs font-bold text-white no-underline hover:bg-[var(--color-accent-hover)]"
          >
            Browse events →
          </Link>
        </div>
      </div>

      {bookingsQuery.isLoading ? (
        <Skeleton className="h-44 rounded-2xl" />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No orders to track yet"
          description="Add event passes to your cart or book an event to monitor live order status."
          action={
            <Link
              to="/customer/explore"
              className="rounded-[12px] bg-[var(--color-accent)] px-4 py-2.5 text-sm font-bold text-white no-underline"
            >
              Explore events
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {orders.map((booking) => (
            <Card key={booking._id} className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="font-mono text-sm">{booking.bookingRef}</strong>
                    <Badge variant="marigold">
                      {String(booking.fulfillmentStatus || 'new_order').replaceAll('_', ' ')}
                    </Badge>
                  </div>
                  <h2 className="font-display-wide mt-1 text-lg font-bold">
                    {booking.event?.title || 'Event Order'}
                  </h2>
                  <p className="m-0 text-xs text-[var(--text-muted)]">
                    {booking.quantity} pass(es) · {formatInr(booking.totalAmount, 0)} ·{' '}
                    {new Date(booking.createdAt).toLocaleDateString('en-IN')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/bookings/${booking.bookingRef}`}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] no-underline hover:border-[var(--color-accent)]"
                  >
                    Pass &amp; Invoice →
                  </Link>
                </div>
              </div>
              <OrderStatusStepper booking={booking} />
            </Card>
          ))}
        </div>
      )}
    </main>
  )
}

export default OrderTracker
