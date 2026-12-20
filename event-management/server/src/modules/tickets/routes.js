const express = require('express')
const { Attendee } = require('./model')
const { Event } = require('../events/model')
const { requireAuth, requireOwnership, requireRole } = require('../../shared/middleware/auth')
const { validate } = require('../../shared/utils/http')
const controller = require('./controller')
const {
  eventIdParam,
  attendeeIdParam,
  createAttendeeRules,
  updateAttendeeRules,
} = require('./validation')

const requireOwnedAttendee = requireOwnership({
  model: Attendee,
  idParam: 'id',
  ownerField: 'owner',
  attachAs: 'attendee',
  notFoundMessage: 'Attendee not found.',
})

const requireOwnedEvent = requireOwnership({
  model: Event,
  idParam: 'eventId',
  ownerField: 'owner',
  attachAs: 'event',
  notFoundMessage: 'Event not found.',
})

const router = express.Router()

// Issued booking tickets
router.get('/tickets/my', requireAuth, requireRole('customer'), controller.listMyTickets)
router.get('/admin/tickets', requireAuth, requireRole('admin'), controller.listAdminTickets)
router.patch('/admin/tickets/:ticketCode/cancel', requireAuth, requireRole('admin'), controller.cancelAdminTicket)
router.get('/tickets/lookup', requireAuth, requireRole('organizer', 'staff', 'admin'), controller.lookupTicket)
router.get('/tickets/lookup/:ticketCode', requireAuth, requireRole('organizer', 'staff', 'admin'), controller.lookupTicket)
router.get('/tickets/:ticketCode/pdf', requireAuth, controller.downloadTicketPdf)
router.patch('/tickets/:ticketCode/checkin', requireAuth, requireRole('organizer', 'staff', 'admin'), controller.checkInTicket)
router.patch('/tickets/:ticketCode/checkin/undo', requireAuth, requireRole('organizer', 'staff', 'admin'), controller.undoTicketCheckIn)

// Guest-list attendees
router.post(
  '/events/:eventId/attendees',
  requireAuth,
  requireRole('organizer', 'admin'),
  createAttendeeRules,
  validate,
  requireOwnedEvent,
  controller.addAttendee,
)
router.get(
  '/events/:eventId/attendees',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.listAttendees,
)
router.get(
  '/events/:eventId/attendees/export',
  requireAuth,
  requireRole('organizer', 'admin'),
  eventIdParam,
  validate,
  requireOwnedEvent,
  controller.exportAttendees,
)
router.get(
  '/attendees/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  attendeeIdParam,
  validate,
  requireOwnedAttendee,
  controller.getAttendee,
)
router.put(
  '/attendees/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  updateAttendeeRules,
  validate,
  requireOwnedAttendee,
  controller.updateAttendee,
)
router.delete(
  '/attendees/:id',
  requireAuth,
  requireRole('organizer', 'admin'),
  attendeeIdParam,
  validate,
  requireOwnedAttendee,
  controller.deleteAttendee,
)
router.patch(
  '/attendees/:id/checkin',
  requireAuth,
  requireRole('organizer', 'admin'),
  attendeeIdParam,
  validate,
  requireOwnedAttendee,
  controller.checkInAttendee,
)
router.patch(
  '/attendees/:id/checkin/undo',
  requireAuth,
  requireRole('organizer', 'admin'),
  attendeeIdParam,
  validate,
  requireOwnedAttendee,
  controller.undoAttendeeCheckIn,
)
router.post(
  '/attendees/:id/resend',
  requireAuth,
  requireRole('organizer', 'admin'),
  attendeeIdParam,
  validate,
  requireOwnedAttendee,
  controller.resendAttendeePass,
)

module.exports = router
