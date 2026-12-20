const { ok, asyncRoute } = require('../../shared/utils/http')
const service = require('./service')

const list = asyncRoute(async (req, res) => {
  const result = await service.listNotifications(req.user._id, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination, unread: result.unread })
})

const readAll = asyncRoute(async (req, res) => {
  const result = await service.markAllRead(req.user._id)
  return ok(res, result, 200, { message: 'Notifications marked as read.' })
})

const readOne = asyncRoute(async (req, res) => {
  const item = await service.markOneRead(req.user._id, req.params.id)
  return ok(res, item)
})

const getPreferences = asyncRoute(async (req, res) => {
  const prefs = await service.getPreferences(req.user._id)
  return ok(res, prefs)
})

const updatePreferences = asyncRoute(async (req, res) => {
  const prefs = await service.updatePreferences(req.user._id, req.body)
  return ok(res, prefs, 200, { message: 'Notification preferences saved.' })
})

module.exports = { list, readAll, readOne, getPreferences, updatePreferences }
