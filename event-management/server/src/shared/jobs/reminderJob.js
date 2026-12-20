const { Booking } = require('../../modules/bookings/model')
const { Event } = require('../../modules/events/model')
const { notify } = require('../../modules/notifications/service')
const { sendBookingReminderEmail } = require('../utils/mailer')

async function sendUpcomingEventReminders(windowHours = 24) {
  const hours = Number(windowHours) || 24
  const isFinalWindow = hours <= 4
  const sentField = isFinalWindow ? 'reminder2hSentAt' : 'reminderSentAt'

  const now = new Date()
  const cutoff = new Date(now.getTime() + hours * 60 * 60 * 1000)

  const upcomingEvents = await Event.find({
    status: { $in: ['published', 'live'] },
    startDate: { $gt: now, $lte: cutoff },
  })
    .select('_id title startDate venue city state publicId')
    .lean()

  if (!upcomingEvents.length) return 0

  const eventMap = new Map(upcomingEvents.map((ev) => [String(ev._id), ev]))
  const bookings = await Booking.find({
    event: { $in: upcomingEvents.map((ev) => ev._id) },
    bookingStatus: 'confirmed',
    [sentField]: null,
  })
    .populate({ path: 'customer', select: 'notificationPreferences' })
    .limit(100)

  let sentCount = 0
  for (const booking of bookings) {
    const claimed = await Booking.findOneAndUpdate(
      { _id: booking._id, [sentField]: null },
      { $set: { [sentField]: now } },
      { new: true },
    )
    if (!claimed) continue

    const ev = eventMap.get(String(booking.event))
    if (!ev) continue

    const emailRemindersEnabled = booking.customer?.notificationPreferences?.emailReminders !== false
    if (emailRemindersEnabled && booking.email) {
      await sendBookingReminderEmail(booking, ev, hours).catch(() => {})
    }

    if (booking.customer?._id || booking.customer) {
      const title = isFinalWindow ? 'Event starts in 2 hours' : 'Upcoming event reminder'
      const body = isFinalWindow
        ? `${ev.title} starts soon at ${ev.venue || ev.city || 'the venue'}. Have your QR ticket ready.`
        : `${ev.title} starts soon (${new Date(ev.startDate).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Kolkata',
          })} IST).`
      await notify(
        booking.customer._id || booking.customer,
        title,
        body,
        'booking',
        `/bookings/${booking.bookingRef}`,
      ).catch(() => {})
    }

    sentCount += 1
  }

  return sentCount
}

function startReminderJob(intervalMs = 5 * 60 * 1000) {
  const timer = setInterval(() => {
    Promise.all([sendUpcomingEventReminders(24), sendUpcomingEventReminders(2)]).catch((error) =>
      console.error('Reminder job failed:', error.message),
    )
  }, intervalMs)
  timer.unref()
  return timer
}

module.exports = { sendUpcomingEventReminders, startReminderJob }
