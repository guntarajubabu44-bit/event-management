const { ok, asyncRoute } = require('../../shared/utils/http')
const service = require('./service')

const getMe = (req, res) => ok(res, service.safeUserDto(req.user, true))

const updateMe = asyncRoute(async (req, res) => {
  const updated = await service.updateCurrentUser(req.user, req.body)
  return ok(res, updated, 200, { message: 'Settings saved.' })
})

const deleteMe = asyncRoute(async (req, res) => {
  const result = await service.deleteCurrentUserAccount(req.user, req.body, res)
  return ok(res, result, 200, { message: 'Your account has been permanently deleted.' })
})

module.exports = { getMe, updateMe, deleteMe }
