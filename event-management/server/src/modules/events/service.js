const { randomUUID } = require('crypto')
const fs = require('fs').promises
const path = require('path')
const mongoose = require('mongoose')
const { Event, TicketType, Waitlist } = require('./model')
const { User } = require('../users/model')
const { Booking } = require('../bookings/model')
const { Attendee } = require('../tickets/model')
const { recordAuditLog } = require('../admin/audit')
const { notify } = require('../notifications/service')
const { cancelEventBookings } = require('../bookings/service')
const { configureCloudinary } = require('../../shared/config/env')
const { releaseExpiredHolds } = require('../../shared/jobs/holdSweep')
const { emitEventStatus, emitSpecialsUpdated } = require('../../shared/realtime/socket')
const { cleanupUploadedFiles, hasValidMagicBytes } = require('../../shared/middleware/security')
const { indiaCalendarDay, indiaDate } = require('../../shared/utils/dates')
const { AppError } = require('../../shared/utils/http')
const { sendMailSafe } = require('../../shared/utils/mailer')
const { escapeRegex, pageArgs, paged } = require('../../shared/utils/pagination')

const allowedEventFields = [
  'title',
  'description',
  'category',
  'eventType',
  'location',
  'venue',
  'city',
  'state',
  'capacity',
  'ticketPrice',
  'advanceAmount',
  'images',
  'videos',
  'venues',
  'packages',
  'services',
  'featuredImage',
  'coverImage',
  'tags',
  'termsAndConditions',
  'cancellationPolicy',
  'requiresApproval',
]

function isHttpVideoUrl(value) {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname)
  } catch {
    return false
  }
}

const transitions = {
  draft: ['published', 'live', 'cancelled', 'archived'],
  published: ['live', 'ongoing', 'cancelled', 'archived'],
  live: ['ongoing', 'completed', 'cancelled', 'archived'],
  ongoing: ['completed', 'cancelled'],
  completed: ['archived'],
  cancelled: ['archived'],
  archived: [],
}

async function syncTicketTypes(event) {
  await TicketType.deleteMany({ event: event._id })
  if (Array.isArray(event.packages) && event.packages.length > 0) {
    await TicketType.insertMany(
      event.packages.map((pkg, idx) => ({
        event: event._id,
        name: pkg.name,
        description: pkg.description || '',
        price: Number(pkg.price || 0),
        advanceAmount: Number(pkg.advanceAmount || 0),
        earlyBirdPrice:
          pkg.earlyBirdPrice !== null &&
          pkg.earlyBirdPrice !== undefined &&
          pkg.earlyBirdPrice !== ''
            ? Number(pkg.earlyBirdPrice)
            : null,
        earlyBirdEndsAt: pkg.earlyBirdEndsAt ? new Date(pkg.earlyBirdEndsAt) : null,
        capacity: pkg.capacity ? Number(pkg.capacity) : event.capacity,
        availableSeats: pkg.capacity ? Number(pkg.capacity) : event.availableSeats,
        soldCount: 0,
        sortOrder: idx,
        isActive: true,
      })),
    )
    return
  }

  await TicketType.create({
    event: event._id,
    name: 'General Admission',
    description: event.venue ? `Access at ${event.venue}` : '',
    price: Number(event.ticketPrice || 0),
    advanceAmount: Number(event.advanceAmount || 0),
    capacity: Number(event.capacity || 1),
    availableSeats: Number(event.availableSeats ?? event.capacity ?? 1),
    soldCount: Math.max(
      0,
      Number(event.capacity || 0) - Number(event.availableSeats ?? event.capacity ?? 0),
    ),
    sortOrder: 0,
    isActive: true,
  })
}

function publicVisibilityFilter(now = new Date()) {
  return {
    status: { $in: ['published', 'live'] },
    moderationStatus: { $ne: 'taken_down' },
    approvalStatus: { $nin: ['pending', 'rejected'] },
    startDate: { $gte: now },
  }
}

async function listPublicEvents(query) {
  await releaseExpiredHolds()
  const now = new Date()
  const filter = publicVisibilityFilter(now)
  if (query.category) filter.category = String(query.category)
  for (const key of ['city', 'state']) {
    if (typeof query[key] === 'string' && query[key].trim()) {
      filter[key] = { $regex: escapeRegex(query[key].trim()), $options: 'i' }
    }
  }
  if (query.organizer && /^[a-f0-9]{24}$/i.test(String(query.organizer))) {
    const orgObjectId = new mongoose.Types.ObjectId(String(query.organizer))
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ owner: orgObjectId }, { organizer: orgObjectId }] },
    ]
  }
  if (query.from || query.to) {
    const fromDate = query.from ? indiaDate(query.from) : now
    const minStart = fromDate > now ? fromDate : now
    filter.startDate = {
      $gte: minStart,
      ...(query.to && { $lte: indiaDate(query.to) }),
    }
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const expression = escapeRegex(query.q.trim())
    filter.$or = ['title', 'description', 'city', 'state', 'venue', 'tags'].map((key) => ({
      [key]: { $regex: expression, $options: 'i' },
    }))
  }
  if (query.freeOnly === 'true') {
    filter.ticketPrice = 0
  } else if (query.minPrice || query.maxPrice) {
    const min = query.minPrice === undefined ? 0 : Number(query.minPrice)
    const max = query.maxPrice === undefined ? Number.MAX_SAFE_INTEGER : Number(query.maxPrice)
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
      throw new AppError('Price filters must be valid non-negative amounts.', 400)
    }
    filter.ticketPrice = { $gte: min, $lte: max }
  }
  if (query.featured === 'true') filter.isFeatured = true
  if (query.available === 'true') filter.availableSeats = { $gt: 0 }

  if (query.sort === 'popular') {
    const { page, limit } = pageArgs(query)
    const [facet] = await Event.aggregate([
      { $match: filter },
      {
        $addFields: {
          soldSeats: { $max: [0, { $subtract: ['$capacity', '$availableSeats'] }] },
          featuredBoost: { $cond: ['$isFeatured', 1, 0] },
        },
      },
      { $sort: { featuredBoost: -1, soldSeats: -1, startDate: 1 } },
      {
        $facet: {
          data: [{ $skip: (page - 1) * limit }, { $limit: limit }],
          meta: [{ $count: 'total' }],
        },
      },
    ])
    const total = facet?.meta?.[0]?.total || 0
    return {
      data: facet?.data || [],
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    }
  }

  const sortMap = {
    price: { ticketPrice: 1 },
    'price-desc': { ticketPrice: -1 },
    'date-desc': { startDate: -1 },
    newest: { createdAt: -1 },
  }
  const sort = sortMap[query.sort] || { startDate: 1 }
  return paged(Event, filter, query, sort)
}

async function listPublicOrganizers(limit = 6) {
  const now = new Date()
  const rows = await Event.aggregate([
    { $match: publicVisibilityFilter(now) },
    {
      $group: {
        _id: '$owner',
        upcomingEventsCount: { $sum: 1 },
        nextEventDate: { $min: '$startDate' },
        cities: { $addToSet: '$city' },
        sampleTitle: { $first: '$title' },
        sampleImage: { $first: '$featuredImage' },
      },
    },
    { $sort: { upcomingEventsCount: -1, nextEventDate: 1 } },
    { $limit: Math.min(20, Math.max(1, Number(limit) || 6)) },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'ownerDoc',
      },
    },
    { $unwind: '$ownerDoc' },
    {
      $match: {
        'ownerDoc.isActive': true,
        'ownerDoc.organizerStatus': 'approved',
      },
    },
    {
      $project: {
        _id: '$ownerDoc._id',
        name: '$ownerDoc.name',
        city: { $ifNull: ['$ownerDoc.city', ''] },
        state: { $ifNull: ['$ownerDoc.state', ''] },
        upcomingEventsCount: 1,
        cities: {
          $filter: {
            input: '$cities',
            as: 'c',
            cond: { $and: [{ $ne: ['$$c', null] }, { $ne: ['$$c', ''] }] },
          },
        },
        sampleTitle: 1,
        sampleImage: 1,
      },
    },
  ])
  return rows
}

async function getPublicEvent(slugOrPublicId) {
  const lookupKey = String(slugOrPublicId || '').trim()
  const slugCandidate = lookupKey.toLowerCase()
  const visibility = {
    status: { $in: ['published', 'live'] },
    moderationStatus: { $ne: 'taken_down' },
    approvalStatus: { $nin: ['pending', 'rejected'] },
  }
  const existing = await Event.findOne({
    $or: [{ publicId: lookupKey }, { slug: slugCandidate }],
    ...visibility,
  }).select('_id')
  if (!existing) throw new AppError('Event not found.', 404)
  await releaseExpiredHolds(existing._id)
  const event = await Event.findOne({
    _id: existing._id,
    ...visibility,
  }).populate('owner', 'name city state')
  if (!event) throw new AppError('Event not found.', 404)

  const relatedFilter = {
    ...publicVisibilityFilter(new Date()),
    _id: { $ne: event._id },
  }
  const orAffinity = []
  if (event.category) orAffinity.push({ category: event.category })
  if (event.city) orAffinity.push({ city: event.city })
  if (orAffinity.length) relatedFilter.$or = orAffinity

  let [ticketTypes, hostedEventsCount, waitlistCount, relatedEvents] = await Promise.all([
    TicketType.find({ event: event._id, isActive: true }).sort({ sortOrder: 1 }),
    event.owner?._id
      ? Event.countDocuments({
          owner: event.owner._id,
          status: { $in: ['published', 'live', 'ongoing', 'completed'] },
        })
      : 0,
    Waitlist.countDocuments({ event: event._id, status: 'waiting' }),
    Event.find(relatedFilter)
      .sort({ startDate: 1 })
      .limit(3)
      .select(
        'publicId slug title category venue city state startDate ticketPrice availableSeats featuredImage coverImage images',
      ),
  ])

  if (!ticketTypes.length) {
    await syncTicketTypes(event)
    ticketTypes = await TicketType.find({ event: event._id, isActive: true }).sort({ sortOrder: 1 })
  }
  return {
    ...event.toObject(),
    ticketTypes,
    waitlistCount,
    relatedEvents,
    organizerProfile: event.owner
      ? {
          _id: event.owner._id,
          name: event.owner.name,
          city: event.owner.city || '',
          state: event.owner.state || '',
          hostedEventsCount,
        }
      : null,
  }
}

async function createEvent(user, body) {
  const publicId = randomUUID()
  const status = body.status || 'draft'
  const payload = {
    owner: user._id,
    organizer: user._id,
    publicId,
    slug: publicId,
    status,
    unavailableDates: (Array.isArray(body.unavailableDates) ? body.unavailableDates : []).map(
      indiaDate,
    ),
    availableSeats:
      body.capacity === '' || body.capacity === undefined || body.capacity === null
        ? 0
        : Number(body.capacity),
    isFeatured: user.role === 'admin' ? Boolean(body.isFeatured) : false,
  }
  if (body.startDate) payload.startDate = indiaDate(body.startDate)
  if (body.endDate) payload.endDate = indiaDate(body.endDate)
  for (const key of allowedEventFields) {
    if (body[key] === undefined) continue
    if (status === 'draft' && ['title', 'location'].includes(key) && !body[key]?.trim()) {
      continue
    }
    if (status === 'draft' && key === 'capacity' && body[key] === '') continue
    payload[key] = body[key]
  }

  if (payload.startDate && payload.endDate && payload.endDate < payload.startDate) {
    throw new AppError('End date must be on or after the start date.', 400)
  }
  if (
    payload.unavailableDates.length > 365 ||
    payload.unavailableDates.some(
      (date) =>
        Number.isNaN(date.getTime()) ||
        (payload.startDate &&
          payload.endDate &&
          (indiaCalendarDay(date) < indiaCalendarDay(payload.startDate) ||
            indiaCalendarDay(date) > indiaCalendarDay(payload.endDate))),
    )
  ) {
    throw new AppError('Blocked dates must fall within the event date range.', 400)
  }
  if (Number(payload.advanceAmount || 0) > Number(payload.ticketPrice || 0)) {
    throw new AppError('Advance booking amount cannot exceed the total price.', 400)
  }
  if (payload.images && (!Array.isArray(payload.images) || payload.images.length > 10)) {
    throw new AppError('An event can have up to 10 images.', 400)
  }
  if (
    payload.videos &&
    (!Array.isArray(payload.videos) ||
      payload.videos.length > 5 ||
      payload.videos.some((url) => !isHttpVideoUrl(url)))
  ) {
    throw new AppError('Provide up to five valid event video URLs.', 400)
  }
  if (payload.venues && (!Array.isArray(payload.venues) || payload.venues.length > 20)) {
    throw new AppError('An event can have up to 20 venues.', 400)
  }
  if (
    payload.packages &&
    (!Array.isArray(payload.packages) ||
      payload.packages.length > 20 ||
      payload.packages.some(
        (item) =>
          !item.name?.trim() ||
          Number(item.price) < 0 ||
          Number(item.advanceAmount || 0) > Number(item.price),
      ))
  ) {
    throw new AppError(
      'Provide up to 20 packages with valid names, prices, and advance amounts.',
      400,
    )
  }
  if (
    payload.services &&
    (!Array.isArray(payload.services) ||
      payload.services.length > 20 ||
      payload.services.some(
        (item) =>
          !item ||
          !item.name?.trim() ||
          item.price === '' ||
          item.price === null ||
          item.price === undefined ||
          !Number.isFinite(Number(item.price)) ||
          Number(item.price) < 0,
      ))
  ) {
    throw new AppError('Provide up to 20 services with valid names and prices.', 400)
  }
  if (!['draft', 'published'].includes(payload.status)) {
    throw new AppError('New events can only be draft or published.', 400)
  }
  if (payload.status === 'published' && payload.startDate < new Date()) {
    throw new AppError('Past events cannot be published.', 400)
  }
  if (!payload.featuredImage && payload.images?.length) payload.featuredImage = payload.images[0]

  const event = await Event.create(payload)
  await syncTicketTypes(event)
  return event
}

async function searchEvents(user, query) {
  if (typeof query.q !== 'string' || !query.q.trim()) {
    throw new AppError('Search term is required.', 400)
  }
  const expression = escapeRegex(query.q.trim())
  const filter = {
    ...(user.role === 'admin' ? {} : { owner: user._id }),
    $or: ['title', 'description', 'location'].map((field) => ({
      [field]: { $regex: expression, $options: 'i' },
    })),
  }
  return paged(Event, filter, query)
}

async function listEvents(user, query) {
  const filter = user.role === 'admin' ? {} : { owner: user._id }
  for (const key of ['status', 'category']) if (query[key]) filter[key] = String(query[key])
  if (query.from || query.to) {
    filter.startDate = {
      ...(query.from && { $gte: new Date(query.from) }),
      ...(query.to && { $lte: new Date(query.to) }),
    }
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    filter.title = { $regex: escapeRegex(query.q.trim()), $options: 'i' }
  }
  if (query.minPrice || query.maxPrice) {
    const min = query.minPrice === undefined ? 0 : Number(query.minPrice)
    const max = query.maxPrice === undefined ? Number.MAX_SAFE_INTEGER : Number(query.maxPrice)
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
      throw new AppError('Price filters must be valid non-negative amounts.', 400)
    }
    filter.ticketPrice = { $gte: min, $lte: max }
  }
  if (query.available === 'true') filter.availableSeats = { $gt: 0 }
  const allowedSortMap = {
    createdAt: { createdAt: 1 },
    '-createdAt': { createdAt: -1 },
    startDate: { startDate: 1 },
    '-startDate': { startDate: -1 },
    ticketPrice: { ticketPrice: 1 },
    '-ticketPrice': { ticketPrice: -1 },
    title: { title: 1 },
    '-title': { title: -1 },
  }
  const sort = allowedSortMap[String(query.sort || '-createdAt')] || { createdAt: -1 }
  return paged(Event, filter, query, sort)
}

async function updateEvent(event, body) {
  const soldSeats = Math.max(0, (Number(event.capacity) || 0) - (Number(event.availableSeats) || 0))
  if (body.capacity !== undefined && Number(body.capacity) < soldSeats) {
    throw new AppError('Capacity cannot be lower than the seats already booked.', 400)
  }

  for (const key of allowedEventFields) {
    if (body[key] === undefined) continue
    if (event.status === 'draft' && key === 'capacity' && body[key] === '') {
      event.capacity = undefined
      continue
    }
    event[key] = body[key]
  }
  for (const key of ['startDate', 'endDate']) {
    if (body[key] !== undefined) event[key] = body[key] ? indiaDate(body[key]) : undefined
  }
  if (body.unavailableDates !== undefined) {
    if (!Array.isArray(body.unavailableDates) || body.unavailableDates.length > 365) {
      throw new AppError('Provide at most 365 blocked dates.', 400)
    }
    event.unavailableDates = body.unavailableDates.map(indiaDate)
  }

  if (event.startDate && event.endDate && event.endDate < event.startDate) {
    throw new AppError('End date must be on or after the start date.', 400)
  }
  if (
    event.unavailableDates.some(
      (date) =>
        Number.isNaN(date.getTime()) ||
        (event.startDate &&
          event.endDate &&
          (indiaCalendarDay(date) < indiaCalendarDay(event.startDate) ||
            indiaCalendarDay(date) > indiaCalendarDay(event.endDate))),
    )
  ) {
    throw new AppError('Blocked dates must fall within the event date range.', 400)
  }
  if (event.advanceAmount > event.ticketPrice) {
    throw new AppError('Advance booking amount cannot exceed the total price.', 400)
  }
  if (event.images.length > 10) throw new AppError('An event can have up to 10 images.', 400)
  if (event.videos.length > 5 || event.videos.some((url) => !/^https?:\/\//i.test(url))) {
    throw new AppError('Provide up to five valid event video URLs.', 400)
  }
  if (event.venues.length > 20 || event.packages.length > 20 || event.services.length > 20) {
    throw new AppError('An event can have up to 20 venues, packages, and services.', 400)
  }
  if (event.packages.some((item) => item.advanceAmount > item.price)) {
    throw new AppError('Package advance cannot exceed the package price.', 400)
  }
  if (event.status === 'published' && event.startDate < new Date()) {
    throw new AppError('Past events cannot be published.', 400)
  }
  if (!event.featuredImage && event.images.length) event.featuredImage = event.images[0]
  if (body.capacity !== undefined) {
    event.availableSeats =
      body.capacity === '' && event.status === 'draft' ? 0 : Number(body.capacity) - soldSeats
  }

  await event.save()
  await syncTicketTypes(event)
  return event
}

async function uploadEventImages(event, files) {
  const cloudinary = configureCloudinary()
  try {
    if (!files?.length) throw new AppError('Choose at least one image to upload.', 400)
    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      throw new AppError(
        'Image uploads require Cloudinary credentials. Add them to server/.env.',
        503,
      )
    }
    if (event.images.length + files.length > 10) {
      throw new AppError('An event can have up to 10 images.', 400)
    }
    for (const file of files) {
      if (!(await hasValidMagicBytes(file.path, 'image'))) {
        throw new AppError(
          'One or more uploaded files are not valid JPG, PNG, WebP, or GIF images.',
          400,
        )
      }
    }
    const uploads = await Promise.all(
      files.map((file) =>
        cloudinary.uploader.upload(file.path, {
          folder: 'event-management',
          resource_type: 'image',
        }),
      ),
    )
    event.images.push(...uploads.map((image) => image.secure_url))
    if (!event.featuredImage) event.featuredImage = uploads[0].secure_url
    await event.save()
    return event
  } finally {
    await cleanupUploadedFiles(files)
  }
}

async function uploadEventVideos(event, files, publicBaseUrl = '') {
  const cloudinary = configureCloudinary()
  try {
    if (!files?.length) throw new AppError('Choose at least one video to upload.', 400)
    const cloudinaryConfigured = Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
    )
    const useLocalStorage = !cloudinaryConfigured && process.env.NODE_ENV !== 'production'
    if (!cloudinaryConfigured && !useLocalStorage) {
      throw new AppError(
        'Video uploads require Cloudinary credentials. Add them to server/.env.',
        503,
      )
    }
    if (event.videos.length + files.length > 5) {
      throw new AppError('An event can have up to five videos.', 400)
    }
    for (const file of files) {
      if (!(await hasValidMagicBytes(file.path, 'video'))) {
        throw new AppError(
          'One or more uploaded files are not valid MP4, WebM, or MOV videos.',
          400,
        )
      }
    }
    let videoUrls
    if (useLocalStorage) {
      const uploadDirectory = path.resolve(__dirname, '../../../uploads/videos')
      const baseUrl = String(publicBaseUrl || 'http://localhost:5000').replace(/\/+$/, '')
      const extensions = {
        'video/mp4': '.mp4',
        'video/webm': '.webm',
        'video/quicktime': '.mov',
      }
      const storedFiles = []
      try {
        await fs.mkdir(uploadDirectory, { recursive: true })
        videoUrls = []
        for (const file of files) {
          const filename = `${randomUUID()}${extensions[file.mimetype] || '.mp4'}`
          const destination = path.join(uploadDirectory, filename)
          await fs.copyFile(file.path, destination)
          storedFiles.push(destination)
          videoUrls.push(`${baseUrl}/api/media/videos/${filename}`)
        }
      } catch (error) {
        await Promise.all(storedFiles.map((filePath) => fs.unlink(filePath).catch(() => {})))
        throw error
      }
    } else {
      const uploads = await Promise.all(
        files.map((file) =>
          cloudinary.uploader.upload(file.path, {
            folder: 'event-management/videos',
            resource_type: 'video',
          }),
        ),
      )
      videoUrls = uploads.map((video) => video.secure_url)
    }
    event.videos.push(...videoUrls)
    await event.save()
    return event
  } finally {
    await cleanupUploadedFiles(files)
  }
}

async function removeEventImage(event, imageUrl) {
  const cloudinary = configureCloudinary()
  if (!imageUrl || !event.images.includes(imageUrl)) {
    throw new AppError('Image not found on this event.', 404)
  }
  const match = imageUrl.match(/\/upload\/(?:v\d+\/)?(.+?)\.[a-zA-Z0-9]+$/)
  if (match && process.env.CLOUDINARY_CLOUD_NAME) {
    await cloudinary.uploader.destroy(match[1], { resource_type: 'image' })
  }
  event.images = event.images.filter((image) => image !== imageUrl)
  if (event.featuredImage === imageUrl) event.featuredImage = event.images[0] || ''
  await event.save()
  return event
}

async function deleteOrArchiveEvent(event, actor) {
  const hasPaidOrConfirmedBookings = await Booking.exists({
    event: event._id,
    $or: [{ advancePaid: { $gt: 0 } }, { bookingStatus: { $in: ['advance_paid', 'confirmed'] } }],
  })
  if (
    hasPaidOrConfirmedBookings &&
    !['cancelled', 'completed', 'archived'].includes(event.status)
  ) {
    throw new AppError(
      'This event has active paid or confirmed bookings and cannot be deleted. Cancel the event instead so attendees are refunded and notified.',
      409,
    )
  }

  if (await Booking.exists({ event: event._id })) {
    const nextStatus = ['completed', 'cancelled', 'archived'].includes(event.status)
      ? 'archived'
      : 'cancelled'
    if (nextStatus === 'cancelled') {
      await cancelEventBookings(event)
    }
    event.status = nextStatus
    await event.save()
    await recordAuditLog({
      actor,
      action: `event.${nextStatus}`,
      targetType: 'Event',
      targetId: event._id,
      details: { reason: 'delete_requested_with_bookings' },
    })
    return {
      data: {
        deleted: false,
        cancelled: nextStatus === 'cancelled',
        archived: nextStatus === 'archived',
        event,
      },
      message:
        nextStatus === 'archived'
          ? 'This event has bookings and was archived instead of deleted to preserve booking and payment records.'
          : 'This event has bookings and was cancelled instead of deleted to preserve booking and payment records.',
    }
  }

  await Promise.all([
    event.deleteOne(),
    Attendee.deleteMany({ event: event._id }),
    TicketType.deleteMany({ event: event._id }),
  ])
  return {
    data: { deleted: true },
    message: 'Event and attendee list deleted.',
  }
}

async function submitEventForApproval(event, actor) {
  event.approvalStatus = 'pending'
  event.moderationStatus = 'pending'
  await event.save()

  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean()
  await Promise.all(
    admins.map((admin) =>
      notify(
        admin._id,
        'Event awaiting approval',
        `${event.title} was submitted by ${actor.name || 'an organizer'} for review.`,
        'system',
        '/admin/events',
      ).catch(() => {}),
    ),
  )

  await recordAuditLog({
    actor,
    action: 'event.approval.submitted',
    targetType: 'Event',
    targetId: event._id,
    details: { title: event.title },
  })

  emitEventStatus({
    eventId: String(event._id),
    organizerId: String(event.owner),
    publicId: event.publicId,
    title: event.title,
    status: event.status,
    approvalStatus: event.approvalStatus,
    moderationStatus: event.moderationStatus,
  })
  return event
}

async function updateEventStatus(event, nextStatus, actor) {
  if (!transitions[event.status]?.includes(nextStatus)) {
    throw new AppError(`Cannot change status from ${event.status} to ${nextStatus}.`, 400)
  }
  if (nextStatus === 'published') {
    if (
      event.title?.trim().length < 3 ||
      !event.location?.trim() ||
      !event.startDate ||
      !event.endDate ||
      Number(event.capacity) < 1
    ) {
      throw new AppError(
        'Complete the event title, location, dates, and capacity before publishing.',
        400,
      )
    }
    if (event.startDate < new Date()) {
      throw new AppError('Past events cannot be published.', 400)
    }
  }
  if (['cancelled', 'archived'].includes(nextStatus)) {
    await cancelEventBookings(event)
  }
  event.status = nextStatus
  await event.save()
  await recordAuditLog({
    actor,
    action: 'event.status.updated',
    targetType: 'Event',
    targetId: event._id,
    details: { status: nextStatus },
  })
  emitEventStatus({
    eventId: String(event._id),
    organizerId: String(event.owner),
    publicId: event.publicId,
    title: event.title,
    status: event.status,
    approvalStatus: event.approvalStatus,
    moderationStatus: event.moderationStatus,
  })
  return event
}

async function joinEventWaitlist(publicId, body, user) {
  const event = await Event.findOne({
    publicId,
    status: 'published',
    startDate: { $gte: new Date() },
  })
  if (!event) throw new AppError('Event not found.', 404)
  await releaseExpiredHolds(event._id)
  const refreshed = await Event.findById(event._id)
  if (Number(refreshed.availableSeats) > 0) {
    throw new AppError('Seats are available right now—you can book directly.', 409)
  }

  const email = body.email.trim().toLowerCase()
  const entry = await Waitlist.findOneAndUpdate(
    { event: event._id, email },
    {
      $set: {
        name: body.name.trim(),
        phone: body.phone || '',
        quantity: Number(body.quantity || 1),
        customer: user?._id || null,
        status: 'waiting',
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  )
  const position = await Waitlist.countDocuments({
    event: event._id,
    status: 'waiting',
    createdAt: { $lte: entry.createdAt },
  })
  return { entry, position }
}

async function listEventWaitlist(event, query) {
  return paged(Waitlist, { event: event._id }, query, { createdAt: 1 })
}

async function listSavedEvents(user) {
  const current = await User.findById(user._id).populate({
    path: 'savedEvents',
    match: { status: 'published', startDate: { $gte: new Date() } },
    options: { sort: { startDate: 1 } },
  })
  const data = current?.savedEvents || []
  return {
    data,
    savedPublicIds: data.map((item) => item.publicId).filter(Boolean),
  }
}

async function toggleSavedEvent(publicId, user) {
  const event = await Event.findOne({ publicId, status: 'published' }).select('_id publicId')
  if (!event) throw new AppError('Event not found.', 404)

  const current = await User.findById(user._id).select('savedEvents')
  const alreadySaved = (current.savedEvents || []).some((id) => String(id) === String(event._id))
  if (alreadySaved) {
    await User.updateOne({ _id: user._id }, { $pull: { savedEvents: event._id } })
  } else {
    await User.updateOne({ _id: user._id }, { $addToSet: { savedEvents: event._id } })
  }
  const updated = await listSavedEvents(user)
  return {
    saved: !alreadySaved,
    savedPublicIds: updated.savedPublicIds,
  }
}

async function duplicateEvent(event, actor) {
  const source = event.toObject()
  const copy = await Event.create({
    owner: event.owner,
    title: `${source.title} (Copy)`.slice(0, 120),
    description: source.description || '',
    category: source.category,
    eventType: source.eventType || '',
    location: source.location,
    venue: source.venue || '',
    city: source.city || '',
    state: source.state || '',
    startDate: source.startDate,
    endDate: source.endDate,
    unavailableDates: source.unavailableDates || [],
    capacity: source.capacity,
    availableSeats: source.capacity,
    ticketPrice: source.ticketPrice,
    advanceAmount: source.advanceAmount,
    images: source.images || [],
    videos: source.videos || [],
    venues: source.venues || [],
    packages: (source.packages || []).map(({ _id: _omit, ...pkg }) => pkg),
    services: (source.services || []).map(({ _id: _omit, ...svc }) => svc),
    featuredImage: source.featuredImage || '',
    termsAndConditions: source.termsAndConditions || '',
    cancellationPolicy: source.cancellationPolicy || '',
    requiresApproval: Boolean(source.requiresApproval),
    status: 'draft',
    moderationStatus: 'approved',
    publicId: randomUUID(),
  })
  await syncTicketTypes(copy)
  await recordAuditLog({
    actor,
    action: 'event.duplicated',
    targetType: 'Event',
    targetId: copy._id,
    details: { sourceEventId: String(event._id) },
  })
  return copy
}

async function announceToAttendees(event, body, actor) {
  const [bookings, attendees] = await Promise.all([
    Booking.find({
      event: event._id,
      bookingStatus: {
        $in: ['pending', 'advance_pending', 'advance_paid', 'confirmed', 'completed'],
      },
    }).select('email customer'),
    Attendee.find({
      event: event._id,
      rsvpStatus: { $in: ['invited', 'confirmed'] },
    }).select('email'),
  ])

  const emailSet = new Set()
  const customerIds = new Set()
  for (const b of bookings) {
    if (b.email) emailSet.add(b.email.toLowerCase())
    if (b.customer) customerIds.add(String(b.customer))
  }
  for (const a of attendees) {
    if (a.email) emailSet.add(a.email.toLowerCase())
  }

  const emails = [...emailSet]
  await Promise.all([
    ...emails.map((to) =>
      sendMailSafe({
        to,
        subject: `[${event.title}] ${body.subject.trim()}`,
        text: `${body.message.trim()}\n\n--\n${event.title} (${event.venue || event.location})`,
      }),
    ),
    ...[...customerIds].map((customerId) =>
      notify(
        customerId,
        `${event.title}: ${body.subject.trim()}`,
        body.message.trim().slice(0, 280),
        'announcement',
        '/bookings',
      ).catch(() => {}),
    ),
  ])

  await recordAuditLog({
    actor,
    action: 'event.announcement.sent',
    targetType: 'Event',
    targetId: event._id,
    details: { recipientCount: emails.length, subject: body.subject.trim() },
  })
  return { recipientCount: emails.length, subject: body.subject.trim(), sent: true }
}

async function listPublicSpecials(limit = 12) {
  const safeLimit = Math.min(30, Math.max(1, Number.parseInt(limit, 10) || 12))
  const events = await Event.find({
    isFeatured: true,
    status: { $in: ['published', 'live', 'ongoing'] },
    moderationStatus: { $ne: 'taken_down' },
    approvalStatus: { $ne: 'rejected' },
  })
    .sort({ startDate: 1 })
    .limit(safeLimit)
    .populate('owner', 'name')
    .lean()

  return events.map((ev) => {
    const basePrice = Number(ev.ticketPrice || 0)
    const discountPct = Number(ev.specialDiscountPercent || 0)
    const discountedPrice =
      basePrice > 0 && discountPct > 0
        ? Math.round(basePrice * (1 - discountPct / 100) * 100) / 100
        : basePrice
    return {
      ...ev,
      discountedPrice,
    }
  })
}

async function updateEventSpecial(id, body, actor) {
  const event = await Event.findById(id)
  if (!event) throw new AppError('Event not found.', 404)
  if (body.isFeatured !== undefined) event.isFeatured = Boolean(body.isFeatured)
  if (body.specialDiscountPercent !== undefined) {
    event.specialDiscountPercent = Math.min(
      90,
      Math.max(0, Number(body.specialDiscountPercent) || 0),
    )
  }
  if (body.specialOfferLabel !== undefined) {
    event.specialOfferLabel = String(body.specialOfferLabel || '').trim()
  }
  await event.save()
  await recordAuditLog({
    actor,
    action: event.isFeatured ? 'event.special.enabled' : 'event.special.removed',
    targetType: 'Event',
    targetId: event._id,
    details: {
      title: event.title,
      isFeatured: event.isFeatured,
      specialDiscountPercent: event.specialDiscountPercent,
      specialOfferLabel: event.specialOfferLabel,
    },
  })
  emitSpecialsUpdated({ eventId: String(event._id), isFeatured: event.isFeatured })
  return event
}

module.exports = {
  listPublicEvents,
  listPublicSpecials,
  listPublicOrganizers,
  updateEventSpecial,
  getPublicEvent,
  createEvent,
  searchEvents,
  listEvents,
  updateEvent,
  uploadEventImages,
  uploadEventVideos,
  removeEventImage,
  deleteOrArchiveEvent,
  submitEventForApproval,
  updateEventStatus,
  duplicateEvent,
  announceToAttendees,
  joinEventWaitlist,
  listEventWaitlist,
  listSavedEvents,
  toggleSavedEvent,
}
