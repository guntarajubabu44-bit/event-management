import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext'

const ADMIN_GROUPS = [
  {
    label: 'Overview',
    items: [{ to: '/dashboard', label: 'Dashboard', icon: 'overview' }],
  },
  {
    label: 'Operations',
    items: [
      { to: '/admin/events', label: 'Events', icon: 'events' },
      { to: '/admin/organizers', label: 'Organizers', icon: 'organizers' },
      { to: '/admin/customers', label: 'Users & roles', icon: 'users' },
      { to: '/admin/bookings', label: 'Bookings & payments', icon: 'bookings' },
      { to: '/admin/refunds', label: 'Refunds', icon: 'refunds' },
      { to: '/admin/reports', label: 'Reports', icon: 'reports' },
      { to: '/events/new', label: 'Create event', icon: 'events' },
      { to: '/scanner', label: 'Gate check-in', icon: 'bookings' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { to: '/admin/categories', label: 'Categories & cities', icon: 'catalog' },
      { to: '/admin/coupons', label: 'Coupons', icon: 'coupons' },
      { to: '/admin/reviews', label: 'Reviews', icon: 'reviews' },
      { to: '/admin/contact', label: 'Support', icon: 'support' },
      { to: '/admin/announcements', label: 'Announcements', icon: 'announcements' },
      { to: '/admin/content', label: 'Website content', icon: 'content' },
      { to: '/admin/finance', label: 'Finance settings', icon: 'finance' },
    ],
  },
  {
    label: 'Governance',
    items: [
      { to: '/admin/audit-logs', label: 'Audit history', icon: 'audit' },
      { to: '/admin/security', label: 'Security & access', icon: 'security' },
      { to: '/admin/analysis', label: 'Platform analysis', icon: 'reports' },
      { to: '/notifications', label: 'Notifications', icon: 'announcements' },
      { to: '/settings', label: 'Account settings', icon: 'users' },
    ],
  },
]

const ICONS = {
  overview: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  events: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></>,
  organizers: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  users: <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  bookings: <><path d="M4 5h16v14H4zM8 5v14M16 5v14M4 10h4M16 14h4" /></>,
  refunds: <><path d="M3 11a9 9 0 1 1 2.64 6.36" /><path d="M3 4v7h7M12 7v5l3 2" /></>,
  reports: <><path d="M4 19V5M4 19h17" /><path d="m7 15 4-4 3 2 6-7" /></>,
  catalog: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  coupons: <><path d="M20 13 11 22l-9-9V2h11l7 7a3 3 0 0 1 0 4Z" /><circle cx="7" cy="7" r="1" /></>,
  reviews: <><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" /></>,
  support: <><path d="M4 4h16v13H8l-4 4V4Z" /><path d="M8 9h8M8 13h5" /></>,
  announcements: <><path d="m3 11 18-5v12L3 14v-3Z" /><path d="M11 16v5M5 15l2 5" /></>,
  content: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4M7 8h10M7 12h6" /></>,
  finance: <><path d="M12 2v20M17 5H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6" /></>,
  audit: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
  security: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
}

const TITLES = {
  '/dashboard': 'Dashboard',
  '/admin/events': 'Event management',
  '/admin/organizers': 'Organizer applications',
  '/admin/customers': 'Users and roles',
  '/admin/bookings': 'Bookings and payments',
  '/admin/refunds': 'Refunds and cancellations',
  '/admin/reports': 'Reports and analytics',
  '/admin/categories': 'Categories and cities',
  '/admin/coupons': 'Coupons',
  '/admin/reviews': 'Review moderation',
  '/admin/contact': 'Support inbox',
  '/admin/announcements': 'Announcements',
  '/admin/content': 'Website content',
  '/admin/finance': 'Finance settings',
  '/admin/audit-logs': 'Audit history',
  '/admin/security': 'Security and access',
  '/admin/analysis': 'Platform analysis & roadmap',
  '/scanner': 'Gate check-in',
  '/notifications': 'Notifications',
  '/settings': 'Account settings',
  '/events/new': 'Create event',
}

function AdminIcon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

function AdminLayout({ theme, onToggleTheme }) {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const dateLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
  const title = TITLES[pathname] || (pathname.startsWith('/events/') ? 'Event management' : 'Admin workspace')
  const initials = (user?.name || user?.email || 'A').slice(0, 2).toUpperCase()

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  return (
    <div className="admin-app-shell" data-theme={theme}>
      <aside className="admin-sidebar">
        <div className="admin-sidebar-heading">
          <NavLink className="admin-brand" to="/dashboard" aria-label="Tickety admin dashboard" onClick={() => setMobileNavOpen(false)}>
            <span className="admin-brand-mark">T</span>
            <span>Tickety <small>ADMIN</small></span>
          </NavLink>
          <button
            type="button"
            className="admin-mobile-menu-button"
            aria-controls="admin-navigation"
            aria-expanded={mobileNavOpen}
            aria-label={mobileNavOpen ? 'Close admin navigation' : 'Open admin navigation'}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span aria-hidden="true">{mobileNavOpen ? '×' : '☰'}</span>
          </button>
        </div>

        <nav id="admin-navigation" className={`admin-nav${mobileNavOpen ? ' is-open' : ''}`} aria-label="Admin navigation">
          {ADMIN_GROUPS.map((group) => (
            <section className="admin-nav-group" key={group.label}>
              <h2>{group.label}</h2>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/dashboard'}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) => `admin-nav-link${isActive ? ' active' : ''}`}
                >
                  <AdminIcon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </section>
          ))}
        </nav>

        <a className="admin-view-site" href="/" target="_blank" rel="noreferrer">
          <AdminIcon name="content" />
          <span>View public site</span>
        </a>
      </aside>

      <div className="admin-main-column">
        <header className="admin-topbar">
          <div className="admin-topbar-title">
            <span>Platform administration</span>
            <h1>{title}</h1>
          </div>
          <div className="admin-topbar-actions">
            <span className="admin-topbar-date">{dateLabel} · IST</span>
            <button
              type="button"
              className="admin-theme-button"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              aria-pressed={theme === 'dark'}
              onClick={onToggleTheme}
            >
              {theme === 'light' ? 'Dark theme' : 'Light theme'}
            </button>
            <div className="admin-user-chip">
              <span className="admin-user-avatar" aria-hidden="true">{initials}</span>
              <span className="admin-user-copy">
                <strong>{user?.name || 'Administrator'}</strong>
                <small>{user?.email || 'admin'}</small>
              </span>
            </div>
            <button type="button" className="admin-logout-button" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>
        <main className="admin-page-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export default AdminLayout
