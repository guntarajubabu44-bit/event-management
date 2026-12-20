import { useAuth } from '../../app/AuthContext'
import { WorkspaceShell } from './WorkspaceShell'

const ORGANIZER_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { to: '/organizer', label: 'Overview', icon: '⌂' },
      { to: '/events', label: 'Events', icon: '◎' },
      { to: '/events/new', label: 'Create event', icon: '+' },
      { to: '/admin/bookings', label: 'Bookings & payments', icon: '▣' },
      { to: '/organizer/earnings', label: 'Payouts & earnings', icon: '₹' },
      { to: '/scanner', label: 'QR scanner', icon: '▦' },
      { to: '/organizer/coupons', label: 'Coupons', icon: '%' },
      { to: '/organizer/staff', label: 'Gate staff', icon: '♙' },
    ],
  },
  {
    label: 'Account & Tools',
    items: [
      { to: '/explore', label: 'Explore events', icon: '↗' },
      { to: '/notifications', label: 'Notifications', icon: '◷' },
      { to: '/settings', label: 'Settings', icon: '⚙' },
    ],
  },
]

const STAFF_GROUPS = [
  {
    label: 'Gate Desk',
    items: [
      { to: '/dashboard', label: 'Scanner overview', icon: '⌂' },
      { to: '/scanner', label: 'Gate QR scanner', icon: '▦' },
    ],
  },
  {
    label: 'Account & Tools',
    items: [
      { to: '/notifications', label: 'Notifications', icon: '◷' },
      { to: '/settings', label: 'Settings', icon: '⚙' },
    ],
  },
]

const PAGE_TITLES = {
  '/organizer': 'Organizer Overview',
  '/organizer/dashboard': 'Organizer Overview',
  '/dashboard': 'Organizer Overview',
  '/events': 'My Events',
  '/events/new': 'Create Event',
  '/admin/bookings': 'Bookings & Payments',
  '/organizer/earnings': 'Payouts & Earnings',
  '/scanner': 'Gate QR Scanner',
  '/organizer/coupons': 'Organizer Coupons',
  '/organizer/staff': 'Gate Staff',
  '/notifications': 'Notifications',
  '/settings': 'Settings',
}

export function OrganizerLayout({ theme, onToggleTheme, children }) {
  const { user } = useAuth()
  const isStaff = user?.role === 'staff'

  return (
    <WorkspaceShell
      roleBadge={isStaff ? 'Staff' : 'Organizer'}
      homeTo="/organizer"
      groups={isStaff ? STAFF_GROUPS : ORGANIZER_GROUPS}
      pageTitles={PAGE_TITLES}
      theme={theme}
      onToggleTheme={onToggleTheme}
    >
      {children}
    </WorkspaceShell>
  )
}
