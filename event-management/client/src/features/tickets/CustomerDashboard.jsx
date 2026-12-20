import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { useSocket } from '../../lib/useSocket'
import { EmptyState, Skeleton, StatCard, formatInr } from '../../shared/ui'
import EmailVerificationCard from '../auth/EmailVerificationCard'
import { getPublicEvents, getSavedEvents, toggleSavedEvent } from '../discover/api'
import { PublicEventStub } from '../discover/PublicEventStub'
import { getDashboardStats, getMyTickets } from './api'

const defaultStats = {
  totalBookings: 0,
  upcomingEvents: 0,
  completedEvents: 0,
  pendingPayments: 0,
  pendingBalance: 0,
  totalSpent: 0,
}

function CustomerDashboard() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const refreshDashboard = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['dashboard-stats', 'customer'] })
    void queryClient.invalidateQueries({ queryKey: ['public-events'] })
    void queryClient.invalidateQueries({ queryKey: ['my-tickets', 'dashboard'] })
    void queryClient.invalidateQueries({ queryKey: ['bookings-history'] })
    void queryClient.invalidateQueries({ queryKey: ['booking-detail'] })
    void queryClient.invalidateQueries({ queryKey: ['payments-history'] })
    void queryClient.invalidateQueries({ queryKey: ['notifications'] })
  }, [queryClient])
  const socketEvents = useMemo(
    () => ({
      'notification:new': refreshDashboard,
      'booking:status': refreshDashboard,
      'order:paid': refreshDashboard,
      'checkin:created': refreshDashboard,
    }),
    [refreshDashboard],
  )
  const { connected } = useSocket({ events: socketEvents, onReconnect: refreshDashboard })
  const refreshInterval = connected ? false : 30_000

  const statsQuery = useQuery({
    queryKey: ['dashboard-stats', 'customer'],
    queryFn: async () => ({ ...defaultStats, ...(await getDashboardStats())?.data?.data }),
    refetchInterval: refreshInterval,
    refetchOnWindowFocus: true,
  })

  const ticketsQuery = useQuery({
    queryKey: ['my-tickets', 'dashboard'],
    queryFn: async () => {
      const res = await getMyTickets({ scope: 'upcoming', limit: 4 })
      return Array.isArray(res?.data?.data) ? res.data.data : []
    },
    refetchInterval: refreshInterval,
    refetchOnWindowFocus: true,
  })

  const publicEventsQuery = useQuery({
    queryKey: ['public-events', 'customer-dashboard'],
    queryFn: async () => (await getPublicEvents({ limit: 6, sort: 'newest' })).data,
    staleTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })

  const savedQuery = useQuery({
    queryKey: ['saved-events', user?._id || 'guest'],
    queryFn: async () => {
      const payload = (await getSavedEvents())?.data?.data
      if (Array.isArray(payload)) return { data: payload, savedPublicIds: [] }
      return {
        data: Array.isArray(payload?.data) ? payload.data : [],
        savedPublicIds: Array.isArray(payload?.savedPublicIds) ? payload.savedPublicIds : [],
      }
    },
    refetchInterval: refreshInterval,
  })

  const unsaveMutation = useMutation({
    mutationFn: (publicId) => toggleSavedEvent(publicId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['saved-events'] })
    },
  })

  const loading = statsQuery.isLoading
  const upcomingTickets = Array.isArray(ticketsQuery.data) ? ticketsQuery.data : []
  const savedEvents = Array.isArray(savedQuery.data?.data)
    ? savedQuery.data.data
    : Array.isArray(savedQuery.data)
      ? savedQuery.data
      : []
  const metrics = statsQuery.data || defaultStats

  const displayError =
    statsQuery.error?.response?.data?.message ||
    ticketsQuery.error?.response?.data?.message ||
    savedQuery.error?.response?.data?.message ||
    ''
  const lastUpdatedAt = Math.max(
    statsQuery.dataUpdatedAt || 0,
    ticketsQuery.dataUpdatedAt || 0,
    savedQuery.dataUpdatedAt || 0,
  )

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-1 py-2 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--color-accent)] uppercase">
            Your Ticket Wallet
          </p>
          <h1 className="font-display-wide mt-1 text-3xl font-extrabold tracking-tight md:text-4xl">
            Welcome back, {user?.name?.trim().split(/\s+/)[0] || 'there'}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Your account summary at a glance. Choose a section from the sidebar to browse events,
            view tickets, track orders, or manage settings.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3 text-sm">
        <p className="m-0 flex items-center gap-2" role="status" aria-live="polite">
          <span
            className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-amber-500'}`}
            aria-hidden="true"
          />
          <span className="font-semibold">
            {connected ? 'Live updates connected' : 'Live connection unavailable; refreshing every 30 seconds'}
          </span>
          {lastUpdatedAt > 0 && (
            <span className="text-[var(--text-muted)]">
              Updated {new Date(lastUpdatedAt).toLocaleTimeString()}
            </span>
          )}
        </p>
        <button
          type="button"
          className="text-xs font-bold text-[var(--color-accent)] hover:underline disabled:opacity-50"
          onClick={refreshDashboard}
          disabled={
            statsQuery.isFetching || ticketsQuery.isFetching || publicEventsQuery.isFetching
          }
        >
          {statsQuery.isFetching || ticketsQuery.isFetching || publicEventsQuery.isFetching
            ? 'Refreshing…'
            : 'Refresh now'}
        </button>
      </div>

      {displayError && (
        <div
          className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
          role="alert"
        >
          {displayError}
        </div>
      )}

      <EmailVerificationCard compact />

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} variant="card" className="h-28" />
          ))}
        </div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Customer stats">
          <StatCard label="Upcoming Events" value={metrics.upcomingEvents} hint="Confirmed & held" />
          <StatCard label="Active QR Passes" value={upcomingTickets.length} hint="Ready for gate scan" />
          <StatCard label="Saved Events" value={savedEvents.length} hint="Bookmarked picks" />
          <StatCard
            label="Total Spent"
            value={formatInr(metrics.totalSpent)}
            hint={
              metrics.pendingBalance > 0
                ? `${formatInr(metrics.pendingBalance)} balance due`
                : 'All clear'
            }
          />
        </section>
      )}

      <section className="space-y-4" aria-labelledby="customer-upcoming-events-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
              Discover
            </p>
            <h2
              id="customer-upcoming-events-heading"
              className="font-display-wide text-2xl font-extrabold"
            >
              Upcoming events
            </h2>
          </div>
          <Link
            to="/customer/explore"
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
          >
            Browse all events →
          </Link>
        </div>

        {publicEventsQuery.isLoading ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} variant="card" className="h-60" />
            ))}
          </div>
        ) : publicEventsQuery.isError ? (
          <div className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 px-4 py-3 text-sm text-[var(--color-danger)]">
            {publicEventsQuery.error.response?.data?.message ||
              'Unable to load upcoming events. Try refreshing the page.'}
          </div>
        ) : publicEventsQuery.data?.data?.length ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {publicEventsQuery.data.data.map((event) => (
              <PublicEventStub key={event._id || event.publicId} event={event} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No upcoming published events"
            description="New events will appear here as soon as they are published."
            actionLabel="Browse events"
            actionHref="/customer/explore"
          />
        )}
      </section>

      {/* Saved Events */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
              Bookmarks
            </p>
            <h2 className="font-display-wide text-2xl font-extrabold">Saved Events</h2>
          </div>
          <Link
            to="/customer/explore?saved=true"
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
          >
            Browse events →
          </Link>
        </div>

        {savedQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton variant="card" className="h-60" />
            <Skeleton variant="card" className="h-60" />
          </div>
        ) : savedEvents.length === 0 ? (
          <EmptyState
            title="No saved events yet"
            description="Tap Save on any public event page to bookmark it for later."
            actionLabel="Explore events"
            actionHref="/customer/explore"
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {savedEvents.slice(0, 6).map((event) => (
              <PublicEventStub
                key={event._id || event.publicId}
                event={event}
                saved
                onToggleSave={(id) => unsaveMutation.mutate(id)}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  )
}

export default CustomerDashboard
