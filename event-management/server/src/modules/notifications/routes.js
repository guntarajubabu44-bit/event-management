const express = require('express')
const { requireAuth } = require('../../shared/middleware/auth')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const { notificationIdParam, updatePreferencesRules } = require('./validation')

const router = express.Router()

router.get('/', requireAuth, controller.list)
router.get('/preferences', requireAuth, controller.getPreferences)
router.put(
  '/preferences',
  requireAuth,
  updatePreferencesRules,
  validate,
  controller.updatePreferences,
)
router.patch('/read-all', requireAuth, controller.readAll)
router.patch('/:id/read', requireAuth, notificationIdParam, validate, controller.readOne)

module.exports = router
