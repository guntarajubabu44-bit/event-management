import { useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { Button, CommandPalette, Drawer, IconButton, ThemeToggle } from '../ui'

const PUBLIC_LINKS = [
  { to: '/explore', label: 'Explore events' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
  { to: '/dev/ui', label: 'UI Kit' },
]

export function PublicLayout({ children }) {
  const { user, loading: authLoading, logout } = useAuth()
  const navigate = useNavigate()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const dashboardHref =
    user?.role === 'admin'
      ? '/admin'
      : user?.role === 'organizer'
        ? '/organizer'
        : user?.role === 'staff'
          ? '/scanner'
          : '/customer'

  const commands = useMemo(
    () => [
      { id: 'home', label: 'Home', group: 'Public', onSelect: () => navigate('/') },
      ...PUBLIC_LINKS.map((link) => ({
        id: link.to,
        label: link.label,
        group: 'Public',
        onSelect: () => navigate(link.to),
      })),
      ...(user
        ? [
            {
              id: 'dash',
              label: 'Go to Dashboard',
              group: 'Account',
              onSelect: () => navigate(dashboardHref),
            },
          ]
        : [
            { id: 'login', label: 'Sign in', group: 'Account', onSelect: () => navigate('/login') },
          ]),
    ],
    [dashboardHref, navigate, user],
  )

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface-page)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[var(--color-accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <IconButton
              size="sm"
              variant="ghost"
              label="Open navigation menu"
              className="md:hidden"
              onClick={() => setDrawerOpen(true)}
            >
              <span aria-hidden="true">☰</span>
            </IconButton>
            <Link
              to="/"
              className="font-display-wide flex items-center gap-2 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] no-underline"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--color-accent)] text-base font-extrabold text-[#FFFFFF]">
                t
              </span>
              <span>
                tickety<span className="text-[var(--color-accent)]">.</span>
              </span>
            </Link>
          </div>

          <nav aria-label="Public navigation" className="hidden items-center gap-1 md:flex">
            {PUBLIC_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-[10px] px-3 py-1.5 text-sm font-semibold no-underline transition duration-150 ${
                    isActive
                      ? 'bg-[var(--surface-quiet)] text-[var(--color-accent)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--surface-quiet)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              aria-label="Open command palette"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex"
            >
              <span>Search</span>
              <kbd className="rounded bg-[var(--surface-quiet)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                Ctrl K
              </kbd>
            </Button>
            <ThemeToggle />
            {!authLoading && user ? (
              <>
                <Button size="sm" onClick={() => navigate(dashboardHref)}>
                  Dashboard
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await logout()
                    navigate('/login')
                  }}
                >
                  Sign out
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => navigate('/login')}>
                Sign in
              </Button>
            )}
          </div>
        </div>
      </header>

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Tickety" side="left">
        <nav aria-label="Mobile public navigation" className="flex flex-col gap-1.5">
          <Link
            to="/"
            onClick={() => setDrawerOpen(false)}
            className="rounded-[12px] px-3.5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-quiet)]"
          >
            Home
          </Link>
          {PUBLIC_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setDrawerOpen(false)}
              className="rounded-[12px] px-3.5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-quiet)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </Drawer>

      <div id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {children || <Outlet />}
      </div>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-card)] py-8 text-xs text-[var(--text-muted)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5">
          <div>
            <strong className="font-display-wide text-sm font-bold text-[var(--text-primary)]">
              tickety.
            </strong>{' '}
            <span>Indian live events, instant QR ticket stubs, and verified payouts.</span>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-4">
            <Link to="/privacy" className="hover:text-[var(--text-primary)]">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-[var(--text-primary)]">
              Terms
            </Link>
            <Link to="/refund-policy" className="hover:text-[var(--text-primary)]">
              Refund Policy
            </Link>
            <Link to="/contact" className="hover:text-[var(--text-primary)]">
              Contact
            </Link>
          </nav>
        </div>
      </footer>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
    </div>
  )
}
