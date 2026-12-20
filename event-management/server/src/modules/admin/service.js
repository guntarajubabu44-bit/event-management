const { randomBytes } = require('crypto')
const {
  AuditLog,
  Category,
  City,
  ContactMessage,
  Coupon,
  PlatformSettings,
  Review,
  SiteContent,
} = require('./model')
const { recordAuditLog } = require('./audit')
const { RefreshToken } = require('../auth/model')
const { Booking } = require('../bookings/model')
const { cancelEventBookings } = require('../bookings/service')
const { Event } = require('../events/model')
const { notify } = require('../notifications/service')
const { EmailJob } = require('../notifications/model')
const { Payment } = require('../payments/model')
const { Attendee, Ticket } = require('../tickets/model')
const { User } = require('../users/model')
const { defaultCategories } = require('../../shared/config/db')
const { getEffectiveSmtpConfig, setRuntimeSmtpConfig } = require('../../shared/config/env')
const { emitEventStatus, emitEventUpdate } = require('../../shared/realtime/socket')
const { decryptSecret, encryptSecret } = require('../../shared/utils/cryptoBox')
const { AppError } = require('../../shared/utils/http')
const {
  buildBrandedEmail,
  deliverEmailJob,
  isEmailDeliveryConfigured,
  sendEventApprovalEmail,
  sendMailImmediate,
  sendMailSafe,
  verifyEmailTransport,
} = require('../../shared/utils/mailer')
const { buildDateRange, escapeRegex, paged } = require('../../shared/utils/pagination')

async function getPublicSiteContent() {
  const content = await SiteContent.findOne({ key: 'public' }).lean()
  return (
    content || {
      heroKicker: 'YOUR NEXT GREAT EVENT STARTS HERE',
      heroTitle: 'Plan. Book. Celebrate.',
      heroSubtitle:
        'Discover and book unforgettable events across India. Find your city, choose your moment, and make plans worth looking forward to.',
      supportEmail: 'support@tickety.app',
      announcement: '',
    }
  )
}

async function saveSiteContent(body, actor) {
  const content = await SiteContent.findOneAndUpdate(
    { key: 'public' },
    {
      $set: {
        heroKicker: body.heroKicker,
        heroTitle: body.heroTitle,
        heroSubtitle: body.heroSubtitle,
        supportEmail: body.supportEmail,
        announcement: body.announcement || '',
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  )
  await recordAuditLog({
    actor,
    action: 'site_content.updated',
    targetType: 'SiteContent',
    targetId: 'public',
  })
  return content
}

async function getFinanceSettings() {
  const settings = await PlatformSettings.findOne({ key: 'platform' }).lean()
  return (
    settings || {
      commissionPercent: 0,
      gstPercent: 18,
      payoutSchedule: 'weekly',
    }
  )
}

async function saveFinanceSettings(bodyOrCommission, actor) {
  const payload =
    typeof bodyOrCommission === 'object' && bodyOrCommission !== null
      ? bodyOrCommission
      : { commissionPercent: bodyOrCommission }
  const setFields = {
    commissionPercent: Number(payload.commissionPercent),
    updatedBy: actor._id,
  }
  if (payload.gstPercent !== undefined) setFields.gstPercent = Number(payload.gstPercent)
  if (payload.payoutSchedule !== undefined)
    setFields.payoutSchedule = String(payload.payoutSchedule)

  const settings = await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: setFields },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  )
  await recordAuditLog({
    actor,
    action: 'finance.settings.updated',
    targetType: 'PlatformSettings',
    targetId: 'platform',
    details: {
      commissionPercent: settings.commissionPercent,
      gstPercent: settings.gstPercent,
      payoutSchedule: settings.payoutSchedule,
    },
  })
  return settings
}

async function listPublicCoupons() {
  const now = new Date()
  return Coupon.find({
    active: true,
    expiresAt: { $gte: now },
  })
    .sort({ createdAt: -1 })
    .populate('event', 'title publicId slug')
    .lean()
}

async function listCoupons(query) {
  return paged(Coupon, {}, query, { createdAt: -1 })
}

async function createCoupon(body, actor) {
  if (new Date(body.expiresAt) < new Date(body.startsAt)) {
    throw new AppError('Coupon expiry must be after its start date.', 400)
  }
  if (body.discountType === 'percentage' && Number(body.discountValue) > 100) {
    throw new AppError('Percentage discounts cannot exceed 100%.', 400)
  }
  const coupon = await Coupon.create({
    code: body.code.toUpperCase(),
    discountType: body.discountType,
    discountValue: Number(body.discountValue),
    minimumAmount: Number(body.minimumAmount || 0),
    maximumDiscount: Number(body.maximumDiscount || 0),
    startsAt: new Date(body.startsAt),
    expiresAt: new Date(body.expiresAt),
    usageLimit: Number(body.usageLimit || 0),
    active: body.active !== undefined ? Boolean(body.active) : true,
  })
  await recordAuditLog({
    actor,
    action: 'coupon.created',
    targetType: 'Coupon',
    targetId: coupon.code,
  })
  return coupon
}

async function updateCoupon(id, body, actor) {
  const allowed = ['active', 'expiresAt', 'usageLimit', 'minimumAmount', 'maximumDiscount']
  const updates = Object.fromEntries(
    allowed.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]),
  )
  const coupon = await Coupon.findByIdAndUpdate(
    id,
    { $set: updates },
    { new: true, runValidators: true },
  )
  if (!coupon) throw new AppError('Coupon not found.', 404)
  await recordAuditLog({
    actor,
    action: 'coupon.updated',
    targetType: 'Coupon',
    targetId: coupon.code,
    details: updates,
  })
  return coupon
}

async function deleteCoupon(id, actor) {
  const coupon = await Coupon.findByIdAndDelete(id)
  if (!coupon) throw new AppError('Coupon not found.', 404)
  await recordAuditLog({
    actor,
    action: 'coupon.deleted',
    targetType: 'Coupon',
    targetId: coupon.code,
  })
  return { deleted: true }
}

async function validatePublicCoupon({ code, subtotal: rawSubtotal, eventId }) {
  const coupon = await Coupon.findOne({ code: code.toUpperCase(), active: true })
  const now = new Date()
  if (
    !coupon ||
    now < coupon.startsAt ||
    now > coupon.expiresAt ||
    (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit)
  ) {
    throw new AppError('This coupon is invalid, expired, or fully redeemed.', 400)
  }
  if (coupon.event && eventId && String(coupon.event) !== String(eventId)) {
    throw new AppError('This coupon does not apply to the selected event.', 400)
  }
  const subtotal = Number(rawSubtotal)
  if (subtotal < coupon.minimumAmount) {
    throw new AppError(`Minimum order amount is ₹${coupon.minimumAmount}.`, 400)
  }
  const amount = Math.min(
    subtotal,
    coupon.discountType === 'percentage'
      ? (subtotal * coupon.discountValue) / 100
      : coupon.discountValue,
    coupon.maximumDiscount > 0 ? coupon.maximumDiscount : Number.MAX_SAFE_INTEGER,
  )
  return {
    code: coupon.code,
    discountAmount: Math.round(amount * 100) / 100,
    totalAmount: Math.round((subtotal - amount) * 100) / 100,
  }
}

async function submitContactMessage(body, user = null) {
  const kind = body.kind || 'inquiry'
  if (kind !== 'inquiry' && user?.role !== 'customer') {
    throw new AppError('Sign in as a customer to submit feedback.', 403)
  }

  let event = null
  if (kind === 'complaint') {
    if (!body.eventPublicId) {
      throw new AppError('Choose a booked event for this complaint.', 400)
    }
    event = await Event.findOne({ publicId: body.eventPublicId }).select('_id title')
    if (!event) throw new AppError('Event not found.', 404)
    const hasBooking = await Booking.exists({
      customer: user._id,
      event: event._id,
      bookingStatus: { $nin: ['cancelled', 'rejected', 'refunded'] },
    })
    if (!hasBooking) {
      throw new AppError('You can only complain about an event you have booked.', 403)
    }
  }

  const inquiry = await ContactMessage.create({
    kind,
    customer: user?._id || null,
    event: event?._id || null,
    referenceId:
      kind === 'complaint'
        ? `CMP-${new Date().getFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`
        : undefined,
    category: body.category || 'other',
    status: kind === 'inquiry' ? 'new' : 'pending',
    name: body.name,
    email: body.email,
    phone: body.phone || '',
    subject: body.subject,
    message: body.message,
  })
  if (process.env.CONTACT_EMAIL) {
    await sendMailSafe({
      to: process.env.CONTACT_EMAIL,
      replyTo: inquiry.email,
      subject: `[Tickety contact] ${inquiry.subject}`,
      text: `${inquiry.message}\n\nFrom: ${inquiry.name} <${inquiry.email}>\nPhone: ${inquiry.phone || 'Not provided'}`,
    })
  }
  return {
    received: true,
    id: inquiry._id,
    kind: inquiry.kind,
    referenceId: inquiry.referenceId,
    status: inquiry.status,
  }
}

async function listContactMessages(query) {
  const filter = {
    ...(query.status ? { status: String(query.status) } : {}),
    ...(query.kind && ['inquiry', 'complaint', 'suggestion'].includes(query.kind)
      ? { kind: String(query.kind) }
      : {}),
  }
  if (typeof query.search === 'string' && query.search.trim()) {
    const val = escapeRegex(query.search.trim())
    filter.$or = ['name', 'email', 'subject', 'message'].map((k) => ({
      [k]: { $regex: val, $options: 'i' },
    }))
  }
  const [result, total, openCount, complaintCount, resolvedCount] = await Promise.all([
    paged(ContactMessage, filter, query),
    ContactMessage.countDocuments(),
    ContactMessage.countDocuments({ status: { $in: ['new', 'pending', 'in_review'] } }),
    ContactMessage.countDocuments({
      kind: 'complaint',
      status: { $in: ['new', 'pending', 'in_review'] },
    }),
    ContactMessage.countDocuments({ status: { $in: ['resolved', 'accepted', 'rejected'] } }),
  ])
  const data = await ContactMessage.populate(result.data, {
    path: 'event',
    select: 'title publicId',
  })
  return {
    ...result,
    data,
    counts: { total, new: openCount, complaints: complaintCount, resolved: resolvedCount },
  }
}

async function updateContactStatus(id, { status, adminNote }, actor) {
  const update = {
    status,
    ...(['resolved', 'accepted', 'rejected'].includes(status)
      ? { resolvedAt: new Date() }
      : { resolvedAt: null }),
  }
  if (adminNote !== undefined) update.adminNote = String(adminNote).trim()
  const inquiry = await ContactMessage.findByIdAndUpdate(id, update, {
    new: true,
    runValidators: true,
  })
  if (!inquiry) throw new AppError('Contact inquiry not found.', 404)
  if (adminNote && String(adminNote).trim()) {
    await sendMailSafe({
      to: inquiry.email,
      subject: `Re: ${inquiry.subject} [Tickety Support]`,
      text: `${String(adminNote).trim()}\n\n--\nTickety Support`,
    })
    if (inquiry.customer) {
      await notify(
        inquiry.customer,
        'Admin replied to your feedback',
        String(adminNote).trim(),
        'system',
        '/feedback',
      )
    }
  }
  await recordAuditLog({
    actor,
    action: `contact.${status}`,
    targetType: 'ContactMessage',
    targetId: inquiry._id,
    details: { kind: inquiry.kind, hasReply: Boolean(adminNote?.trim()) },
  })
  return inquiry
}

async function listPublicCategories() {
  const categories = await Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 })
  return categories.length
    ? categories
    : defaultCategories.map((category) => ({ ...category, _id: category.slug, isActive: true }))
}

async function listAdminCategories(query = {}) {
  const filter = {}
  if (query.isActive === 'true') filter.isActive = true
  else if (query.isActive === 'false') filter.isActive = false
  if (typeof query.search === 'string' && query.search.trim()) {
    const val = escapeRegex(query.search.trim())
    filter.$or = ['name', 'slug', 'description'].map((k) => ({
      [k]: { $regex: val, $options: 'i' },
    }))
  }
  return paged(Category, filter, { limit: 100, ...query }, { sortOrder: 1, name: 1 })
}

async function createCategory(body, actor = null) {
  const slug = (body.slug || body.name)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug) throw new AppError('Category name must include letters or numbers.', 400)
  const category = await Category.create({
    name: body.name.trim(),
    slug,
    description: body.description || '',
    sortOrder: Number(body.sortOrder) || 0,
  })
  await recordAuditLog({
    actor,
    action: 'category.created',
    targetType: 'Category',
    targetId: category._id,
    details: { name: category.name, slug: category.slug },
  })
  return category
}

async function updateCategory(id, body, actor = null) {
  const category = await Category.findById(id)
  if (!category) throw new AppError('Category not found.', 404)
  if (body.name !== undefined) category.name = body.name.trim()
  if (body.description !== undefined) category.description = body.description
  if (body.sortOrder !== undefined) category.sortOrder = Number(body.sortOrder)
  if (body.isActive !== undefined) category.isActive = Boolean(body.isActive)
  await category.save()
  await recordAuditLog({
    actor,
    action: 'category.updated',
    targetType: 'Category',
    targetId: category._id,
    details: { name: category.name, isActive: category.isActive },
  })
  return category
}

async function deleteCategory(id, actor = null) {
  const category = await Category.findById(id)
  if (!category) throw new AppError('Category not found.', 404)
  const linkedEvents = await Event.countDocuments({ category: category.slug })
  if (linkedEvents > 0) {
    throw new AppError(
      `This category is used by ${linkedEvents} event(s). Deactivate it instead of deleting.`,
      409,
    )
  }
  await category.deleteOne()
  await recordAuditLog({
    actor,
    action: 'category.deleted',
    targetType: 'Category',
    targetId: category._id,
    details: { name: category.name, slug: category.slug },
  })
  return { deleted: true, id: category._id }
}

async function listPublicEventReviews(publicId, query) {
  const event = await Event.findOne({
    publicId,
    status: { $in: ['published', 'ongoing', 'completed'] },
  }).select('_id')
  if (!event) throw new AppError('Event not found.', 404)
  const sortBy = {
    oldest: { createdAt: 1 },
    highest: { rating: -1, createdAt: -1 },
    lowest: { rating: 1, createdAt: -1 },
  }[query.sort] || { createdAt: -1 }
  const [result, summary] = await Promise.all([
    paged(Review, { event: event._id, status: 'approved' }, query, sortBy),
    Review.aggregate([
      { $match: { event: event._id, status: 'approved' } },
      {
        $group: {
          _id: null,
          average: { $avg: '$rating' },
          experienceAverage: { $avg: '$experienceRating' },
          venueAverage: { $avg: '$venueRating' },
          organizationAverage: { $avg: '$organizationRating' },
          count: { $sum: 1 },
        },
      },
    ]),
  ])
  const data = await Review.populate(result.data, { path: 'customer', select: 'name' })
  return {
    data,
    pagination: result.pagination,
    ratingSummary: {
      average: Number((summary[0]?.average || 0).toFixed(1)),
      experience: Number((summary[0]?.experienceAverage || 0).toFixed(1)),
      venue: Number((summary[0]?.venueAverage || 0).toFixed(1)),
      organization: Number((summary[0]?.organizationAverage || 0).toFixed(1)),
      count: summary[0]?.count || 0,
    },
  }
}

async function createEventReview(publicId, body, user) {
  const event = await Event.findOne({
    publicId,
    status: { $in: ['published', 'ongoing', 'completed'] },
  })
  if (!event) throw new AppError('Event not found.', 404)
  if (event.status !== 'completed') {
    throw new AppError('Reviews are available after the event has been completed.', 403)
  }
  const booking = await Booking.findOne({
    bookingRef: body.bookingRef,
    event: event._id,
    customer: user._id,
    bookingStatus: 'completed',
  })
  if (!booking) {
    throw new AppError('A completed booking for this event is required to leave a review.', 403)
  }
  const hasCheckedInTicket = await Ticket.exists({ booking: booking._id, status: 'checked_in' })
  if (!hasCheckedInTicket) {
    throw new AppError('Only customers with a checked-in ticket can submit a review.', 403)
  }
  if (await Review.exists({ booking: booking._id })) {
    throw new AppError('A review has already been submitted for this booking.', 409)
  }
  const experienceRating = Number(body.experienceRating)
  const venueRating = Number(body.venueRating)
  const organizationRating = Number(body.organizationRating)
  const description = String(body.description || '').trim()
  return Review.create({
    event: event._id,
    booking: booking._id,
    customer: user._id,
    rating: Number(((experienceRating + venueRating + organizationRating) / 3).toFixed(1)),
    experienceRating,
    venueRating,
    organizationRating,
    title: String(body.title).trim(),
    description,
    comment: description,
  })
}

async function updateMyReview(id, body, user) {
  const review = await Review.findOne({ _id: id, customer: user._id })
  if (!review) throw new AppError('Review not found.', 404)
  if (review.status !== 'pending' || review.adminResponse) {
    throw new AppError('Only reviews awaiting moderation can be edited.', 409)
  }
  const experienceRating = Number(body.experienceRating)
  const venueRating = Number(body.venueRating)
  const organizationRating = Number(body.organizationRating)
  const description = String(body.description || '').trim()
  review.experienceRating = experienceRating
  review.venueRating = venueRating
  review.organizationRating = organizationRating
  review.rating = Number(((experienceRating + venueRating + organizationRating) / 3).toFixed(1))
  review.title = String(body.title).trim()
  review.description = description
  review.comment = description
  await review.save()
  return review
}

async function deleteMyReview(id, user) {
  const review = await Review.findOne({ _id: id, customer: user._id })
  if (!review) throw new AppError('Review not found.', 404)
  if (review.status !== 'pending' || review.adminResponse) {
    throw new AppError('Only reviews awaiting moderation can be deleted.', 409)
  }
  await review.deleteOne()
  return { deleted: true, id: review._id }
}

async function getReviewEligibility(publicId, user) {
  const event = await Event.findOne({
    publicId,
    status: { $in: ['published', 'ongoing', 'completed'] },
  }).select('_id status')
  if (!event) throw new AppError('Event not found.', 404)
  if (event.status !== 'completed') {
    return { eligible: false, eligibleBookingRefs: [] }
  }

  const bookings = await Booking.find({
    event: event._id,
    customer: user._id,
    bookingStatus: 'completed',
  }).select('_id bookingRef')
  if (!bookings.length) {
    return { eligible: false, eligibleBookingRefs: [] }
  }

  const bookingIds = bookings.map((b) => b._id)
  const [checkedTickets, existingReviews] = await Promise.all([
    Ticket.find({ booking: { $in: bookingIds }, status: 'checked_in' }).distinct('booking'),
    Review.find({ booking: { $in: bookingIds } }).distinct('booking'),
  ])

  const checkedSet = new Set(checkedTickets.map(String))
  const reviewedSet = new Set(existingReviews.map(String))
  const eligibleBookingRefs = bookings
    .filter((b) => !reviewedSet.has(String(b._id)) && checkedSet.has(String(b._id)))
    .map((b) => b.bookingRef)

  return {
    eligible: eligibleBookingRefs.length > 0,
    eligibleBookingRefs,
  }
}

async function listAdminReviews(query) {
  const filter = {}
  if (query.status) filter.status = String(query.status)
  if (query.rating && /^[1-5]$/.test(String(query.rating))) {
    const selectedRating = Number(query.rating)
    filter.rating =
      selectedRating === 5
        ? { $gte: 4.5 }
        : { $gte: Math.max(1, selectedRating - 0.5), $lt: selectedRating + 0.5 }
  }
  const dateRange = buildDateRange(query)
  if (dateRange) filter.createdAt = dateRange
  if (typeof query.search === 'string' && query.search.trim()) {
    const val = escapeRegex(query.search.trim())
    const matchingCustomers = await User.find({
      $or: [{ name: { $regex: val, $options: 'i' } }, { email: { $regex: val, $options: 'i' } }],
    }).distinct('_id')
    filter.$or = [
      { title: { $regex: val, $options: 'i' } },
      { description: { $regex: val, $options: 'i' } },
      { comment: { $regex: val, $options: 'i' } },
      ...(matchingCustomers.length ? [{ customer: { $in: matchingCustomers } }] : []),
    ]
  }
  const sortBy = {
    oldest: { createdAt: 1 },
    highest: { rating: -1, createdAt: -1 },
    lowest: { rating: 1, createdAt: -1 },
  }[query.sort] || { createdAt: -1 }
  const [result, agg, pendingReplies] = await Promise.all([
    paged(Review, filter, query, sortBy),
    Review.aggregate([
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$rating' },
          totalReviews: { $sum: 1 },
          positiveReviews: { $sum: { $cond: [{ $gte: ['$rating', 3.5] }, 1, 0] } },
          r5: { $sum: { $cond: [{ $gte: ['$rating', 4.5] }, 1, 0] } },
          r4: {
            $sum: {
              $cond: [{ $and: [{ $gte: ['$rating', 3.5] }, { $lt: ['$rating', 4.5] }] }, 1, 0],
            },
          },
          r3: {
            $sum: {
              $cond: [{ $and: [{ $gte: ['$rating', 2.5] }, { $lt: ['$rating', 3.5] }] }, 1, 0],
            },
          },
          r2: {
            $sum: {
              $cond: [{ $and: [{ $gte: ['$rating', 1.5] }, { $lt: ['$rating', 2.5] }] }, 1, 0],
            },
          },
          r1: { $sum: { $cond: [{ $lt: ['$rating', 1.5] }, 1, 0] } },
        },
      },
    ]),
    Review.countDocuments({ adminResponse: { $in: ['', null] } }),
  ])
  const data = await Review.populate(result.data, [
    { path: 'customer', select: 'name email' },
    { path: 'event', select: 'title publicId' },
    { path: 'booking', select: 'bookingRef packageName' },
    { path: 'respondedBy', select: 'name email' },
  ])
  const rawStats = agg[0] || {
    averageRating: 0,
    totalReviews: 0,
    positiveReviews: 0,
    r5: 0,
    r4: 0,
    r3: 0,
    r2: 0,
    r1: 0,
  }
  return {
    data,
    pagination: result.pagination,
    ratingStats: {
      averageRating: Math.round((rawStats.averageRating || 0) * 10) / 10,
      totalReviews: rawStats.totalReviews || 0,
      positiveReviews: rawStats.positiveReviews || 0,
      pendingReplies,
      distribution: {
        5: rawStats.r5 || 0,
        4: rawStats.r4 || 0,
        3: rawStats.r3 || 0,
        2: rawStats.r2 || 0,
        1: rawStats.r1 || 0,
      },
    },
  }
}

async function respondToReview(id, adminResponse, actor) {
  const review = await Review.findById(id)
  if (!review) throw new AppError('Review not found.', 404)
  review.adminResponse = String(adminResponse || '').trim()
  review.respondedAt = new Date()
  review.respondedBy = actor._id
  await review.save()
  await recordAuditLog({
    actor,
    action: 'review.responded',
    targetType: 'Review',
    targetId: review._id,
    details: { hasResponse: Boolean(review.adminResponse) },
  })
  if (review.customer) {
    await notify(
      review.customer,
      'Admin replied to your feedback',
      review.adminResponse,
      'system',
      '/feedback',
    )
  }
  return Review.populate(review, [
    { path: 'customer', select: 'name email' },
    { path: 'event', select: 'title publicId' },
    { path: 'booking', select: 'bookingRef packageName' },
    { path: 'respondedBy', select: 'name email' },
  ])
}

async function listMyReviews(user) {
  const [reviews, eligibleBookings, feedbackMessages, reviewStats, pendingContactReplies] =
    await Promise.all([
      Review.find({ customer: user._id })
        .sort({ createdAt: -1 })
        .populate('event', 'title publicId slug')
        .populate('booking', 'bookingRef packageName')
        .populate('respondedBy', 'name')
        .lean(),
      Booking.find({ customer: user._id, bookingStatus: 'completed' })
        .sort({ createdAt: -1 })
        .populate('event', 'title publicId slug status')
        .lean(),
      ContactMessage.find({ customer: user._id })
        .sort({ createdAt: -1 })
        .populate('event', 'title publicId')
        .lean(),
      Review.aggregate([
        { $match: { customer: user._id } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            average: { $avg: '$rating' },
            positive: { $sum: { $cond: [{ $gte: ['$rating', 4] }, 1, 0] } },
            pendingReplies: {
              $sum: { $cond: [{ $in: [{ $ifNull: ['$adminResponse', ''] }, ['', null]] }, 1, 0] },
            },
          },
        },
      ]),
      ContactMessage.countDocuments({
        customer: user._id,
        kind: { $in: ['suggestion', 'complaint'] },
        adminNote: { $in: ['', null] },
      }),
    ])
  const reviewedBookingIds = new Set(reviews.map((r) => String(r.booking?._id || r.booking)))
  const unreviewed = eligibleBookings.filter(
    (booking) =>
      booking.event?.status === 'completed' && !reviewedBookingIds.has(String(booking._id)),
  )
  const bookingIds = unreviewed.map((b) => b._id)
  const checkedTicketBookings = bookingIds.length
    ? await Ticket.find({ booking: { $in: bookingIds }, status: 'checked_in' }).distinct('booking')
    : []
  const checkedBookingSet = new Set(checkedTicketBookings.map(String))
  const pendingToReview = unreviewed.filter((booking) => checkedBookingSet.has(String(booking._id)))
  const bookedEventIds = await Booking.distinct('event', {
    customer: user._id,
    bookingStatus: { $nin: ['cancelled', 'rejected', 'refunded'] },
  })
  const complaintEvents = await Event.find({ _id: { $in: bookedEventIds } })
    .sort({ startDate: -1 })
    .select('title publicId status')
    .lean()
  const rawReviewStats = reviewStats[0] || { total: 0, average: 0, positive: 0, pendingReplies: 0 }
  return {
    reviews,
    pendingToReview,
    awaitingCheckInCount: Math.max(0, unreviewed.length - pendingToReview.length),
    suggestions: feedbackMessages.filter((message) => message.kind === 'suggestion'),
    complaints: feedbackMessages.filter((message) => message.kind === 'complaint'),
    complaintEvents,
    analytics: {
      totalReviews: rawReviewStats.total || 0,
      averageRating: Number((rawReviewStats.average || 0).toFixed(1)),
      positiveReviews: rawReviewStats.positive || 0,
      pendingAdminReplies: (rawReviewStats.pendingReplies || 0) + pendingContactReplies,
    },
  }
}

async function moderateReview(id, status, actor) {
  const review = await Review.findByIdAndUpdate(id, { status }, { new: true, runValidators: true })
  if (!review) throw new AppError('Review not found.', 404)
  await recordAuditLog({
    actor,
    action: `review.${status}`,
    targetType: 'Review',
    targetId: review._id,
  })
  return review
}

async function listOrganizers(query) {
  const filter = { role: 'organizer' }
  if (query.status && ['pending', 'approved', 'rejected'].includes(query.status)) {
    filter.organizerStatus = String(query.status)
  }
  const dateRange = buildDateRange(query)
  if (dateRange) filter.createdAt = dateRange
  if (typeof query.search === 'string' && query.search.trim()) {
    const value = escapeRegex(query.search.trim())
    filter.$or = ['name', 'email', 'phone', 'city'].map((key) => ({
      [key]: { $regex: value, $options: 'i' },
    }))
  }
  const [result, totalCount, pendingCount, approvedCount, rejectedCount] = await Promise.all([
    paged(User, filter, query, { createdAt: -1 }),
    User.countDocuments({ role: 'organizer' }),
    User.countDocuments({ role: 'organizer', organizerStatus: 'pending' }),
    User.countDocuments({ role: 'organizer', organizerStatus: 'approved' }),
    User.countDocuments({ role: 'organizer', organizerStatus: 'rejected' }),
  ])
  const orgIds = result.data.map((u) => u._id)
  const [eventCounts, revenueByOrg] = orgIds.length
    ? await Promise.all([
        Event.aggregate([
          { $match: { owner: { $in: orgIds } } },
          { $group: { _id: '$owner', eventsCount: { $sum: 1 } } },
        ]),
        Booking.aggregate([
          {
            $match: {
              organizer: { $in: orgIds },
              bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] },
            },
          },
          {
            $group: {
              _id: '$organizer',
              bookingsCount: { $sum: 1 },
              revenue: { $sum: '$advancePaid' },
            },
          },
        ]),
      ])
    : [[], []]
  const evMap = new Map(eventCounts.map((r) => [String(r._id), r.eventsCount]))
  const revMap = new Map(revenueByOrg.map((r) => [String(r._id), r]))

  return {
    data: result.data.map(
      ({ _id, name, email, phone, city, state, organizerStatus, isActive, createdAt }) => ({
        _id,
        name,
        email,
        phone,
        city,
        state,
        organizerStatus,
        isActive,
        createdAt,
        eventsCount: evMap.get(String(_id)) || 0,
        bookingsCount: revMap.get(String(_id))?.bookingsCount || 0,
        revenue: revMap.get(String(_id))?.revenue || 0,
      }),
    ),
    pagination: result.pagination,
    counts: {
      total: totalCount,
      pending: pendingCount,
      approved: approvedCount,
      rejected: rejectedCount,
    },
  }
}

async function moderateOrganizer(id, status, actor) {
  const organizer = await User.findOne({ _id: id, role: 'organizer' })
  if (!organizer) throw new AppError('Organizer account not found.', 404)
  organizer.organizerStatus = status
  organizer.isActive = status === 'approved'
  organizer.status = status === 'approved' ? 'active' : 'suspended'
  if (status !== 'approved') organizer.tokenVersion = (organizer.tokenVersion || 0) + 1
  await organizer.save()
  if (status !== 'approved') {
    await RefreshToken.updateMany(
      { user: organizer._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    )
  }
  await notify(
    organizer._id,
    `Organizer application ${status}`,
    status === 'approved'
      ? 'Your account is approved. You can now sign in and manage events.'
      : 'Your application was not approved. Contact support if you have questions.',
    'organizer',
    '/login',
  ).catch(() => {})
  await recordAuditLog({
    actor,
    action: `organizer.${status}`,
    targetType: 'User',
    targetId: organizer._id,
    details: { email: organizer.email },
  })
  return {
    data: {
      _id: organizer._id,
      organizerStatus: organizer.organizerStatus,
      isActive: organizer.isActive,
    },
    message:
      status === 'approved'
        ? 'Organizer approved. They can now sign in and manage events.'
        : 'Organizer application rejected.',
  }
}

async function listCustomers(query) {
  const filter = { role: 'customer' }
  if (typeof query.search === 'string' && query.search.trim()) {
    const value = escapeRegex(query.search.trim())
    filter.$or = ['name', 'email', 'phone'].map((key) => ({
      [key]: { $regex: value, $options: 'i' },
    }))
  }
  const sortFields = { registered: 'createdAt', name: 'name', email: 'email' }
  const sortField = sortFields[query.sortBy] || 'createdAt'
  const direction = query.sortOrder === 'asc' ? 1 : -1
  const result = await paged(User, filter, query, { [sortField]: direction, _id: -1 })
  return {
    data: result.data.map(({ _id, name, email, phone, city, state, isActive, createdAt }) => ({
      _id,
      name,
      email,
      phone,
      city,
      state,
      isActive,
      createdAt,
    })),
    pagination: result.pagination,
  }
}

async function updateCustomerStatus(id, isActive, actor) {
  if (typeof isActive !== 'boolean') throw new AppError('isActive must be true or false.', 400)
  const customer = await User.findOneAndUpdate(
    { _id: id, role: 'customer' },
    {
      isActive,
      status: isActive ? 'active' : 'suspended',
      ...(isActive ? {} : { $inc: { tokenVersion: 1 } }),
    },
    { new: true, runValidators: true },
  )
  if (!customer) throw new AppError('Customer not found.', 404)
  if (!isActive) {
    await RefreshToken.updateMany(
      { user: customer._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    )
  }
  await recordAuditLog({
    actor,
    action: isActive ? 'customer.activated' : 'customer.deactivated',
    targetType: 'User',
    targetId: customer._id,
  })
  return {
    data: { _id: customer._id, isActive: customer.isActive },
    message: customer.isActive ? 'Customer account activated.' : 'Customer account deactivated.',
  }
}

async function listAuditLogs(query) {
  const filter = {}
  if (query.action && String(query.action).trim()) {
    filter.action = { $regex: escapeRegex(String(query.action).trim()), $options: 'i' }
  }
  if (query.targetType && String(query.targetType).trim()) {
    filter.targetType = String(query.targetType).trim()
  }
  if (query.from || query.to) {
    const createdAt = {}
    if (query.from) createdAt.$gte = new Date(query.from)
    if (query.to) {
      const end = new Date(query.to)
      if (!Number.isNaN(end.getTime())) {
        if (String(query.to).length <= 10) end.setUTCHours(23, 59, 59, 999)
        createdAt.$lte = end
      }
    }
    if (Object.keys(createdAt).length) filter.createdAt = createdAt
  }
  const result = await paged(AuditLog, filter, query, { createdAt: -1 })
  const data = await AuditLog.populate(result.data, { path: 'actor', select: 'name email role' })
  return { data, pagination: result.pagination }
}

async function listOrganizerCoupons(user, query) {
  const result = await paged(Coupon, { owner: user._id }, query, { createdAt: -1 })
  const data = await Coupon.populate(result.data, { path: 'event', select: 'title publicId' })
  return { data, pagination: result.pagination }
}

async function createOrganizerCoupon(user, body) {
  let eventId = null
  if (body.event) {
    const owned = await Event.findOne({ _id: body.event, owner: user._id }).select('_id')
    if (!owned) throw new AppError('Selected event not found under your account.', 404)
    eventId = owned._id
  }
  const coupon = await Coupon.create({
    code: body.code.toUpperCase(),
    discountType: body.discountType,
    discountValue: Number(body.discountValue),
    minimumAmount: Number(body.minimumAmount || 0),
    maximumDiscount: Number(body.maximumDiscount || 0),
    startsAt: new Date(body.startsAt),
    expiresAt: new Date(body.expiresAt),
    usageLimit: Number(body.usageLimit || 0),
    active: body.active !== undefined ? Boolean(body.active) : true,
    owner: user._id,
    event: eventId,
  })
  await recordAuditLog({
    actor: user,
    action: 'organizer.coupon.created',
    targetType: 'Coupon',
    targetId: coupon.code,
  })
  return coupon
}

async function updateOrganizerCoupon(user, id, body) {
  const existing = await Coupon.findOne({ _id: id, owner: user._id })
  if (!existing) throw new AppError('Coupon not found.', 404)
  for (const key of ['active', 'expiresAt', 'usageLimit', 'minimumAmount', 'maximumDiscount']) {
    if (body[key] !== undefined) existing[key] = body[key]
  }
  await existing.save()
  return existing
}

async function deleteOrganizerCoupon(user, id) {
  const deleted = await Coupon.findOneAndDelete({ _id: id, owner: user._id })
  if (!deleted) throw new AppError('Coupon not found.', 404)
  return { deleted: true }
}

async function listOrganizerStaff(user, query) {
  const result = await paged(User, { role: 'staff', staffEmployer: user._id }, query, {
    createdAt: -1,
  })
  return {
    data: result.data.map(({ _id, name, email, phone, isActive, createdAt }) => ({
      _id,
      name,
      email,
      phone,
      isActive,
      createdAt,
    })),
    pagination: result.pagination,
  }
}

async function createOrganizerStaff(user, body) {
  const exists = await User.exists({ email: body.email.trim().toLowerCase() })
  if (exists) throw new AppError('An account with this email already exists.', 409)
  const staff = await User.create({
    name: body.name.trim(),
    email: body.email.trim().toLowerCase(),
    password: body.password,
    phone: body.phone || undefined,
    role: 'staff',
    staffEmployer: user._id,
    organizerStatus: 'approved',
    emailVerified: true,
    isActive: true,
  })
  await recordAuditLog({
    actor: user,
    action: 'organizer.staff.created',
    targetType: 'User',
    targetId: staff._id,
    details: { email: staff.email },
  })
  return {
    _id: staff._id,
    name: staff.name,
    email: staff.email,
    phone: staff.phone,
    role: staff.role,
    isActive: staff.isActive,
    createdAt: staff.createdAt,
  }
}

async function updateOrganizerStaffStatus(user, id, isActive) {
  if (typeof isActive !== 'boolean') throw new AppError('isActive must be true or false.', 400)
  const staff = await User.findOneAndUpdate(
    { _id: id, role: 'staff', staffEmployer: user._id },
    {
      isActive,
      status: isActive ? 'active' : 'suspended',
      ...(isActive ? {} : { $inc: { tokenVersion: 1 } }),
    },
    { new: true },
  )
  if (!staff) throw new AppError('Staff account not found.', 404)
  if (!isActive) {
    await RefreshToken.updateMany(
      { user: staff._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    )
  }
  await recordAuditLog({
    actor: user,
    action: isActive ? 'organizer.staff.activated' : 'organizer.staff.deactivated',
    targetType: 'User',
    targetId: staff._id,
  })
  return { _id: staff._id, isActive: staff.isActive }
}

async function listPublicCities() {
  return City.find({ isActive: true }).sort({ sortOrder: 1, name: 1 })
}

async function listAdminCities(query) {
  return paged(City, {}, { limit: 100, ...query }, { sortOrder: 1, name: 1 })
}

async function createCity(body, actor) {
  const slug = `${body.name}-${body.state}`
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug) throw new AppError('City name must include letters or numbers.', 400)
  const city = await City.create({
    name: body.name.trim(),
    state: body.state.trim(),
    slug,
    sortOrder: Number(body.sortOrder) || 0,
  })
  await recordAuditLog({
    actor,
    action: 'city.created',
    targetType: 'City',
    targetId: city._id,
    details: { name: city.name, state: city.state },
  })
  return city
}

async function updateCity(id, body, actor) {
  const city = await City.findById(id)
  if (!city) throw new AppError('City not found.', 404)
  if (body.name !== undefined) city.name = body.name.trim()
  if (body.state !== undefined) city.state = body.state.trim()
  if (body.sortOrder !== undefined) city.sortOrder = Number(body.sortOrder)
  if (body.isActive !== undefined) city.isActive = Boolean(body.isActive)
  await city.save()
  await recordAuditLog({
    actor,
    action: 'city.updated',
    targetType: 'City',
    targetId: city._id,
  })
  return city
}

async function listAdminEvents(query) {
  const filter = {}
  if (query.status) filter.status = String(query.status)
  if (query.moderationStatus) filter.moderationStatus = String(query.moderationStatus)
  if (query.approvalStatus) filter.approvalStatus = String(query.approvalStatus)
  if (query.isFeatured === 'true') filter.isFeatured = true
  else if (query.isFeatured === 'false') filter.isFeatured = false
  if (query.pendingQueue === 'true') {
    filter.$or = [{ approvalStatus: 'pending' }, { moderationStatus: 'pending' }]
  }
  if (query.category && String(query.category).trim()) {
    filter.category = String(query.category).trim()
  }
  const dateRange = buildDateRange(query)
  if (dateRange) filter.createdAt = dateRange
  if (typeof query.search === 'string' && query.search.trim()) {
    const val = escapeRegex(query.search.trim())
    const searchClause = ['title', 'city', 'state', 'venue', 'publicId'].map((k) => ({
      [k]: { $regex: val, $options: 'i' },
    }))
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchClause }]
      delete filter.$or
    } else {
      filter.$or = searchClause
    }
  }
  const result = await paged(Event, filter, query, { createdAt: -1 })
  const data = await Event.populate(result.data, { path: 'owner', select: 'name email' })
  return { data, pagination: result.pagination }
}

async function moderateAdminEvent(
  id,
  { moderationStatus, approvalStatus, isFeatured, reason },
  actor,
) {
  const event = await Event.findById(id)
  if (!event) throw new AppError('Event not found.', 404)

  const trimmedReason = String(reason || '').trim()
  if (approvalStatus === 'rejected' && !trimmedReason) {
    throw new AppError('Rejection reason is required.', 400)
  }
  let effectiveModeration = moderationStatus
  if (approvalStatus === 'approved' && !effectiveModeration) effectiveModeration = 'approved'
  if (approvalStatus === 'rejected' && !effectiveModeration) effectiveModeration = 'taken_down'
  if (approvalStatus === 'pending' && !effectiveModeration) effectiveModeration = 'pending'

  if (effectiveModeration !== undefined) {
    event.moderationStatus = effectiveModeration
    if (effectiveModeration === 'approved') {
      event.approvalStatus = 'approved'
      event.rejectionReason = ''
    } else if (effectiveModeration === 'pending') {
      event.approvalStatus = 'pending'
    } else if (effectiveModeration === 'taken_down') {
      event.approvalStatus = approvalStatus || 'rejected'
      event.rejectionReason = trimmedReason
      if (['published', 'live', 'ongoing'].includes(event.status)) {
        await cancelEventBookings(event)
        event.status = 'cancelled'
      }
    }
  } else if (approvalStatus !== undefined) {
    event.approvalStatus = approvalStatus
    if (approvalStatus === 'rejected') event.rejectionReason = trimmedReason
  }

  if (typeof isFeatured === 'boolean') {
    event.isFeatured = isFeatured
  }
  await event.save()

  if (effectiveModeration || approvalStatus) {
    const isRejectedOrTakenDown =
      effectiveModeration === 'taken_down' || approvalStatus === 'rejected'
    const isApproved = effectiveModeration === 'approved' || approvalStatus === 'approved'
    const reasonSuffix = trimmedReason ? ` Reason: ${trimmedReason}` : ''
    if (isApproved || isRejectedOrTakenDown) {
      await notify(
        event.owner,
        isApproved ? 'Event approved by Admin' : 'Event rejected / taken down',
        isApproved
          ? `Your event "${event.title}" passed moderation and is approved.${reasonSuffix}`
          : `Your event "${event.title}" was not approved or has been taken down.${reasonSuffix}`,
        'system',
        `/events/${event._id}`,
      ).catch(() => {})
      const organizerUser = await User.findById(event.owner)
        .select('name email notificationPreferences')
        .lean()
      if (organizerUser?.email && organizerUser?.notificationPreferences?.emailBooking !== false) {
        await sendEventApprovalEmail(organizerUser, event, {
          approved: isApproved,
          reason: trimmedReason,
        }).catch(() => {})
      }
    }
  }

  emitEventStatus({
    eventId: String(event._id),
    organizerId: String(event.owner),
    publicId: event.publicId,
    title: event.title,
    status: event.status,
    approvalStatus: event.approvalStatus,
    moderationStatus: event.moderationStatus,
    reason: trimmedReason || undefined,
  })

  await recordAuditLog({
    actor,
    action: effectiveModeration
      ? `event.moderation.${effectiveModeration}`
      : 'event.featured.updated',
    targetType: 'Event',
    targetId: event._id,
    details: {
      title: event.title,
      moderationStatus: event.moderationStatus,
      approvalStatus: event.approvalStatus,
      isFeatured: event.isFeatured,
      ...(trimmedReason ? { reason: trimmedReason } : {}),
    },
  })
  return {
    data: event,
    message:
      effectiveModeration === 'taken_down'
        ? 'Event rejected/taken down, organizer notified, and active bookings closed.'
        : effectiveModeration === 'approved'
          ? 'Event approved and organizer notified.'
          : 'Event controls updated.',
  }
}

async function listAdminUsers(query) {
  const baseFilter = query.includeAdmins === 'true' ? {} : { role: { $ne: 'admin' } }
  const filter = { ...baseFilter }
  if (query.role && ['customer', 'organizer', 'staff', 'admin'].includes(query.role)) {
    filter.role = String(query.role)
  }
  if (query.isActive === 'true') filter.isActive = true
  else if (query.isActive === 'false') filter.isActive = false
  const dateRange = buildDateRange(query)
  if (dateRange) filter.createdAt = dateRange
  if (typeof query.search === 'string' && query.search.trim()) {
    const val = escapeRegex(query.search.trim())
    filter.$or = [
      'name',
      'email',
      'phone',
      'location.city',
      'location.state',
      'location.district',
      'location.pincode',
    ].map((k) => ({
      [k]: { $regex: val, $options: 'i' },
    }))
  }
  const sortFields = { registered: 'createdAt', name: 'name', email: 'email' }
  const sortField = sortFields[query.sortBy] || 'createdAt'
  const sortDirection = query.sortOrder === 'asc' ? 1 : -1
  const [result, roleCounts, suspendedCount] = await Promise.all([
    paged(User, filter, query, { [sortField]: sortDirection, _id: -1 }),
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    User.countDocuments({ isActive: false }),
  ])
  const userIds = result.data.map((u) => u._id)
  const [bookingStats, spendStats] = userIds.length
    ? await Promise.all([
        Booking.aggregate([
          { $match: { customer: { $in: userIds } } },
          { $group: { _id: '$customer', bookingCount: { $sum: 1 } } },
        ]),
        Payment.aggregate([
          { $match: { customer: { $in: userIds }, status: 'verified' } },
          { $group: { _id: '$customer', totalSpent: { $sum: '$amount' } } },
        ]),
      ])
    : [[], []]
  const bkMap = new Map(bookingStats.map((r) => [String(r._id), r.bookingCount]))
  const spMap = new Map(spendStats.map((r) => [String(r._id), r.totalSpent]))
  const roleMap = Object.fromEntries(roleCounts.map((r) => [r._id, r.count]))

  return {
    data: result.data.map(
      ({
        _id,
        customerId,
        name,
        email,
        phone,
        city,
        state,
        location,
        role,
        organizerStatus,
        isActive,
        emailVerified,
        createdAt,
      }) => ({
        _id,
        customerId: customerId || `CUS-${String(_id).toUpperCase()}`,
        name,
        email,
        phone,
        city: location?.city || city,
        state: location?.state || state,
        role,
        organizerStatus,
        isActive,
        emailVerified: Boolean(emailVerified),
        createdAt,
        bookingCount: bkMap.get(String(_id)) || 0,
        totalSpent: spMap.get(String(_id)) || 0,
      }),
    ),
    pagination: result.pagination,
    counts: {
      total: Object.values(roleMap).reduce((a, b) => a + b, 0),
      customer: roleMap.customer || 0,
      organizer: roleMap.organizer || 0,
      staff: roleMap.staff || 0,
      admin: roleMap.admin || 0,
      suspended: suspendedCount,
    },
  }
}

async function getCustomerAnalytics() {
  const customerIds = await User.distinct('_id', { role: 'customer' })
  const [
    customerTotals,
    bookingTotal,
    paymentsByStatus,
    upiPayments,
    locationRows,
    gpsCustomers,
    consentedCustomers,
  ] = await Promise.all([
    User.aggregate([
      { $match: { role: 'customer' } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: { $sum: { $cond: ['$isActive', 1, 0] } },
        },
      },
    ]),
    Booking.countDocuments({ customer: { $in: customerIds } }),
    Payment.aggregate([
      { $match: { customer: { $in: customerIds } } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { customer: { $in: customerIds }, method: 'upi' } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
        },
      },
    ]),
    User.aggregate([
      { $match: { role: 'customer', 'location.locationConsent': true } },
      {
        $group: {
          _id: {
            country: { $ifNull: ['$location.country', 'Unknown country'] },
            state: { $ifNull: ['$location.state', '$state'] },
            district: { $ifNull: ['$location.district', ''] },
            city: { $ifNull: ['$location.city', '$city'] },
          },
          customers: { $sum: 1 },
        },
      },
      { $sort: { customers: -1 } },
      { $limit: 30 },
    ]),
    User.countDocuments({
      role: 'customer',
      'location.locationConsent': true,
      'location.gps.latitude': { $exists: true },
      'location.gps.longitude': { $exists: true },
    }),
    User.countDocuments({ role: 'customer', 'location.locationConsent': true }),
  ])
  const metric = (rows, status) => rows.find((row) => row._id === status) || { count: 0, amount: 0 }
  const successful = metric(paymentsByStatus, 'verified')
  const refunded = metric(paymentsByStatus, 'refunded')
  const pending = paymentsByStatus
    .filter((row) => ['pending', 'submitted'].includes(row._id))
    .reduce((acc, row) => ({ count: acc.count + row.count, amount: acc.amount + row.amount }), {
      count: 0,
      amount: 0,
    })
  const upiTotal = upiPayments.reduce((sum, row) => sum + row.count, 0)
  return {
    totalCustomers: customerTotals[0]?.total || 0,
    activeCustomers: customerTotals[0]?.active || 0,
    totalBookings: bookingTotal,
    totalUpiTransactions: upiTotal,
    successfulPayments: successful.count,
    failedPayments: metric(paymentsByStatus, 'failed').count,
    pendingPayments: pending.count,
    refundedPayments: refunded.count,
    verifiedRevenue: successful.amount,
    refundAmount: refunded.amount,
    upiByStatus: upiPayments.map(({ _id, count, amount }) => ({ status: _id, count, amount })),
    location: {
      consentedCustomers,
      gpsCustomers,
      byArea: locationRows.map((row) => ({ ...row._id, customers: row.customers })),
    },
  }
}

async function updateAdminUserRole(id, nextRole, actor) {
  if (String(id) === String(actor._id)) {
    throw new AppError('You cannot change your own role while signed in.', 400)
  }
  const user = await User.findById(id)
  if (!user) throw new AppError('User account not found.', 404)
  const previousRole = user.role
  user.role = nextRole
  if (nextRole === 'admin' || nextRole === 'customer') {
    user.organizerStatus = 'approved'
  }
  user.tokenVersion = (user.tokenVersion || 0) + 1
  await user.save()
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
  await recordAuditLog({
    actor,
    action: 'user.role.updated',
    targetType: 'User',
    targetId: user._id,
    details: { email: user.email, from: previousRole, to: nextRole },
  })
  return {
    data: { _id: user._id, role: user.role },
    message: `User role changed from ${previousRole} to ${nextRole}. Active sessions revoked.`,
  }
}

async function getAdminUserDetails(id, actor, query = {}) {
  const user = await User.findOne({ _id: id, role: { $ne: 'admin' } }).select(
    'customerId name email phone city state location role organizerStatus isActive emailVerified marketingConsent createdAt',
  )
  if (!user) throw new AppError('User account not found.', 404)
  if (user.role === 'customer' && !user.customerId) {
    user.customerId = `CUS-${String(user._id).toUpperCase()}`
  }
  if (actor && user.role === 'customer') {
    await recordAuditLog({
      actor,
      action: 'customer.profile.viewed',
      targetType: 'User',
      targetId: user._id,
    })
  }

  const [bookingResult, paymentResult, spentAgg, hostedEventsCount] = await Promise.all([
    paged(
      Booking,
      { customer: user._id },
      { page: query.bookingPage, limit: 10 },
      { createdAt: -1 },
    ),
    paged(
      Payment,
      { customer: user._id },
      { page: query.paymentPage, limit: 10 },
      { createdAt: -1 },
    ),
    Payment.aggregate([
      { $match: { customer: user._id, status: 'verified' } },
      { $group: { _id: null, totalSpent: { $sum: '$amount' } } },
    ]),
    Event.countDocuments({ owner: user._id }),
  ])

  const totalBookings = await Booking.countDocuments({ customer: user._id })

  const bookings = await Booking.populate(bookingResult.data, {
    path: 'event',
    select: 'title startDate city publicId',
  })
  return {
    user,
    summary: {
      totalBookings,
      totalSpent: spentAgg[0]?.totalSpent || 0,
      hostedEventsCount,
    },
    bookings,
    bookingPagination: bookingResult.pagination,
    payments: paymentResult.data.map((payment) => ({
      paymentId: payment.paymentId,
      bookingRef: payment.bookingRef,
      amount: payment.amount,
      method: payment.method,
      status: payment.status,
      gatewayReference: payment.gatewayReference,
      gatewayPaymentId: payment.gatewayPaymentId,
      createdAt: payment.createdAt,
      verifiedAt: payment.verifiedAt,
      refundId: payment.refundId,
    })),
    paymentPagination: paymentResult.pagination,
  }
}

async function updateUserStatus(id, isActive, actor) {
  if (typeof isActive !== 'boolean') throw new AppError('isActive must be true or false.', 400)
  const user = await User.findOneAndUpdate(
    { _id: id, role: { $ne: 'admin' } },
    {
      isActive,
      status: isActive ? 'active' : 'suspended',
      ...(isActive ? {} : { $inc: { tokenVersion: 1 } }),
    },
    { new: true },
  )
  if (!user) throw new AppError('User account not found.', 404)
  if (!isActive) {
    await RefreshToken.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    )
  }
  await recordAuditLog({
    actor,
    action: isActive ? 'user.activated' : 'user.suspended',
    targetType: 'User',
    targetId: user._id,
    details: { role: user.role, email: user.email },
  })
  return {
    data: { _id: user._id, isActive: user.isActive, role: user.role },
    message: user.isActive ? 'User account activated.' : 'User account suspended.',
  }
}

async function listAdminRefunds(query) {
  const refundStatuses = ['cancellation_requested', 'cancelled', 'refunded']
  const filter = {
    bookingStatus:
      query.status && refundStatuses.includes(query.status)
        ? String(query.status)
        : { $in: refundStatuses },
  }
  const dateRange = buildDateRange(query)
  if (dateRange) filter.updatedAt = dateRange
  if (typeof query.search === 'string' && query.search.trim()) {
    const val = escapeRegex(query.search.trim())
    filter.$or = ['bookingRef', 'name', 'email', 'phone'].map((k) => ({
      [k]: { $regex: val, $options: 'i' },
    }))
  }
  const [result, summaryAgg] = await Promise.all([
    paged(Booking, filter, query, { updatedAt: -1 }),
    Booking.aggregate([
      { $match: { bookingStatus: { $in: refundStatuses } } },
      {
        $group: {
          _id: '$bookingStatus',
          count: { $sum: 1 },
          amount: {
            $sum: {
              $cond: [
                { $eq: ['$bookingStatus', 'cancellation_requested'] },
                {
                  $cond: [
                    { $gt: [{ $ifNull: ['$eligibleRefundAmount', 0] }, 0] },
                    '$eligibleRefundAmount',
                    '$advancePaid',
                  ],
                },
                { $ifNull: ['$refundedAmount', '$advancePaid'] },
              ],
            },
          },
        },
      },
    ]),
  ])
  const data = await Booking.populate(result.data, [
    { path: 'event', select: 'title startDate city' },
    { path: 'organizer', select: 'name email' },
  ])
  const summaryMap = Object.fromEntries(summaryAgg.map((r) => [r._id, r]))
  return {
    data,
    pagination: result.pagination,
    summary: {
      requestedCount: summaryMap.cancellation_requested?.count || 0,
      pendingRefundAmount: summaryMap.cancellation_requested?.amount || 0,
      refundedCount: summaryMap.refunded?.count || 0,
      totalRefundedAmount: summaryMap.refunded?.amount || 0,
    },
  }
}

async function getDashboardStats(user, query = {}) {
  const now = new Date()
  if (user.role === 'customer') {
    const [summary, paidData] = await Promise.all([
      Booking.aggregate([
        { $match: { customer: user._id } },
        {
          $lookup: {
            from: 'events',
            localField: 'event',
            foreignField: '_id',
            as: 'eventData',
          },
        },
        { $unwind: { path: '$eventData', preserveNullAndEmptyArrays: true } },
        {
          $addFields: {
            dashboardDate: { $ifNull: ['$eventDate', '$eventData.startDate'] },
            activeBooking: { $not: [{ $in: ['$bookingStatus', ['cancelled', 'refunded']] }] },
            isCompleted: {
              $or: [
                { $eq: ['$bookingStatus', 'completed'] },
                { $eq: ['$eventData.status', 'completed'] },
              ],
            },
          },
        },
        {
          $group: {
            _id: null,
            totalBookings: { $sum: 1 },
            upcomingEvents: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      '$activeBooking',
                      { $gte: ['$dashboardDate', now] },
                      { $ne: ['$bookingStatus', 'completed'] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            completedEvents: { $sum: { $cond: ['$isCompleted', 1, 0] } },
            pendingPayments: {
              $sum: {
                $cond: [{ $and: ['$activeBooking', { $gt: ['$remainingAmount', 0] }] }, 1, 0],
              },
            },
            pendingBalance: { $sum: { $cond: ['$activeBooking', '$remainingAmount', 0] } },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { customer: user._id, status: 'verified' } },
        { $group: { _id: null, totalSpent: { $sum: '$amount' } } },
      ]),
    ])
    return {
      totalBookings: summary[0]?.totalBookings || 0,
      upcomingEvents: summary[0]?.upcomingEvents || 0,
      completedEvents: summary[0]?.completedEvents || 0,
      pendingPayments: summary[0]?.pendingPayments || 0,
      pendingBalance: summary[0]?.pendingBalance || 0,
      totalSpent: paidData[0]?.totalSpent || 0,
    }
  }

  if (user.role === 'admin') {
    const customRange = buildDateRange(query)
    const rangeMap = { '7d': 7, '30d': 30, '90d': 90 }
    const days = rangeMap[String(query.range || '')]
    const since =
      query.range === 'all'
        ? new Date(0)
        : days
          ? new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
          : new Date(now.getFullYear(), now.getMonth() - 11, 1)
    const rangeMatch = customRange
      ? { createdAt: customRange }
      : query.range === 'all'
        ? {}
        : { createdAt: { $gte: since } }

    const [
      totalUsers,
      totalCustomers,
      totalOrganizers,
      pendingOrganizers,
      totalStaff,
      suspendedUsers,
      totalEvents,
      publishedEvents,
      eventsPendingReview,
      totalBookings,
      confirmedBookings,
      pendingBookings,
      pendingManualPayments,
      pendingRefundRequests,
      pendingReviews,
      openComplaints,
      openInquiries,
      totalIssuedTickets,
      checkedInTickets,
      revenueData,
      refundedData,
      pendingData,
      byCategory,
      bookingStates,
      paymentStates,
      paymentMethods,
      monthlyBookings,
      monthlyRevenue,
      upcomingEvents,
      recentBookings,
      recentPayments,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'organizer' }),
      User.countDocuments({ role: 'organizer', organizerStatus: 'pending' }),
      User.countDocuments({ role: 'staff' }),
      User.countDocuments({ isActive: false }),
      Event.countDocuments(),
      Event.countDocuments({ status: 'published' }),
      Event.countDocuments({ moderationStatus: 'pending' }),
      Booking.countDocuments(rangeMatch),
      Booking.countDocuments({ ...rangeMatch, bookingStatus: 'confirmed' }),
      Booking.countDocuments({
        bookingStatus: { $in: ['pending', 'advance_pending', 'advance_paid'] },
      }),
      Payment.countDocuments({ status: 'submitted' }),
      Booking.countDocuments({ bookingStatus: 'cancellation_requested' }),
      Review.countDocuments({ status: 'pending' }),
      ContactMessage.countDocuments({ status: 'new', kind: 'complaint' }),
      ContactMessage.countDocuments({ status: 'new', kind: 'inquiry' }),
      Ticket.countDocuments({ status: { $ne: 'cancelled' } }),
      Ticket.countDocuments({ status: 'checked_in' }),
      Payment.aggregate([
        { $match: { status: 'verified', ...rangeMatch } },
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' },
            commission: { $sum: '$platformCommission' },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { status: 'refunded', ...rangeMatch } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$refundedAmount', '$amount'] } } } },
      ]),
      Booking.aggregate([
        { $match: { bookingStatus: { $nin: ['cancelled', 'refunded'] } } },
        { $group: { _id: null, total: { $sum: '$remainingAmount' } } },
      ]),
      Event.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
      Booking.aggregate([
        { $match: rangeMatch },
        { $group: { _id: '$bookingStatus', count: { $sum: 1 } } },
      ]),
      Payment.aggregate([
        { $match: rangeMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', ...rangeMatch } },
        { $group: { _id: '$method', total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
      Booking.aggregate([
        { $match: rangeMatch },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', ...rangeMatch } },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' },
            },
            revenue: { $sum: '$amount' },
            tickets: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Event.find({ status: 'published', startDate: { $gte: now } })
        .sort({ startDate: 1 })
        .limit(5),
      Booking.find(customRange ? rangeMatch : {})
        .sort({ createdAt: -1 })
        .limit(8)
        .populate('event', 'title startDate city'),
      Payment.find(customRange ? rangeMatch : {})
        .sort({ createdAt: -1 })
        .limit(8)
        .populate([
          {
            path: 'booking',
            populate: [
              { path: 'event', select: 'title startDate city venue' },
              { path: 'customer', select: 'name email phone' },
              { path: 'organizer', select: 'name email' },
            ],
          },
          { path: 'verifiedBy', select: 'name email' },
        ]),
    ])

    const counts = (rows) => Object.fromEntries(rows.map((row) => [row._id || 'other', row.count]))
    const revenueByDay = monthlyRevenue.map((row) => ({
      date: `${row._id}-01`,
      revenue: row.revenue,
      tickets: row.tickets,
    }))
    const paidAmount = revenueData[0]?.total || 0
    const commissionTotal = revenueData[0]?.commission || 0
    const [topEventRevenue, ticketSalesAgg, ticketCountsAgg] = await Promise.all([
      Payment.aggregate([
        { $match: { status: 'verified', ...rangeMatch } },
        {
          $lookup: {
            from: 'bookings',
            localField: 'booking',
            foreignField: '_id',
            as: 'bookingData',
          },
        },
        { $unwind: '$bookingData' },
        { $group: { _id: '$bookingData.event', revenue: { $sum: '$amount' } } },
        { $sort: { revenue: -1 } },
        { $limit: 5 },
        { $lookup: { from: 'events', localField: '_id', foreignField: '_id', as: 'eventData' } },
        { $unwind: '$eventData' },
        {
          $project: {
            _id: 0,
            eventId: '$eventData._id',
            title: '$eventData.title',
            category: '$eventData.category',
            revenue: 1,
          },
        },
      ]),
      Booking.aggregate([
        {
          $match: { ...rangeMatch, bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] } },
        },
        { $group: { _id: null, total: { $sum: '$quantity' } } },
      ]),
      Booking.aggregate([
        {
          $match: { ...rangeMatch, bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] } },
        },
        { $group: { _id: '$event', ticketsSold: { $sum: '$quantity' } } },
      ]),
    ])
    const adminTicketMap = new Map(ticketCountsAgg.map((row) => [String(row._id), row.ticketsSold]))
    const adminTopEvents = topEventRevenue.map((ev) => ({
      ...ev,
      eventId: String(ev.eventId),
      ticketsSold: adminTicketMap.get(String(ev.eventId)) || 0,
    }))
    const attendanceRate = totalIssuedTickets
      ? Math.round((checkedInTickets / totalIssuedTickets) * 100)
      : 0

    return {
      totalUsers,
      totalCustomers,
      totalOrganizers,
      pendingOrganizers,
      totalStaff,
      suspendedUsers,
      totalEvents,
      publishedEvents,
      eventsPendingReview,
      totalBookings,
      confirmedBookings,
      pendingBookings,
      pendingManualPayments,
      pendingRefundRequests,
      pendingReviews,
      openComplaints,
      openInquiries,
      totalIssuedTickets,
      checkedInTickets,
      attendanceRate,
      revenue: paidAmount,
      platformCommission: commissionTotal,
      organizerNetRevenue: Math.max(0, paidAmount - commissionTotal),
      refundedTotal: refundedData[0]?.total || 0,
      advanceRevenue: paidAmount,
      pendingRevenue: pendingData[0]?.total || 0,
      eventsByCategory: counts(byCategory),
      bookingsByStatus: counts(bookingStates),
      paymentsByStatus: counts(paymentStates),
      paymentMethodBreakdown: paymentMethods.map((m) => ({
        method: m._id || 'upi',
        total: m.total,
        count: m.count,
      })),
      monthlyBookings: monthlyBookings.map((row) => ({ month: row._id, bookings: row.count })),
      monthlyRevenue: revenueByDay,
      upcomingEvents,
      recentBookings,
      recentPayments,
      bookingCount: totalBookings,
      totalAttendees: totalCustomers,
      upcomingEventsCount: upcomingEvents.length,
      checkInRate: attendanceRate,
      nextEvents: upcomingEvents,
      ticketSales: ticketSalesAgg[0]?.total || 0,
      revenueByDay,
      topEvents: adminTopEvents,
    }
  }

  const owner = user._id
  const since = new Date(now.getFullYear(), now.getMonth() - 11, 1)
  const ownerBookingIds = await Booking.find({ organizer: owner }).distinct('_id')
  const [
    events,
    totalAttendees,
    byStatus,
    byCategory,
    rsvp,
    checkedIn,
    confirmed,
    bookings,
    nextEvents,
    upcomingCount,
    completedEvents,
    totalBookings,
    monthlyBookings,
    monthlyRevenue,
    pendingData,
  ] = await Promise.all([
    Event.countDocuments({ owner }),
    Attendee.countDocuments({ owner }),
    Event.aggregate([{ $match: { owner } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Event.aggregate([{ $match: { owner } }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    Attendee.aggregate([
      { $match: { owner } },
      { $group: { _id: '$rsvpStatus', count: { $sum: 1 } } },
    ]),
    Attendee.countDocuments({ owner, checkedIn: true }),
    Attendee.countDocuments({ owner, rsvpStatus: 'confirmed' }),
    Booking.find({ organizer: owner, bookingStatus: { $nin: ['cancelled', 'refunded'] } }),
    Event.find({ owner, status: 'published', startDate: { $gte: now } })
      .sort({ startDate: 1 })
      .limit(5),
    Event.countDocuments({ owner, status: 'published', startDate: { $gte: now } }),
    Event.countDocuments({ owner, status: 'completed' }),
    Booking.countDocuments({ organizer: owner }),
    Booking.aggregate([
      { $match: { organizer: owner, createdAt: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([
      {
        $match: {
          booking: { $in: ownerBookingIds },
          status: 'verified',
          createdAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' } },
          revenue: { $sum: '$amount' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Booking.aggregate([
      { $match: { organizer: owner, bookingStatus: { $nin: ['cancelled', 'refunded'] } } },
      { $group: { _id: null, total: { $sum: '$remainingAmount' } } },
    ]),
  ])

  const values = (list) => Object.fromEntries(list.map((row) => [row._id, row.count]))
  const paymentTotals = await Payment.aggregate([
    { $match: { booking: { $in: bookings.map((booking) => booking._id) }, status: 'verified' } },
    { $group: { _id: null, revenue: { $sum: '$amount' }, payments: { $sum: 1 } } },
  ])
  const advanceReceived = bookings.reduce(
    (sum, booking) =>
      sum + Math.min(Number(booking.advancePaid || 0), Number(booking.advanceAmount || 0)),
    0,
  )
  const [
    topEventRevenue,
    recentBookings,
    confirmedBookingCount,
    totalIssuedTickets,
    checkedInTickets,
  ] = await Promise.all([
    Payment.aggregate([
      { $match: { booking: { $in: bookings.map((booking) => booking._id) }, status: 'verified' } },
      {
        $lookup: {
          from: 'bookings',
          localField: 'booking',
          foreignField: '_id',
          as: 'bookingData',
        },
      },
      { $unwind: '$bookingData' },
      { $group: { _id: '$bookingData.event', revenue: { $sum: '$amount' } } },
      { $sort: { revenue: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'events', localField: '_id', foreignField: '_id', as: 'eventData' } },
      { $unwind: '$eventData' },
      {
        $project: {
          _id: 0,
          eventId: '$eventData._id',
          title: '$eventData.title',
          category: '$eventData.category',
          revenue: 1,
        },
      },
    ]),
    Booking.find({ organizer: owner })
      .sort({ createdAt: -1 })
      .limit(6)
      .populate('event', 'title startDate city'),
    Booking.countDocuments({
      organizer: owner,
      bookingStatus: { $in: ['confirmed', 'completed'] },
    }),
    Ticket.countDocuments({
      event: { $in: await Event.find({ owner }).distinct('_id') },
      status: { $ne: 'cancelled' },
    }),
    Ticket.countDocuments({
      event: { $in: await Event.find({ owner }).distinct('_id') },
      status: 'checked_in',
    }),
  ])

  const ticketSales = bookings.reduce((sum, booking) => sum + Number(booking.quantity || 0), 0)
  const topEventIds = topEventRevenue.map((event) => event.eventId)
  const ticketsByEvent = await Booking.aggregate([
    {
      $match: {
        organizer: owner,
        event: { $in: topEventIds },
        bookingStatus: { $nin: ['cancelled', 'refunded'] },
      },
    },
    { $group: { _id: '$event', ticketsSold: { $sum: '$quantity' } } },
  ])
  const ticketCounts = new Map(
    ticketsByEvent.map((event) => [event._id.toString(), event.ticketsSold]),
  )
  const topEvents = topEventRevenue.map((event) => ({
    ...event,
    eventId: event.eventId.toString(),
    ticketsSold: ticketCounts.get(event.eventId.toString()) || 0,
  }))

  const conversionRate = totalBookings
    ? Math.round((confirmedBookingCount / totalBookings) * 100)
    : 0
  const attendanceRate = totalIssuedTickets
    ? Math.round((checkedInTickets / totalIssuedTickets) * 100)
    : confirmed
      ? Math.round((checkedIn / confirmed) * 100)
      : 0

  return {
    totalEvents: events,
    upcomingEvents: upcomingCount,
    completedEvents,
    totalBookings,
    confirmedBookings: confirmedBookingCount,
    conversionRate,
    totalIssuedTickets,
    checkedInTickets,
    attendanceRate,
    totalAttendees,
    eventsByStatus: values(byStatus),
    eventsByCategory: values(byCategory),
    rsvpBreakdown: values(rsvp),
    checkInRate: attendanceRate,
    nextEvents,
    ticketSales,
    revenue: paymentTotals[0]?.revenue || 0,
    advanceRevenue: advanceReceived,
    pendingRevenue: pendingData[0]?.total || 0,
    bookingCount: bookings.length,
    monthlyBookings: monthlyBookings.map((row) => ({ month: row._id, bookings: row.count })),
    monthlyRevenue: monthlyRevenue.map((row) => ({ month: row._id, revenue: row.revenue })),
    revenueByDay: [],
    topEvents,
    recentBookings,
  }
}

function csvCellSafe(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function buildDateRangeFilter(query) {
  if (!query.from && !query.to) return {}
  const range = {}
  if (query.from) range.$gte = new Date(query.from)
  if (query.to) {
    const end = new Date(query.to)
    if (!Number.isNaN(end.getTime())) {
      if (String(query.to).length <= 10) end.setUTCHours(23, 59, 59, 999)
      range.$lte = end
    }
  }
  return Object.keys(range).length ? { createdAt: range } : {}
}

async function getAdminReports(query = {}) {
  const dateFilter = buildDateRangeFilter(query)
  const [
    verifiedAgg,
    refundedAgg,
    methodAgg,
    bookingAgg,
    events,
    bookingsByEvent,
    ticketsByEvent,
    revenueByEvent,
    monthlyRevenue,
    revenueByCityCategory,
  ] = await Promise.all([
    Payment.aggregate([
      { $match: { status: { $in: ['verified', 'refunded'] }, ...dateFilter } },
      {
        $group: {
          _id: null,
          grossRevenue: { $sum: '$amount' },
          platformCommission: {
            $sum: { $cond: [{ $eq: ['$status', 'verified'] }, '$platformCommission', 0] },
          },
          organizerNet: {
            $sum: { $cond: [{ $eq: ['$status', 'verified'] }, '$organizerNetAmount', 0] },
          },
          count: { $sum: { $cond: [{ $eq: ['$status', 'verified'] }, 1, 0] } },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { status: 'refunded', ...dateFilter } },
      {
        $group: {
          _id: null,
          refundedAmount: { $sum: { $ifNull: ['$refundedAmount', '$amount'] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { status: 'verified', ...dateFilter } },
      { $group: { _id: '$method', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1 } },
    ]),
    Booking.aggregate([
      { $match: { ...dateFilter, bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] } } },
      { $group: { _id: null, bookings: { $sum: 1 }, ticketsSold: { $sum: '$quantity' } } },
    ]),
    Event.find()
      .sort({ startDate: -1 })
      .limit(100)
      .select('title city category status capacity availableSeats startDate')
      .lean(),
    Booking.aggregate([
      { $match: { ...dateFilter, bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] } } },
      { $group: { _id: '$event', bookings: { $sum: 1 }, bookedSeats: { $sum: '$quantity' } } },
    ]),
    Ticket.aggregate([
      { $match: { status: { $ne: 'cancelled' }, ...dateFilter } },
      {
        $group: {
          _id: '$event',
          issued: { $sum: 1 },
          checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'checked_in'] }, 1, 0] } },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { status: { $in: ['verified', 'refunded'] }, ...dateFilter } },
      { $lookup: { from: 'bookings', localField: 'booking', foreignField: '_id', as: 'b' } },
      { $unwind: '$b' },
      {
        $group: {
          _id: '$b.event',
          grossRevenue: { $sum: '$amount' },
          commission: {
            $sum: { $cond: [{ $eq: ['$status', 'verified'] }, '$platformCommission', 0] },
          },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { status: { $in: ['verified', 'refunded'] }, ...dateFilter } },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: '$createdAt',
              timezone: 'Asia/Kolkata',
            },
          },
          revenue: { $sum: '$amount' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([
      { $match: { status: { $in: ['verified', 'refunded'] }, ...dateFilter } },
      {
        $lookup: {
          from: 'bookings',
          localField: 'booking',
          foreignField: '_id',
          as: 'bookingData',
        },
      },
      { $unwind: '$bookingData' },
      {
        $lookup: {
          from: 'events',
          localField: 'bookingData.event',
          foreignField: '_id',
          as: 'eventData',
        },
      },
      { $unwind: '$eventData' },
      {
        $group: {
          _id: {
            city: { $ifNull: ['$eventData.city', 'Unknown'] },
            category: { $ifNull: ['$eventData.category', 'other'] },
          },
          revenue: { $sum: '$amount' },
        },
      },
    ]),
  ])

  const bkMap = new Map(bookingsByEvent.map((r) => [String(r._id), r]))
  const tckMap = new Map(ticketsByEvent.map((r) => [String(r._id), r]))
  const revMap = new Map(revenueByEvent.map((r) => [String(r._id), r]))

  const eventBreakdown = events.map((ev) => {
    const id = String(ev._id)
    const b = bkMap.get(id) || { bookings: 0, bookedSeats: 0 }
    const t = tckMap.get(id) || { issued: 0, checkedIn: 0 }
    const r = revMap.get(id) || { grossRevenue: 0, commission: 0 }
    const sold = Math.max(0, Number(ev.capacity || 0) - Number(ev.availableSeats || 0))
    const occupancyRate = ev.capacity ? Math.min(100, Math.round((sold / ev.capacity) * 100)) : 0
    const attendanceRate = t.issued ? Math.round((t.checkedIn / t.issued) * 100) : 0
    return {
      _id: ev._id,
      title: ev.title,
      city: ev.city || '—',
      category: ev.category,
      status: ev.status,
      capacity: ev.capacity,
      bookedSeats: b.bookedSeats,
      bookingsCount: b.bookings,
      ticketsIssued: t.issued,
      checkedInCount: t.checkedIn,
      occupancyRate,
      attendanceRate,
      grossRevenue: r.grossRevenue,
      commission: r.commission,
    }
  })

  const v = verifiedAgg[0] || { grossRevenue: 0, platformCommission: 0, organizerNet: 0, count: 0 }
  const rf = refundedAgg[0] || { refundedAmount: 0, count: 0 }
  const cityTotals = new Map()
  const categoryTotals = new Map()
  for (const row of revenueByCityCategory) {
    const city = String(row._id.city || 'Unknown')
    const category = String(row._id.category || 'other')
    cityTotals.set(city, (cityTotals.get(city) || 0) + row.revenue)
    categoryTotals.set(category, (categoryTotals.get(category) || 0) + row.revenue)
  }

  return {
    summary: {
      grossRevenue: v.grossRevenue,
      platformCommission: v.platformCommission,
      organizerNet: v.organizerNet,
      netSettlement: Math.max(0, v.grossRevenue - rf.refundedAmount),
      refundedAmount: rf.refundedAmount,
      refundCount: rf.count,
      verifiedPaymentsCount: v.count,
      totalBookingsInRange: bookingAgg[0]?.bookings || 0,
      totalTicketsSold: bookingAgg[0]?.ticketsSold || 0,
    },
    paymentMethods: methodAgg.map((m) => ({
      method: m._id || 'upi',
      amount: m.amount,
      count: m.count,
    })),
    monthly: monthlyRevenue.map((row) => ({ month: row._id, revenue: row.revenue })),
    byCity: [...cityTotals]
      .map(([city, revenue]) => ({ city, revenue }))
      .sort((a, b) => b.revenue - a.revenue),
    byCategory: [...categoryTotals]
      .map(([category, revenue]) => ({ category, revenue }))
      .sort((a, b) => b.revenue - a.revenue),
    eventBreakdown,
  }
}

async function exportAdminReportsCsv(query = {}) {
  const type = String(query.type || 'events')
  const dateFilter = buildDateRangeFilter(query)
  if (type === 'payments') {
    const paymentFilter = { ...dateFilter }
    if (query.status) paymentFilter.status = String(query.status)
    if (query.method) paymentFilter.method = String(query.method)
    if (typeof query.event === 'string' && query.event.trim()) {
      const eventPattern = new RegExp(escapeRegex(query.event.trim()), 'i')
      const eventIds = await Event.find({
        $or: [{ title: eventPattern }, { city: eventPattern }, { publicId: eventPattern }],
      }).distinct('_id')
      paymentFilter.booking = {
        $in: await Booking.find({ event: { $in: eventIds } }).distinct('_id'),
      }
    }
    if (typeof query.search === 'string' && query.search.trim()) {
      const clean = escapeRegex(query.search.trim())
      const matchingCustomerBookings = await Booking.find({
        $or: [
          { name: { $regex: clean, $options: 'i' } },
          { email: { $regex: clean, $options: 'i' } },
        ],
      }).distinct('_id')
      paymentFilter.$or = [
        'paymentId',
        'bookingRef',
        'gatewayReference',
        'manualReference',
        'gatewayOrderId',
        'gatewayPaymentId',
      ].map((key) => ({ [key]: { $regex: clean, $options: 'i' } }))
      if (matchingCustomerBookings.length) {
        paymentFilter.$or.push({ booking: { $in: matchingCustomerBookings } })
      }
    }
    const payments = await Payment.find(paymentFilter)
      .sort({ createdAt: -1 })
      .limit(5000)
      .populate({
        path: 'booking',
        select: 'bookingRef name email',
        populate: { path: 'event', select: 'title' },
      })
      .lean()
    const headers = [
      'Payment ID',
      'Booking Ref',
      'Event',
      'Customer',
      'Email',
      'Method',
      'Amount INR',
      'Refunded INR',
      'Commission INR',
      'Status',
      'Reference',
      'Date',
    ]
    const rows = payments.map((p) => [
      p.paymentId,
      p.bookingRef,
      p.booking?.event?.title || '',
      p.booking?.name || '',
      p.booking?.email || '',
      p.method,
      p.amount,
      p.refundedAmount || 0,
      p.platformCommission || 0,
      p.status,
      p.gatewayReference || p.gatewayPaymentId || '',
      new Date(p.createdAt).toISOString(),
    ])
    return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCellSafe).join(',')).join('\r\n')}`
  }

  if (type === 'users') {
    const users = await User.find(dateFilter).sort({ createdAt: -1 }).limit(5000).lean()
    const headers = [
      'Name',
      'Email',
      'Phone',
      'Role',
      'Organizer Status',
      'Account Active',
      'City',
      'State',
      'Joined',
    ]
    const rows = users.map((u) => [
      u.name,
      u.email,
      u.phone || '',
      u.role,
      u.organizerStatus || '',
      u.isActive ? 'Active' : 'Suspended',
      u.city || '',
      u.state || '',
      new Date(u.createdAt).toISOString(),
    ])
    return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCellSafe).join(',')).join('\r\n')}`
  }

  const report = await getAdminReports(query)
  if (type === 'cities') {
    const headers = ['City', 'Gross Revenue INR']
    const rows = report.byCity.map((city) => [city.city, city.revenue])
    return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCellSafe).join(',')).join('\r\n')}`
  }

  const headers = [
    'Event',
    'City',
    'Category',
    'Status',
    'Capacity',
    'Booked Seats',
    'Occupancy %',
    'Tickets Issued',
    'Checked In',
    'Turnout %',
    'Gross Revenue INR',
    'Commission INR',
  ]
  const rows = report.eventBreakdown.map((e) => [
    e.title,
    e.city,
    e.category,
    e.status,
    e.capacity,
    e.bookedSeats,
    e.occupancyRate,
    e.ticketsIssued,
    e.checkedInCount,
    e.attendanceRate,
    e.grossRevenue,
    e.commission,
  ])
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCellSafe).join(',')).join('\r\n')}`
}

async function sendAdminAnnouncement(body, actor) {
  let recipients
  let targetEvent = null
  if (body.audience === 'event_attendees') {
    if (!body.eventId) throw new AppError('Choose an event for attendee announcements.', 400)
    targetEvent = await Event.findById(body.eventId).select('_id title')
    if (!targetEvent) throw new AppError('Selected event not found.', 404)
    const bookings = await Booking.find({
      event: targetEvent._id,
      bookingStatus: {
        $in: ['pending', 'advance_pending', 'advance_paid', 'confirmed', 'completed'],
      },
    })
      .select('customer email')
      .lean()
    const userIds = [
      ...new Set(
        bookings
          .map((b) => b.customer)
          .filter(Boolean)
          .map(String),
      ),
    ]
    recipients = userIds.length
      ? await User.find({ _id: { $in: userIds }, isActive: true })
          .select('_id email marketingConsent')
          .lean()
      : []
  } else {
    const roleFilter =
      body.audience === 'customers'
        ? { role: 'customer' }
        : body.audience === 'organizers'
          ? { role: 'organizer' }
          : {}
    recipients = await User.find({ ...roleFilter, isActive: true })
      .select('_id email marketingConsent')
      .lean()
  }

  const title = body.title.trim()
  const message = body.message.trim()
  const notificationResults = await Promise.allSettled(
    recipients.map((u) =>
      notify(u._id, title, message, 'announcement', targetEvent ? '/bookings' : '/notifications'),
    ),
  )
  const inAppCount = notificationResults.filter(
    (result) => result.status === 'fulfilled' && result.value,
  ).length
  const inAppFailed = notificationResults.filter((result) => result.status === 'rejected').length

  let emailsSent = 0
  let emailsSkipped = 0
  let emailsFailed = 0
  if (body.sendEmail) {
    const emailTargets = recipients.filter((u) => u.email)
    const emailResults = await Promise.allSettled(
      emailTargets.map((u) =>
        sendMailSafe({
          to: u.email,
          subject: `[Tickety] ${title}`,
          text: `${message}\n\n--\nTickety Platform Team`,
        }),
      ),
    )
    emailsSent = emailResults.filter(
      (result) => result.status === 'fulfilled' && result.value?.delivered,
    ).length
    emailsSkipped = emailResults.filter(
      (result) => result.status === 'fulfilled' && result.value?.skipped,
    ).length
    emailsFailed = emailResults.filter(
      (result) =>
        result.status === 'rejected' ||
        (result.status === 'fulfilled' && !result.value?.delivered && !result.value?.skipped),
    ).length
  }

  await recordAuditLog({
    actor,
    action: 'announcement.broadcast',
    targetType: 'Announcement',
    targetId: targetEvent ? String(targetEvent._id) : body.audience,
    details: {
      audience: body.audience,
      title,
      inAppCount,
      inAppFailed,
      emailsSent,
      emailsSkipped,
      emailsFailed,
    },
  })
  return {
    recipientCount: recipients.length,
    inAppCount,
    inAppFailed,
    emailsSent,
    emailsSkipped,
    emailsFailed,
    audience: body.audience,
    title,
  }
}

async function getSecurityStatus() {
  const [activeRefreshTokens, adminCount, suspendedCount, securityLogs] = await Promise.all([
    RefreshToken.countDocuments({ revokedAt: null, usedAt: null, expiresAt: { $gt: new Date() } }),
    User.countDocuments({ role: 'admin', isActive: true }),
    User.countDocuments({ isActive: false }),
    AuditLog.find({
      action: { $regex: /(suspend|activated|role|refund|taken_down|revoked)/i },
    })
      .sort({ createdAt: -1 })
      .limit(12)
      .populate('actor', 'name email role')
      .lean(),
  ])
  return {
    activeRefreshTokens,
    adminCount,
    suspendedCount,
    posture: {
      helmet: true,
      csrfDoubleSubmit: true,
      httpOnlyRefreshRotation: true,
      rateLimiting: true,
    },
    recentSecurityLogs: securityLogs,
  }
}

async function revokeSecuritySessions(body, actor) {
  if (body?.userId) {
    const target = await User.findById(body.userId)
    if (!target) throw new AppError('User account not found.', 404)
    target.tokenVersion = (target.tokenVersion || 0) + 1
    await target.save()
    const rev = await RefreshToken.updateMany(
      { user: target._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    )
    await recordAuditLog({
      actor,
      action: 'security.sessions.revoked',
      targetType: 'User',
      targetId: target._id,
      details: { email: target.email, revokedTokens: rev.modifiedCount || 0 },
    })
    return { revokedTokens: rev.modifiedCount || 0, scope: target.email }
  }

  await User.updateMany({ _id: { $ne: actor._id } }, { $inc: { tokenVersion: 1 } })
  const rev = await RefreshToken.updateMany(
    { user: { $ne: actor._id }, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
  await recordAuditLog({
    actor,
    action: 'security.sessions.revoked_all',
    targetType: 'Security',
    targetId: 'platform',
    details: { revokedTokens: rev.modifiedCount || 0 },
  })
  return { revokedTokens: rev.modifiedCount || 0, scope: 'all_other_users' }
}

async function forceCancelAdminBooking(id, reason, actor) {
  const booking = await Booking.findById(id)
  if (!booking) throw new AppError('Booking not found.', 404)
  if (['cancelled', 'refunded', 'completed', 'rejected'].includes(booking.bookingStatus)) {
    throw new AppError('Booking is already closed and cannot be force-cancelled.', 409)
  }

  const trimmedReason = String(reason || '').trim() || 'Force-cancelled by platform admin'
  const paid = Number(booking.advancePaid || 0)
  booking.cancellationReason = trimmedReason
  booking.holdExpiresAt = null

  if (paid > 0) {
    booking.bookingStatus = 'cancellation_requested'
    booking.eligibleRefundAmount = paid
  } else {
    booking.bookingStatus = 'cancelled'
    booking.fulfillmentStatus = 'cancelled'
    booking.paymentStatus = 'failed'
    await Promise.all([
      Payment.updateMany(
        { booking: booking._id, status: { $in: ['pending', 'submitted'] } },
        { $set: { status: 'failed' } },
      ),
      Ticket.updateMany(
        { booking: booking._id, status: { $ne: 'cancelled' } },
        { $set: { status: 'cancelled' } },
      ),
      Event.updateOne({ _id: booking.event }, { $inc: { availableSeats: booking.quantity } }),
    ])
  }
  await booking.save()
  await emitEventUpdate(booking.event)

  await Promise.all([
    booking.customer
      ? notify(
          booking.customer,
          'Booking force-cancelled by Admin',
          `Booking ${booking.bookingRef} was cancelled by administration. ${trimmedReason}`,
          'booking',
          `/bookings/${booking.bookingRef}`,
        ).catch(() => {})
      : Promise.resolve(),
    notify(
      booking.organizer,
      'Admin force-cancelled booking',
      `${booking.bookingRef} was force-cancelled (${trimmedReason}).`,
      'booking',
      '/admin/bookings',
    ).catch(() => {}),
  ])

  await recordAuditLog({
    actor,
    action: 'booking.admin.force_cancel',
    targetType: 'Booking',
    targetId: booking.bookingRef,
    details: { reason: trimmedReason, paidAmount: paid },
  })
  return booking
}

async function toggleBookingFraudFlag(id, { flagged, reason }, actor) {
  const booking = await Booking.findById(id)
  if (!booking) throw new AppError('Booking not found.', 404)

  const trimmedReason = String(reason || '').trim()
  booking.fraudFlagged = Boolean(flagged)
  booking.fraudReason = booking.fraudFlagged ? trimmedReason || 'Flagged for risk review' : ''
  booking.flaggedAt = booking.fraudFlagged ? new Date() : null
  booking.flaggedBy = booking.fraudFlagged ? actor._id : null
  await booking.save()

  await recordAuditLog({
    actor,
    action: booking.fraudFlagged ? 'booking.fraud.flagged' : 'booking.fraud.cleared',
    targetType: 'Booking',
    targetId: booking.bookingRef,
    details: {
      fraudFlagged: booking.fraudFlagged,
      ...(trimmedReason ? { reason: trimmedReason } : {}),
    },
  })
  return booking
}

async function searchAdminEntities(q) {
  const trimmed = String(q || '').trim()
  if (trimmed.length < 2) {
    return { users: [], events: [], orders: [] }
  }
  const rx = { $regex: escapeRegex(trimmed), $options: 'i' }

  const [users, events, bookings] = await Promise.all([
    User.find({ $or: [{ name: rx }, { email: rx }, { phone: rx }, { customerId: rx }] })
      .select('_id name email role isActive')
      .limit(5)
      .lean(),
    Event.find({ $or: [{ title: rx }, { city: rx }, { publicId: rx }] })
      .select('_id title city status moderationStatus')
      .limit(5)
      .lean(),
    Booking.find({ $or: [{ bookingRef: rx }, { name: rx }, { email: rx }] })
      .select('_id bookingRef name email bookingStatus totalAmount fraudFlagged')
      .limit(5)
      .lean(),
  ])

  return { users, events, orders: bookings }
}

async function hydrateRuntimeEmailConfig() {
  const settings = await PlatformSettings.findOne({ key: 'platform' })
    .select('+emailConfig.passwordEncrypted')
    .lean()
  const cfg = settings?.emailConfig
  if (!cfg || !cfg.enabled || !cfg.host || !cfg.user || !cfg.passwordEncrypted) {
    setRuntimeSmtpConfig(null)
    return false
  }
  const decrypted = decryptSecret(cfg.passwordEncrypted)
  if (!decrypted) {
    setRuntimeSmtpConfig(null)
    return false
  }
  setRuntimeSmtpConfig({
    enabled: true,
    provider: cfg.provider || 'gmail',
    host: cfg.host,
    port: cfg.port || 587,
    secure: Boolean(cfg.secure),
    user: cfg.user,
    password: decrypted,
    from: cfg.from || '',
  })
  return true
}

async function getEmailSettings() {
  const [settings, recentJobs, statusGroups] = await Promise.all([
    PlatformSettings.findOne({ key: 'platform' }).select('+emailConfig.passwordEncrypted').lean(),
    EmailJob.find({})
      .select('to subject category status provider attempts maxAttempts lastError sentAt createdAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    EmailJob.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ])

  const counts = { sent: 0, pending: 0, failed: 0, skipped: 0 }
  for (const item of statusGroups) {
    if (item?._id && item._id in counts) counts[item._id] = item.count
  }

  const effective = getEffectiveSmtpConfig()
  const stored = settings?.emailConfig || {}
  const resendConfigured = Boolean(process.env.RESEND_API_KEY)

  return {
    configured: isEmailDeliveryConfigured(),
    source: resendConfigured ? 'resend' : effective?.source || 'none',
    resendConfigured,
    provider: effective?.provider || stored.provider || 'gmail',
    enabled: effective ? true : Boolean(stored.enabled),
    host: effective?.host || stored.host || 'smtp.gmail.com',
    port: Number(effective?.port || stored.port || 587),
    secure: effective ? Boolean(effective.secure) : Boolean(stored.secure),
    user: effective?.user || stored.user || '',
    from: effective?.from || stored.from || (effective?.user ? `Tickety <${effective.user}>` : ''),
    hasPassword: Boolean(effective?.password || stored.passwordEncrypted),
    updatedAt: stored.updatedAt || null,
    summary: counts,
    recentJobs,
  }
}

async function saveEmailSettings(body, actor) {
  const existing = await PlatformSettings.findOne({ key: 'platform' }).select(
    '+emailConfig.passwordEncrypted',
  )
  const current = existing?.emailConfig || {}
  const provider = body.provider || current.provider || 'gmail'
  const host =
    String(
      body.host ?? (provider === 'gmail' ? current.host || 'smtp.gmail.com' : current.host || ''),
    ).trim() || (provider === 'gmail' ? 'smtp.gmail.com' : '')
  const port = Number(body.port ?? current.port ?? 587)
  const secure = body.secure !== undefined ? Boolean(body.secure) : port === 465
  const user = String(body.user !== undefined ? body.user : current.user || '').trim()
  const from = String(body.from !== undefined ? body.from : current.from || '').trim()
  const enabled = body.enabled !== undefined ? Boolean(body.enabled) : true

  const existingDecrypted = current.passwordEncrypted
    ? decryptSecret(current.passwordEncrypted)
    : ''
  const rawPassword = body.password ? String(body.password) : existingDecrypted
  if (enabled && (!host || !user || !rawPassword)) {
    throw new AppError(
      'Enter your Gmail/SMTP email address, SMTP host, and App Password to enable email delivery.',
      400,
    )
  }

  const nextPasswordEncrypted = body.password
    ? encryptSecret(body.password)
    : current.passwordEncrypted || ''

  const updated = await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    {
      $set: {
        emailConfig: {
          enabled,
          provider,
          host,
          port,
          secure,
          user,
          passwordEncrypted: nextPasswordEncrypted,
          from,
          updatedAt: new Date(),
        },
        updatedBy: actor._id,
      },
    },
    { upsert: true, new: true },
  )

  if (enabled && rawPassword) {
    setRuntimeSmtpConfig({
      enabled: true,
      provider,
      host,
      port,
      secure,
      user,
      password: rawPassword,
      from,
    })
  } else {
    setRuntimeSmtpConfig(null)
  }

  await recordAuditLog({
    actor,
    action: 'admin.email_settings.updated',
    targetType: 'PlatformSettings',
    targetId: String(updated._id),
    details: { enabled, provider, host, port, user },
  })

  return getEmailSettings()
}

async function testEmailDelivery(body, actor) {
  const recipient = String(body?.to || actor?.email || '')
    .trim()
    .toLowerCase()
  if (!recipient || !/^\S+@\S+\.\S+$/.test(recipient)) {
    throw new AppError('Provide a valid recipient email address for the test email.', 400)
  }
  if (!isEmailDeliveryConfigured()) {
    throw new AppError(
      'Email transport is not configured yet. Save your Gmail App Password or Resend key first.',
      400,
    )
  }

  try {
    const verifyRes = await verifyEmailTransport()
    const subject = 'Tickety Gmail / SMTP Test Email'
    const html = buildBrandedEmail({
      eyebrow: 'EMAIL DELIVERY TEST',
      title: 'Your Tickety email delivery is active',
      intro: `This test message confirms that OTP sign-in codes, email verification, password resets, and booking ticket stubs can now reach ${recipient}.`,
      badgeText: verifyRes.provider || 'smtp',
      badgeColor: '#00796B',
      details: [
        { label: 'Recipient', value: recipient },
        { label: 'Provider', value: (verifyRes.provider || 'smtp').toUpperCase() },
        { label: 'Triggered by', value: actor?.email || 'Admin' },
      ],
    })
    const sendRes = await sendMailImmediate({
      to: recipient,
      subject,
      text: `Tickety test email succeeded via ${verifyRes.provider}. OTP, verification, and ticket emails are now active.`,
      html,
    })
    await EmailJob.create({
      to: recipient,
      subject,
      text: 'Tickety Gmail/SMTP verification test',
      category: 'admin_test',
      refId: String(actor?._id || ''),
      status: sendRes.delivered ? 'sent' : 'skipped',
      provider: sendRes.provider || 'smtp',
      attempts: 1,
      sentAt: sendRes.delivered ? new Date() : null,
    })
    await recordAuditLog({
      actor,
      action: 'admin.email.tested',
      targetType: 'EmailJob',
      targetId: recipient,
      details: { provider: sendRes.provider, delivered: Boolean(sendRes.delivered) },
    })
    return {
      verified: true,
      delivered: Boolean(sendRes.delivered),
      provider: sendRes.provider,
      to: recipient,
    }
  } catch (error) {
    const rawMsg = String(error?.message || 'SMTP connection failed')
    const gmailHint = /535|Username and Password not accepted|BadCredentials/i.test(rawMsg)
      ? ' Gmail requires 2-Step Verification and a 16-character Google App Password (not your normal Gmail password).'
      : ''
    throw new AppError(`Email test failed: ${rawMsg}.${gmailHint}`, 502)
  }
}

async function retryEmailDelivery(jobId, actor) {
  const job = await EmailJob.findById(jobId)
  if (!job) throw new AppError('Email log entry not found.', 404)
  if (!isEmailDeliveryConfigured()) {
    throw new AppError('Configure Gmail/SMTP credentials before retrying email delivery.', 400)
  }
  job.status = 'pending'
  job.nextAttemptAt = new Date()
  job.maxAttempts = Math.max(Number(job.maxAttempts || 4), Number(job.attempts || 0) + 1)
  const result = await deliverEmailJob(job)
  await recordAuditLog({
    actor,
    action: 'admin.email.retried',
    targetType: 'EmailJob',
    targetId: String(job._id),
    details: { to: job.to, delivered: Boolean(result?.delivered) },
  })
  return { job, result }
}

module.exports = {
  getPublicSiteContent,
  saveSiteContent,
  getFinanceSettings,
  saveFinanceSettings,
  listCoupons,
  listPublicCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  listOrganizerCoupons,
  createOrganizerCoupon,
  updateOrganizerCoupon,
  deleteOrganizerCoupon,
  listOrganizerStaff,
  createOrganizerStaff,
  updateOrganizerStaffStatus,
  validatePublicCoupon,
  submitContactMessage,
  listContactMessages,
  updateContactStatus,
  listPublicCategories,
  listAdminCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listPublicCities,
  listAdminCities,
  createCity,
  updateCity,
  listAdminEvents,
  moderateAdminEvent,
  forceCancelAdminBooking,
  toggleBookingFraudFlag,
  searchAdminEntities,
  listAdminUsers,
  getAdminUserDetails,
  getCustomerAnalytics,
  updateUserStatus,
  updateAdminUserRole,
  listAdminRefunds,
  listPublicEventReviews,
  createEventReview,
  updateMyReview,
  deleteMyReview,
  getReviewEligibility,
  listAdminReviews,
  listMyReviews,
  moderateReview,
  respondToReview,
  listOrganizers,
  moderateOrganizer,
  listCustomers,
  updateCustomerStatus,
  listAuditLogs,
  getDashboardStats,
  getAdminReports,
  exportAdminReportsCsv,
  sendAdminAnnouncement,
  getSecurityStatus,
  revokeSecuritySessions,
  hydrateRuntimeEmailConfig,
  getEmailSettings,
  saveEmailSettings,
  testEmailDelivery,
  retryEmailDelivery,
}
