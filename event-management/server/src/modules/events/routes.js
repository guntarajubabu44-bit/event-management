const express = require('express')
const { Event } = require('./model')
const {
  optionalAuth,
  requireAuth,
  requireOwnership,
  requireRole,
} = require('../../shared/middleware/auth')
const { imageUpload, publicBookingLimit, videoUpload } = require('../../shared/middleware/security')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const {
  announceRules,
  createEventRules,
  eventIdParam,
  removeImageRules,
  updateEventRules,
  updateSpecialRules,
  updateStatusRules,
  waitlistRules,
} = require('./validation')

const requireOwnedEvent = requireOwnership({
  model: Event,
  idParam: 'id',
  ownerField: 'owner',
  attachAs: 'event',
  notFoundMessage: 'Event not found.',
})

const router = express.Router()

router.get('/public/events', controller.listPublic)
router.get('/public/events/specials', controller.listPublicSpecials)
router.get('/public/organizers', controller.listPublicOrganizers)
router.get('/public/events/:publicId', controller.getPublic)
router.post(
  '/public/events/:publicId/waitlist',
  publicBookingLimit,
  optionalAuth,
  waitlistRules,
  validate,
  controller.joinWaitlist,
)
router.post('/public/events/:publicId/save', requireAuth, controller.toggleSaved)

router.get('/events/saved', requireAuth, controller.listSaved)
router.post(
  '/events',
  requireAuth,
  requireRole('organizer', 'admin'),
  createEventRules,
  validate,
  controller.create,
)
router.get('/events/search', requireAuth, requireRole('organizer', 'admin'), controller.search)
router.get('/events', requireAuth, requireRole('organizer', 'admin'), controller.list)
router.get(
  '/events/:id/waitlist',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.listWaitlist,
)
router.get(
  '/events/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.getOne,
)
router.put(
  '/events/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  updateEventRules,
  validate,
  requireOwnedEvent,
  controller.update,
)
router.post(
  '/events/:id/images',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  imageUpload.array('images', 10),
  controller.uploadImages,
)
router.post(
  '/events/:id/videos',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  videoUpload.array('videos', 3),
  controller.uploadVideos,
)
router.delete(
  '/events/:id/images',
  requireAuth,
  requireRole('organizer', 'admin'),
  removeImageRules,
  validate,
  requireOwnedEvent,
  controller.removeImage,
)
router.delete(
  '/events/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.remove,
)
router.post(
  '/events/:id/submit-approval',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.submitApproval,
)
router.patch(
  '/events/:id/status',
  requireAuth,
  requireRole('organizer', 'admin'),
  updateStatusRules,
  validate,
  requireOwnedEvent,
  controller.updateStatus,
)
router.post(
  '/events/:id/duplicate',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.duplicate,
)
router.post(
  '/events/:id/announce',
  requireAuth,
  requireRole('organizer', 'admin'),
  announceRules,
  validate,
  requireOwnedEvent,
  controller.announce,
)

router.patch(
  '/admin/events/:id/special',
  requireAuth,
  requireRole('admin'),
  updateSpecialRules,
  validate,
  controller.updateSpecial,
)

module.exports = router
