export const money = (amount, maxFractionDigits = 2) =>
  `₹${Number(amount || 0).toLocaleString('en-IN', { maximumFractionDigits: maxFractionDigits })}`

export const rupees = (value) =>
  `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`

export const compactMoney = (value) =>
  Number(value) >= 100000
    ? `₹${(Number(value) / 100000).toFixed(1)}L`
    : Number(value) >= 1000
      ? `₹${(Number(value) / 1000).toFixed(1)}k`
      : `₹${Number(value || 0)}`

export const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  )

export const dateOnlyIndia = (value) =>
  value ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(value)) : ''

export function toInputDate(value) {
  if (!value) return ''
  const date = new Date(value)
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

export function getTodayRangeIndia() {
  const today = dateOnlyIndia(new Date())
  return { from: today, to: today }
}

export function getWeekendRangeIndia() {
  const nowStr = dateOnlyIndia(new Date())
  const nowUtc = new Date(`${nowStr}T00:00:00Z`)
  const day = nowUtc.getUTCDay() // 0 = Sun, 5 = Fri, 6 = Sat
  const daysToSat = day === 0 ? 6 : day === 6 ? 0 : 6 - day
  const sat = new Date(nowUtc)
  sat.setUTCDate(nowUtc.getUTCDate() + (day === 0 ? 0 : daysToSat))
  const sun = new Date(sat)
  sun.setUTCDate(sat.getUTCDate() + (day === 0 ? 0 : 1))
  return {
    from: sat.toISOString().slice(0, 10),
    to: sun.toISOString().slice(0, 10),
  }
}

export function buildMapsUrl(event) {
  const query = [event?.venue, event?.location, event?.city, event?.state]
    .filter(Boolean)
    .join(', ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query || 'India')}`
}

function formatIcsUtc(dateValue) {
  return new Date(dateValue).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

export function downloadEventIcs(event) {
  if (!event) return
  const start = formatIcsUtc(event.startDate)
  const end = formatIcsUtc(event.endDate || event.startDate)
  const location = [event.venue, event.location, event.city, event.state].filter(Boolean).join(', ')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tickety//Event Pass//EN',
    'BEGIN:VEVENT',
    `UID:${event.publicId || event._id}@tickety.app`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${String(event.title || 'Tickety Event').replace(/\n/g, ' ')}`,
    `LOCATION:${location.replace(/\n/g, ' ')}`,
    `DESCRIPTION:${String(event.description || 'Booked via Tickety').replace(/\n/g, ' ').slice(0, 400)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${(event.publicId || 'tickety-event').replace(/[^a-z0-9-_]/gi, '_')}.ics`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function buildGoogleCalendarUrl(event) {
  if (!event) return '#'
  const start = formatIcsUtc(event.startDate)
  const end = formatIcsUtc(event.endDate || event.startDate)
  const location = [event.venue, event.location, event.city, event.state].filter(Boolean).join(', ')
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title || 'Tickety Event',
    dates: `${start}/${end}`,
    location,
    details: event.description || 'Tickety event pass',
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export function optimizeImageUrl(url, width = 800) {
  if (!url || typeof url !== 'string') return ''
  if (url.includes('res.cloudinary.com') && url.includes('/upload/') && !url.includes('/upload/f_auto')) {
    return url.replace('/upload/', `/upload/f_auto,q_auto,w_${width},c_limit/`)
  }
  return url
}

export function buildImageSrcSet(url) {
  if (!url || !url.includes('res.cloudinary.com') || !url.includes('/upload/')) return undefined
  return [480, 800, 1200]
    .map((w) => `${optimizeImageUrl(url, w)} ${w}w`)
    .join(', ')
}
