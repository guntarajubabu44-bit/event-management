const express = require('express')
const { requireAuth } = require('../../shared/middleware/auth')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const { deleteAccountRules, updateProfileRules } = require('./validation')

const router = express.Router()

router.get('/me', requireAuth, controller.getMe)
router.put('/me', requireAuth, updateProfileRules, validate, controller.updateMe)
router.delete('/me', requireAuth, deleteAccountRules, validate, controller.deleteMe)

module.exports = router
