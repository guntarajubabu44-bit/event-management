const { createHash, createHmac, randomBytes, timingSafeEqual } = require('crypto')
const jwt = require('jsonwebtoken')
const QRCode = require('qrcode')
const PDFDocument = require('pdfkit')
const { Attendee, Ticket } = require('./model')
const { Event } = require('../events/model')
const { Booking, Counter } = require('../bookings/model')
const { recordAuditLog } = require('../admin/audit')
const { getJwtSecret } = require('../../shared/config/env')
const { emitEventUpdate, emitCheckinCreated } = require('../../shared/realtime/socket')
const { AppError } = require('../../shared/utils/http')
const { sendMailSafe } = require('../../shared/utils/mailer')
const { buildDateRange, escapeRegex, paged } = require('../../shared/utils/pagination')

function signTicketQrToken(ticket) {
  const bookingId = String(ticket.booking?._id || ticket.booking || '')
  const orderId = String(ticket.order?._id || ticket.order || '')
  const eventId = String(ticket.event?._id || ticket.event || '')
  return jwt.sign(
    {
      t: ticket.ticketCode,
      b: bookingId,
      ...(orderId ? { o: orderId } : {}),
      e: eventId,
    },
    getJwtSecret(),
    { expiresIn: '365d' },
  )
}

function signTicketQrPayload(ticket) {
  const bookingId = String(ticket.booking?._id || ticket.booking || '')
  const eventId = String(ticket.event?._id || ticket.event || '')
  const body = `${ticket.ticketCode}|${bookingId}|${eventId}`
  const sig = createHmac('sha256', getJwtSecret()).update(body).digest('hex').slice(0, 24)
  const payload = JSON.stringify({
    t: ticket.ticketCode,
    b: ticket.booking?.bookingRef || bookingId,
    e: eventId,
    sig,
  })
  return { qrPayload: payload, qrSignature: sig, qrToken: ticket.qrToken || signTicketQrToken(ticket) }
}

async function issueTicketsForBooking(booking, order = null) {
  const existing = await Ticket.countDocuments({ booking: booking._id, status: { $ne: 'cancelled' } })
  const targetQty = Number(booking.quantity || 1)
  if (existing >= targetQty) return []

  const expandedTiers = []
  if (order?.items?.length) {
    for (const item of order.items) {
      const qty = Math.max(1, Number(item.quantity || 1))
      for (let k = 0; k < qty; k += 1) {
        expandedTiers.push({
          ticketType: item.ticketType || null,
          packageName: item.name || booking.packageName || 'Standard',
        })
      }
    }
  }

  const toCreate = []
  for (let i = existing; i < targetQty; i += 1) {
    const ticketCode = `TCK-${randomBytes(4).toString('hex').toUpperCase()}-${i + 1}`
    const tierInfo = expandedTiers[i] || {
      ticketType: null,
      packageName: booking.packageName || 'Standard',
    }
    const baseTicket = {
      ticketCode,
      booking: booking._id,
      order: order?._id || booking.order || null,
      ticketType: tierInfo.ticketType,
      event: booking.event,
      customer: booking.customer || undefined,
      holderName: booking.name,
      holderEmail: booking.email,
      packageName: tierInfo.packageName,
      status: 'valid',
    }
    baseTicket.qrToken = signTicketQrToken(baseTicket)
    toCreate.push(baseTicket)
  }
  if (!toCreate.length) return []
  return Ticket.insertMany(toCreate)
}

async function cancelTicketsForBooking(bookingId) {
  await Ticket.updateMany(
    { booking: bookingId, status: { $ne: 'cancelled' } },
    { $set: { status: 'cancelled' } },
  )
}

async function listCustomerTickets(user, query) {
  const filter = { customer: user._id }
  if (query.scope === 'upcoming' || query.scope === 'past') {
    const now = new Date()
    const eventFilter =
      query.scope === 'upcoming'
        ? { endDate: { $gte: now }, status: { $nin: ['cancelled', 'archived', 'completed'] } }
        : { $or: [{ endDate: { $lt: now } }, { status: { $in: ['completed', 'cancelled', 'archived'] } }] }
    const matchingEventIds = await Event.find(eventFilter).distinct('_id')
    filter.event = { $in: matchingEventIds }
  }
  const result = await paged(Ticket, filter, query, { createdAt: -1 })
  const populated = await Ticket.populate(result.data, [
    { path: 'event', select: 'title startDate endDate city state venue location publicId status cancellationPolicy' },
    { path: 'booking', select: 'bookingRef bookingStatus paymentStatus totalAmount advancePaid remainingAmount cancellationReason' },
  ])
  const data = await Promise.all(
    populated.map(async (item) => {
      const obj = item.toObject ? item.toObject() : { ...item }
      const { qrPayload, qrSignature, qrToken } = signTicketQrPayload(obj)
      const qrDataUrl = await QRCode.toDataURL(qrPayload, {
        width: 220,
        margin: 1,
        color: { dark: '#1E1B4B', light: '#FAFAFC' },
      })
      return { ...obj, qrPayload, qrSignature, qrToken, qrDataUrl }
    }),
  )
  return { data, pagination: result.pagination }
}

async function generateTicketPdf(ticketCode, user) {
  const ticket = await Ticket.findOne({ ticketCode }).populate([
    { path: 'event', select: 'title startDate endDate city state venue location publicId cancellationPolicy owner' },
    { path: 'booking', select: 'bookingRef bookingStatus paymentStatus totalAmount advancePaid remainingAmount quantity packageName' },
  ])
  if (!ticket) throw new AppError('Ticket not found.', 404)

  const isCustomer = ticket.customer && String(ticket.customer) === String(user._id)
  const isOwner = ticket.event?.owner && String(ticket.event.owner) === String(user._id)
  if (user.role !== 'admin' && !isCustomer && !isOwner) {
    const ownsBooking = await Booking.exists({ _id: ticket.booking?._id, customer: user._id })
    if (!ownsBooking) throw new AppError('You do not have permission to download this ticket.', 403)
  }

  const { qrPayload, qrSignature } = signTicketQrPayload(ticket)
  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    width: 180,
    margin: 1,
    color: { dark: '#1E1B4B', light: '#FFFFFF' },
  })

  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', layout: 'landscape', margin: 28 })
    const chunks = []
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    // Ink Indigo header strip
    doc.rect(0, 0, doc.page.width, 64).fill('#1E1B4B')
    doc.rect(0, 64, doc.page.width, 6).fill('#F4A300')

    doc.fillColor('#F4A300').fontSize(9).text('TICKETY · ADMIT PASS', 28, 16)
    doc.fillColor('#FAFAFC').fontSize(18).text(ticket.event?.title || 'Event Pass', 28, 30, { width: 340 })

    // Left main details
    doc.fillColor('#1E1B4B').fontSize(10).text(`TICKET CODE: ${ticket.ticketCode}`, 28, 92)
    doc.fontSize(10).text(`BOOKING REF: ${ticket.booking?.bookingRef || '—'}`, 28, 108)
    doc.fontSize(11).text(`GUEST: ${ticket.holderName}`, 28, 130)
    doc.fontSize(9).fillColor('#524F7A').text(`${ticket.holderEmail} · Package: ${ticket.packageName || 'Standard'}`, 28, 146)

    const whenText = ticket.event?.startDate
      ? new Date(ticket.event.startDate).toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Kolkata',
        })
      : 'Schedule TBD'
    const whereText = [ticket.event?.venue, ticket.event?.location, ticket.event?.city, ticket.event?.state]
      .filter(Boolean)
      .join(', ')

    doc.fillColor('#1E1B4B').fontSize(10).text(`WHEN: ${whenText} IST`, 28, 174)
    doc.fontSize(10).text(`WHERE: ${whereText || 'Venue TBD'}`, 28, 192, { width: 330 })
    doc.fontSize(9).fillColor('#00796B').text(
      `STATUS: ${String(ticket.status || 'valid').toUpperCase()} · BOOKING: ${String(ticket.booking?.bookingStatus || 'confirmed').toUpperCase()}`,
      28,
      230,
    )
    doc.fontSize(8).fillColor('#524F7A').text(
      `TOTAL: INR ${Number(ticket.booking?.totalAmount || 0).toLocaleString('en-IN')} · SIGNATURE: ${qrSignature}`,
      28,
      248,
    )

    // Perforated tear divider & right stub with signed QR
    const dividerX = doc.page.width - 176
    doc.save()
    doc.dash(4, { space: 4 })
    doc.moveTo(dividerX, 78).lineTo(dividerX, doc.page.height - 22).strokeColor('#C9C5E3').stroke()
    doc.restore()

    doc.image(qrBuffer, dividerX + 20, 90, { width: 128, height: 128 })
    doc.fillColor('#1E1B4B').fontSize(8).text('SCAN AT ENTRY GATE', dividerX + 20, 226, {
      width: 128,
      align: 'center',
    })
    doc.fillColor('#C2185B').fontSize(8).text(ticket.ticketCode, dividerX + 20, 240, {
      width: 128,
      align: 'center',
    })

    doc.end()
  })

  return { buffer, filename: `${ticket.ticketCode}.pdf` }
}

function resolveScopedEventFilter(eventId, user) {
  if (user.role === 'admin') return { _id: eventId }
  if (user.role === 'staff') {
    if (!user.staffEmployer) return { _id: null }
    return { _id: eventId, owner: user.staffEmployer }
  }
  return { _id: eventId, owner: user._id }
}

function parseTicketInput(rawInput) {
  const trimmed = String(rawInput || '').trim()
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed?.t) return { ticketCode: String(parsed.t), qrSig: String(parsed.sig || '') }
    } catch {
      // Fallback to treating raw string as ticketCode
    }
  }
  if (trimmed.split('.').length === 3) {
    try {
      const decoded = jwt.verify(trimmed, getJwtSecret())
      if (decoded?.t) return { ticketCode: String(decoded.t), qrSig: '' }
    } catch {
      throw new AppError('Invalid or tampered QR ticket signature.', 400)
    }
  }
  return { ticketCode: trimmed, qrSig: '' }
}

async function lookupTicket(rawInput, user) {
  const { ticketCode, qrSig } = parseTicketInput(rawInput)
  const ticket = await Ticket.findOne({ ticketCode }).populate([
    { path: 'event', select: 'title startDate city venue status publicId owner' },
    { path: 'booking', select: 'bookingRef bookingStatus paymentStatus quantity totalAmount' },
  ])
  if (!ticket) throw new AppError('Ticket not found.', 404)
  const event = await Event.findOne(resolveScopedEventFilter(ticket.event?._id || ticket.event, user))
  if (!event) throw new AppError('Ticket not found.', 404)

  const expected = signTicketQrPayload(ticket)
  let signatureValid = true
  if (qrSig) {
    signatureValid =
      qrSig.length === expected.qrSignature.length &&
      timingSafeEqual(Buffer.from(qrSig), Buffer.from(expected.qrSignature))
    if (!signatureValid) throw new AppError('Invalid or tampered QR ticket signature.', 400)
  }

  return {
    ...ticket.toObject(),
    qrSignature: expected.qrSignature,
    signatureValid,
  }
}

async function checkInTicket(rawInput, user) {
  const { ticketCode, qrSig } = parseTicketInput(rawInput)
  const ticket = await Ticket.findOne({ ticketCode })
  if (!ticket) throw new AppError('Ticket not found.', 404)
  const event = await Event.findOne(resolveScopedEventFilter(ticket.event, user))
  if (!event) throw new AppError('Ticket not found.', 404)
  if (qrSig) {
    const expected = signTicketQrPayload(ticket)
    const validSig =
      qrSig.length === expected.qrSignature.length &&
      timingSafeEqual(Buffer.from(qrSig), Buffer.from(expected.qrSignature))
    if (!validSig) throw new AppError('Invalid QR signature for this ticket.', 400)
  }
  if (!['published', 'ongoing'].includes(event.status)) {
    throw new AppError('Check-in is only available for published or ongoing events.', 400)
  }
  if (ticket.status === 'cancelled') {
    throw new AppError('Cancelled tickets cannot be checked in.', 409)
  }
  if (ticket.status === 'checked_in') {
    const checkedAt = ticket.checkedInAt || ticket.updatedAt || new Date()
    return {
      ticket: { ...ticket.toObject(), alreadyCheckedIn: true },
      message: `Already checked in at ${new Date(checkedAt).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
      })}.`,
    }
  }
  const updated = await Ticket.findOneAndUpdate(
    { _id: ticket._id, status: 'valid' },
    { $set: { status: 'checked_in', checkedInAt: new Date(), checkedInBy: user._id } },
    { new: true },
  )
  if (!updated) {
    const refreshed = await Ticket.findById(ticket._id)
    return {
      ticket: { ...refreshed.toObject(), alreadyCheckedIn: true },
      message: `Already checked in at ${new Date(refreshed.checkedInAt || new Date()).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
      })}.`,
    }
  }
  await emitEventUpdate(ticket.event)
  emitCheckinCreated({
    eventId: String(ticket.event),
    organizerId: String(event.owner),
    eventTitle: event.title,
    ticketCode: updated.ticketCode,
    attendeeName: updated.holderName,
    packageName: updated.packageName || 'Standard',
    checkedInAt: updated.checkedInAt,
    checkedInBy: String(user._id),
  })
  return {
    ticket: { ...updated.toObject(), alreadyCheckedIn: false },
    message: 'Ticket checked in.',
  }
}

async function undoTicketCheckIn(rawInput, user) {
  const { ticketCode } = parseTicketInput(rawInput)
  const ticket = await Ticket.findOne({ ticketCode })
  if (!ticket) throw new AppError('Ticket not found.', 404)
  const event = await Event.findOne(resolveScopedEventFilter(ticket.event, user))
  if (!event) throw new AppError('Ticket not found.', 404)
  if (ticket.status === 'cancelled') {
    throw new AppError('Cancelled tickets cannot be modified.', 409)
  }
  ticket.status = 'valid'
  ticket.checkedInAt = null
  ticket.checkedInBy = null
  await ticket.save()
  await recordAuditLog({
    actor: user,
    action: 'ticket.checkin.undo',
    targetType: 'Ticket',
    targetId: ticket.ticketCode,
  })
  await emitEventUpdate(ticket.event)
  return ticket
}

async function addAttendee(event, body) {
  const rsvpStatus = body.rsvpStatus || 'invited'
  if (['invited', 'confirmed'].includes(rsvpStatus)) {
    const count = await Attendee.countDocuments({
      event: event._id,
      rsvpStatus: { $in: ['invited', 'confirmed'] },
    })
    if (count >= event.capacity) throw new AppError('Event is at full capacity.', 400)
  }
  let created
  try {
    created = await Attendee.create({
      name: body.name,
      email: body.email?.toLowerCase(),
      phone: body.phone,
      rsvpStatus,
      owner: event.owner,
      event: event._id,
    })
  } catch (error) {
    if (error.code === 11000) throw new AppError('This email is already on the attendee list.', 409)
    throw error
  }

  let compTicket = null
  if (body.issueCompTicket && rsvpStatus === 'confirmed') {
    const decremented = await Event.findOneAndUpdate(
      { _id: event._id, availableSeats: { $gte: 1 } },
      { $inc: { availableSeats: -1 } },
      { new: true },
    )
    if (decremented) {
      const year = new Date().getFullYear()
      const counter = await Counter.findByIdAndUpdate(
        `booking-${year}`,
        { $inc: { sequence: 1 } },
        { new: true, upsert: true },
      )
      const phoneClean = /^(?:\+91[-\s]?)?[6-9]\d{9}$/.test(String(body.phone || '').trim())
        ? String(body.phone).trim().replace(/^\+91[-\s]?/, '')
        : '9999999999'
      const compBooking = await Booking.create({
        bookingRef: `EVT-${year}-${String(counter.sequence).padStart(6, '0')}`,
        accessTokenHash: createHash('sha256').update(randomBytes(24)).digest('hex'),
        organizer: event.owner,
        event: event._id,
        name: created.name,
        email: created.email,
        phone: phoneClean,
        quantity: 1,
        eventDate: event.startDate,
        venue: event.venue || '',
        packageName: 'Complimentary Pass',
        packagePrice: 0,
        totalAmount: 0,
        advanceAmount: 0,
        advancePaid: 0,
        remainingAmount: 0,
        bookingStatus: 'confirmed',
        paymentStatus: 'fully_paid',
        paymentMethod: 'cash',
      })
      const issued = await issueTicketsForBooking(compBooking)
      compTicket = issued?.[0] || null
      await emitEventUpdate(event._id)
    }
  }

  return compTicket
    ? { ...created.toObject(), ticketCode: compTicket.ticketCode, isCompTicket: true }
    : created
}

async function resendAttendeeTicket(attendee, actor) {
  const event = await Event.findById(attendee.event).select('title startDate venue location city')
  if (!event) throw new AppError('Event not found.', 404)

  const tickets = await Ticket.find({
    event: attendee.event,
    holderEmail: attendee.email.toLowerCase(),
    status: { $ne: 'cancelled' },
  })
    .select('ticketCode packageName status qrToken')
    .lean()

  const codesText = tickets.length
    ? `Ticket code(s): ${tickets.map((t) => `${t.ticketCode} (${t.packageName})`).join(', ')}`
    : `Guest list RSVP status: ${attendee.rsvpStatus}`

  await sendMailSafe({
    to: attendee.email,
    subject: `Your Tickety pass for ${event.title}`,
    text: [
      `Hi ${attendee.name},`,
      '',
      `Here are your pass details for ${event.title}:`,
      `When: ${new Date(event.startDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
      `Where: ${[event.venue, event.location, event.city].filter(Boolean).join(', ')}`,
      codesText,
      '',
      'Present your ticket code or QR pass at the entry desk.',
    ].join('\n'),
  })

  await recordAuditLog({
    actor,
    action: 'attendee.ticket.resent',
    targetType: 'Attendee',
    targetId: attendee._id,
    details: { email: attendee.email, ticketCount: tickets.length },
  })

  return {
    sent: true,
    email: attendee.email,
    ticketCodes: tickets.map((t) => t.ticketCode),
  }
}

async function listAttendees(eventId, user, query) {
  const filter = {
    event: eventId,
    ...(user.role === 'admin' ? {} : { owner: user._id }),
  }
  if (query.rsvpStatus) filter.rsvpStatus = String(query.rsvpStatus)
  if (query.checkedIn !== undefined) filter.checkedIn = query.checkedIn === 'true'
  if (typeof query.q === 'string' && query.q.trim()) {
    const expression = escapeRegex(query.q.trim())
    filter.$or = ['name', 'email'].map((field) => ({
      [field]: { $regex: expression, $options: 'i' },
    }))
  }
  return paged(Attendee, filter, query)
}

async function updateAttendee(attendee, body) {
  const nextRsvp = body.rsvpStatus
  if (
    nextRsvp &&
    ['invited', 'confirmed'].includes(nextRsvp) &&
    !['invited', 'confirmed'].includes(attendee.rsvpStatus)
  ) {
    const event = await Event.findById(attendee.event).select('capacity')
    const count = await Attendee.countDocuments({
      event: attendee.event,
      rsvpStatus: { $in: ['invited', 'confirmed'] },
    })
    if (event && count >= event.capacity) {
      throw new AppError('Event is at full capacity.', 400)
    }
  }
  for (const key of ['name', 'email', 'phone', 'rsvpStatus']) {
    if (body[key] !== undefined) {
      attendee[key] = key === 'email' ? body[key].toLowerCase() : body[key]
    }
  }
  await attendee.save()
  return attendee
}

async function checkInAttendee(attendee, user) {
  if (attendee.rsvpStatus !== 'confirmed') {
    throw new AppError('Only confirmed attendees can check in.', 400)
  }
  const event = await Event.findOne(
    user.role === 'admin' ? { _id: attendee.event } : { _id: attendee.event, owner: user._id },
  )
  if (!event || !['published', 'ongoing'].includes(event.status)) {
    throw new AppError('Check-in is only available for published or ongoing events.', 400)
  }

  if (attendee.checkedIn) {
    const checkedAt = attendee.checkedInAt || attendee.updatedAt || new Date()
    return {
      data: { ...attendee.toObject(), alreadyCheckedIn: true },
      message: `Already checked in at ${new Date(checkedAt).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
      })}.`,
    }
  }

  const updated = await Attendee.findOneAndUpdate(
    { _id: attendee._id, checkedIn: false },
    { $set: { checkedIn: true, checkedInAt: new Date() } },
    { new: true },
  )
  if (!updated) {
    const refreshed = await Attendee.findById(attendee._id)
    const checkedAt = refreshed?.checkedInAt || new Date()
    return {
      data: { ...refreshed.toObject(), alreadyCheckedIn: true },
      message: `Already checked in at ${new Date(checkedAt).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
      })}.`,
    }
  }

  await emitEventUpdate(attendee.event)
  emitCheckinCreated({
    eventId: String(attendee.event),
    organizerId: String(event.owner),
    eventTitle: event.title,
    ticketCode: '',
    attendeeName: updated.name,
    packageName: 'Guest List',
    checkedInAt: updated.checkedInAt,
    checkedInBy: String(user._id),
  })
  return {
    data: { ...updated.toObject(), alreadyCheckedIn: false },
    message: 'Attendee checked in.',
  }
}

async function undoAttendeeCheckIn(attendee, user) {
  const event = await Event.findOne(
    user.role === 'admin' ? { _id: attendee.event } : { _id: attendee.event, owner: user._id },
  )
  if (!event || !['published', 'ongoing'].includes(event.status)) {
    throw new AppError('Check-in is only available for published or ongoing events.', 400)
  }
  attendee.checkedIn = false
  attendee.checkedInAt = null
  await attendee.save()
  await recordAuditLog({
    actor: user,
    action: 'attendee.checkin.undo',
    targetType: 'Attendee',
    targetId: attendee._id,
  })
  await emitEventUpdate(attendee.event)
  return attendee
}

function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

async function exportAttendeesCsv(event, query = {}) {
  const filter = { event: event._id }
  if (query.rsvpStatus) filter.rsvpStatus = String(query.rsvpStatus)
  if (typeof query.q === 'string' && query.q.trim()) {
    const expression = escapeRegex(query.q.trim())
    filter.$or = ['name', 'email', 'phone'].map((key) => ({
      [key]: { $regex: expression, $options: 'i' },
    }))
  }
  const attendees = await Attendee.find(filter).sort({ createdAt: -1 }).lean()
  const headers = ['Name', 'Email', 'Phone', 'RSVP Status', 'Checked In', 'Checked In At']
  const rows = attendees.map((a) => [
    a.name,
    a.email,
    a.phone || '',
    a.rsvpStatus,
    a.checkedIn ? 'Yes' : 'No',
    a.checkedInAt ? new Date(a.checkedInAt).toISOString() : '',
  ])
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`
}

async function listAdminTickets(query = {}) {
  const filter = {}
  if (query.status && ['valid', 'checked_in', 'cancelled'].includes(String(query.status))) {
    filter.status = String(query.status)
  }
  if (query.eventId && /^[a-f0-9]{24}$/i.test(String(query.eventId))) {
    filter.event = String(query.eventId)
  }
  const dateRange = buildDateRange(query)
  if (dateRange) filter.createdAt = dateRange

  if (typeof query.search === 'string' && query.search.trim()) {
    const clean = escapeRegex(query.search.trim())
    const matchingBookings = await Booking.find({
      bookingRef: { $regex: clean, $options: 'i' },
    }).distinct('_id')
    const orClauses = ['ticketCode', 'holderName', 'holderEmail', 'packageName'].map((key) => ({
      [key]: { $regex: clean, $options: 'i' },
    }))
    if (matchingBookings.length) {
      orClauses.push({ booking: { $in: matchingBookings } })
    }
    filter.$or = orClauses
  }

  const [result, totalCount, validCount, checkedInCount, cancelledCount] = await Promise.all([
    paged(Ticket, filter, { limit: 15, ...query }, { createdAt: -1 }),
    Ticket.countDocuments(),
    Ticket.countDocuments({ status: 'valid' }),
    Ticket.countDocuments({ status: 'checked_in' }),
    Ticket.countDocuments({ status: 'cancelled' }),
  ])

  const populated = await Ticket.populate(result.data, [
    { path: 'event', select: 'title startDate city venue status publicId' },
    { path: 'booking', select: 'bookingRef bookingStatus paymentStatus totalAmount' },
    { path: 'checkedInBy', select: 'name email' },
  ])

  return {
    data: await Promise.all(
      populated.map(async (doc) => {
        const obj = doc.toObject()
        const signed = signTicketQrPayload(doc)
        const qrDataUrl = await QRCode.toDataURL(signed.qrPayload, {
          width: 220,
          margin: 1,
          color: { dark: '#1E1B4B', light: '#FAFAFC' },
        })
        return {
          ...obj,
          qrSignature: signed.qrSignature,
          qrPayload: signed.qrPayload,
          qrDataUrl,
        }
      }),
    ),
    pagination: result.pagination,
    summary: {
      total: totalCount,
      valid: validCount,
      checkedIn: checkedInCount,
      cancelled: cancelledCount,
    },
  }
}

async function cancelTicketByAdmin(rawInput, user) {
  const { ticketCode } = parseTicketInput(rawInput)
  const ticket = await Ticket.findOne({ ticketCode })
  if (!ticket) throw new AppError('Ticket not found.', 404)
  if (ticket.status === 'cancelled') {
    return ticket
  }
  ticket.status = 'cancelled'
  await ticket.save()
  await recordAuditLog({
    actor: user,
    action: 'ticket.cancelled',
    targetType: 'Ticket',
    targetId: ticket.ticketCode,
    details: { holderEmail: ticket.holderEmail, event: String(ticket.event) },
  })
  await emitEventUpdate(ticket.event)
  return ticket
}

module.exports = {
  issueTicketsForBooking,
  cancelTicketsForBooking,
  listCustomerTickets,
  listAdminTickets,
  cancelTicketByAdmin,
  generateTicketPdf,
  signTicketQrPayload,
  lookupTicket,
  checkInTicket,
  undoTicketCheckIn,
  addAttendee,
  listAttendees,
  exportAttendeesCsv,
  resendAttendeeTicket,
  updateAttendee,
  checkInAttendee,
  undoAttendeeCheckIn,
}
