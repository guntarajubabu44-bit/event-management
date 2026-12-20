import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import StatusBadge from '../../components/ui/StatusBadge'
import { compactMoney, rupees } from '../../lib/format'
import { useSocket } from '../../lib/useSocket'
import { Button, Modal, useToast } from '../../shared/ui'
import { rejectAdminPayment, verifyAdminPayment } from '../organizer/api'
import { AdminIcon } from './AdminIcons'
import { PaymentDetailModal } from './PaymentDetailModal'
import { getApiHealth, getAuditLogs, getDashboardStats } from './api'

const emptyStats = {
  totalUsers: 0,
  totalCustomers: 0,
  totalOrganizers: 0,
  pendingOrganizers: 0,
  totalStaff: 0,
  suspendedUsers: 0,
  totalEvents: 0,
  publishedEvents: 0,
  eventsPendingReview: 0,
  totalBookings: 0,
  confirmedBookings: 0,
  pendingBookings: 0,
  pendingManualPayments: 0,
  pendingRefundRequests: 0,
  pendingReviews: 0,
  openComplaints: 0,
  openInquiries: 0,
  totalIssuedTickets: 0,
  checkedInTickets: 0,
  attendanceRate: 0,
  ticketSales: 0,
  revenue: 0,
  platformCommission: 0,
  organizerNetRevenue: 0,
  refundedTotal: 0,
  advanceRevenue: 0,
  pendingRevenue: 0,
  eventsByCategory: {},
  bookingsByStatus: {},
  paymentsByStatus: {},
  paymentMethodBreakdown: [],
  monthlyBookings: [],
  monthlyRevenue: [],
  topEvents: [],
  upcomingEvents: [],
  recentBookings: [],
  recentPayments: [],
}

const RANGES = [
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['90d', 'Last 90 days'],
  ['12m', 'Last 12 months'],
  ['all', 'All time'],
]

function AdminDashboard() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [range, setRange] = useState('12m')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [recentSearch, setRecentSearch] = useState('')
  const [recentStatus, setRecentStatus] = useState('')
  const [paymentDetailTarget, setPaymentDetailTarget] = useState(null)
  const [rejectPaymentTarget, setRejectPaymentTarget] = useState(null)
  const [rejectPaymentReason, setRejectPaymentReason] = useState('')
  const [auditPage, setAuditPage] = useState(1)
  const [auditAction, setAuditAction] = useState('')
  const [liveActivity, setLiveActivity] = useState([])

  const pushActivity = (item) => {
    setLiveActivity((prev) => [item, ...prev].slice(0, 10))
  }

  const { connected: socketConnected, isFallbackPolling } = useSocket({
    rooms: ['admin'],
    events: {
      'order:paid': (payload) => {
        pushActivity({
          id: `order-${payload?.bookingRef || ''}-${payload?.timestamp || ''}`,
          type: 'ORDER PAID',
          text: `${payload?.customerName || 'Customer'} paid ${rupees(payload?.amount || 0)} for ${payload?.eventTitle || 'event'}`,
          time: payload?.timestamp,
        })
        queryClient.invalidateQueries({ queryKey: ['dashboard-stats', 'admin'] })
      },
      'checkin:created': (payload) => {
        pushActivity({
          id: `checkin-${payload?.ticketCode || payload?.attendeeName || ''}-${payload?.checkedInAt || ''}`,
          type: 'CHECK-IN',
          text: `${payload?.attendeeName || 'Guest'} checked in at ${payload?.eventTitle || 'event'}`,
          time: payload?.checkedInAt,
        })
      },
      'event:status': (payload) => {
        pushActivity({
          id: `status-${payload?.eventId || ''}-${payload?.timestamp || ''}`,
          type: 'EVENT STATUS',
          text: `${payload?.title || 'Event'} transitioned to ${payload?.status || 'updated'}`,
          time: payload?.timestamp,
        })
        queryClient.invalidateQueries({ queryKey: ['dashboard-stats', 'admin'] })
      },
      'admin:metrics': () => {
        queryClient.invalidateQueries({ queryKey: ['dashboard-stats', 'admin'] })
        queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      },
    },
    onReconnect: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats', 'admin'] })
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    },
  })

  const statsQuery = useQuery({
    queryKey: ['dashboard-stats', 'admin', range, fromDate, toDate],
    queryFn: async () =>
      ({
        ...emptyStats,
        ...(
          await getDashboardStats({
            range,
            from: fromDate || undefined,
            to: toDate || undefined,
          })
        ).data.data,
      }),
    refetchInterval: isFallbackPolling ? 20_000 : false,
  })

  const healthQuery = useQuery({
    queryKey: ['admin-api-health'],
    queryFn: async () => {
      const response = await getApiHealth()
      if (!response.data?.data) throw new Error('Health status was not returned by the API.')
      return response.data.data
    },
    refetchInterval: 30_000,
  })

  const auditQuery = useQuery({
    queryKey: ['admin-audit-logs', auditPage, auditAction],
    queryFn: async () =>
      (
        await getAuditLogs({
          page: auditPage,
          limit: 8,
          action: auditAction || undefined,
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const verifyPaymentMutation = useMutation({
    mutationFn: (paymentId) => verifyAdminPayment(paymentId),
    onSuccess: (res) => {
      setPaymentDetailTarget(null)
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['admin-payments-page'] })
      showToast(res.data?.message || 'Payment verified.', 'success')
    },
    onError: (err) => {
      showToast(err.response?.data?.message || 'Unable to verify payment.', 'danger')
    },
  })

  const rejectPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason }) => rejectAdminPayment(paymentId, reason),
    onSuccess: (res) => {
      setRejectPaymentTarget(null)
      setRejectPaymentReason('')
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['admin-payments-page'] })
      showToast(res.data?.message || 'Payment rejected.', 'success')
    },
    onError: (err) => {
      showToast(err.response?.data?.message || 'Unable to reject payment.', 'danger')
    },
  })

  const stats = statsQuery.data || emptyStats
  const auditLogs = auditQuery.data?.data || []
  const auditPagination = auditQuery.data?.pagination || { page: 1, totalPages: 1 }

  const revenueSeries = useMemo(
    () =>
      (stats.monthlyRevenue || []).map((row) => ({
        ...row,
        label: new Date(`${row.date?.slice(0, 7) || row.month}-01T00:00:00`).toLocaleDateString(
          'en-IN',
          { month: 'short', year: '2-digit' },
        ),
      })),
    [stats.monthlyRevenue],
  )

  const bookingSeries = useMemo(
    () =>
      (stats.monthlyBookings || []).map((row) => ({
        ...row,
        label: new Date(`${row.month}-01T00:00:00`).toLocaleDateString('en-IN', {
          month: 'short',
          year: '2-digit',
        }),
      })),
    [stats.monthlyBookings],
  )

  const categorySeries = useMemo(
    () =>
      Object.entries(stats.eventsByCategory || {})
        .map(([category, count]) => ({
          category: category.replaceAll('_', ' '),
          count,
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    [stats.eventsByCategory],
  )

  const filteredRecentBookings = useMemo(() => {
    const q = recentSearch.trim().toLowerCase()
    return (stats.recentBookings || []).filter((b) => {
      if (recentStatus && b.bookingStatus !== recentStatus) return false
      if (!q) return true
      return [b.bookingRef, b.name, b.email, b.event?.title]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q))
    })
  }, [stats.recentBookings, recentSearch, recentStatus])

  const pendingActions = [
    { label: 'Events Pending Review', count: stats.eventsPendingReview || 0, to: '/admin/events', icon: 'events' },
    { label: 'UPI Payments to Verify', count: stats.pendingManualPayments || 0, to: '/admin/payments', icon: 'payments' },
    { label: 'Refund Requests', count: stats.pendingRefundRequests || 0, to: '/admin/refunds', icon: 'refunds' },
    { label: 'Organizer Applications', count: stats.pendingOrganizers || 0, to: '/admin/organizers', icon: 'organizers' },
    { label: 'Pending Reviews', count: stats.pendingReviews || 0, to: '/admin/reviews', icon: 'reviews' },
    {
      label: 'Support & Complaints',
      count: (stats.openComplaints || 0) + (stats.openInquiries || 0),
      to: '/admin/contact',
      icon: 'support',
    },
  ]

  const kpiCards = [
    {
      label: `Verified GMV · ${fromDate || toDate ? 'Custom range' : RANGES.find(([value]) => value === range)?.[1]}`,
      value: rupees(stats.revenue),
      sub: `Commission earned: ${rupees(stats.platformCommission)}`,
      icon: 'revenue',
      to: '/admin/payments',
    },
    {
      label: 'Platform Commission',
      value: rupees(stats.platformCommission),
      sub: `Organizer net: ${rupees(stats.organizerNetRevenue)}`,
      icon: 'finance',
      to: '/admin/finance',
    },
    {
      label: 'Bookings & Seats',
      value: String(stats.totalBookings),
      sub: `${stats.confirmedBookings} confirmed · ${stats.ticketSales} seats`,
      icon: 'bookings',
      to: '/admin/bookings',
    },
    {
      label: 'Platform Users',
      value: String(stats.totalUsers),
      sub: `${stats.totalCustomers} customers · ${stats.totalOrganizers} organizers`,
      icon: 'users',
      to: '/admin/customers',
    },
    {
      label: 'Catalog Events',
      value: String(stats.totalEvents),
      sub: `${stats.publishedEvents} published · ${stats.eventsPendingReview} pending`,
      icon: 'events',
      to: '/admin/events',
    },
    {
      label: 'Tickets & QR Attendance',
      value: `${stats.attendanceRate}%`,
      sub: `${stats.checkedInTickets} / ${stats.totalIssuedTickets} checked in`,
      icon: 'qr',
      to: '/admin/tickets',
    },
  ]

  if (statsQuery.isLoading) return <Loader label="Loading admin overview" />

  if (statsQuery.isError) {
    return (
      <section className="page admin-dashboard">
        <div className="page-head">
          <div>
            <p className="eyebrow">Platform overview</p>
            <h1>Dashboard overview</h1>
            <p className="page-sub">Live platform statistics and operational queues.</p>
          </div>
        </div>
        <div className="notice error" role="alert">
          <p>{statsQuery.error.response?.data?.message || 'Unable to load admin statistics.'}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => statsQuery.refetch()}
            disabled={statsQuery.isFetching}
          >
            {statsQuery.isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="page admin-dashboard">
      <div className="page-head">
        <div>
          <p className="eyebrow">Command Center</p>
          <h1>Dashboard overview</h1>
          <p className="page-sub">
            Revenue analytics, booking performance, ticket check-ins, and real-time platform governance.
          </p>
          <p className="dashboard-freshness" aria-live="polite">
            {statsQuery.dataUpdatedAt
              ? `Last synced ${new Date(statsQuery.dataUpdatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`
              : 'Waiting for platform data'}
          </p>
        </div>
        <div className="header-actions flex flex-wrap items-center gap-2">
          <select
            aria-label="Select analytics window"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-quiet)] px-3 text-sm font-semibold text-[var(--text-primary)]"
          >
            {RANGES.map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Overview start date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-quiet)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
          />
          <input
            type="date"
            aria-label="Overview end date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-quiet)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
          />
          {(fromDate || toDate) && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setFromDate('')
                setToDate('')
              }}
            >
              Clear dates
            </button>
          )}
          <button
            type="button"
            className="secondary-button"
            onClick={() => Promise.all([statsQuery.refetch(), auditQuery.refetch(), healthQuery.refetch()])}
            disabled={statsQuery.isFetching || auditQuery.isFetching || healthQuery.isFetching}
          >
            {statsQuery.isFetching || auditQuery.isFetching || healthQuery.isFetching
              ? 'Refreshing…'
              : 'Refresh data'}
          </button>
          <Link className="button" to="/events/new">
            + Create event
          </Link>
          <Link className="secondary-button" to="/admin/reports">
            Reports &amp; CSV
          </Link>
        </div>
      </div>

      {/* Needs Attention Action Strip */}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {pendingActions.map((item) => (
          <Link
            key={item.label}
            to={item.to}
            className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-bold no-underline transition ${
              item.count > 0
                ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent)]/10 text-[var(--text-primary)] hover:border-[var(--color-accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:border-[var(--color-accent)]/60'
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <span className="text-[var(--color-accent)]">
                <AdminIcon name={item.icon} className="h-4 w-4" />
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                item.count > 0
                  ? 'bg-[var(--color-accent)] text-[#060608]'
                  : 'bg-[var(--surface-quiet)] text-[var(--text-muted)]'
              }`}
            >
              {item.count}
            </span>
          </Link>
        ))}
      </div>

      {/* Primary KPI Grid with Icons */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpiCards.map((card) => (
          <Link key={card.label} to={card.to} className="admin-kpi-card block no-underline">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="m-0 text-xs font-semibold text-[var(--text-muted)]">{card.label}</p>
                <strong className="tabular-nums mt-2 block text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
                  {card.value}
                </strong>
                <small className="mt-1.5 block text-xs text-[var(--text-muted)]">{card.sub}</small>
              </div>
              <span className="admin-kpi-icon shrink-0">
                <AdminIcon name={card.icon} className="h-5 w-5" />
              </span>
            </div>
          </Link>
        ))}
      </div>

      {/* Platform Health Strip */}
      <section className="panel admin-health-panel" aria-labelledby="admin-health-title">
        <div className="tickety-panel-heading">
          <div>
            <p className="eyebrow">Service status</p>
            <h2 id="admin-health-title">Platform health</h2>
          </div>
          <span className="admin-health-checked">
            {healthQuery.dataUpdatedAt
              ? `Checked ${new Date(healthQuery.dataUpdatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`
              : 'Checking services'}
          </span>
        </div>
        {healthQuery.isLoading ? (
          <Loader label="Checking platform health" />
        ) : healthQuery.isError ? (
          <div className="notice error" role="alert">
            <span>{healthQuery.error.message || 'Unable to check platform health.'}</span>
            <button
              type="button"
              className="secondary-button"
              onClick={() => healthQuery.refetch()}
              disabled={healthQuery.isFetching}
            >
              Retry health check
            </button>
          </div>
        ) : (
          <div className="admin-health-grid">
            <div className="admin-health-item">
              <span>API</span>
              <strong className={healthQuery.data.status === 'ok' ? 'health-ok' : 'health-degraded'}>
                {healthQuery.data.status === 'ok' ? 'Operational' : 'Degraded'}
              </strong>
            </div>
            <div className="admin-health-item">
              <span>MongoDB</span>
              <strong className={healthQuery.data.database === 'connected' ? 'health-ok' : 'health-degraded'}>
                {healthQuery.data.database === 'connected' ? 'Connected' : 'Unavailable'}
              </strong>
              {healthQuery.data.databaseLatencyMs != null ? (
                <small>{healthQuery.data.databaseLatencyMs} ms ping</small>
              ) : null}
            </div>
            <div className="admin-health-item">
              <span>Realtime Socket</span>
              <strong className={healthQuery.data.realtime === 'active' ? 'health-ok' : 'health-degraded'}>
                {healthQuery.data.realtime === 'active' ? 'Connected' : 'Unavailable'}
              </strong>
            </div>
            <div className="admin-health-item">
              <span>Server uptime</span>
              <strong>{Math.floor((healthQuery.data.uptimeSeconds || 0) / 3600)}h</strong>
              <small>{Math.floor(((healthQuery.data.uptimeSeconds || 0) % 3600) / 60)}m running</small>
            </div>
          </div>
        )}
      </section>

      {/* Revenue + Bookings Charts */}
      <div className="admin-analytics-grid">
        <section className="panel">
          <div className="tickety-panel-heading">
            <div>
              <p className="eyebrow">Revenue Trend</p>
              <h2>Verified Collections</h2>
            </div>
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              Refunded: {rupees(stats.refundedTotal)}
            </span>
          </div>
          {revenueSeries.length === 0 ? (
            <div className="empty-inline mt-4">No verified collections recorded in this window.</div>
          ) : (
            <div className="admin-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries}>
                  <defs>
                    <linearGradient id="adminRevenueOrange" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ff6b1a" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#ff6b1a" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                  <XAxis dataKey="label" />
                  <YAxis tickFormatter={compactMoney} />
                  <Tooltip formatter={(value) => rupees(value)} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#ff6b1a"
                    fill="url(#adminRevenueOrange)"
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="tickety-panel-heading">
            <div>
              <p className="eyebrow">Booking Volume</p>
              <h2>Bookings Over Time</h2>
            </div>
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              Confirmed: {stats.confirmedBookings}
            </span>
          </div>
          {bookingSeries.length === 0 ? (
            <div className="empty-inline mt-4">No bookings recorded in this window.</div>
          ) : (
            <div className="admin-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bookingSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                  <XAxis dataKey="label" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="bookings" fill="#ffa726" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Category Distribution + Top Revenue Events */}
      <div className="admin-analytics-grid">
        <section className="panel">
          <div className="tickety-panel-heading">
            <div>
              <p className="eyebrow">Catalog Mix</p>
              <h2>Events by Category</h2>
            </div>
            <Link className="panel-link" to="/admin/categories">
              Categories →
            </Link>
          </div>
          {categorySeries.length === 0 ? (
            <div className="empty-inline mt-4">No event categories yet.</div>
          ) : (
            <div className="admin-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categorySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                  <XAxis dataKey="category" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#ff8533" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="tickety-panel-heading">
            <div>
              <p className="eyebrow">Revenue Leaders</p>
              <h2>Top Revenue Events</h2>
            </div>
            <Link className="panel-link" to="/admin/reports">
              Full report →
            </Link>
          </div>
          {!(stats.topEvents || []).length ? (
            <div className="empty-inline mt-4">No verified event revenue yet.</div>
          ) : (
            <div className="admin-list">
              {stats.topEvents.map((ev, index) => (
                <Link
                  key={ev.eventId}
                  to={`/events/${ev.eventId}`}
                  className="admin-list-row no-underline hover:border-[var(--color-accent)]"
                >
                  <div>
                    <strong>
                      #{index + 1} · {ev.title}
                    </strong>
                    <small>
                      {ev.category} · {ev.ticketsSold} seats booked
                    </small>
                  </div>
                  <div className="text-right">
                    <strong className="text-peacock">{rupees(ev.revenue)}</strong>
                    <small>verified</small>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Bookings Table */}
      <section className="panel mb-6">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Latest Orders</p>
            <h2>Recent Bookings Table</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              aria-label="Filter recent bookings"
              placeholder="Search booking ref, customer, event..."
              value={recentSearch}
              onChange={(e) => setRecentSearch(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs"
            />
            <select
              aria-label="Filter recent bookings by status"
              value={recentStatus}
              onChange={(e) => setRecentStatus(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending">Pending</option>
              <option value="cancellation_requested">Cancellation requested</option>
              <option value="cancelled">Cancelled</option>
              <option value="refunded">Refunded</option>
            </select>
            <Link className="panel-link" to="/admin/bookings">
              All bookings →
            </Link>
          </div>
        </div>
        {filteredRecentBookings.length === 0 ? (
          <div className="empty-box">No recent bookings match this filter.</div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Booking Ref</th>
                  <th>Customer</th>
                  <th>Event</th>
                  <th>Seats</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Booked On</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecentBookings.map((b) => (
                  <tr key={b._id}>
                    <td>
                      <strong className="font-mono">{b.bookingRef}</strong>
                    </td>
                    <td>
                      <strong>{b.name}</strong>
                      <small>{b.email}</small>
                    </td>
                    <td>{b.event?.title || 'Event'}</td>
                    <td className="tabular-nums">{b.quantity || 1}</td>
                    <td className="tabular-nums">
                      <strong>{rupees(b.totalAmount)}</strong>
                    </td>
                    <td>
                      <StatusBadge status={b.bookingStatus} />
                    </td>
                    <td>{new Date(b.createdAt).toLocaleDateString('en-IN')}</td>
                    <td>
                      <Link
                        className="panel-link"
                        to={`/admin/bookings?search=${encodeURIComponent(b.bookingRef)}`}
                      >
                        Manage →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Payments Details & Recent Transactions */}
      <section className="panel mb-6" aria-labelledby="admin-payments-overview-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Payments Detail &amp; Ledger</p>
            <h2 id="admin-payments-overview-title">Payment Transactions &amp; Method Breakdown</h2>
          </div>
          <Link className="panel-link" to="/admin/payments">
            Full Payments Manager →
          </Link>
        </div>

        {(stats.paymentMethodBreakdown || []).length > 0 && (
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {stats.paymentMethodBreakdown.map((item) => (
              <div
                key={item.method}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-4 py-3 text-xs"
              >
                <span className="font-bold tracking-wider text-[var(--text-muted)] uppercase">
                  {item.method?.replaceAll('_', ' ')}
                </span>
                <strong className="tabular-nums mt-1 block text-lg font-extrabold text-[var(--text-primary)]">
                  {rupees(item.total)}
                </strong>
                <small className="text-[var(--text-muted)]">{item.count} settled transaction(s)</small>
              </div>
            ))}
          </div>
        )}

        {!(stats.recentPayments || []).length ? (
          <div className="empty-box">No payment transactions recorded in this range yet.</div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Payment ID</th>
                  <th>Booking &amp; Customer</th>
                  <th>Method &amp; UTR / Gateway</th>
                  <th>Amount</th>
                  <th>Commission / Net</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentPayments.map((p) => (
                  <tr key={p._id}>
                    <td>
                      <strong className="font-mono">{p.paymentId}</strong>
                      <small>{p.gatewayPaymentId || p.gatewayOrderId || 'Manual / UPI'}</small>
                    </td>
                    <td>
                      <strong className="font-mono">{p.bookingRef}</strong>
                      <small>
                        {p.booking?.customer?.name || p.booking?.name || 'Guest'} ·{' '}
                        {p.booking?.event?.title || 'Event'}
                      </small>
                    </td>
                    <td>
                      <strong className="uppercase">{p.method}</strong>
                      <small>{p.gatewayReference || '—'}</small>
                    </td>
                    <td className="tabular-nums">
                      <strong>{rupees(p.amount)}</strong>
                    </td>
                    <td className="tabular-nums">
                      <small>Fee: {rupees(p.platformCommission || 0)}</small>
                      <small>Net: {rupees(p.organizerNetAmount || p.amount)}</small>
                    </td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                    <td>{new Date(p.createdAt).toLocaleDateString('en-IN')}</td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setPaymentDetailTarget(p)}
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Status Breakdown + Upcoming Events */}
      <div className="admin-lower-grid">
        <section className="panel">
          <div className="tickety-panel-heading">
            <div>
              <p className="eyebrow">Booking &amp; Payment Distribution</p>
              <h2>Status Breakdown</h2>
            </div>
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              Pending balance: {rupees(stats.pendingRevenue)}
            </span>
          </div>
          {Object.keys(stats.bookingsByStatus || {}).length === 0 ? (
            <div className="empty-inline mt-3">No booking statuses yet.</div>
          ) : (
            <div className="admin-status-grid">
              {Object.entries(stats.bookingsByStatus || {}).map(([statusKey, count]) => (
                <div key={statusKey}>
                  <span>{statusKey.replaceAll('_', ' ')}</span>
                  <strong>{count}</strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="tickety-panel-heading">
            <div>
              <p className="eyebrow">Calendar</p>
              <h2>Upcoming Published Events</h2>
            </div>
            <Link className="panel-link" to="/admin/events">
              Manage all →
            </Link>
          </div>
          {!(stats.upcomingEvents || []).length ? (
            <div className="empty-inline mt-3">No upcoming published events.</div>
          ) : (
            <div className="admin-list">
              {stats.upcomingEvents.map((ev) => (
                <Link
                  key={ev._id}
                  to={`/events/${ev._id}`}
                  className="admin-list-row no-underline hover:border-[var(--color-accent)]"
                >
                  <div>
                    <strong>{ev.title}</strong>
                    <small>
                      {new Date(ev.startDate).toLocaleDateString('en-IN')} · {ev.city || 'TBD'}
                    </small>
                  </div>
                  <div className="text-right">
                    <strong>
                      {ev.availableSeats} / {ev.capacity}
                    </strong>
                    <small>seats left</small>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Admin Activities */}
      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Audit Trail</p>
            <h2>Recent Administrative Actions</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              aria-label="Filter audit logs by action"
              placeholder="Filter action (e.g. organizer, event, refund)"
              value={auditAction}
              onChange={(e) => {
                setAuditAction(e.target.value)
                setAuditPage(1)
              }}
              className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs"
            />
            <Link className="panel-link" to="/admin/audit-logs">
              Full activity logs →
            </Link>
          </div>
        </div>
        {auditQuery.isLoading ? (
          <Loader label="Loading audit trail" />
        ) : auditQuery.isError ? (
          <div className="notice error" role="alert">
            <span>{auditQuery.error.response?.data?.message || 'Unable to load administrative activity.'}</span>
            <button
              type="button"
              className="secondary-button"
              onClick={() => auditQuery.refetch()}
              disabled={auditQuery.isFetching}
            >
              {auditQuery.isFetching ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="empty-box">No audit events recorded yet.</div>
        ) : (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Target</th>
                  <th>Details</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((entry) => (
                  <tr key={entry._id}>
                    <td>
                      <StatusBadge status={entry.action} />
                    </td>
                    <td>{entry.actor?.email || entry.actorRole || 'system'}</td>
                    <td>
                      {entry.targetType} {entry.targetId ? `#${String(entry.targetId).slice(-6)}` : ''}
                    </td>
                    <td className="max-w-[260px] break-words text-xs">
                      {entry.details ? JSON.stringify(entry.details) : '—'}
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      {new Date(entry.createdAt).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={auditPagination.page}
          totalPages={auditPagination.totalPages}
          onChange={setAuditPage}
        />
      </section>

      <section className="panel mt-6" aria-label="Live platform activity feed">
        <div className="section-heading">
          <div>
            <p className="eyebrow">
              {socketConnected ? '● Live WebSocket Stream' : '○ Polling Fallback Active'}
            </p>
            <h2>Live platform activity</h2>
          </div>
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            Real-time orders, check-ins &amp; event status transitions
          </span>
        </div>
        {liveActivity.length === 0 ? (
          <div className="empty-box">
            Listening for real-time events across Tickety ({socketConnected ? 'connected' : 'polling every 20s'}).
          </div>
        ) : (
          <ul className="space-y-2 text-xs">
            {liveActivity.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <StatusBadge status={item.type} />
                  <span className="font-medium text-[var(--text-primary)]">{item.text}</span>
                </div>
                <span className="text-[var(--text-muted)]">
                  {item.time ? new Date(item.time).toLocaleTimeString('en-IN') : 'Just now'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <PaymentDetailModal
        payment={paymentDetailTarget}
        busy={verifyPaymentMutation.isPending || rejectPaymentMutation.isPending}
        onClose={() => setPaymentDetailTarget(null)}
        onVerify={(id) => verifyPaymentMutation.mutate(id)}
        onReject={(p) => {
          setPaymentDetailTarget(null)
          setRejectPaymentTarget(p)
          setRejectPaymentReason('')
        }}
      />

      <Modal
        open={Boolean(rejectPaymentTarget)}
        onClose={() => setRejectPaymentTarget(null)}
        title={`Reject payment ${rejectPaymentTarget?.paymentId || ''}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Provide a reason so the customer knows why their UPI / manual reference could not be verified.
          </p>
          <textarea
            rows={3}
            value={rejectPaymentReason}
            onChange={(e) => setRejectPaymentReason(e.target.value)}
            placeholder="e.g. UTR mismatch"
            className="w-full rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectPaymentTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={rejectPaymentMutation.isPending}
              onClick={() =>
                rejectPaymentMutation.mutate({
                  paymentId: rejectPaymentTarget.paymentId,
                  reason: rejectPaymentReason.trim() || 'Reference could not be verified',
                })
              }
            >
              Reject Payment
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  )
}

export default AdminDashboard
