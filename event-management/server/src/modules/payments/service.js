const { createHash, createHmac, randomUUID, timingSafeEqual } = require('crypto')
const fs = require('fs')
const path = require('path')
const { Payment, WebhookEvent } = require('./model')
const { Booking, Hold, Order } = require('../bookings/model')
const { Event } = require('../events/model')
const { PlatformSettings } = require('../admin/model')
const { recordAuditLog } = require('../admin/audit')
const {
  bookingForRole,
  bookingTokenIsValid,
  convertHeldToSoldForOrder,
  restoreSoldForOrder,
} = require('../bookings/service')
const { notify } = require('../notifications/service')
const { Ticket } = require('../tickets/model')
const { cancelTicketsForBooking, issueTicketsForBooking } = require('../tickets/service')
const envConfig = require('../../shared/config/env')
const { releaseExpiredHolds } = require('../../shared/jobs/holdSweep')
const {
  emitEventUpdate,
  emitAdminDashboardUpdate,
  emitOrderPaid,
} = require('../../shared/realtime/socket')
const { AppError } = require('../../shared/utils/http')
const { hasValidMagicBytes } = require('../../shared/middleware/security')
const { sendBookingConfirmationEmail } = require('../../shared/utils/mailer')
const { buildDateRange, escapeRegex, paged } = require('../../shared/utils/pagination')

const PAYMENT_PROOF_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

function getPaymentProofDirectory() {
  const configuredDirectory = process.env.PAYMENT_PROOF_DIR
  if (process.env.NODE_ENV === 'production' && !configuredDirectory) {
    throw new Error('PAYMENT_PROOF_DIR must point to persistent private storage in production.')
  }
  return path.resolve(
    configuredDirectory || path.join(__dirname, '../../../private/payment-proofs'),
  )
}

async function ensurePaymentProofStorage() {
  const directory = getPaymentProofDirectory()
  await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 })
  await fs.promises.chmod(directory, 0o700)
  await fs.promises.access(directory, fs.constants.W_OK)
  return directory
}

async function storePaymentProof(file) {
  if (!file) return null
  const extension = PAYMENT_PROOF_TYPES[file.mimetype]
  if (!extension || !(await hasValidMagicBytes(file.path, 'image'))) {
    throw new AppError('Payment proof must be a valid JPG, PNG, WebP, or GIF image.', 400)
  }

  const fileKey = `${randomUUID()}.${extension}`
  const directory = await ensurePaymentProofStorage()
  const filePath = path.join(directory, fileKey)
  try {
    await fs.promises.copyFile(file.path, filePath, fs.constants.COPYFILE_EXCL)
    await fs.promises.chmod(filePath, 0o600)
  } catch (error) {
    await fs.promises.unlink(filePath).catch((cleanupError) => {
      if (cleanupError.code !== 'ENOENT') {
        console.error('Payment proof cleanup failed:', cleanupError.message)
      }
    })
    throw error
  }
  return { fileKey, filePath, contentType: file.mimetype }
}

async function applyVerifiedPayment(payment, userId = null) {
  const setting = await PlatformSettings.findOne({ key: 'platform' })
  const percent = Number(setting?.commissionPercent || 0)
  payment.platformCommission = Math.round(payment.amount * percent) / 100
  payment.organizerNetAmount = Math.max(0, payment.amount - payment.platformCommission)
  payment.status = 'verified'
  if (userId) payment.verifiedBy = userId
  if (!payment.verifiedAt) payment.verifiedAt = new Date()
  await payment.save()

  const booking = await Booking.findById(payment.booking)
  if (!booking) return null

  const paid = await Payment.aggregate([
    { $match: { booking: payment.booking, status: 'verified' } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ])
  booking.advancePaid = Math.min(booking.totalAmount, paid[0]?.total || 0)
  booking.remainingAmount = Math.max(0, booking.totalAmount - booking.advancePaid)
  booking.paymentStatus = booking.remainingAmount === 0 ? 'fully_paid' : 'partially_paid'
  booking.holdExpiresAt = null
  if (
    booking.advancePaid >= booking.advanceAmount &&
    !['cancelled', 'refunded', 'rejected'].includes(booking.bookingStatus)
  ) {
    booking.bookingStatus = 'confirmed'
  }
  await booking.save()

  let orderDoc = null
  const orderId = payment.order || booking.order
  if (orderId) {
    orderDoc = await Order.findOneAndUpdate(
      { _id: orderId, status: 'pending' },
      { $set: { status: 'paid', paymentStatus: booking.paymentStatus, holdExpiresAt: null } },
      { new: true },
    )
    if (orderDoc) {
      await Promise.all([
        convertHeldToSoldForOrder(orderDoc),
        Hold.updateMany(
          { order: orderDoc._id, status: 'active' },
          { $set: { status: 'converted' } },
        ),
      ])
    } else {
      orderDoc = await Order.findById(orderId)
    }
  }

  let confirmedTickets = []
  if (booking.bookingStatus === 'confirmed' || orderDoc?.status === 'paid') {
    await issueTicketsForBooking(booking, orderDoc)
    confirmedTickets = await Ticket.find({ booking: booking._id, status: { $ne: 'cancelled' } })
      .sort({ createdAt: 1 })
      .limit(1)
      .lean()
  }

  const event = await Event.findById(booking.event)
  if (event) {
    await sendBookingConfirmationEmail(
      booking,
      event,
      confirmedTickets,
      'Your Tickety payment is confirmed',
      'Your payment has been verified and your QR tickets are ready.',
    )
  }
  await notify(
    booking.customer,
    'Advance payment verified',
    `Payment for ${booking.bookingRef} has been verified.`,
    'payment',
    '/payments',
  ).catch((err) => console.error('Notification failed:', err.message))

  await emitEventUpdate(booking.event)
  emitOrderPaid({
    eventId: String(booking.event),
    organizerId: String(booking.organizer),
    customerId: booking.customer ? String(booking.customer) : '',
    orderRef: orderDoc?.orderRef || '',
    bookingRef: booking.bookingRef,
    amount: payment.amount,
    quantity: booking.quantity,
    customerName: booking.name,
    eventTitle: event?.title || '',
  })
  return booking
}

async function resolveBookingForCheckout(refOrOrder, body = {}) {
  const targetRef = refOrOrder || body.bookingRef
  if (body.orderRef) {
    const order = await Order.findOne({ orderRef: String(body.orderRef).trim() })
    if (order?.booking) {
      return Booking.findById(order.booking).select('+accessTokenHash')
    }
    if (order) return null
  }
  if (targetRef && String(targetRef).startsWith('ORD-')) {
    const order = await Order.findOne({ orderRef: String(targetRef).trim() })
    if (order?.booking) {
      return Booking.findById(order.booking).select('+accessTokenHash')
    }
  }
  if (!targetRef) return null
  return Booking.findOne({ bookingRef: String(targetRef).trim() }).select('+accessTokenHash')
}

async function createRazorpayOrder(bookingRef, body, user) {
  const razorpay = envConfig.getRazorpay()
  if (!razorpay) {
    throw new AppError(
      'Online payments are not configured yet. The organizer can accept a manual UPI transfer.',
      503,
    )
  }

  const initialBooking = await resolveBookingForCheckout(bookingRef, body)
  if (!initialBooking) throw new AppError('Booking or order not found.', 404)
  await releaseExpiredHolds(initialBooking.event)
  const booking = await Booking.findById(initialBooking._id).select('+accessTokenHash')
  const orderDoc = booking.order ? await Order.findById(booking.order) : null

  const ownsBooking = user?.role === 'customer' && booking.customer?.equals(user._id)
  if (!bookingTokenIsValid(booking, body.bookingAccessToken) && !ownsBooking) {
    throw new AppError('Booking access could not be verified.', 403)
  }
  if (['cancelled', 'refunded', 'completed', 'rejected'].includes(booking.bookingStatus)) {
    throw new AppError('Payment hold has expired or booking cannot be paid.', 409)
  }

  const amount =
    booking.advancePaid < booking.advanceAmount
      ? booking.advanceAmount - booking.advancePaid
      : booking.remainingAmount
  if (amount <= 0) throw new AppError('No payment is due for this booking.', 409)

  const expectedPaise =
    orderDoc?.amountPaise && booking.advancePaid === 0
      ? orderDoc.amountPaise
      : Math.round(amount * 100)

  if (
    body.amount !== undefined &&
    Number(body.amount) !== expectedPaise &&
    Math.round(Number(body.amount) * 100) !== expectedPaise
  ) {
    throw new AppError('Payment amount mismatch. Price tampering is not permitted.', 400)
  }
  if (body.amountPaise !== undefined && Number(body.amountPaise) !== expectedPaise) {
    throw new AppError('Payment amount mismatch. Price tampering is not permitted.', 400)
  }

  const pending = await Payment.findOne({
    booking: booking._id,
    status: 'pending',
    gatewayOrderId: { $exists: true },
  }).sort({ createdAt: -1 })
  if (pending) {
    const order = await razorpay.orders.fetch(pending.gatewayOrderId)
    return {
      data: {
        orderId: order.id,
        keyId: process.env.RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
        bookingRef: booking.bookingRef,
        orderRef: orderDoc?.orderRef || '',
        paymentId: pending.paymentId,
      },
      status: 200,
    }
  }

  const order = await razorpay.orders.create({
    amount: expectedPaise,
    currency: 'INR',
    receipt: `${orderDoc?.orderRef || booking.bookingRef}-${randomUUID().slice(0, 8)}`,
    notes: { bookingRef: booking.bookingRef, ...(orderDoc ? { orderRef: orderDoc.orderRef } : {}) },
  })
  const payment = await Payment.create({
    paymentId: `PAY-${randomUUID().slice(0, 12).toUpperCase()}`,
    booking: booking._id,
    order: orderDoc?._id || null,
    bookingRef: booking.bookingRef,
    customer: booking.customer,
    amount,
    amountPaise: expectedPaise,
    currency: 'INR',
    method: booking.paymentMethod,
    status: 'pending',
    gatewayOrderId: order.id,
    gatewayReference: order.id,
  })
  emitAdminDashboardUpdate()
  return {
    data: {
      orderId: order.id,
      keyId: process.env.RAZORPAY_KEY_ID,
      amount: order.amount,
      currency: order.currency,
      bookingRef: booking.bookingRef,
      orderRef: orderDoc?.orderRef || '',
      paymentId: payment.paymentId,
    },
    status: 201,
  }
}

async function verifyRazorpayPayment(bookingRef, body, user) {
  const razorpay = envConfig.getRazorpay()
  if (!razorpay) throw new AppError('Online payments are not configured.', 503)

  const booking = await resolveBookingForCheckout(bookingRef, body)
  if (!booking) throw new AppError('Booking or order not found.', 404)

  const ownsBooking = user?.role === 'customer' && booking.customer?.equals(user._id)
  if (!bookingTokenIsValid(booking, body.bookingAccessToken) && !ownsBooking) {
    throw new AppError('Booking access could not be verified.', 403)
  }

  const {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  } = body

  const payment = await Payment.findOne({ booking: booking._id, gatewayOrderId: orderId })
  if (!payment || !['pending', 'failed', 'verified'].includes(payment.status)) {
    throw new AppError('Payment order not found.', 404)
  }
  if (payment.status === 'verified' && payment.gatewayPaymentId === paymentId) {
    return {
      data: {
        bookingRef: booking.bookingRef,
        paymentStatus: booking.paymentStatus,
        bookingStatus: booking.bookingStatus,
        remainingAmount: booking.remainingAmount,
      },
      message: 'Payment already verified.',
    }
  }

  const expected = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest()
  let supplied
  try {
    supplied = Buffer.from(signature, 'hex')
  } catch {
    throw new AppError('Payment signature could not be verified.', 400)
  }
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
    throw new AppError('Payment signature could not be verified.', 400)
  }

  const expectedPaise = payment.amountPaise || Math.round(payment.amount * 100)
  let gatewayPayment = await razorpay.payments.fetch(paymentId)
  if (
    gatewayPayment.order_id !== orderId ||
    gatewayPayment.amount !== expectedPaise ||
    gatewayPayment.currency !== 'INR'
  ) {
    throw new AppError('The payment details do not match this booking.', 400)
  }
  if (gatewayPayment.status === 'authorized') {
    gatewayPayment = await razorpay.payments.capture(paymentId, gatewayPayment.amount, 'INR')
  }
  if (gatewayPayment.status !== 'captured') {
    throw new AppError('Payment has not been captured yet.', 409)
  }

  const resolvedMethod = ['upi', 'card', 'netbanking', 'wallet'].includes(gatewayPayment.method)
    ? gatewayPayment.method
    : payment.method

  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $nin: ['verified', 'refunded'] } },
    {
      $set: {
        status: 'verified',
        gatewayPaymentId: paymentId,
        method: resolvedMethod,
        verifiedAt: new Date(),
      },
    },
    { new: true },
  )
  if (!claimed) {
    const refreshedBooking = await Booking.findById(booking._id)
    return {
      data: {
        bookingRef: refreshedBooking.bookingRef,
        paymentId,
        amountPaid: refreshedBooking.advancePaid,
        remainingAmount: refreshedBooking.remainingAmount,
        bookingStatus: refreshedBooking.bookingStatus,
        paymentStatus: refreshedBooking.paymentStatus,
      },
      message: 'Payment already verified.',
    }
  }

  const updated = await applyVerifiedPayment(claimed)
  return {
    data: {
      bookingRef: updated.bookingRef,
      paymentId,
      amountPaid: updated.advancePaid,
      remainingAmount: updated.remainingAmount,
      bookingStatus: updated.bookingStatus,
      paymentStatus: updated.paymentStatus,
    },
    message: 'Payment successful and booking confirmed.',
  }
}

async function processRazorpayWebhook(req) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET
  const signature = req.headers['x-razorpay-signature']
  if (!webhookSecret || !signature || !req.rawBody) {
    throw new AppError('Webhook verification is not configured.', 503)
  }

  const expected = createHmac('sha256', webhookSecret).update(req.rawBody).digest()
  let supplied
  try {
    supplied = Buffer.from(String(signature), 'hex')
  } catch {
    throw new AppError('Invalid webhook signature.', 400)
  }
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
    throw new AppError('Invalid webhook signature.', 400)
  }

  const eventType = String(req.body?.event || '')
  const entity = req.body?.payload?.payment?.entity
  const refundEntity = req.body?.payload?.refund?.entity
  const headerEventId = req.headers['x-razorpay-event-id']
  const fallbackEventKey = `${eventType}:${refundEntity?.id || entity?.id || createHash('sha256').update(req.rawBody).digest('hex')}`
  const eventId =
    typeof headerEventId === 'string' && headerEventId.trim()
      ? headerEventId.trim()
      : fallbackEventKey

  try {
    await WebhookEvent.create({
      eventId,
      eventType,
      orderId: entity?.order_id || '',
      paymentEntityId: refundEntity?.payment_id || entity?.id || '',
    })
  } catch (err) {
    if (err.code === 11000) return { received: true, duplicate: true }
    throw err
  }

  try {
    if (eventType === 'payment.authorized' && entity?.order_id) {
      await Payment.updateOne(
        { gatewayOrderId: entity.order_id, status: 'pending' },
        { $set: { gatewayPaymentId: entity.id } },
      )
    }

    if (eventType === 'payment.captured' && entity?.order_id) {
      const candidate = await Payment.findOne({ gatewayOrderId: entity.order_id })
      const expectedPaise = candidate?.amountPaise || Math.round((candidate?.amount || 0) * 100)
      if (
        candidate &&
        candidate.status !== 'refunded' &&
        entity.amount === expectedPaise &&
        entity.currency === 'INR'
      ) {
        const resolvedMethod = ['upi', 'card', 'netbanking', 'wallet'].includes(entity.method)
          ? entity.method
          : candidate.method
        const claimed = await Payment.findOneAndUpdate(
          { _id: candidate._id, status: { $nin: ['verified', 'refunded'] } },
          {
            $set: {
              status: 'verified',
              gatewayPaymentId: entity.id,
              method: resolvedMethod,
              verifiedAt: new Date(),
            },
          },
          { new: true },
        )
        if (claimed) await applyVerifiedPayment(claimed)
      }
    }

    if (eventType === 'payment.failed' && entity?.order_id) {
      await Payment.updateOne(
        { gatewayOrderId: entity.order_id, status: 'pending' },
        { $set: { status: 'failed', gatewayPaymentId: entity.id } },
      )
    }

    if (
      (eventType === 'refund.processed' || eventType === 'payment.refunded') &&
      (refundEntity?.payment_id || entity?.id || entity?.order_id)
    ) {
      const paymentIdCandidate = refundEntity?.payment_id || entity?.id
      const orderIdCandidate = entity?.order_id
      const orFilters = []
      if (paymentIdCandidate) orFilters.push({ gatewayPaymentId: paymentIdCandidate })
      if (orderIdCandidate) orFilters.push({ gatewayOrderId: orderIdCandidate })
      const paymentFilter = orFilters.length === 1 ? orFilters[0] : { $or: orFilters }

      const refundAmountPaise = refundEntity?.amount ?? entity?.amount
      const refundedAmount =
        Number.isFinite(Number(refundAmountPaise)) && Number(refundAmountPaise) >= 0
          ? Math.round((Number(refundAmountPaise) / 100) * 100) / 100
          : undefined
      const refundedPayment = await Payment.findOneAndUpdate(
        { ...paymentFilter, status: { $ne: 'refunded' } },
        {
          $set: {
            status: 'refunded',
            refundId: refundEntity?.id || entity?.refund_id || 'webhook-refund',
            ...(paymentIdCandidate ? { gatewayPaymentId: paymentIdCandidate } : {}),
            ...(refundedAmount !== undefined ? { refundedAmount } : {}),
          },
        },
        { new: true },
      )
      if (refundedPayment) {
        const [refundedTotal] = await Payment.aggregate([
          { $match: { booking: refundedPayment.booking, status: 'refunded' } },
          {
            $group: {
              _id: null,
              amount: { $sum: { $ifNull: ['$refundedAmount', '$amount'] } },
            },
          },
        ])
        const refundedBooking = await Booking.findById(refundedPayment.booking)
        if (refundedBooking) {
          const wasAlreadyRefunded = refundedBooking.bookingStatus === 'refunded'
          refundedBooking.bookingStatus = 'refunded'
          refundedBooking.paymentStatus = 'refunded'
          refundedBooking.refundedAmount = refundedTotal?.amount || 0
          refundedBooking.holdExpiresAt = null
          await refundedBooking.save()
          if (!wasAlreadyRefunded) {
            if (refundedBooking.order) {
              const orderDoc = await Order.findOneAndUpdate(
                { _id: refundedBooking.order, status: { $ne: 'refunded' } },
                { $set: { status: 'refunded', paymentStatus: 'refunded', holdExpiresAt: null } },
                { new: false },
              )
              await Hold.updateMany(
                { order: refundedBooking.order },
                { $set: { status: 'released' } },
              )
              await restoreSoldForOrder(orderDoc)
            }
            await Promise.all([
              cancelTicketsForBooking(refundedBooking._id),
              Event.updateOne(
                { _id: refundedBooking.event },
                { $inc: { availableSeats: refundedBooking.quantity } },
              ),
            ])
          }
        }
      }
    }
  } catch (error) {
    await WebhookEvent.deleteOne({ eventId }).catch(() => {})
    throw error
  }

  emitAdminDashboardUpdate()
  return { received: true }
}

async function submitManualPayment(bookingRef, body, user, proofFile) {
  const initialBooking = await Booking.findOne({ bookingRef }).select('+accessTokenHash')
  if (!initialBooking) throw new AppError('Booking not found.', 404)
  await releaseExpiredHolds(initialBooking.event)
  const booking = await Booking.findById(initialBooking._id).select('+accessTokenHash')

  const ownsBooking = user?.role === 'customer' && booking.customer?.equals(user._id)
  if (!ownsBooking && !bookingTokenIsValid(booking, body.bookingAccessToken)) {
    throw new AppError('Booking access could not be verified.', 403)
  }
  if (['cancelled', 'refunded', 'completed', 'rejected'].includes(booking.bookingStatus)) {
    throw new AppError('Payment cannot be submitted for this booking.', 409)
  }
  if (
    await Payment.exists({
      booking: booking._id,
      status: 'pending',
      gatewayOrderId: { $exists: true },
    })
  ) {
    throw new AppError(
      'Complete or close the online checkout before submitting a manual payment reference.',
      409,
    )
  }
  if (await Payment.exists({ booking: booking._id, status: 'submitted' })) {
    throw new AppError('A payment reference is already waiting for verification.', 409)
  }

  const amountDue =
    booking.advancePaid < booking.advanceAmount
      ? booking.advanceAmount - booking.advancePaid
      : booking.remainingAmount
  if (amountDue <= 0) throw new AppError('No payment is due for this booking.', 409)

  const manualReference = String(body.paymentReference).trim().toUpperCase()
  const duplicateReference = await Payment.exists({
    $or: [
      { manualReference },
      { gatewayReference: { $regex: `^${escapeRegex(manualReference)}$`, $options: 'i' } },
    ],
  })
  if (duplicateReference) {
    throw new AppError('This UPI transaction reference has already been submitted.', 409)
  }

  const proof = await storePaymentProof(proofFile)
  let payment
  try {
    payment = await Payment.create({
      paymentId: `PAY-${randomUUID().slice(0, 12).toUpperCase()}`,
      booking: booking._id,
      bookingRef: booking.bookingRef,
      customer: booking.customer,
      amount: amountDue,
      method: booking.paymentMethod,
      status: 'submitted',
      gatewayReference: manualReference,
      manualReference,
      ...(proof ? { proofFileKey: proof.fileKey, proofContentType: proof.contentType } : {}),
    })
  } catch (error) {
    if (proof) {
      await fs.promises.unlink(proof.filePath).catch((cleanupError) => {
        if (cleanupError.code !== 'ENOENT') {
          console.error('Payment proof cleanup failed:', cleanupError.message)
        }
      })
    }
    if (error?.code === 11000 && error.keyPattern?.manualReference) {
      throw new AppError('This UPI transaction reference has already been submitted.', 409)
    }
    throw error
  }
  emitAdminDashboardUpdate()

  if (booking.holdExpiresAt) {
    await Booking.updateOne({ _id: booking._id }, { $set: { holdExpiresAt: null } })
  }

  await notify(
    booking.organizer,
    'Payment reference submitted',
    `${booking.name} submitted payment for ${booking.bookingRef}.`,
    'payment',
    '/admin/bookings',
  ).catch((err) => console.error('Notification failed:', err.message))

  return {
    data: {
      paymentId: payment.paymentId,
      bookingRef: booking.bookingRef,
      status: payment.status,
      amount: payment.amount,
    },
    message: `Payment reference for ₹${payment.amount} received. Your organizer will verify it and update your booking.`,
  }
}

async function listPaymentHistory(user, query) {
  const bookingIds = await Booking.find(bookingForRole(user)).distinct('_id')
  const result = await paged(Payment, { booking: { $in: bookingIds } }, query)
  const data = await Payment.populate(result.data, {
    path: 'booking',
    populate: { path: 'event', select: 'title startDate' },
  })
  return { data, pagination: result.pagination }
}

async function listAdminPayments(user, query) {
  const bookingFilter = user.role === 'admin' ? {} : { organizer: user._id }
  let bookingIds = await Booking.find(bookingFilter).distinct('_id')
  if (typeof query.event === 'string' && query.event.trim()) {
    const eventPattern = new RegExp(escapeRegex(query.event.trim()), 'i')
    const matchingEventIds = await Event.find({
      $or: [{ title: eventPattern }, { city: eventPattern }, { publicId: eventPattern }],
    }).distinct('_id')
    bookingIds = await Booking.find({
      ...bookingFilter,
      event: { $in: matchingEventIds },
    }).distinct('_id')
  }
  const baseFilter = { booking: { $in: bookingIds } }
  const filter = { ...baseFilter }
  if (query.status) filter.status = String(query.status)
  if (query.method) filter.method = String(query.method)
  const dateRange = buildDateRange(query)
  if (dateRange) filter.createdAt = dateRange
  if (typeof query.search === 'string' && query.search.trim()) {
    const clean = escapeRegex(query.search.trim())
    const matchingCustomerBookings = await Booking.find({
      _id: { $in: bookingIds },
      $or: [
        { name: { $regex: clean, $options: 'i' } },
        { email: { $regex: clean, $options: 'i' } },
      ],
    }).distinct('_id')
    filter.$or = [
      ...[
        'paymentId',
        'bookingRef',
        'gatewayReference',
        'manualReference',
        'gatewayOrderId',
        'gatewayPaymentId',
      ].map((key) => ({
        [key]: { $regex: clean, $options: 'i' },
      })),
      ...(matchingCustomerBookings.length ? [{ booking: { $in: matchingCustomerBookings } }] : []),
    ]
  }
  const [result, summaryAgg] = await Promise.all([
    paged(Payment, filter, query),
    Payment.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          amount: {
            $sum: {
              $cond: [
                { $eq: ['$status', 'refunded'] },
                { $ifNull: ['$refundedAmount', '$amount'] },
                '$amount',
              ],
            },
          },
        },
      },
    ]),
  ])
  const data = await Payment.populate(result.data, [
    {
      path: 'booking',
      populate: [
        { path: 'event', select: 'title startDate city venue' },
        { path: 'customer', select: 'name email phone' },
        { path: 'organizer', select: 'name email' },
      ],
    },
    { path: 'verifiedBy', select: 'name email' },
  ])
  const summaryMap = Object.fromEntries(summaryAgg.map((row) => [row._id, row]))
  return {
    data,
    pagination: result.pagination,
    summary: {
      totalCount: summaryAgg.reduce((acc, row) => acc + (row.count || 0), 0),
      verifiedCount: summaryMap.verified?.count || 0,
      verifiedAmount: summaryMap.verified?.amount || 0,
      submittedCount: summaryMap.submitted?.count || 0,
      submittedAmount: summaryMap.submitted?.amount || 0,
      refundedCount: summaryMap.refunded?.count || 0,
      refundedAmount: summaryMap.refunded?.amount || 0,
      failedCount: summaryMap.failed?.count || 0,
    },
  }
}

async function getAdminPaymentDetail(paymentId, user) {
  const payment = await Payment.findOne({ paymentId })
    .select('+proofFileKey +proofContentType')
    .populate([
      {
        path: 'booking',
        populate: [
          { path: 'event', select: 'title startDate endDate city venue publicId' },
          { path: 'customer', select: 'name email phone' },
          { path: 'organizer', select: 'name email' },
        ],
      },
      { path: 'verifiedBy', select: 'name email' },
    ])
  if (!payment) throw new AppError('Payment transaction not found.', 404)
  if (
    user.role !== 'admin' &&
    (!payment.booking ||
      String(payment.booking.organizer?._id || payment.booking.organizer) !== String(user._id))
  ) {
    throw new AppError('Payment transaction not found.', 404)
  }
  const tickets = payment.booking
    ? await Ticket.find({ booking: payment.booking._id })
        .select('ticketCode holderName packageName status checkedInAt')
        .lean()
    : []
  const proofAvailable = Boolean(payment.proofFileKey)
  payment.proofFileKey = undefined
  payment.proofContentType = undefined
  return { payment, tickets, proofAvailable }
}

async function getAdminPaymentProof(paymentId, user) {
  const payment = await Payment.findOne({ paymentId })
    .select('+proofFileKey +proofContentType')
    .populate({ path: 'booking', select: 'organizer' })
  if (
    !payment ||
    (user.role !== 'admin' &&
      (!payment.booking ||
        String(payment.booking.organizer?._id || payment.booking.organizer) !== String(user._id)))
  ) {
    throw new AppError('Payment proof not found.', 404)
  }
  if (!payment.proofFileKey || path.basename(payment.proofFileKey) !== payment.proofFileKey) {
    throw new AppError('Payment proof not found.', 404)
  }
  const directory = getPaymentProofDirectory()
  return {
    filePath: path.join(directory, payment.proofFileKey),
    contentType: payment.proofContentType,
  }
}

async function verifyManualPayment(paymentId, user) {
  const existing = await Payment.findOne({ paymentId, status: 'submitted' })
  if (!existing) throw new AppError('Submitted payment not found.', 404)
  const bookingCheck = await Booking.findById(existing.booking)
  if (!bookingCheck || (user.role !== 'admin' && !bookingCheck.organizer.equals(user._id))) {
    throw new AppError('Submitted payment not found.', 404)
  }
  if (
    ['cancelled', 'rejected', 'refunded', 'completed', 'cancellation_requested'].includes(
      bookingCheck.bookingStatus,
    )
  ) {
    throw new AppError('Payment cannot be verified for a closed booking.', 409)
  }

  const claimed = await Payment.findOneAndUpdate(
    { _id: existing._id, status: 'submitted' },
    { $set: { status: 'verified', verifiedBy: user._id, verifiedAt: new Date() } },
    { new: true },
  )
  if (!claimed) throw new AppError('Submitted payment not found.', 404)

  const booking = await applyVerifiedPayment(claimed, user._id)
  await recordAuditLog({
    actor: user,
    action: 'payment.manual.verified',
    targetType: 'Payment',
    targetId: claimed.paymentId,
    details: { bookingRef: booking.bookingRef, amount: claimed.amount },
  })
  return {
    paymentId: claimed.paymentId,
    bookingRef: booking.bookingRef,
    amountPaid: booking.advancePaid,
    remainingAmount: booking.remainingAmount,
    bookingStatus: booking.bookingStatus,
    paymentStatus: booking.paymentStatus,
  }
}

async function rejectManualPayment(paymentId, reason, user) {
  const existing = await Payment.findOne({ paymentId, status: 'submitted' })
  if (!existing) throw new AppError('Submitted payment not found.', 404)
  const bookingCheck = await Booking.findById(existing.booking)
  if (!bookingCheck || (user.role !== 'admin' && !bookingCheck.organizer.equals(user._id))) {
    throw new AppError('Submitted payment not found.', 404)
  }

  const note = String(reason || '').trim() || 'Reference could not be verified'
  const rejected = await Payment.findOneAndUpdate(
    { _id: existing._id, status: 'submitted' },
    {
      $set: {
        status: 'failed',
        rejectionReason: note,
        verifiedBy: user._id,
        verifiedAt: new Date(),
      },
    },
    { new: true },
  )
  if (!rejected) throw new AppError('Submitted payment not found.', 404)

  await notify(
    bookingCheck.customer,
    'Payment reference rejected',
    `Payment ${rejected.paymentId} for ${bookingCheck.bookingRef} was rejected: ${note}`,
    'payment',
    `/bookings/${bookingCheck.bookingRef}`,
  ).catch((err) => console.error('Notification failed:', err.message))

  await recordAuditLog({
    actor: user,
    action: 'payment.manual.rejected',
    targetType: 'Payment',
    targetId: rejected.paymentId,
    details: { bookingRef: bookingCheck.bookingRef, reason: note },
  })
  emitAdminDashboardUpdate()
  return rejected
}

async function getOrganizerEarnings(user, query = {}) {
  // Scope strictly to the authenticated organizer (admins may inspect specific organizerId or platform-wide)
  const bookingScope =
    user.role === 'admin'
      ? query.organizerId && /^[a-f0-9]{24}$/i.test(String(query.organizerId))
        ? { organizer: query.organizerId }
        : {}
      : { organizer: user._id }

  const bookings = await Booking.find(bookingScope)
    .populate('event', 'title startDate city status')
    .select(
      '_id bookingRef event organizer quantity subtotal discountAmount platformFee gstAmount totalAmount',
    )
    .lean()

  const bookingMap = new Map(bookings.map((b) => [String(b._id), b]))
  const bookingIds = bookings.map((b) => b._id)

  const paymentFilter = {
    booking: { $in: bookingIds },
    status: { $in: ['verified', 'refunded'] },
  }
  const createdAt = buildDateRange(query)
  if (createdAt) paymentFilter.createdAt = createdAt

  const payments = await Payment.find(paymentFilter).sort({ createdAt: -1 }).lean()

  const perEvent = new Map()
  let grossSales = 0
  let totalFees = 0
  let totalGst = 0
  let refundedAmount = 0

  const ledger = payments.map((p) => {
    const b = bookingMap.get(String(p.booking))
    const ev = b?.event
    const eventId = ev?._id ? String(ev._id) : 'unknown'
    const eventTitle = ev?.title || 'Event'

    const amount = Number(p.amount || 0)
    const isRefund = p.status === 'refunded'
    const refundAmount = isRefund ? Number(p.refundedAmount ?? amount) : 0
    const bookingPlatformFee =
      b && Number(b.totalAmount || 0) > 0
        ? Math.round(((Number(b.platformFee || 0) * amount) / Number(b.totalAmount)) * 100) / 100
        : 0
    const fee = isRefund
      ? 0
      : Number(p.platformCommission || 0) > 0
        ? Number(p.platformCommission)
        : bookingPlatformFee
    const bookingGst =
      b && Number(b.totalAmount || 0) > 0
        ? Math.round(((Number(b.gstAmount || 0) * amount) / Number(b.totalAmount)) * 100) / 100
        : 0
    const gst = isRefund ? 0 : bookingGst > 0 ? bookingGst : Math.round(fee * 18) / 100
    const net = isRefund ? -refundAmount : Math.max(0, Math.round((amount - fee - gst) * 100) / 100)

    if (isRefund) {
      grossSales += amount
      refundedAmount += refundAmount
    } else {
      grossSales += amount
      totalFees += fee
      totalGst += gst
    }

    const prev = perEvent.get(eventId) || {
      eventId,
      title: eventTitle,
      city: ev?.city || '',
      status: ev?.status || '',
      transactions: 0,
      grossSales: 0,
      platformFee: 0,
      gstAmount: 0,
      refundedAmount: 0,
      netPayout: 0,
    }
    prev.transactions += 1
    if (isRefund) {
      prev.grossSales = Math.round((prev.grossSales + amount) * 100) / 100
      prev.refundedAmount = Math.round((prev.refundedAmount + refundAmount) * 100) / 100
    } else {
      prev.grossSales = Math.round((prev.grossSales + amount) * 100) / 100
      prev.platformFee = Math.round((prev.platformFee + fee) * 100) / 100
      prev.gstAmount = Math.round((prev.gstAmount + gst) * 100) / 100
    }
    prev.netPayout = Math.max(
      0,
      Math.round(
        (prev.grossSales - prev.platformFee - prev.gstAmount - prev.refundedAmount) * 100,
      ) / 100,
    )
    perEvent.set(eventId, prev)

    return {
      paymentId: p.paymentId,
      bookingRef: p.bookingRef,
      eventTitle,
      method: p.method,
      status: p.status,
      grossAmount: amount,
      refundedAmount: refundAmount,
      platformFee: fee,
      gstAmount: gst,
      netAmount: net,
      settledAt: p.verifiedAt || p.createdAt,
    }
  })

  grossSales = Math.round(grossSales * 100) / 100
  totalFees = Math.round(totalFees * 100) / 100
  totalGst = Math.round(totalGst * 100) / 100
  refundedAmount = Math.round(refundedAmount * 100) / 100
  const netEarnings = Math.max(
    0,
    Math.round((grossSales - totalFees - totalGst - refundedAmount) * 100) / 100,
  )

  return {
    summary: {
      currency: 'INR',
      grossSales,
      platformFee: totalFees,
      gstAmount: totalGst,
      refundedAmount,
      netEarnings,
      transactionCount: ledger.length,
    },
    byEvent: [...perEvent.values()].sort((a, b) => b.grossSales - a.grossSales),
    transactions: ledger.slice(0, 100),
  }
}

function csvSafeCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

async function exportOrganizerEarningsCsv(user, query = {}) {
  const report = await getOrganizerEarnings(user, query)
  const headers = [
    'Payment ID',
    'Booking Ref',
    'Event',
    'Method',
    'Status',
    'Gross INR',
    'Platform Fee INR',
    'GST 18% INR',
    'Net Payout INR',
    'Date',
  ]
  const rows = report.transactions.map((t) => [
    t.paymentId,
    t.bookingRef,
    t.eventTitle,
    t.method,
    t.status,
    t.grossAmount,
    t.platformFee,
    t.gstAmount,
    t.netAmount,
    t.settledAt ? new Date(t.settledAt).toISOString() : '',
  ])
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvSafeCell).join(',')).join('\r\n')}`
}

module.exports = {
  ensurePaymentProofStorage,
  applyVerifiedPayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
  processRazorpayWebhook,
  submitManualPayment,
  listPaymentHistory,
  listAdminPayments,
  getAdminPaymentDetail,
  getAdminPaymentProof,
  verifyManualPayment,
  rejectManualPayment,
  getOrganizerEarnings,
  exportOrganizerEarningsCsv,
}
