const { Notification } = require('./model')
const { User } = require('../users/model')
const { emitUserNotification } = require('../../shared/realtime/socket')
const { paged } = require('../../shared/utils/pagination')
const { AppError } = require('../../shared/utils/http')

async function notify(recipient, title, message, type = 'system', link = '') {
  if (!recipient) return null
  const userPrefs = await User.findById(recipient).select('notificationPreferences').lean()
  if (userPrefs?.notificationPreferences?.inApp === false) return null

  const created = await Notification.create({ recipient, title, message, type, link })
  emitUserNotification(recipient, created.toObject ? created.toObject() : created)
  return created
}

async function listNotifications(userId, query) {
  const result = await paged(Notification, { recipient: userId }, query, { createdAt: -1 })
  const unread = await Notification.countDocuments({ recipient: userId, readAt: null })
  return { ...result, unread }
}

async function markAllRead(userId) {
  await Notification.updateMany({ recipient: userId, readAt: null }, { $set: { readAt: new Date() } })
  return { read: true }
}

async function markOneRead(userId, notificationId) {
  const item = await Notification.findOneAndUpdate(
    { _id: notificationId, recipient: userId },
    { $set: { readAt: new Date() } },
    { new: true },
  )
  if (!item) throw new AppError('Notification not found.', 404)
  return item
}

async function getPreferences(userId) {
  const user = await User.findById(userId).select('notificationPreferences').lean()
  const prefs = user?.notificationPreferences || {}
  return {
    inApp: prefs.inApp !== false,
    emailBooking: prefs.emailBooking !== false,
    emailPayment: prefs.emailPayment !== false,
    emailReminders: prefs.emailReminders !== false,
  }
}

async function updatePreferences(userId, body) {
  const current = await getPreferences(userId)
  const next = {
    inApp: body.inApp !== undefined ? Boolean(body.inApp) : current.inApp,
    emailBooking: body.emailBooking !== undefined ? Boolean(body.emailBooking) : current.emailBooking,
    emailPayment: body.emailPayment !== undefined ? Boolean(body.emailPayment) : current.emailPayment,
    emailReminders:
      body.emailReminders !== undefined ? Boolean(body.emailReminders) : current.emailReminders,
  }
  await User.updateOne({ _id: userId }, { $set: { notificationPreferences: next } })
  return next
}

module.exports = {
  notify,
  listNotifications,
  markAllRead,
  markOneRead,
  getPreferences,
  updatePreferences,
}
