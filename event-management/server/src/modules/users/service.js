const bcrypt = require('bcryptjs')
const { User } = require('./model')
const { RefreshToken } = require('../auth/model')
const { Booking } = require('../bookings/model')
const { Event } = require('../events/model')
const { Notification } = require('../notifications/model')
const { Payment } = require('../payments/model')
const { Ticket } = require('../tickets/model')
const { recordAuditLog } = require('../admin/audit')
const { clearSessionCookies } = require('../../shared/middleware/auth')
const { emitEventUpdate, emitAdminDashboardUpdate } = require('../../shared/realtime/socket')
const { AppError } = require('../../shared/utils/http')

const safeUserDto = (user, includePaymentAccounts = false) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  customerId: user.customerId || (user.role === 'customer' ? `CUS-${String(user._id).toUpperCase()}` : undefined),
  state: user.state,
  city: user.city,
  location: user.location,
  role: user.role,
  status: user.status || (user.isActive === false ? 'suspended' : 'active'),
  isActive: user.isActive !== false && user.status !== 'suspended',
  organizerStatus: user.organizerStatus,
  emailVerified: Boolean(user.emailVerified),
  marketingConsent: Boolean(user.marketingConsent),
  marketingConsentAt: user.marketingConsentAt || null,
  notificationPreferences: {
    inApp: user.notificationPreferences?.inApp !== false,
    emailBooking: user.notificationPreferences?.emailBooking !== false,
    emailPayment: user.notificationPreferences?.emailPayment !== false,
    emailReminders: user.notificationPreferences?.emailReminders !== false,
  },
  ...(includePaymentAccounts ? { paymentAccounts: user.paymentAccounts } : {}),
})

async function updateCurrentUser(user, body) {
  const updates = {}
  if (body.name !== undefined) {
    const cleanName = String(body.name).trim()
    if (cleanName.length >= 2) updates.name = cleanName.slice(0, 80)
  }
  if (body.phone !== undefined) {
    const normalized = String(body.phone).trim().replace(/^\+91[-\s]?/, '')
    if (normalized) updates.phone = normalized
  }

  if (body.marketingConsent !== undefined) {
    const consented = Boolean(body.marketingConsent)
    updates.marketingConsent = consented
    updates.marketingConsentAt = consented ? new Date() : null
  }

  if (body.notificationPreferences !== undefined) {
    const prev = user.notificationPreferences || {}
    const next = body.notificationPreferences || {}
    updates.notificationPreferences = {
      inApp: next.inApp !== undefined ? Boolean(next.inApp) : prev.inApp !== false,
      emailBooking:
        next.emailBooking !== undefined ? Boolean(next.emailBooking) : prev.emailBooking !== false,
      emailPayment:
        next.emailPayment !== undefined ? Boolean(next.emailPayment) : prev.emailPayment !== false,
      emailReminders:
        next.emailReminders !== undefined
          ? Boolean(next.emailReminders)
          : prev.emailReminders !== false,
    }
  }

  if (body.locationConsent !== undefined || body.location !== undefined) {
    if (user.role !== 'customer') throw new AppError('Only customers can manage their location.', 403)
    const consent = body.locationConsent ?? Boolean(user.location?.locationConsent)
    if (body.location && !consent) {
      throw new AppError('Location consent is required before saving location details.', 400)
    }
    if (!consent) {
      updates.location = { locationConsent: false, locationConsentAt: null, gps: {} }
    } else {
      const previous = user.location?.toObject?.() || user.location || {}
      const location = body.location || {}
      if (location.gps) {
        const latitude = Number(location.gps.latitude)
        const longitude = Number(location.gps.longitude)
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
          !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
          throw new AppError('Provide a valid latitude and longitude pair.', 400)
        }
      }
      updates.location = {
        country: location.country ?? previous.country,
        state: location.state ?? previous.state,
        district: location.district ?? previous.district,
        city: location.city ?? previous.city,
        area: location.area ?? previous.area,
        pincode: location.pincode ?? previous.pincode,
        locationConsent: true,
        locationConsentAt: previous.locationConsentAt || new Date(),
        gps: location.gps === null
          ? {}
          : location.gps
            ? { ...location.gps, capturedAt: new Date() }
            : previous.gps,
      }
    }
  }

  if (body.paymentAccounts !== undefined) {
    if (!['organizer', 'admin'].includes(user.role)) {
      throw new AppError('Only organizers can manage payment accounts.', 403)
    }
    if (!Array.isArray(body.paymentAccounts) || body.paymentAccounts.length > 5) {
      throw new AppError('Provide no more than five valid payment accounts.', 400)
    }
    for (const account of body.paymentAccounts) {
      if (
        !['upi', 'phonepe', 'googlepay', 'bank'].includes(account.provider) ||
        typeof account.value !== 'string' ||
        !account.value.trim() ||
        account.value.length > 160
      ) {
        throw new AppError('Payment account details are invalid.', 400)
      }
      if (account.provider === 'upi' && !/^[\w.-]{2,256}@[\w.-]{2,64}$/.test(account.value)) {
        throw new AppError('Enter a valid UPI ID.', 400)
      }
      if (
        account.provider === 'bank' &&
        account.details &&
        !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(
          account.details.split(/\s+/).find((part) => /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(part)) || '',
        )
      ) {
        throw new AppError('Enter a valid IFSC code in the bank details.', 400)
      }
    }
    updates.paymentAccounts = body.paymentAccounts
  }

  const updated = await User.findByIdAndUpdate(
    user._id,
    { $set: updates },
    { new: true, runValidators: true },
  )
  if (updates.location) emitAdminDashboardUpdate()
  return safeUserDto(updated, true)
}

async function deleteCurrentUserAccount(user, body, res) {
  const fullUser = await User.findById(user._id).select('+password')
  if (!fullUser) throw new AppError('Account not found.', 404)

  if (body.password && !(await bcrypt.compare(body.password, fullUser.password))) {
    throw new AppError('Incorrect password.', 401)
  }

  if (fullUser.role === 'organizer') {
    const activePaidEvents = await Booking.exists({
      organizer: fullUser._id,
      bookingStatus: { $in: ['confirmed', 'advance_paid', 'cancellation_requested'] },
      advancePaid: { $gt: 0 },
    })
    if (activePaidEvents) {
      throw new AppError(
        'Cannot delete organizer account while active paid bookings remain unresolved.',
        409,
      )
    }
  }

  // Cancel user's unpaid pending holds and restore seats cleanly
  const pendingHolds = await Booking.find({
    customer: fullUser._id,
    bookingStatus: { $in: ['pending', 'advance_pending'] },
    advancePaid: 0,
  })

  for (const hold of pendingHolds) {
    hold.bookingStatus = 'cancelled'
    hold.paymentStatus = 'failed'
    hold.cancellationReason = 'Customer account deleted'
    hold.holdExpiresAt = null
    hold.customer = null
    await hold.save()
    await Promise.all([
      Payment.updateMany(
        { booking: hold._id, status: { $in: ['pending', 'submitted'] } },
        { $set: { status: 'failed' } },
      ),
      Ticket.updateMany({ booking: hold._id }, { $set: { status: 'cancelled', customer: null } }),
      Event.updateOne({ _id: hold.event }, { $inc: { availableSeats: hold.quantity } }),
    ])
    await emitEventUpdate(hold.event)
  }

  await Promise.all([
    Booking.updateMany({ customer: fullUser._id }, { $set: { customer: null } }),
    Ticket.updateMany({ customer: fullUser._id }, { $set: { customer: null } }),
    RefreshToken.deleteMany({ user: fullUser._id }),
    Notification.deleteMany({ recipient: fullUser._id }),
    recordAuditLog({
      actor: fullUser,
      action: 'user.account.deleted',
      targetType: 'User',
      targetId: String(fullUser._id),
      details: { role: fullUser.role },
    }),
  ])

  await User.deleteOne({ _id: fullUser._id })
  clearSessionCookies(res)
  return { deleted: true }
}

module.exports = { safeUserDto, updateCurrentUser, deleteCurrentUserAccount }
