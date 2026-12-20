import { useMemo } from 'react'
import { NavLink } from 'react-router-dom'
import { AdminIcon } from '../../features/admin/AdminIcons'
import { useCart } from '../../features/tickets/cartContextValue'
import { WorkspaceShell } from './WorkspaceShell'

const CUSTOMER_TITLES = {
  '/customer': 'Home',
  '/customer/dashboard': 'Home',
  '/customer/explore': 'Explore Events',
  '/dashboard': 'Home',
  '/explore': 'Explore Events',
  '/offers': 'Offers & Flash Deals',
  '/cart': 'Shopping Cart',
  '/bookings': 'My Tickets & History',
  '/tickets': 'My Tickets & History',
  '/track-orders': 'Track Orders',
  '/feedback': 'Rate & Feedback',
  '/payments': 'Payment History',
  '/notifications': 'Notifications',
  '/settings': 'Profile & Settings',
}

const MOBILE_TABS = [
  { to: '/customer', label: 'Home', icon: 'dashboard' },
  { to: '/customer/explore', label: 'Explore', icon: 'events' },
  { to: '/cart', label: 'Cart', icon: 'bookings' },
  { to: '/bookings', label: 'Tickets', icon: 'tickets' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
]

export function CustomerLayout({ theme, onToggleTheme, children }) {
  const { totalCount } = useCart()

  const customerGroups = useMemo(
    () => [
      {
        label: 'Discover & Book',
        items: [
          {
            to: '/customer',
            matchPaths: ['/customer', '/customer/dashboard', '/dashboard'],
            label: 'Home',
            icon: <AdminIcon name="dashboard" />,
          },
          { to: '/customer/explore', label: 'Explore events', icon: <AdminIcon name="events" /> },
          { to: '/offers', label: 'Offers & deals', icon: <AdminIcon name="coupons" /> },
          {
            to: '/cart',
            label: 'Shopping Cart',
            icon: <AdminIcon name="bookings" />,
            badge: totalCount,
          },
        ],
      },
      {
        label: 'Passes & Orders',
        items: [
          { to: '/bookings', label: 'My tickets', icon: <AdminIcon name="tickets" /> },
          { to: '/track-orders', label: 'Track orders', icon: <AdminIcon name="reports" /> },
          { to: '/payments', label: 'Payments', icon: <AdminIcon name="payments" /> },
        ],
      },
      {
        label: 'Account & Support',
        items: [
          { to: '/feedback', label: 'Rate & feedback', icon: <AdminIcon name="reviews" /> },
          { to: '/notifications', label: 'Notifications', icon: <AdminIcon name="notifications" /> },
          { to: '/settings', label: 'Profile & Settings', icon: <AdminIcon name="settings" /> },
        ],
      },
    ],
    [totalCount],
  )

  return (
    <div className="pb-16 md:pb-0">
      <WorkspaceShell
        roleBadge="Customer"
        workspace="customer"
        homeTo="/customer"
        navAriaLabel="Customer navigation"
        groups={customerGroups}
        pageTitles={CUSTOMER_TITLES}
        theme={theme}
        onToggleTheme={onToggleTheme}
      >
        {children}
      </WorkspaceShell>

      {/* Fixed Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border-strong)] bg-[var(--surface-card)]/95 px-1 py-1.5 backdrop-blur md:hidden"
      >
        {MOBILE_TABS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/customer'}
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center gap-0.5 rounded-[10px] py-1 text-[11px] font-semibold no-underline ${
                isActive ? 'text-[var(--color-accent)]' : 'text-[var(--text-muted)]'
              }`
            }
          >
            <AdminIcon name={item.icon} className="h-4 w-4" />
            <span>{item.label}</span>
            {item.to === '/cart' && totalCount > 0 && (
              <span className="absolute top-0.5 right-3 rounded-full bg-[var(--color-marigold)] px-1 text-[9px] font-extrabold text-[#14121A]">
                {totalCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
