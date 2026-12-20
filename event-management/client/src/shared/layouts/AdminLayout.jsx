import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AdminIcon } from '../../features/admin/AdminIcons'
import { searchAdminEntities } from '../../features/admin/api'
import { rupees } from '../../lib/format'
import { WorkspaceShell } from './WorkspaceShell'

const ADMIN_GROUPS = [
  {
    label: 'Overview',
    items: [
      {
        to: '/admin',
        matchPaths: ['/admin', '/admin/dashboard', '/dashboard'],
        label: 'Dashboard Overview',
        icon: <AdminIcon name="dashboard" />,
      },
      { to: '/admin/reports', label: 'Reports & Analytics', icon: <AdminIcon name="reports" /> },
    ],
  },
  {
    label: 'Events & Users',
    items: [
      { to: '/admin/events', label: 'Events & moderation', icon: <AdminIcon name="events" /> },
      { to: '/admin/specials', label: "Today's Specials", icon: <AdminIcon name="reviews" /> },
      { to: '/events/new', label: 'Create event', icon: <AdminIcon name="plus" /> },
      { to: '/admin/categories', label: 'Categories & cities', icon: <AdminIcon name="categories" /> },
      { to: '/admin/customers', label: 'Users & roles', icon: <AdminIcon name="users" /> },
      { to: '/admin/organizers', label: 'Organizer applications', icon: <AdminIcon name="organizers" /> },
    ],
  },
  {
    label: 'Bookings & Revenue',
    items: [
      { to: '/admin/bookings', label: 'Booking Management', icon: <AdminIcon name="bookings" /> },
      { to: '/admin/tickets', label: 'Ticket & QR Manager', icon: <AdminIcon name="tickets" /> },
      { to: '/scanner', label: 'Gate QR Scanner', icon: <AdminIcon name="qr" /> },
      { to: '/admin/payments', label: 'Payment Management', icon: <AdminIcon name="payments" /> },
      { to: '/admin/refunds', label: 'Refund Management', icon: <AdminIcon name="refunds" /> },
      { to: '/admin/coupons', label: 'Coupons', icon: <AdminIcon name="coupons" /> },
      { to: '/admin/finance', label: 'Finance & GST', icon: <AdminIcon name="finance" /> },
    ],
  },
  {
    label: 'Engagement & Settings',
    items: [
      { to: '/admin/announcements', label: 'Notifications', icon: <AdminIcon name="notifications" /> },
      { to: '/admin/reviews', label: 'Reviews & Feedback', icon: <AdminIcon name="reviews" /> },
      { to: '/admin/contact', label: 'Support Inbox', icon: <AdminIcon name="support" /> },
      { to: '/admin/audit-logs', label: 'Activity Logs', icon: <AdminIcon name="audit" /> },
      { to: '/admin/security', label: 'Security & Access', icon: <AdminIcon name="security" /> },
      { to: '/settings', label: 'Profile & Settings', icon: <AdminIcon name="settings" /> },
    ],
  },
]

const ADMIN_TITLES = {
  '/admin': 'Dashboard Overview',
  '/admin/dashboard': 'Dashboard Overview',
  '/dashboard': 'Dashboard Overview',
  '/admin/events': 'Event Management (CRUD)',
  '/admin/specials': "Today's Special Management",
  '/admin/organizers': 'Organizer Management',
  '/admin/customers': 'User Management',
  '/admin/bookings': 'Booking Management',
  '/admin/tickets': 'Ticket & QR Management',
  '/admin/payments': 'Payment Management',
  '/admin/refunds': 'Refund Management',
  '/admin/reports': 'Reports & Analytics',
  '/admin/categories': 'Category Management',
  '/admin/coupons': 'Coupon Management',
  '/admin/reviews': 'Reviews & Feedback',
  '/admin/contact': 'Support & Feedback Inbox',
  '/admin/announcements': 'Notifications & Broadcasts',
  '/admin/content': 'Website Content',
  '/admin/finance': 'Finance, Fees & GST Settings',
  '/admin/audit-logs': 'Admin Activity Logs',
  '/admin/security': 'Security & Access Control',
  '/admin/analysis': 'Platform Analysis',
  '/scanner': 'Gate QR Check-In Scanner',
  '/notifications': 'Notifications',
  '/settings': 'Admin Profile & Settings',
  '/events/new': 'Create Event',
}

export function AdminLayout({ theme, onToggleTheme, children }) {
  const navigate = useNavigate()
  const [rawQuery, setRawQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  useEffect(() => {
    const clean = rawQuery.trim()
    const timer = window.setTimeout(() => setDebouncedQuery(clean), 220)
    return () => window.clearTimeout(timer)
  }, [rawQuery])

  const searchQuery = useQuery({
    queryKey: ['admin-global-search', debouncedQuery],
    queryFn: async () => (await searchAdminEntities(debouncedQuery)).data.data,
    enabled: debouncedQuery.length >= 2,
    staleTime: 10_000,
  })

  const remoteCommands = useMemo(() => {
    if (debouncedQuery.length < 2 || !searchQuery.data) return []
    const { users = [], events = [], orders = [] } = searchQuery.data
    return [
      ...users.map((u) => ({
        id: `usr-${u._id}`,
        label: u.name || u.email,
        subtitle: `${u.email} · ${u.role}${u.isActive ? '' : ' (suspended)'}`,
        group: 'User',
        onSelect: () =>
          navigate(
            `/admin/customers?search=${encodeURIComponent(u.email)}&userId=${encodeURIComponent(u._id)}&allRoles=true`,
          ),
      })),
      ...events.map((ev) => ({
        id: `evt-${ev._id}`,
        label: ev.title,
        subtitle: `${ev.city || 'India'} · ${ev.status} (${ev.moderationStatus})`,
        group: 'Event',
        onSelect: () => navigate(`/admin/events?search=${encodeURIComponent(ev.title)}`),
      })),
      ...orders.map((ord) => ({
        id: `ord-${ord._id}`,
        label: `${ord.bookingRef} · ${ord.name}`,
        subtitle: `${ord.email} · ${rupees(ord.totalAmount)} · ${ord.bookingStatus}${
          ord.fraudFlagged ? ' [FLAGGED]' : ''
        }`,
        group: 'Order',
        onSelect: () => navigate(`/admin/bookings?search=${encodeURIComponent(ord.bookingRef)}`),
      })),
    ]
  }, [debouncedQuery, searchQuery.data, navigate])

  return (
    <WorkspaceShell
      roleBadge="Admin"
      workspace="admin"
      homeTo="/admin"
      groups={ADMIN_GROUPS}
      pageTitles={ADMIN_TITLES}
      theme={theme}
      onToggleTheme={onToggleTheme}
      remoteCommands={remoteCommands}
      paletteLoading={debouncedQuery.length >= 2 && searchQuery.isFetching}
      onPaletteQueryChange={setRawQuery}
    >
      {children}
    </WorkspaceShell>
  )
}
