import { useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import {
  Avatar,
  Badge,
  Button,
  CommandPalette,
  Drawer,
  IconButton,
  NotificationBell,
  ThemeToggle,
} from '../ui'

export function WorkspaceShell({
  roleBadge,
  workspace = 'workspace',
  homeTo = '/dashboard',
  navAriaLabel,
  groups = [],
  pageTitles = {},
  theme,
  onToggleTheme,
  remoteCommands = [],
  paletteLoading = false,
  onPaletteQueryChange,
  children,
}) {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const currentTitle =
    pageTitles[pathname] ||
    (pathname.startsWith('/customer/events/')
      ? 'Select Event & Tickets'
      : pathname.startsWith('/customer/checkout/')
        ? 'Payment & Checkout'
        : pathname.startsWith('/events/')
          ? 'Event Management'
          : pathname.startsWith('/bookings/')
            ? 'Booking Details'
            : 'Workspace')

  const todayLabel = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true, state: null })
  }

  const commands = useMemo(() => {
    const navCmds = groups.flatMap((group) =>
      group.items.map((item) => ({
        id: item.to,
        label: item.label,
        group: group.label,
        onSelect: () => navigate(item.to),
      })),
    )
    return [
      ...navCmds,
      {
        id: 'theme',
        label: 'Toggle Light / Dark theme',
        group: 'Appearance',
        onSelect: onToggleTheme,
      },
      { id: 'logout', label: 'Sign out', group: 'Account', onSelect: handleLogout },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, navigate, onToggleTheme])

  function renderNavGroups(isCompact = false, onNavigate) {
    return (
      <div className="space-y-5">
        {groups.map((group) => (
          <section key={group.label}>
            {!isCompact && (
              <h2 className="mb-1.5 px-3 text-[10px] font-bold tracking-[0.14em] text-[var(--text-muted)] uppercase">
                {group.label}
              </h2>
            )}
            <div className="space-y-1">
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === homeTo || item.to === '/dashboard'}
                  title={item.label}
                  onClick={onNavigate}
                  className={({ isActive }) => {
                    const matched =
                      isActive ||
                      (Array.isArray(item.matchPaths) && item.matchPaths.includes(pathname))
                    return `flex min-h-10 items-center justify-between gap-2.5 rounded-[12px] px-3 text-sm font-semibold no-underline transition duration-150 ${
                      matched
                        ? 'bg-[var(--color-accent)]/15 text-[var(--color-accent)] ring-1 ring-[var(--color-accent)]/30'
                        : 'text-[var(--text-muted)] hover:bg-[var(--surface-quiet)] hover:text-[var(--text-primary)]'
                    }`
                  }}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="flex w-5 shrink-0 items-center justify-center text-base">
                      {item.icon}
                    </span>
                    {!isCompact && <span className="truncate">{item.label}</span>}
                  </span>
                  {!isCompact && Number(item.badge) > 0 && (
                    <span className="shrink-0 rounded-full bg-[var(--color-marigold)] px-2 py-0.5 text-[10px] font-extrabold text-[#14121A]">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          </section>
        ))}
      </div>
    )
  }

  return (
    <div
      className="flex min-h-screen bg-[var(--surface-page)] text-[var(--text-primary)]"
      data-theme={theme}
      data-workspace={workspace}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[var(--color-accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Collapsible Desktop Sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-card)] transition-all duration-200 md:flex ${
          collapsed ? 'w-[76px] px-2.5 py-4' : 'w-[256px] px-4 py-5'
        }`}
      >
        <div className="mb-6 flex items-center justify-between gap-2 px-1">
          <NavLink
            to={homeTo}
            className="font-display-wide flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-[var(--text-primary)] no-underline"
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-base font-extrabold ${
                workspace === 'admin'
                  ? 'bg-[var(--color-accent)] text-[#FFFFFF] shadow-[0_0_20px_rgba(255,107,26,0.35)]'
                  : workspace === 'customer'
                    ? 'bg-[var(--color-accent)] text-[#FFFFFF]'
                    : 'bg-[#14121A] text-[var(--color-marigold)]'
              }`}
            >
              t
            </span>
            {!collapsed && (
              <span className="flex items-center gap-1.5">
                tickety<span className="text-[var(--color-accent)]">.</span>
              </span>
            )}
          </NavLink>
          <IconButton
            size="sm"
            variant="ghost"
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            <span aria-hidden="true">{collapsed ? '»' : '«'}</span>
          </IconButton>
        </div>

        <nav
          aria-label={navAriaLabel || `${roleBadge} sidebar navigation`}
          className="flex-1 overflow-y-auto pr-0.5"
        >
          {renderNavGroups(collapsed)}
        </nav>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={user?.name || user?.email} size="sm" status="active" />
            {!collapsed && (
              <div className="min-w-0">
                <strong className="block truncate text-xs font-bold text-[var(--text-primary)]">
                  {user?.name || 'Member'}
                </strong>
                <small className="block truncate text-[11px] text-[var(--text-muted)]">
                  {user?.role || roleBadge}
                </small>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              className="shrink-0 whitespace-nowrap cursor-pointer rounded-[10px] border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-muted)] hover:border-[var(--color-danger)] hover:text-[var(--color-danger)]"
              aria-label="Sign out"
              onClick={handleLogout}
            >
              Sign out
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title={`Tickety ${roleBadge}`}
        side="left"
      >
        <nav aria-label="Mobile workspace navigation">
          {renderNavGroups(false, () => setMobileOpen(false))}
        </nav>
        <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
          <Button variant="danger" size="sm" className="w-full" onClick={handleLogout}>
            Sign out
          </Button>
        </div>
      </Drawer>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 px-3 py-2.5 backdrop-blur md:gap-3 md:px-7">
          <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
            <IconButton
              size="sm"
              variant="secondary"
              label="Open navigation menu"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <span aria-hidden="true">☰</span>
            </IconButton>
            <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs md:gap-2">
              <span className="hidden text-[var(--text-muted)] sm:inline">Tickety</span>
              <span aria-hidden="true" className="hidden text-[var(--text-muted)] sm:inline">
                /
              </span>
              <Badge variant="marigold">{roleBadge}</Badge>
              <span aria-hidden="true" className="hidden text-[var(--text-muted)] sm:inline">
                /
              </span>
              <strong className="font-display-wide truncate text-xs font-bold text-[var(--text-primary)] sm:text-sm">
                {currentTitle}
              </strong>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            <span className="tabular-nums hidden text-xs font-medium text-[var(--text-muted)] lg:inline">
              {todayLabel} IST
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Open quick navigation"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex"
            >
              <span>Search</span>
              <kbd className="rounded bg-[var(--surface-quiet)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                Ctrl K
              </kbd>
            </Button>
            <NotificationBell />
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              className="shrink-0 whitespace-nowrap cursor-pointer rounded-[10px] border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-muted)] hover:border-[var(--color-danger)] hover:text-[var(--color-danger)] md:hidden"
              aria-label="Sign out"
              onClick={handleLogout}
            >
              Sign out
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 focus:outline-none md:p-7">
          <div className="mx-auto w-full min-w-0 max-w-[1440px]">{children || <Outlet />}</div>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        commands={commands}
        remoteCommands={remoteCommands}
        loading={paletteLoading}
        onQueryChange={onPaletteQueryChange}
      />
    </div>
  )
}
