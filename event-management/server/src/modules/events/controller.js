const { ok, asyncRoute } = require('../../shared/utils/http')
const { Booking } = require('../bookings/model')
const service = require('./service')

const listPublic = asyncRoute(async (req, res) => {
  const result = await service.listPublicEvents(req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const listPublicSpecials = asyncRoute(async (req, res) => {
  const specials = await service.listPublicSpecials(req.query.limit)
  return ok(res, specials)
})

const updateSpecial = asyncRoute(async (req, res) => {
  const event = await service.updateEventSpecial(req.params.id, req.body, req.user)
  return ok(res, event, 200, {
    message: event.isFeatured ? 'Added to Today\'s Specials.' : 'Removed from Today\'s Specials.',
  })
})

const listPublicOrganizers = asyncRoute(async (req, res) => {
  const organizers = await service.listPublicOrganizers(req.query.limit)
  return ok(res, organizers)
})

const getPublic = asyncRoute(async (req, res) => {
  const event = await service.getPublicEvent(req.params.publicId)
  return ok(res, event)
})

const create = asyncRoute(async (req, res) => {
  const event = await service.createEvent(req.user, req.body)
  return ok(res, event, 201)
})

const search = asyncRoute(async (req, res) => {
  const result = await service.searchEvents(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const list = asyncRoute(async (req, res) => {
  const result = await service.listEvents(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const getOne = asyncRoute(async (req, res) => {
  const activePaidBookingsCount = await Booking.countDocuments({
    event: req.event._id,
    $or: [{ advancePaid: { $gt: 0 } }, { bookingStatus: { $in: ['advance_paid', 'confirmed'] } }],
  })
  const plain = req.event.toObject ? req.event.toObject() : { ...req.event }
  return ok(res, { ...plain, activePaidBookingsCount })
})

const update = asyncRoute(async (req, res) => {
  const event = await service.updateEvent(req.event, req.body)
  return ok(res, event)
})

const uploadImages = asyncRoute(async (req, res) => {
  const event = await service.uploadEventImages(req.event, req.files)
  return ok(res, event, 201, { message: 'Event images uploaded.' })
})

const uploadVideos = asyncRoute(async (req, res) => {
  const publicBaseUrl = process.env.API_PUBLIC_URL || `${req.protocol}://${req.get('host')}`
  const event = await service.uploadEventVideos(req.event, req.files, publicBaseUrl)
  return ok(res, event, 201, { message: 'Event videos uploaded.' })
})

const removeImage = asyncRoute(async (req, res) => {
  const event = await service.removeEventImage(req.event, req.body.imageUrl)
  return ok(res, event, 200, { message: 'Image removed.' })
})

const remove = asyncRoute(async (req, res) => {
  const result = await service.deleteOrArchiveEvent(req.event, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const submitApproval = asyncRoute(async (req, res) => {
  const event = await service.submitEventForApproval(req.event, req.user)
  return ok(res, event, 200, { message: 'Event submitted for admin approval.' })
})

const updateStatus = asyncRoute(async (req, res) => {
  const event = await service.updateEventStatus(req.event, req.body.status, req.user)
  return ok(res, event)
})

const duplicate = asyncRoute(async (req, res) => {
  const copy = await service.duplicateEvent(req.event, req.user)
  return ok(res, copy, 201, { message: 'Event duplicated as a draft.' })
})

const announce = asyncRoute(async (req, res) => {
  const result = await service.announceToAttendees(req.event, req.body, req.user)
  return ok(res, result, 200, {
    message: `Announcement sent to ${result.recipientCount} recipient${
      result.recipientCount === 1 ? '' : 's'
    }.`,
  })
})

const joinWaitlist = asyncRoute(async (req, res) => {
  const result = await service.joinEventWaitlist(req.params.publicId, req.body, req.user)
  return ok(res, result, 201, {
    message: `Added to waitlist (position #${result.position}). We will notify you if seats open.`,
  })
})

const listWaitlist = asyncRoute(async (req, res) => {
  const result = await service.listEventWaitlist(req.event, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const listSaved = asyncRoute(async (req, res) =>
  ok(res, await service.listSavedEvents(req.user)),
)

const toggleSaved = asyncRoute(async (req, res) => {
  const result = await service.toggleSavedEvent(req.params.publicId, req.user)
  return ok(res, result, 200, {
    message: result.saved ? 'Event saved to your bookmarks.' : 'Event removed from saved list.',
  })
})

module.exports = {
  listPublic,
  listPublicSpecials,
  listPublicOrganizers,
  updateSpecial,
  getPublic,
  create,
  search,
  list,
  getOne,
  update,
  uploadImages,
  uploadVideos,
  removeImage,
  remove,
  submitApproval,
  updateStatus,
  duplicate,
  announce,
  joinWaitlist,
  listWaitlist,
  listSaved,
  toggleSaved,
}
