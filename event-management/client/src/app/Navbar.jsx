import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext'

const NAV_BY_ROLE = {
  customer: {
    main: [
      { to: '/dashboard', label: 'Overview', icon: '⌂' },
      { to: '/explore', label: 'Explore events', icon: '◎' },
      { to: '/bookings', label: 'My tickets', icon: '▣' },
      { to: '/payments', label: 'Payments', icon: '₹' },
      { to: '/notifications', label: 'Notifications', icon: '◷' },
    ],
    tools: [{ to: '/settings', label: 'Settings', icon: '⚙' }],
  },
  staff: {
    main: [
      { to: '/scanner', label: 'Gate QR scanner', icon: '▦' },
      { to: '/notifications', label: 'Notifications', icon: '◷' },
    ],
    tools: [{ to: '/settings', label: 'Settings', icon: '⚙' }],
  },
  organizer: {
    main: [
      { to: '/dashboard', label: 'Overview', icon: '⌂' },
      { to: '/events', label: 'Events', icon: '◎' },
      { to: '/events/new', label: 'Create event', icon: '+' },
      { to: '/admin/bookings', label: 'Bookings & payments', icon: '▣' },
      { to: '/scanner', label: 'QR scanner', icon: '▦' },
      { to: '/organizer/coupons', label: 'Coupons', icon: '%' },
      { to: '/organizer/staff', label: 'Gate staff', icon: '♙' },
      { to: '/notifications', label: 'Notifications', icon: '◷' },
    ],
    tools: [
      { to: '/explore', label: 'Public explore', icon: '↗' },
      { to: '/settings', label: 'Settings', icon: '⚙' },
    ],
  },
  admin: {
    main: [
      { to: '/dashboard', label: 'Overview', icon: '⌂' },
      { to: '/admin/reports', label: 'Revenue & reports', icon: '▣' },
      { to: '/admin/events', label: 'Events & approval', icon: '✓' },
      { to: '/events/new', label: 'Create event', icon: '+' },
      { to: '/admin/organizers', label: 'Organizer applications', icon: '♙' },
      { to: '/admin/bookings', label: 'Bookings & payments', icon: '₹' },
      { to: '/admin/refunds', label: 'Refunds overview', icon: '↶' },
      { to: '/admin/customers', label: 'Users & roles', icon: '♧' },
      { to: '/admin/categories', label: 'Categories & cities', icon: '▦' },
      { to: '/admin/coupons', label: 'Coupons', icon: '%' },
      { to: '/admin/reviews', label: 'Reviews', icon: '★' },
      { to: '/admin/contact', label: 'Support & complaints', icon: '✉' },
      { to: '/admin/announcements', label: 'Announcements', icon: '◷' },
    ],
    tools: [
      { to: '/scanner', label: 'QR scanner', icon: '▦' },
      { to: '/admin/audit-logs', label: 'Activity logs', icon: '≣' },
      { to: '/admin/security', label: 'Security & access', icon: '◈' },
      { to: '/admin/finance', label: 'Finance settings', icon: '₹' },
      { to: '/admin/content', label: 'Website content', icon: '✎' },
      { to: '/notifications', label: 'Notifications', icon: '◷' },
      { to: '/settings', label: 'Settings', icon: '⚙' },
    ],
  },
}

function Navbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const links = NAV_BY_ROLE[user?.role] || NAV_BY_ROLE.customer
  const initials = (user?.name || user?.email || 'T').slice(0, 2).toUpperCase()

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  function renderLinks(items) {
    return items.map((item) => (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/dashboard'}
        className={({ isActive }) => (isActive ? 'active' : undefined)}
      >
        <span className="nav-icon" aria-hidden="true">{item.icon}</span>
        <span>{item.label}</span>
      </NavLink>
    ))
  }

  return (
    <aside className="sidebar">
      <NavLink className="brand tickety-brand" to="/dashboard">
        <span className="brand-mark">t</span>
        <span>tickety<span className="brand-period">.</span></span>
      </NavLink>

      <div className="sidebar-label">WORKSPACE</div>
      <nav className="sidebar-nav" aria-label="Workspace navigation">{renderLinks(links.main)}</nav>

      <div className="sidebar-label sidebar-tools-label">ACCOUNT &amp; TOOLS</div>
      <nav className="sidebar-nav" aria-label="Tools navigation">{renderLinks(links.tools)}</nav>

      <div className="sidebar-spacer" />
      <div className="sidebar-account">
        <div className="account-avatar" aria-hidden="true">{initials}</div>
        <div className="account-copy">
          <strong>{user?.name || 'Member'}</strong>
          <small>{user?.role || 'customer'}</small>
        </div>
        <button
          type="button"
          className="account-logout"
          aria-label="Sign out"
          title="Sign out"
          onClick={handleLogout}
        >
          ↪
        </button>
      </div>
    </aside>
  )
}

export default Navbar
