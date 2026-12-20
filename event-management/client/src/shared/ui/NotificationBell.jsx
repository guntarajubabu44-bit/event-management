import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../features/tickets/api'
import { useSocket } from '../../lib/useSocket'
import { Button, IconButton } from './Button'

export function NotificationBell() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const containerRef = useRef(null)

  const { isFallbackPolling } = useSocket({
    enabled: Boolean(user),
    events: {
      'notification:new': (incoming) => {
        queryClient.invalidateQueries({ queryKey: ['notifications'] })
        if (incoming?._id) {
          queryClient.setQueryData(['notifications', 'bell'], (prev) => {
            if (!prev) return prev
            const exists = (prev.data || []).some((n) => n._id === incoming._id)
            if (exists) return prev
            return {
              ...prev,
              unread: Number(prev.unread || 0) + 1,
              data: [incoming, ...(prev.data || [])].slice(0, 5),
            }
          })
        }
      },
    },
    onReconnect: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const notifQuery = useQuery({
    queryKey: ['notifications', 'bell'],
    queryFn: async () => (await getNotifications({ limit: 5 })).data,
    enabled: Boolean(user),
    staleTime: 30 * 1000,
    refetchInterval: isFallbackPolling && user ? 20_000 : false,
  })

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const markOneMutation = useMutation({
    mutationFn: (id) => markNotificationRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const unread = Number(notifQuery.data?.unread || 0)
  const items = notifQuery.data?.data || []

  return (
    <div ref={containerRef} className="relative">
      <IconButton
        size="sm"
        variant="secondary"
        label={unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span aria-hidden="true" className="text-sm">
          🔔
        </span>
        {unread > 0 && (
          <span className="tabular-nums absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-accent)] px-1 text-[10px] font-bold text-[#FFFFFF]">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </IconButton>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Recent notifications"
          className="absolute right-0 z-40 mt-2 w-80 rounded-[16px] border border-[var(--border-strong)] bg-[var(--surface-card)] p-3 shadow-[var(--shadow-card)]"
        >
          <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
            <strong className="font-display-wide text-sm font-bold text-[var(--text-primary)]">
              Notifications
            </strong>
            {unread > 0 && (
              <Button
                size="sm"
                variant="ghost"
                loading={markAllMutation.isPending}
                onClick={() => markAllMutation.mutate()}
              >
                Mark all read
              </Button>
            )}
          </div>

          {items.length === 0 ? (
            <p className="py-5 text-center text-xs text-[var(--text-muted)]">
              You are all caught up.
            </p>
          ) : (
            <ul className="max-h-64 space-y-1.5 overflow-y-auto">
              {items.map((item) => (
                <li
                  key={item._id}
                  className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-quiet)] px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[var(--text-primary)]">{item.title}</strong>
                    {!item.readAt && (
                      <button
                        type="button"
                        onClick={() => markOneMutation.mutate(item._id)}
                        className="cursor-pointer rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 text-[10px] font-bold text-[var(--color-accent)]"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[var(--text-muted)]">{item.message}</p>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
            <Link
              to="/settings"
              onClick={() => setOpen(false)}
              className="text-[11px] font-semibold text-[var(--text-muted)] no-underline hover:text-[var(--text-primary)]"
            >
              Preferences
            </Link>
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-[var(--color-accent)] no-underline hover:underline"
            >
              View all notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
