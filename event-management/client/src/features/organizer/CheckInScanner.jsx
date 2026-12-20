import { useMutation, useQuery } from '@tanstack/react-query'
import { Html5Qrcode } from 'html5-qrcode'
import { useCallback, useEffect, useRef, useState } from 'react'
import StatusBadge from '../../components/ui/StatusBadge'
import { useAuth } from '../../app/AuthContext'
import { useSocket } from '../../lib/useSocket'
import {
  checkInTicketCode,
  getEvents,
  lookupTicket,
  undoCheckInTicketCode,
} from './api'

const OFFLINE_QUEUE_KEY = 'tickety_offline_checkin_queue'
const SCANNER_REGION_ID = 'tickety-html5-qrcode-region'

function readOfflineQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function writeOfflineQueue(queue) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue))
}

function extractTicketCodeFromInput(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed?.t) return String(parsed.t)
    } catch {
      // Fallback below
    }
  }
  if (trimmed.split('.').length === 3) {
    try {
      const payload = JSON.parse(atob(trimmed.split('.')[1]))
      if (payload?.t) return String(payload.t)
    } catch {
      // Keep raw input for server check
    }
  }
  return trimmed
}

function isNetworkFailure(error) {
  return !error?.response && (error?.code === 'ERR_NETWORK' || typeof navigator !== 'undefined' && !navigator.onLine)
}

function CheckInScanner() {
  const { user } = useAuth()
  const [selectedEventId, setSelectedEventId] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [ticket, setTicket] = useState(null)
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')
  const [cameraActive, setCameraActive] = useState(false)
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const [offlineQueue, setOfflineQueue] = useState(() => readOfflineQueue())
  const [syncing, setSyncing] = useState(false)
  const [sessionCheckedIn, setSessionCheckedIn] = useState(0)
  const [liveEventCounter, setLiveEventCounter] = useState(null)
  const [recentScans, setRecentScans] = useState([])

  const html5QrRef = useRef(null)

  const eventsQuery = useQuery({
    queryKey: ['organizer-events', 'scanner'],
    queryFn: async () => (await getEvents({ limit: 50 })).data.data || [],
    enabled: ['organizer', 'admin'].includes(user?.role || ''),
  })

  const organizerRoomId =
    user?.role === 'staff' && user?.staffEmployer ? user.staffEmployer : user?._id

  const { connected: socketConnected } = useSocket({
    enabled: Boolean(user?._id),
    rooms: [
      ...(organizerRoomId ? [`organizer:${organizerRoomId}`] : []),
      ...(selectedEventId ? [`event:${selectedEventId}`] : []),
    ],
    events: {
      'checkin:created': (payload) => {
        setRecentScans((prev) => [
          {
            id: `${payload?.ticketCode || payload?.attendeeName}-${payload?.checkedInAt || ''}`,
            name: payload?.attendeeName || 'Guest',
            code: payload?.ticketCode || 'Guest list',
            time: payload?.checkedInAt,
          },
          ...prev,
        ].slice(0, 8))
      },
      'event:metrics': (payload) => {
        if (!selectedEventId || payload?.eventId === selectedEventId) {
          setLiveEventCounter({
            checkedInCount: Number(payload?.checkedInCount || 0),
            totalTickets: Number(payload?.totalTickets || 0),
          })
        }
      },
    },
  })

  const queueOfflineCheckIn = useCallback((rawValue) => {
    const cleanRaw = String(rawValue || '').trim()
    const code = extractTicketCodeFromInput(cleanRaw)
    if (!code) return
    setOfflineQueue((prev) => {
      if (prev.some((item) => item.ticketCode === code || item.rawPayload === cleanRaw)) {
        return prev
      }
      const next = [
        ...prev,
        {
          id: `${code}-${Date.now()}`,
          ticketCode: code,
          rawPayload: cleanRaw,
          queuedAt: new Date().toISOString(),
        },
      ]
      writeOfflineQueue(next)
      return next
    })
    setError('')
    setStatusMessage(
      `Offline/poor connectivity detected — queued "${code}" to sync automatically when online.`,
    )
  }, [])

  const syncOfflineQueue = useCallback(async () => {
    const current = readOfflineQueue()
    if (!current.length || syncing) return
    setSyncing(true)
    const remaining = []
    let syncedCount = 0
    let rejectedCount = 0

    for (const item of current) {
      try {
        const res = await checkInTicketCode(item.ticketCode, item.rawPayload)
        syncedCount += 1
        if (!res.data?.data?.alreadyCheckedIn) {
          setSessionCheckedIn((c) => c + 1)
        }
      } catch (err) {
        if (isNetworkFailure(err)) {
          remaining.push(item)
        } else {
          rejectedCount += 1
        }
      }
    }

    writeOfflineQueue(remaining)
    setOfflineQueue(remaining)
    setSyncing(false)
    setStatusMessage(
      `Synced ${syncedCount} queued check-in(s)${
        rejectedCount ? ` (${rejectedCount} rejected/invalid)` : ''
      }${remaining.length ? ` · ${remaining.length} still queued` : ''}.`,
    )
  }, [syncing])

  useEffect(() => {
    const onOnline = () => {
      setOnline(true)
      syncOfflineQueue()
    }
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [syncOfflineQueue])

  const checkInMutation = useMutation({
    mutationFn: ({ ticketCode, qrPayload }) => checkInTicketCode(ticketCode, qrPayload),
    onSuccess: (response) => {
      setError('')
      setStatusMessage(response.data.message || 'Checked in.')
      setTicket((prev) => ({ ...(prev || {}), ...response.data.data }))
      if (!response.data?.data?.alreadyCheckedIn) {
        setSessionCheckedIn((c) => c + 1)
      }
    },
    onError: (err, vars) => {
      if (isNetworkFailure(err)) {
        queueOfflineCheckIn(vars.qrPayload || vars.ticketCode)
        return
      }
      setStatusMessage('')
      setError(err.response?.data?.message || 'Unable to check in ticket.')
    },
  })

  const lookupMutation = useMutation({
    mutationFn: (rawCode) => lookupTicket(rawCode),
    onSuccess: (response) => {
      setError('')
      setStatusMessage('')
      setTicket(response.data.data)
    },
    onError: (err, rawCode) => {
      if (isNetworkFailure(err)) {
        queueOfflineCheckIn(rawCode)
        return
      }
      setTicket(null)
      setStatusMessage('')
      setError(err.response?.data?.message || 'Ticket not found or signature invalid.')
    },
  })

  const undoMutation = useMutation({
    mutationFn: (ticketCode) => undoCheckInTicketCode(ticketCode),
    onSuccess: (response) => {
      setError('')
      setStatusMessage(response.data.message || 'Check-in undone.')
      setTicket((prev) => ({
        ...(prev || {}),
        ...response.data.data,
        alreadyCheckedIn: false,
      }))
      setSessionCheckedIn((c) => Math.max(0, c - 1))
    },
    onError: (err) => {
      setError(err.response?.data?.message || 'Unable to undo check-in.')
    },
  })

  const stopCamera = useCallback(async () => {
    const instance = html5QrRef.current
    html5QrRef.current = null
    if (instance) {
      try {
        await instance.stop()
      } catch {
        // Ignore already-stopped state
      }
      try {
        instance.clear()
      } catch {
        // Ignore cleanup noise
      }
    }
    setCameraActive(false)
  }, [])

  useEffect(() => () => { stopCamera() }, [stopCamera])

  async function startCamera() {
    setError('')
    setStatusMessage('')
    setCameraActive(true)
    try {
      const scanner = new Html5Qrcode(SCANNER_REGION_ID)
      html5QrRef.current = scanner
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          setCodeInput(decodedText)
          stopCamera()
          if (!online) {
            queueOfflineCheckIn(decodedText)
          } else {
            lookupMutation.mutate(decodedText)
          }
        },
        () => {},
      )
    } catch {
      setError('Camera unavailable or permission denied. Use manual lookup or paste QR payload below.')
      await stopCamera()
    }
  }

  function handleLookup(e) {
    e.preventDefault()
    const raw = codeInput.trim()
    if (!raw) return
    if (!online) {
      queueOfflineCheckIn(raw)
      return
    }
    lookupMutation.mutate(raw)
  }

  const eventsList = eventsQuery.data || []

  return (
    <section className="mx-auto max-w-5xl space-y-6 px-5 py-8 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
            Entry Gate · {online ? (socketConnected ? 'Online Live' : 'Online') : 'Offline Mode'}
          </p>
          <h1 className="font-display-wide mt-1 text-3xl font-extrabold">
            QR Scanner &amp; Gate Check-In
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Validates signed QR tokens, prevents duplicate entry, and queues scans automatically on poor connectivity.
          </p>
        </div>

        {/* Live Check-in Counter */}
        <div className="flex flex-wrap items-center gap-3">
          {eventsList.length > 0 && (
            <select
              aria-label="Scope live check-in counter to event"
              value={selectedEventId}
              onChange={(e) => {
                setSelectedEventId(e.target.value)
                setLiveEventCounter(null)
              }}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs font-semibold"
            >
              <option value="">All my events</option>
              {eventsList.map((ev) => (
                <option key={ev._id} value={ev._id}>
                  {ev.title}
                </option>
              ))}
            </select>
          )}
          <div className="rounded-xl border border-peacock/40 bg-peacock/10 px-4 py-2 text-right">
            <span className="block text-[10px] font-bold tracking-wider text-peacock uppercase">
              Live Gate Counter
            </span>
            <strong className="font-mono text-lg font-extrabold text-peacock tabular-nums">
              {liveEventCounter
                ? `${liveEventCounter.checkedInCount} / ${liveEventCounter.totalTickets}`
                : `${sessionCheckedIn} scanned`}
            </strong>
          </div>
        </div>
      </div>

      {/* Offline Queue Status Banner */}
      {(!online || offlineQueue.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-marigold bg-marigold/15 px-5 py-3.5 text-xs">
          <div>
            <strong className="block text-sm text-[var(--text-primary)]">
              {online
                ? `${offlineQueue.length} scan(s) queued during poor connectivity`
                : 'You are offline — scans will queue locally until connection returns'}
            </strong>
            <span className="text-[var(--text-muted)]">
              Queued items remain stored locally even if the page refreshes.
            </span>
          </div>
          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={!online || syncing}
              onClick={syncOfflineQueue}
              className="cursor-pointer rounded-xl bg-ink px-4 py-2 font-bold text-paper disabled:opacity-50"
            >
              {syncing ? 'Syncing...' : `Sync queued scans (${offlineQueue.length})`}
            </button>
          )}
        </div>
      )}

      {/* Camera Scanner Card */}
      <div className="space-y-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display-wide text-lg font-bold">Camera QR Scanner (html5-qrcode)</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Scans signed Tickety QR JSON payloads, JWT tokens, or manual ticket codes.
            </p>
          </div>
          <button
            type="button"
            onClick={cameraActive ? stopCamera : startCamera}
            className={`cursor-pointer rounded-xl px-4 py-2 text-xs font-bold ${
              cameraActive ? 'bg-ink text-paper' : 'bg-rani text-white hover:bg-rani-hover'
            }`}
          >
            {cameraActive ? 'Stop camera' : 'Start camera scan'}
          </button>
        </div>

        <div
          id={SCANNER_REGION_ID}
          className={cameraActive ? 'mx-auto max-w-sm overflow-hidden rounded-xl border-2 border-marigold' : 'hidden'}
        />

        {/* Manual Ticket Code / Signed QR Payload Lookup */}
        <form onSubmit={handleLookup} className="flex flex-wrap gap-2.5 pt-2">
          <input
            aria-label="Ticket code or QR payload"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Enter ticket code (TCK-...), JWT qrToken, or QR JSON payload"
            className="min-w-[240px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] px-4 py-2.5 text-sm text-[var(--text-primary)]"
          />
          <button
            type="submit"
            disabled={lookupMutation.isPending || !codeInput.trim()}
            className="cursor-pointer rounded-xl bg-ink px-5 py-2.5 text-xs font-bold text-paper hover:bg-ink/90 disabled:opacity-50"
          >
            {lookupMutation.isPending
              ? 'Verifying...'
              : online
                ? 'Verify & Lookup'
                : 'Queue Offline Scan'}
          </button>
        </form>
      </div>

      {error && (
        <div
          className="rounded-xl border border-rani/35 bg-rani/10 px-4 py-3 text-sm font-semibold text-rani"
          role="alert"
        >
          {error}
        </div>
      )}
      {statusMessage && (
        <div
          className="rounded-xl border border-peacock/35 bg-peacock/10 px-4 py-3 text-sm font-semibold text-peacock"
          role="status"
        >
          {statusMessage}
        </div>
      )}

      {ticket && (
        <article className="space-y-4 rounded-2xl border-2 border-ink bg-[var(--surface-card)] p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="font-mono text-xs font-bold text-[var(--text-muted)]">
                {ticket.ticketCode}
              </span>
              <h2 className="font-display-wide mt-1 text-2xl font-extrabold">{ticket.holderName}</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {ticket.holderEmail} · {ticket.packageName || 'Standard'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {ticket.signatureValid !== false && (
                <span className="rounded-full bg-peacock/15 px-2.5 py-0.5 text-[10px] font-bold text-peacock uppercase">
                  Signed QR Verified
                </span>
              )}
              <StatusBadge status={ticket.status} />
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-4 text-xs sm:grid-cols-3">
            <div>
              <span className="block text-[var(--text-muted)]">Event</span>
              <strong>{ticket.event?.title || 'Event'}</strong>
            </div>
            <div>
              <span className="block text-[var(--text-muted)]">Booking Ref</span>
              <strong>{ticket.booking?.bookingRef || '—'}</strong>
            </div>
            <div>
              <span className="block text-[var(--text-muted)]">Checked In At</span>
              <strong>
                {ticket.checkedInAt
                  ? new Date(ticket.checkedInAt).toLocaleString('en-IN')
                  : 'Not checked in'}
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={checkInMutation.isPending}
              onClick={() =>
                checkInMutation.mutate({
                  ticketCode: ticket.ticketCode,
                  qrPayload:
                    codeInput.trim().startsWith('{') || codeInput.trim().split('.').length === 3
                      ? codeInput.trim()
                      : undefined,
                })
              }
              className="cursor-pointer rounded-xl bg-peacock px-5 py-2.5 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              {checkInMutation.isPending
                ? 'Checking in...'
                : ticket.status === 'checked_in'
                  ? 'Scan again (verify idempotent)'
                  : 'Confirm Check-in'}
            </button>

            {ticket.status === 'checked_in' && (
              <button
                type="button"
                disabled={undoMutation.isPending}
                onClick={() => undoMutation.mutate(ticket.ticketCode)}
                className="cursor-pointer rounded-xl border border-rani/40 bg-rani/10 px-4 py-2.5 text-xs font-bold text-rani hover:bg-rani hover:text-white disabled:opacity-50"
              >
                {undoMutation.isPending ? 'Undoing...' : 'Undo check-in'}
              </button>
            )}
          </div>
        </article>
      )}

      {recentScans.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <h3 className="font-display-wide text-base font-bold">Live Gate Check-in Feed</h3>
          <ul className="mt-3 space-y-2 text-xs">
            {recentScans.map((scan) => (
              <li
                key={scan.id}
                className="flex items-center justify-between rounded-lg bg-[var(--surface-quiet)] px-3 py-2"
              >
                <span>
                  <strong>{scan.name}</strong> · <span className="font-mono">{scan.code}</span>
                </span>
                <span className="text-[var(--text-muted)]">
                  {scan.time ? new Date(scan.time).toLocaleTimeString('en-IN') : 'Just now'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

export default CheckInScanner
