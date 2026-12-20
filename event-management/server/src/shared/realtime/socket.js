const mongoose = require('mongoose')
const jwt = require('jsonwebtoken')
const { Server } = require('socket.io')
const { getJwtSecret } = require('../config/env')
const { buildCorsOptions } = require('../middleware/security')

let ioInstance = null

function extractSocketToken(socket) {
  const authToken = socket.handshake?.auth?.token
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim()
  }
  const authHeader = socket.handshake?.headers?.authorization
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim()
  }
  return ''
}

async function authorizeAndJoinEvent(socket, rawKey) {
  const key = String(rawKey || '').trim()
  if (!key) return { ok: false, error: 'Missing event identifier' }

  const userId = String(socket.user._id)
  const Event = mongoose.model('Event')
  const filter = mongoose.isValidObjectId(key)
    ? { _id: key }
    : { $or: [{ publicId: key }, { slug: key.toLowerCase() }] }
  const event = await Event.findOne(filter).select(
    '_id owner publicId slug status moderationStatus',
  )
  if (!event) return { ok: false, error: 'Event not found' }

  const isAdmin = socket.user.role === 'admin'
  const isOwner = String(event.owner) === userId
  const isEmployerStaff =
    socket.user.role === 'staff' &&
    socket.user.staffEmployer &&
    String(event.owner) === String(socket.user.staffEmployer)

  if (
    !isAdmin &&
    !isOwner &&
    !isEmployerStaff &&
    (!['published', 'live', 'ongoing'].includes(event.status) ||
      event.moderationStatus === 'taken_down')
  ) {
    return { ok: false, error: 'Event unavailable' }
  }

  const roomId = `event:${event._id}`
  socket.join(roomId)

  let opsJoined = false
  if (isAdmin || isOwner || isEmployerStaff) {
    socket.join(`${roomId}:ops`)
    opsJoined = true
  }

  return { ok: true, room: roomId, opsJoined, eventId: String(event._id) }
}

async function authorizeAndJoinRoom(socket, rawRoom) {
  const room = String(rawRoom || '').trim()
  if (!room) return { ok: false, error: 'Room name is required' }

  const userId = String(socket.user._id)
  const role = socket.user.role

  if (room === 'admin' || room === 'admin:metrics') {
    if (role !== 'admin') {
      return { ok: false, error: 'Unauthorized: admin role required' }
    }
    socket.join('admin')
    socket.join('admin:metrics')
    return { ok: true, room }
  }

  if (room.startsWith('user:')) {
    const targetId = room.slice('user:'.length).trim()
    if (!targetId || (targetId !== userId && role !== 'admin')) {
      return { ok: false, error: 'Unauthorized: cannot join another user room' }
    }
    socket.join(`user:${targetId}`)
    return { ok: true, room: `user:${targetId}` }
  }

  if (room.startsWith('organizer:')) {
    const targetOrgId = room.slice('organizer:'.length).trim()
    const isSelfOrg = (role === 'organizer' || role === 'admin') && targetOrgId === userId
    const isStaffOfOrg =
      role === 'staff' &&
      socket.user.staffEmployer &&
      String(socket.user.staffEmployer) === targetOrgId
    if (!targetOrgId || (role !== 'admin' && !isSelfOrg && !isStaffOfOrg)) {
      return { ok: false, error: 'Unauthorized: cannot join another organizer room' }
    }
    socket.join(`organizer:${targetOrgId}`)
    return { ok: true, room: `organizer:${targetOrgId}` }
  }

  if (room.startsWith('event:')) {
    const key = room.slice('event:'.length).replace(/:ops$/, '').trim()
    return authorizeAndJoinEvent(socket, key)
  }

  return { ok: false, error: 'Unsupported room channel' }
}

function initSocketServer(httpServer) {
  if (ioInstance) return ioInstance

  const io = new Server(httpServer, {
    cors: buildCorsOptions(),
  })

  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket)
      if (!token) return next(new Error('Authentication required'))

      const decoded = jwt.verify(token, getJwtSecret())
      if (decoded.type === 'refresh') return next(new Error('Invalid token type'))
      const expiresAt = Number(decoded.exp) * 1000
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        return next(new Error('Invalid or expired authentication token'))
      }

      const User = mongoose.model('User')
      const user = await User.findById(decoded.sub).select(
        '_id role isActive tokenVersion organizerStatus staffEmployer email name',
      )
      if (!user || !user.isActive || Number(user.tokenVersion || 0) !== Number(decoded.tv || 0)) {
        return next(new Error('Account session invalid or suspended'))
      }
      if (user.role === 'organizer' && user.organizerStatus !== 'approved') {
        return next(new Error('Organizer account awaiting approval'))
      }

      socket.user = user
      socket.data.authExpiresAt = expiresAt
      return next()
    } catch {
      return next(new Error('Invalid authentication token'))
    }
  })

  io.on('connection', (socket) => {
    const authExpiryTimer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.authExpiresAt - Date.now()),
    )
    authExpiryTimer.unref?.()
    socket.once('disconnect', () => clearTimeout(authExpiryTimer))

    const userId = String(socket.user._id)
    socket.join(`user:${userId}`)

    if (socket.user.role === 'organizer' || socket.user.role === 'admin') {
      socket.join(`organizer:${userId}`)
    } else if (socket.user.role === 'staff' && socket.user.staffEmployer) {
      socket.join(`organizer:${String(socket.user.staffEmployer)}`)
    }
    if (socket.user.role === 'admin') {
      socket.join('admin')
      socket.join('admin:metrics')
    }

    socket.on('room:join', async (rawRoom, ack) => {
      try {
        const res = await authorizeAndJoinRoom(socket, rawRoom)
        ack?.(res)
      } catch {
        ack?.({ ok: false, error: 'Unable to authorize room subscription' })
      }
    })

    socket.on('room:leave', (rawRoom) => {
      const room = String(rawRoom || '').trim()
      if (!room) return
      socket.leave(room)
      if (room.startsWith('event:') && !room.endsWith(':ops')) {
        socket.leave(`${room}:ops`)
      }
    })

    socket.on('event:join', async (rawEventKey, ack) => {
      try {
        const res = await authorizeAndJoinEvent(socket, rawEventKey)
        ack?.(res)
      } catch {
        ack?.({ ok: false, error: 'Unable to subscribe to event room' })
      }
    })

    socket.on('event:leave', (rawEventId) => {
      const key = String(rawEventId || '').trim()
      if (!key) return
      socket.leave(`event:${key}`)
      socket.leave(`event:${key}:ops`)
    })
  })

  ioInstance = io
  return io
}

function getIo() {
  return ioInstance
}

function closeSocketServer() {
  if (!ioInstance) return Promise.resolve()
  const closing = ioInstance
  ioInstance = null
  return new Promise((resolve) => closing.close(() => resolve()))
}

async function emitEventUpdate(eventId) {
  if (!ioInstance || !eventId) return
  try {
    const Event = mongoose.model('Event')
    const TicketType = mongoose.model('TicketType')
    const Booking = mongoose.model('Booking')
    const Payment = mongoose.model('Payment')
    const Ticket = mongoose.model('Ticket')
    const Attendee = mongoose.model('Attendee')

    const event = await Event.findById(eventId).select(
      '_id publicId slug owner availableSeats capacity status',
    )
    if (!event) return

    const tiers = await TicketType.find({ event: event._id, isActive: true })
      .sort({ sortOrder: 1 })
      .select('_id name price availableSeats heldCount soldCount')
      .lean()

    const roomId = `event:${event._id}`
    const availabilityPayload = {
      eventId: String(event._id),
      publicId: event.publicId,
      slug: event.slug || event.publicId,
      availableSeats: event.availableSeats,
      capacity: event.capacity,
      status: event.status,
      ticketTypes: tiers.map((t) => ({
        _id: String(t._id),
        name: t.name,
        price: t.price,
        availableSeats: t.availableSeats,
        heldCount: t.heldCount || 0,
        soldCount: t.soldCount || 0,
      })),
    }

    ioInstance.to(roomId).emit('event:seats', availabilityPayload)
    ioInstance.to(roomId).emit('ticket:availability', availabilityPayload)

    const activeBookingFilter = {
      event: event._id,
      bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] },
    }
    const bookingIds = await Booking.find(activeBookingFilter).distinct('_id')
    const [salesAgg, revenueAgg, checkedTickets, totalTickets, checkedAttendees] =
      await Promise.all([
        Booking.aggregate([
          { $match: activeBookingFilter },
          {
            $group: {
              _id: null,
              bookings: { $sum: 1 },
              ticketsSold: { $sum: '$quantity' },
            },
          },
        ]),
        Payment.aggregate([
          { $match: { booking: { $in: bookingIds }, status: 'verified' } },
          { $group: { _id: null, revenue: { $sum: '$amount' } } },
        ]),
        Ticket.countDocuments({ event: event._id, status: 'checked_in' }),
        Ticket.countDocuments({ event: event._id, status: { $ne: 'cancelled' } }),
        Attendee.countDocuments({ event: event._id, checkedIn: true }),
      ])

    const opsPayload = {
      eventId: String(event._id),
      publicId: event.publicId,
      availableSeats: event.availableSeats,
      capacity: event.capacity,
      totalBookings: salesAgg[0]?.bookings || 0,
      ticketsSold: salesAgg[0]?.ticketsSold || 0,
      revenue: revenueAgg[0]?.revenue || 0,
      checkedInCount: checkedTickets + checkedAttendees,
      checkedInTickets: checkedTickets,
      totalTickets,
    }

    ioInstance.to(`${roomId}:ops`).emit('event:metrics', opsPayload)
    ioInstance.to(`organizer:${event.owner}`).emit('event:metrics', opsPayload)
    emitAdminDashboardUpdate()
  } catch (err) {
    console.error('Socket event emission failed:', err.message)
  }
}

function emitOrderPaid(payload) {
  if (!ioInstance || !payload?.eventId) return
  try {
    const body = { ...payload, timestamp: payload.timestamp || new Date().toISOString() }
    ioInstance.to(`event:${String(payload.eventId)}`).emit('order:paid', body)
    if (payload.organizerId) {
      ioInstance.to(`organizer:${String(payload.organizerId)}`).emit('order:paid', body)
    }
    if (payload.customerId) {
      ioInstance.to(`user:${String(payload.customerId)}`).emit('order:paid', body)
    }
    ioInstance.to('admin').to('admin:metrics').emit('order:paid', body)
  } catch (err) {
    console.error('Socket order:paid emission failed:', err.message)
  }
}

function emitCheckinCreated(payload) {
  if (!ioInstance || !payload?.eventId) return
  try {
    const body = { ...payload, timestamp: payload.timestamp || new Date().toISOString() }
    ioInstance.to(`event:${String(payload.eventId)}:ops`).emit('checkin:created', body)
    if (payload.organizerId) {
      ioInstance.to(`organizer:${String(payload.organizerId)}`).emit('checkin:created', body)
    }
    ioInstance.to('admin').to('admin:metrics').emit('checkin:created', body)
  } catch (err) {
    console.error('Socket checkin:created emission failed:', err.message)
  }
}

function emitEventStatus(payload) {
  if (!ioInstance || !payload?.eventId) return
  try {
    const body = { ...payload, timestamp: payload.timestamp || new Date().toISOString() }
    ioInstance.to(`event:${String(payload.eventId)}`).emit('event:status', body)
    if (payload.organizerId) {
      ioInstance.to(`organizer:${String(payload.organizerId)}`).emit('event:status', body)
    }
    ioInstance.to('admin').to('admin:metrics').emit('event:status', body)
  } catch (err) {
    console.error('Socket event:status emission failed:', err.message)
  }
}

function emitUserNotification(userId, notification) {
  if (!ioInstance || !userId || !notification) return
  try {
    ioInstance.to(`user:${String(userId)}`).emit('notification:new', notification)
  } catch (err) {
    console.error('Socket notification emission failed:', err.message)
  }
}

function emitAdminDashboardUpdate(payload) {
  if (!ioInstance) return
  if (payload !== undefined) {
    ioInstance.to('admin').to('admin:metrics').emit('admin:metrics', payload)
  } else {
    ioInstance.to('admin').to('admin:metrics').emit('admin:metrics')
  }
}

function emitAdminSecurityUpdate(payload = {}) {
  if (!ioInstance) return
  try {
    ioInstance
      .to('admin')
      .to('admin:metrics')
      .emit('admin:security', {
        ...payload,
        timestamp: new Date().toISOString(),
      })
  } catch (err) {
    console.error('Socket admin:security emission failed:', err.message)
  }
}

function emitAdminEmailUpdate(payload = {}) {
  if (!ioInstance) return
  try {
    ioInstance
      .to('admin')
      .to('admin:metrics')
      .emit('admin:email', {
        ...payload,
        timestamp: new Date().toISOString(),
      })
  } catch (err) {
    console.error('Socket admin:email emission failed:', err.message)
  }
}

function emitNewBooking(payload) {
  if (!ioInstance || !payload) return
  try {
    const body = { ...payload, timestamp: payload.timestamp || new Date().toISOString() }
    ioInstance.to('admin').to('admin:metrics').emit('booking:new', body)
    if (payload.organizerId) {
      ioInstance.to(`organizer:${String(payload.organizerId)}`).emit('booking:new', body)
    }
  } catch (err) {
    console.error('Socket booking:new emission failed:', err.message)
  }
}

function emitBookingFulfillment(payload) {
  if (!ioInstance || !payload) return
  try {
    const body = { ...payload, timestamp: payload.timestamp || new Date().toISOString() }
    if (payload.customerId) {
      ioInstance.to(`user:${String(payload.customerId)}`).emit('booking:status', body)
    }
    if (payload.organizerId) {
      ioInstance.to(`organizer:${String(payload.organizerId)}`).emit('booking:status', body)
    }
    ioInstance.to('admin').to('admin:metrics').emit('booking:status', body)
  } catch (err) {
    console.error('Socket booking:status emission failed:', err.message)
  }
}

function emitSpecialsUpdated(payload = {}) {
  if (!ioInstance) return
  try {
    ioInstance.emit('specials:updated', { ...payload, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error('Socket specials:updated emission failed:', err.message)
  }
}

module.exports = {
  initSocketServer,
  getIo,
  closeSocketServer,
  emitEventUpdate,
  emitOrderPaid,
  emitCheckinCreated,
  emitEventStatus,
  emitAdminDashboardUpdate,
  emitAdminSecurityUpdate,
  emitAdminEmailUpdate,
  emitUserNotification,
  emitNewBooking,
  emitBookingFulfillment,
  emitSpecialsUpdated,
}
