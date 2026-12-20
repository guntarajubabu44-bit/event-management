const { createHmac } = require('crypto')
const mongoose = require('mongoose')
const QRCode = require('qrcode')
const { getDefaultMailFrom, getJwtSecret, getMailer } = require('../config/env')
const { emitAdminEmailUpdate } = require('../realtime/socket')
const { EmailJob } = require('../../modules/notifications/model')

const RETRY_BACKOFF_SECONDS = [60, 300, 1800, 3600]
let customTransport = null

function setMailTransportOverride(fn) {
  customTransport = typeof fn === 'function' ? fn : null
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  })
}

function formatInr(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount || 0))
}

function formatIstDate(dateValue) {
  if (!dateValue) return 'Schedule TBD'
  return `${new Date(dateValue).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  })} IST`
}

function getClientBaseUrl() {
  return (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '')
}

function buildBrandedEmail({
  eyebrow = 'TICKETY',
  title,
  preheader = '',
  intro = '',
  badgeText = '',
  badgeColor = '#00796B',
  details = [],
  qrCid = '',
  qrTicketCode = '',
  ctaLabel = '',
  ctaUrl = '',
  footerNote = 'Keep this email for entry and billing reference.',
}) {
  const rowsHtml = details
    .filter((row) => row && row.value !== undefined && row.value !== null && row.value !== '')
    .map(
      (row) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #ECEAF5;color:#524F7A;font-size:13px;font-weight:600;width:38%;vertical-align:top;">
          ${escapeHtml(row.label)}
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #ECEAF5;color:#1E1B4B;font-size:14px;font-weight:600;text-align:right;vertical-align:top;">
          ${escapeHtml(row.value)}
        </td>
      </tr>`,
    )
    .join('')

  const qrBlock = qrCid
    ? `
      <div style="margin-top:20px;padding-top:20px;border-top:2px dashed #C9C5E3;text-align:center;">
        <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#524F7A;font-weight:700;">
          Verified Entry Stub
        </p>
        <img src="cid:${escapeHtml(qrCid)}" alt="Ticket QR Code" width="160" height="160" style="display:inline-block;border:1px solid #E2E0EF;border-radius:12px;padding:8px;background:#FFFFFF;" />
        ${
          qrTicketCode
            ? `<p style="margin:8px 0 0;font-family:monospace;font-size:13px;font-weight:700;color:#C2185B;">${escapeHtml(qrTicketCode)}</p>`
            : ''
        }
      </div>`
    : ''

  const ctaBlock =
    ctaLabel && ctaUrl
      ? `
      <div style="margin-top:24px;text-align:center;">
        <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 24px;border-radius:12px;background:#C2185B;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;">
          ${escapeHtml(ctaLabel)}
        </a>
      </div>`
      : ''

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:#FAFAFC;font-family:'Instrument Sans',Arial,sans-serif;color:#1E1B4B;">
    ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>` : ''}
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:2px solid #1E1B4B;border-radius:20px;overflow:hidden;">
      <tr>
        <td style="background:#1E1B4B;padding:24px 28px;color:#FAFAFC;">
          <table role="presentation" width="100%">
            <tr>
              <td>
                <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#F4A300;font-weight:700;">
                  ${escapeHtml(eyebrow)}
                </p>
                <h1 style="margin:0;font-size:22px;line-height:1.25;font-weight:800;color:#FAFAFC;">
                  ${escapeHtml(title)}
                </h1>
              </td>
              ${
                badgeText
                  ? `<td style="text-align:right;vertical-align:top;">
                      <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${escapeHtml(badgeColor)};color:#FFFFFF;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">
                        ${escapeHtml(badgeText)}
                      </span>
                    </td>`
                  : ''
              }
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          ${intro ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#2E2A5C;">${escapeHtml(intro)}</p>` : ''}
          ${
            rowsHtml
              ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-top:2px dashed #C9C5E3;">${rowsHtml}</table>`
              : ''
          }
          ${qrBlock}
          ${ctaBlock}
          <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #ECEAF5;font-size:12px;line-height:1.5;color:#6A678E;">
            ${escapeHtml(footerNote)}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function buildInlineQrPayload(ticket, booking) {
  if (!ticket?.ticketCode) return ''
  const bookingId = String(ticket.booking?._id || ticket.booking || booking?._id || '')
  const eventId = String(ticket.event?._id || ticket.event || booking?.event?._id || booking?.event || '')
  const body = `${ticket.ticketCode}|${bookingId}|${eventId}`
  const sig = createHmac('sha256', getJwtSecret()).update(body).digest('hex').slice(0, 24)
  return JSON.stringify({
    t: ticket.ticketCode,
    b: booking?.bookingRef || bookingId,
    e: eventId,
    sig,
  })
}

async function sendViaResend({ from, to, replyTo, subject, text, html, attachments = [] }) {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return null
  const body = {
    from,
    to: Array.isArray(to) ? to : [to],
    subject,
    ...(text ? { text } : {}),
    ...(html ? { html } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}),
    ...(attachments.length
      ? {
          attachments: attachments.map((att) => ({
            filename: att.filename,
            content: att.contentBase64,
            ...(att.contentType ? { content_type: att.contentType } : {}),
            ...(att.cid ? { content_id: att.cid } : {}),
          })),
        }
      : {}),
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText)
    throw new Error(`Resend API error (${res.status}): ${errText.slice(0, 240)}`)
  }
  return { delivered: true, provider: 'resend' }
}

async function sendViaSmtp({ from, to, replyTo, subject, text, html, attachments = [] }) {
  const mailer = getMailer()
  if (!mailer) return null
  await mailer.sendMail({
    from,
    to,
    ...(replyTo ? { replyTo } : {}),
    subject,
    text,
    ...(html ? { html } : {}),
    ...(attachments.length
      ? {
          attachments: attachments.map((att) => ({
            filename: att.filename,
            content: Buffer.from(att.contentBase64, 'base64'),
            contentType: att.contentType || 'application/octet-stream',
            ...(att.cid ? { cid: att.cid } : {}),
          })),
        }
      : {}),
  })
  return { delivered: true, provider: 'smtp' }
}

async function sendMailImmediate({ to, replyTo, subject, text, html = '', attachments = [] }) {
  if (!to) return { delivered: false, provider: 'none', skipped: true }
  const from = getDefaultMailFrom()
  const payload = { from, to, replyTo, subject, text, html, attachments }

  if (customTransport) {
    const res = await customTransport(payload)
    const provider = ['smtp', 'resend', 'custom'].includes(res?.provider) ? res.provider : 'custom'
    return { delivered: true, provider }
  }
  if (process.env.RESEND_API_KEY) {
    return sendViaResend(payload)
  }
  const smtpResult = await sendViaSmtp(payload)
  if (smtpResult) return smtpResult
  return { delivered: false, provider: 'none', skipped: true }
}

async function deliverEmailJob(job) {
  if (!job) return { delivered: false, skipped: true }
  job.attempts = Number(job.attempts || 0) + 1
  try {
    const res = await sendMailImmediate({
      to: job.to,
      replyTo: job.replyTo,
      subject: job.subject,
      text: job.text,
      html: job.html,
      attachments: job.attachments || [],
    })
    if (res.skipped) {
      job.status = 'skipped'
      job.provider = 'none'
      job.lastError = ''
    } else {
      job.status = 'sent'
      job.provider = res.provider || 'smtp'
      job.sentAt = new Date()
      job.lastError = ''
    }
    await job.save()
    emitAdminEmailUpdate({ jobId: String(job._id), status: job.status })
    return res
  } catch (error) {
    const maxAttempts = Number(job.maxAttempts || 4)
    const backoffSeconds = RETRY_BACKOFF_SECONDS[Math.min(job.attempts - 1, RETRY_BACKOFF_SECONDS.length - 1)]
    job.lastError = String(error?.message || 'Email delivery failed').slice(0, 500)
    if (job.attempts >= maxAttempts) {
      job.status = 'failed'
    } else {
      job.status = 'pending'
      job.nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000)
    }
    await job.save()
    emitAdminEmailUpdate({ jobId: String(job._id), status: job.status })
    return { delivered: false, error: job.lastError, status: job.status }
  }
}

async function enqueueEmail({
  to,
  replyTo = '',
  subject,
  text = '',
  html = '',
  attachments = [],
  category = 'general',
  refId = '',
  maxAttempts = 4,
}) {
  if (!to || !subject) return null
  if (mongoose.connection.readyState !== 1) {
    try {
      return await sendMailImmediate({ to, replyTo, subject, text, html, attachments })
    } catch (error) {
      console.error('Email delivery failed:', error.message)
      return null
    }
  }

  const job = await EmailJob.create({
    to,
    replyTo,
    subject,
    text,
    html,
    category,
    refId: String(refId || ''),
    attachments,
    status: 'pending',
    attempts: 0,
    maxAttempts,
    nextAttemptAt: new Date(),
  })
  return deliverEmailJob(job)
}

async function processEmailQueue({ limit = 25 } = {}) {
  if (mongoose.connection.readyState !== 1) return { processed: 0, sent: 0, failed: 0 }
  const now = new Date()
  const dueJobs = await EmailJob.find({
    status: 'pending',
    nextAttemptAt: { $lte: now },
  })
    .sort({ nextAttemptAt: 1 })
    .limit(limit)

  let sent = 0
  let failed = 0
  for (const job of dueJobs) {
    const res = await deliverEmailJob(job)
    if (res?.delivered) sent += 1
    else if (job.status === 'failed') failed += 1
  }
  return { processed: dueJobs.length, sent, failed }
}

function startEmailQueueJob(intervalMs = 60 * 1000) {
  const timer = setInterval(() => {
    processEmailQueue().catch((error) => console.error('Email queue worker failed:', error.message))
  }, intervalMs)
  timer.unref()
  return timer
}

async function sendMailSafe({
  to,
  replyTo = '',
  subject,
  text = '',
  html = '',
  attachments = [],
  category = 'general',
  refId = '',
}) {
  try {
    return await enqueueEmail({ to, replyTo, subject, text, html, attachments, category, refId })
  } catch (error) {
    console.error('Email enqueue failed:', error.message)
    return null
  }
}

async function sendBookingConfirmationEmail(booking, event, tickets = [], subjectOverride = '', noteOverride = '') {
  if (!booking?.email || !event) return null
  const primaryTicket = Array.isArray(tickets) && tickets.length ? tickets[0] : null
  let attachments = []
  let qrCid = ''
  if (primaryTicket?.ticketCode) {
    try {
      const payload = buildInlineQrPayload(primaryTicket, booking)
      const qrBuf = await QRCode.toBuffer(payload, { width: 280, margin: 1 })
      qrCid = `qr-${primaryTicket.ticketCode}@tickety`
      attachments = [
        {
          filename: `${primaryTicket.ticketCode}.png`,
          contentBase64: qrBuf.toString('base64'),
          contentType: 'image/png',
          cid: qrCid,
        },
      ]
    } catch {
      attachments = []
      qrCid = ''
    }
  }

  const subject = subjectOverride || 'Your Tickety booking is confirmed'
  const intro =
    noteOverride || 'Your booking is confirmed. Present your QR ticket stub below at the venue entry gate.'
  const venueText = [booking.venue || event.venue, event.city, event.state].filter(Boolean).join(', ')
  const clientUrl = getClientBaseUrl()
  const bookingUrl = `${clientUrl}/bookings/${encodeURIComponent(booking.bookingRef)}`

  const html = buildBrandedEmail({
    eyebrow: 'TICKETY · BOOKING STUB',
    title: event.title || 'Event Booking',
    preheader: `${booking.bookingRef} · ${formatIstDate(event.startDate)}`,
    intro,
    badgeText: String(booking.bookingStatus || 'confirmed').replaceAll('_', ' '),
    badgeColor: '#00796B',
    details: [
      { label: 'Booking ID', value: booking.bookingRef },
      { label: 'Event date', value: formatIstDate(event.startDate) },
      { label: 'Venue', value: venueText || 'Venue TBD' },
      { label: 'Passes', value: `${booking.quantity || 1} × ${booking.packageName || 'Standard'}` },
      { label: 'Total amount', value: formatInr(booking.totalAmount) },
      { label: 'Paid', value: formatInr(booking.advancePaid) },
      ...(Number(booking.remainingAmount || 0) > 0
        ? [{ label: 'Balance due', value: formatInr(booking.remainingAmount) }]
        : []),
    ],
    qrCid,
    qrTicketCode: primaryTicket?.ticketCode || '',
    ctaLabel: 'View Ticket & GST Invoice',
    ctaUrl: bookingUrl,
  })

  const text = `${intro}\n\nBooking ID: ${booking.bookingRef}\nEvent: ${event.title}\nDate: ${formatIstDate(event.startDate)}\nVenue: ${venueText || 'Venue TBD'}\nTotal: INR ${booking.totalAmount}\nAdvance paid: INR ${booking.advancePaid}\nRemaining: INR ${booking.remainingAmount}\nStatus: ${booking.bookingStatus}${primaryTicket ? `\nTicket Code: ${primaryTicket.ticketCode}` : ''}\nView booking: ${bookingUrl}`

  return sendMailSafe({
    to: booking.email,
    subject,
    text,
    html,
    attachments,
    category: 'booking_confirmation',
    refId: booking.bookingRef,
  })
}

async function sendBookingEmail(booking, event, subject, note, tickets = []) {
  return sendBookingConfirmationEmail(booking, event, tickets, subject, note)
}

async function sendBookingReminderEmail(booking, event, hoursBefore = 24) {
  if (!booking?.email || !event) return null
  const isFinal = Number(hoursBefore) <= 4
  const subject = isFinal
    ? `Starting in ${hoursBefore} hours: ${event.title}`
    : `Reminder (${hoursBefore}h): ${event.title} is tomorrow`
  const intro = isFinal
    ? `Doors open soon for ${event.title}. Have your QR ticket ready at check-in.`
    : `Your event ${event.title} starts in about ${hoursBefore} hours. Here is a quick reminder with venue and pass details.`
  const venueText = [booking.venue || event.venue, event.city, event.state].filter(Boolean).join(', ')
  const clientUrl = getClientBaseUrl()
  const bookingUrl = `${clientUrl}/bookings/${encodeURIComponent(booking.bookingRef)}`

  const html = buildBrandedEmail({
    eyebrow: isFinal ? 'FINAL ENTRY REMINDER' : 'UPCOMING EVENT REMINDER',
    title: event.title,
    preheader: `${formatIstDate(event.startDate)} · ${venueText}`,
    intro,
    badgeText: isFinal ? `${hoursBefore}h to go` : 'Tomorrow',
    badgeColor: '#F4A300',
    details: [
      { label: 'Booking ID', value: booking.bookingRef },
      { label: 'Start time', value: formatIstDate(event.startDate) },
      { label: 'Venue', value: venueText || 'Venue TBD' },
      { label: 'Passes', value: `${booking.quantity || 1} × ${booking.packageName || 'Standard'}` },
    ],
    ctaLabel: 'Open My Tickets',
    ctaUrl: bookingUrl,
  })

  const text = `${intro}\n\nBooking ID: ${booking.bookingRef}\nEvent: ${event.title}\nDate: ${formatIstDate(event.startDate)}\nVenue: ${venueText || 'Venue TBD'}\nOpen tickets: ${bookingUrl}`

  return sendMailSafe({
    to: booking.email,
    subject,
    text,
    html,
    category: isFinal ? 'reminder_2h' : 'reminder_24h',
    refId: booking.bookingRef,
  })
}

async function sendBookingCancellationEmail(booking, event, { reason = '', refundAmount = 0, refundPercent = 0, statusLabel = 'Cancelled' } = {}) {
  if (!booking?.email || !event) return null
  const subject = `Booking cancelled: ${event.title} (${booking.bookingRef})`
  const intro =
    refundAmount > 0
      ? `Your booking for ${event.title} has been cancelled. Eligible refund: ${formatInr(refundAmount)} (${refundPercent}%).`
      : `Your booking for ${event.title} has been cancelled.`
  const html = buildBrandedEmail({
    eyebrow: 'TICKETY · CANCELLATION',
    title: event.title,
    intro,
    badgeText: statusLabel,
    badgeColor: '#C2185B',
    details: [
      { label: 'Booking ID', value: booking.bookingRef },
      { label: 'Status', value: booking.bookingStatus },
      ...(reason ? [{ label: 'Reason', value: reason }] : []),
      ...(refundAmount > 0 ? [{ label: 'Eligible refund', value: formatInr(refundAmount) }] : []),
    ],
    ctaLabel: 'View Booking Status',
    ctaUrl: `${getClientBaseUrl()}/bookings/${encodeURIComponent(booking.bookingRef)}`,
  })
  const text = `${intro}\n\nBooking ID: ${booking.bookingRef}\nStatus: ${booking.bookingStatus}${reason ? `\nReason: ${reason}` : ''}`
  return sendMailSafe({
    to: booking.email,
    subject,
    text,
    html,
    category: 'cancellation',
    refId: booking.bookingRef,
  })
}

async function sendRefundProcessedEmail(booking, event, { refundAmount = 0, refundId = '' } = {}) {
  if (!booking?.email) return null
  const title = event?.title || 'Tickety Order'
  const subject = `Refund processed (${formatInr(refundAmount)}): ${booking.bookingRef}`
  const intro = `Your refund of ${formatInr(refundAmount)} for ${title} has been processed. Funds typically settle within 5-7 business days depending on your bank or UPI provider.`
  const html = buildBrandedEmail({
    eyebrow: 'TICKETY · REFUND CONFIRMATION',
    title,
    intro,
    badgeText: 'Refunded',
    badgeColor: '#00796B',
    details: [
      { label: 'Booking ID', value: booking.bookingRef },
      { label: 'Refund amount', value: formatInr(refundAmount) },
      ...(refundId ? [{ label: 'Gateway reference', value: refundId }] : []),
      { label: 'Payment status', value: 'Refunded' },
    ],
    ctaLabel: 'View Payment History',
    ctaUrl: `${getClientBaseUrl()}/payments`,
  })
  const text = `${intro}\n\nBooking ID: ${booking.bookingRef}\nRefund Amount: INR ${refundAmount}${refundId ? `\nReference: ${refundId}` : ''}`
  return sendMailSafe({
    to: booking.email,
    subject,
    text,
    html,
    category: 'refund',
    refId: booking.bookingRef,
  })
}

async function sendEventApprovalEmail(organizer, event, { approved = true, reason = '' } = {}) {
  if (!organizer?.email || !event) return null
  const subject = approved
    ? `Event approved: "${event.title}" is now approved on Tickety`
    : `Moderation update for "${event.title}"`
  const intro = approved
    ? `Good news ${organizer.name || ''}! Your event "${event.title}" passed Tickety moderation and is approved for attendees.`
    : `Your event "${event.title}" could not be published or was taken down by moderation.${reason ? ` Reason: ${reason}` : ''}`
  const html = buildBrandedEmail({
    eyebrow: 'ORGANIZER MODERATION UPDATE',
    title: event.title,
    intro: intro.trim(),
    badgeText: approved ? 'Approved' : 'Action required',
    badgeColor: approved ? '#00796B' : '#C2185B',
    details: [
      { label: 'Event ID', value: event.publicId || String(event._id) },
      { label: 'Approval status', value: event.approvalStatus },
      { label: 'Lifecycle status', value: event.status },
      ...(reason ? [{ label: 'Moderator note', value: reason }] : []),
    ],
    ctaLabel: 'Open Organizer Workspace',
    ctaUrl: `${getClientBaseUrl()}/events/${event._id}`,
  })
  const text = `${intro.trim()}\n\nEvent: ${event.title}\nApproval Status: ${event.approvalStatus}${reason ? `\nReason: ${reason}` : ''}`
  return sendMailSafe({
    to: organizer.email,
    subject,
    text,
    html,
    category: 'event_approval',
    refId: event.publicId || String(event._id),
  })
}

function isEmailDeliveryConfigured() {
  return Boolean(customTransport || process.env.RESEND_API_KEY || getMailer())
}

async function verifyEmailTransport() {
  if (customTransport) return { verified: true, provider: 'custom' }
  if (process.env.RESEND_API_KEY) return { verified: true, provider: 'resend' }
  const mailer = getMailer()
  if (!mailer) return { verified: false, provider: 'none' }
  await mailer.verify()
  return { verified: true, provider: 'smtp' }
}

function buildAuthCodeEmail({
  eyebrow = 'TICKETY ACCOUNT',
  title,
  preheader = '',
  intro = '',
  badgeText = '6-digit code',
  badgeColor = '#1E1B4B',
  code,
  expiresText = '10 minutes',
  ctaLabel = '',
  ctaUrl = '',
  footerNote = 'If you did not request this code, you can safely ignore this email.',
}) {
  return buildBrandedEmail({
    eyebrow,
    title,
    preheader: preheader || `Code: ${code}`,
    intro,
    badgeText,
    badgeColor,
    details: [
      { label: 'One-time code', value: String(code || '') },
      { label: 'Valid for', value: expiresText },
    ],
    ctaLabel,
    ctaUrl,
    footerNote,
  })
}

module.exports = {
  buildAuthCodeEmail,
  buildBrandedEmail,
  deliverEmailJob,
  enqueueEmail,
  isEmailDeliveryConfigured,
  processEmailQueue,
  sendBookingCancellationEmail,
  sendBookingConfirmationEmail,
  sendBookingEmail,
  sendBookingReminderEmail,
  sendEventApprovalEmail,
  sendMailImmediate,
  sendMailSafe,
  sendRefundProcessedEmail,
  setMailTransportOverride,
  startEmailQueueJob,
  verifyEmailTransport,
}
