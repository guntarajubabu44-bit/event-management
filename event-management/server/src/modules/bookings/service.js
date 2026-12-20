const { createHash, randomBytes, timingSafeEqual } = require('crypto')
const PDFDocument = require('pdfkit')
const { Booking, Counter, Hold, Order } = require('./model')
const { Event, TicketType } = require('../events/model')
const { User } = require('../users/model')
const { Payment } = require('../payments/model')
const { Coupon } = require('../admin/model')
const { recordAuditLog } = require('../admin/audit')
const { notify } = require('../notifications/service')
const { Ticket } = require('../tickets/model')
const { cancelTicketsForBooking, issueTicketsForBooking } = require('../tickets/service')
const { HOLD_MINUTES, getRazorpay } = require('../../shared/config/env')
const { releaseExpiredHolds } = require('../../shared/jobs/holdSweep')
const {
  emitBookingFulfillment,
  emitEventUpdate,
  emitNewBooking,
  emitOrderPaid,
} = require('../../shared/realtime/socket')
const { indiaCalendarDay, indiaDate } = require('../../shared/utils/dates')
const { AppError } = require('../../shared/utils/http')
const {
  sendBookingCancellationEmail,
  sendBookingConfirmationEmail,
  sendBookingEmail,
  sendRefundProcessedEmail,
} = require('../../shared/utils/mailer')
const { escapeRegex, paged } = require('../../shared/utils/pagination')

async function notifyAdminsAndEmitNewBooking(booking, event) {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean()
  await Promise.all(
    admins.map((adm) =>
      notify(
        adm._id,
        'New booking order received',
        `${booking.name} ordered ${booking.quantity} ticket(s) for ${event.title} (${booking.bookingRef}).`,
        'booking',
        `/admin/bookings?search=${encodeURIComponent(booking.bookingRef)}`,
      ).catch(() => {}),
    ),
  )
  emitNewBooking({
    bookingId: String(booking._id),
    bookingRef: booking.bookingRef,
    eventId: String(event._id),
    organizerId: String(event.owner),
    eventTitle: event.title,
    customerName: booking.name,
    quantity: booking.quantity,
    totalAmount: booking.totalAmount,
    fulfillmentStatus: booking.fulfillmentStatus || 'new_order',
  })
}

const bookingTokenIsValid = (booking, token) => {
  if (!token || !booking.accessTokenHash) return false
  const supplied = createHash('sha256').update(token).digest('hex')
  return (
    supplied.length === booking.accessTokenHash.length &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(booking.accessTokenHash))
  )
}

const bookingForRole = (user) =>
  user.role === 'admin'
    ? {}
    : user.role === 'organizer'
      ? { organizer: user._id }
      : { customer: user._id }

async function convertHeldToSoldForOrder(orderDoc) {
  if (!orderDoc?.items?.length) return
  await Promise.all(
    orderDoc.items
      .filter((item) => item.ticketType && item.quantity > 0)
      .map((item) =>
        TicketType.updateOne(
          { _id: item.ticketType, heldCount: { $gte: item.quantity } },
          { $inc: { heldCount: -item.quantity, soldCount: item.quantity } },
        ).then((res) => {
          if (res.modifiedCount === 0) {
            return TicketType.updateOne(
              { _id: item.ticketType },
              { $inc: { soldCount: item.quantity } },
            )
          }
          return res
        }),
      ),
  )
}

async function restoreSoldForOrder(orderDoc) {
  if (!orderDoc?.items?.length) return
  await Promise.all(
    orderDoc.items
      .filter((item) => item.ticketType && item.quantity > 0)
      .map((item) =>
        TicketType.updateOne(
          { _id: item.ticketType, soldCount: { $gte: item.quantity } },
          { $inc: { availableSeats: item.quantity, soldCount: -item.quantity } },
        ).then((res) => {
          if (res.modifiedCount === 0) {
            return TicketType.updateOne(
              { _id: item.ticketType },
              { $inc: { availableSeats: item.quantity } },
            )
          }
          return res
        }),
      ),
  )
}

async function restoreHeldForOrder(orderDoc) {
  if (!orderDoc?.items?.length) return
  await Promise.all(
    orderDoc.items
      .filter((item) => item.ticketType && item.quantity > 0)
      .map((item) =>
        TicketType.updateOne(
          { _id: item.ticketType, heldCount: { $gte: item.quantity } },
          { $inc: { availableSeats: item.quantity, heldCount: -item.quantity } },
        ).then((res) => {
          if (res.modifiedCount === 0) {
            return TicketType.updateOne(
              { _id: item.ticketType },
              { $inc: { availableSeats: item.quantity } },
            )
          }
          return res
        }),
      ),
  )
}

function computeRefundForBooking(booking, event) {
  const paid = Number(booking.advancePaid || 0)
  const rule = event?.refundPolicyRule || {}
  const allowCancellation = rule.allowCancellation !== false
  const refundableUntilHours = Number(rule.refundableUntilHours ?? 24)
  const refundPercent = Number(rule.refundPercent ?? 100)
  const nonRefundableAfterCutoff = rule.nonRefundableAfterCutoff !== false

  const startMs = new Date(booking.eventDate || event?.startDate || Date.now()).getTime()
  const hoursUntilEvent = Math.max(0, Math.round(((startMs - Date.now()) / (60 * 60 * 1000)) * 10) / 10)
  const beforeCutoff = hoursUntilEvent >= refundableUntilHours

  if (!allowCancellation) {
    return {
      allowCancellation: false,
      eligibleRefundAmount: 0,
      refundPercent: 0,
      beforeCutoff: false,
      refundableUntilHours,
      hoursUntilEvent,
      policyText: event?.cancellationPolicy || 'Cancellations are not permitted for this event.',
    }
  }

  let eligibleRefundAmount = 0
  let appliedPercent = 0
  if (paid > 0) {
    if (beforeCutoff || !nonRefundableAfterCutoff) {
      appliedPercent = Math.max(0, Math.min(100, refundPercent))
      eligibleRefundAmount = Math.round(((paid * appliedPercent) / 100) * 100) / 100
    }
  }

  return {
    allowCancellation: true,
    eligibleRefundAmount,
    refundPercent: appliedPercent,
    beforeCutoff,
    refundableUntilHours,
    hoursUntilEvent,
    policyText:
      event?.cancellationPolicy ||
      `${refundPercent}% refund available until ${refundableUntilHours} hours before event start.`,
  }
}

async function reserveOrder(body, user) {
  const lookupKey = body.eventId ? { _id: body.eventId } : body.publicId ? { publicId: body.publicId } : null
  if (!lookupKey) {
    throw new AppError('Select an event before reserving tickets.', 400)
  }

  const visibility = {
    status: { $in: ['published', 'live'] },
    moderationStatus: { $ne: 'taken_down' },
    approvalStatus: { $nin: ['pending', 'rejected'] },
    endDate: { $gte: new Date() },
  }

  const candidate = await Event.findOne({ ...lookupKey, ...visibility }).select('_id')
  if (!candidate) {
    const anyMatch = await Event.findOne(lookupKey).select('_id status')
    throw new AppError(
      anyMatch ? 'This event is not open for public reservations.' : 'Event not found.',
      anyMatch ? 409 : 404,
    )
  }

  await releaseExpiredHolds(candidate._id)

  // Merge duplicate ticketTypeId entries and sort to avoid lock ordering anomalies
  const grouped = new Map()
  for (const entry of body.items || []) {
    const id = String(entry.ticketTypeId)
    const qty = Number(entry.quantity)
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new AppError('Ticket quantities must be whole numbers between 1 and 20.', 400)
    }
    grouped.set(id, (grouped.get(id) || 0) + qty)
  }
  const requestedItems = [...grouped.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }))

  const totalQuantity = requestedItems.reduce((sum, i) => sum + i.quantity, 0)
  if (!requestedItems.length || totalQuantity > 20) {
    throw new AppError('Select between 1 and 20 tickets per reservation.', 400)
  }

  // Atomically reserve each TicketType tier with conditional updates
  const reservedTiers = []
  const rollbackTiers = async () => {
    await Promise.all(
      reservedTiers.map(({ doc, quantity }) =>
        TicketType.updateOne(
          { _id: doc._id },
          { $inc: { availableSeats: quantity, heldCount: -quantity } },
        ),
      ),
    )
  }

  for (const reqItem of requestedItems) {
    const updatedTier = await TicketType.findOneAndUpdate(
      {
        _id: reqItem.ticketTypeId,
        event: candidate._id,
        isActive: true,
        availableSeats: { $gte: reqItem.quantity },
      },
      { $inc: { availableSeats: -reqItem.quantity, heldCount: reqItem.quantity } },
      { new: true },
    )
    if (!updatedTier) {
      await rollbackTiers()
      const tierExists = await TicketType.findOne({ _id: reqItem.ticketTypeId, event: candidate._id })
      throw new AppError(
        tierExists
          ? `Not enough seats available for ${tierExists.name}.`
          : 'Selected ticket tier was not found for this event.',
        tierExists ? 409 : 404,
      )
    }
    reservedTiers.push({ doc: updatedTier, quantity: reqItem.quantity })
  }

  // Atomically decrement Event capacity so total event seats never oversell
  const event = await Event.findOneAndUpdate(
    {
      ...lookupKey,
      ...visibility,
      availableSeats: { $gte: totalQuantity },
    },
    { $inc: { availableSeats: -totalQuantity } },
    { new: true },
  )
  if (!event) {
    await rollbackTiers()
    throw new AppError('There are not enough seats remaining for this event.', 409)
  }

  const restoreAllSeats = async () => {
    await Promise.all([
      rollbackTiers(),
      Event.updateOne({ _id: event._id }, { $inc: { availableSeats: totalQuantity } }),
    ])
  }

  let reservedCouponId = null
  try {
    const allowedVenues = event.venues?.length ? event.venues : event.venue ? [event.venue] : []
    const venue = (body.venue || event.venue || '').trim()
    if (allowedVenues.length && venue && !allowedVenues.includes(venue)) {
      await restoreAllSeats()
      throw new AppError('Choose a venue offered for this event.', 400)
    }

    const eventDate = body.eventDate ? indiaDate(body.eventDate) : event.startDate
    if (
      indiaCalendarDay(eventDate) < indiaCalendarDay(event.startDate) ||
      indiaCalendarDay(eventDate) > indiaCalendarDay(event.endDate)
    ) {
      await restoreAllSeats()
      throw new AppError('Choose a date within the event availability.', 400)
    }

    const selectedDay = indiaCalendarDay(eventDate)
    if ((event.unavailableDates || []).some((date) => indiaCalendarDay(date) === selectedDay)) {
      await restoreAllSeats()
      throw new AppError('This event is unavailable on the selected date.', 409)
    }

    const now = new Date()
    const orderItems = reservedTiers.map(({ doc, quantity }) => {
      const earlyBirdActive =
        doc.earlyBirdPrice !== null &&
        doc.earlyBirdPrice !== undefined &&
        (!doc.earlyBirdEndsAt || now <= new Date(doc.earlyBirdEndsAt))
      const unitPrice = earlyBirdActive ? Number(doc.earlyBirdPrice) : Number(doc.price || 0)
      const totalPrice = Math.round(unitPrice * quantity * 100) / 100
      return {
        ticketType: doc._id,
        name: doc.name,
        quantity,
        unitPrice,
        totalPrice,
      }
    })

    // Authoritative server-side INR pricing (never trusts client price inputs)
    const subtotal =
      Math.round(orderItems.reduce((sum, item) => sum + item.totalPrice, 0) * 100) / 100

    let coupon = null
    let discountAmount = 0
    if (body.couponCode?.trim()) {
      coupon = await Coupon.findOne({ code: body.couponCode.trim().toUpperCase(), active: true })
      if (
        !coupon ||
        now < coupon.startsAt ||
        now > coupon.expiresAt ||
        (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) ||
        subtotal < coupon.minimumAmount ||
        (coupon.event && String(coupon.event) !== String(event._id)) ||
        (coupon.owner && !coupon.event && String(coupon.owner) !== String(event.owner))
      ) {
        await restoreAllSeats()
        throw new AppError('The coupon is no longer valid for this order.', 409)
      }
      discountAmount = Math.min(
        subtotal,
        coupon.discountType === 'percentage'
          ? (subtotal * coupon.discountValue) / 100
          : coupon.discountValue,
        coupon.maximumDiscount > 0 ? coupon.maximumDiscount : Number.MAX_SAFE_INTEGER,
      )
      discountAmount = Math.round(discountAmount * 100) / 100

      if (coupon.usageLimit > 0) {
        const claimedCoupon = await Coupon.findOneAndUpdate(
          { _id: coupon._id, active: true, usedCount: { $lt: coupon.usageLimit } },
          { $inc: { usedCount: 1 } },
          { new: true },
        )
        if (!claimedCoupon) {
          await restoreAllSeats()
          throw new AppError('This coupon has just reached its usage limit.', 409)
        }
        reservedCouponId = coupon._id
      } else {
        await Coupon.updateOne({ _id: coupon._id, active: true }, { $inc: { usedCount: 1 } })
        reservedCouponId = coupon._id
      }
    }

    const discountedSubtotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100)
    const feePercent = Number(process.env.PLATFORM_FEE_PERCENT ?? 2)
    const gstPercent = Number(process.env.GST_PERCENT ?? 18)
    const platformFee =
      discountedSubtotal > 0 ? Math.round(discountedSubtotal * feePercent) / 100 : 0
    const gstAmount = platformFee > 0 ? Math.round(platformFee * gstPercent) / 100 : 0
    const totalAmount =
      Math.round((discountedSubtotal + platformFee + gstAmount) * 100) / 100
    const amountPaise = Math.round(totalAmount * 100)

    const year = new Date().getFullYear()
    const [orderCounter, bookingCounter] = await Promise.all([
      Counter.findByIdAndUpdate(`order-${year}`, { $inc: { sequence: 1 } }, { new: true, upsert: true }),
      Counter.findByIdAndUpdate(
        `booking-${year}`,
        { $inc: { sequence: 1 } },
        { new: true, upsert: true },
      ),
    ])

    const orderRef = `ORD-${year}-${String(orderCounter.sequence).padStart(6, '0')}`
    const bookingRef = `EVT-${year}-${String(bookingCounter.sequence).padStart(6, '0')}`
    const bookingAccessToken = randomBytes(32).toString('base64url')
    const free = amountPaise === 0
    const holdDurationMs = HOLD_MINUTES * 60 * 1000
    const holdExpiresAt = free ? null : new Date(Date.now() + holdDurationMs)

    const booking = await Booking.create({
      bookingRef,
      accessTokenHash: createHash('sha256').update(bookingAccessToken).digest('hex'),
      customer: user?.role === 'customer' ? user._id : undefined,
      organizer: event.owner,
      event: event._id,
      name: body.name,
      email: body.email,
      phone: body.phone.replace(/^\+91[-\s]?/, ''),
      quantity: totalQuantity,
      eventDate,
      venue: venue || event.venue || '',
      packageName: orderItems.map((i) => `${i.name} × ${i.quantity}`).join(', '),
      packagePrice: subtotal,
      specialRequirements: body.specialRequirements || '',
      couponCode: coupon?.code || '',
      subtotal,
      discountAmount,
      platformFee,
      gstAmount,
      totalAmount,
      advanceAmount: totalAmount,
      advancePaid: 0,
      remainingAmount: free ? 0 : totalAmount,
      holdExpiresAt,
      bookingStatus: free ? 'confirmed' : 'advance_pending',
      fulfillmentStatus: free ? 'accepted' : 'new_order',
      fulfillmentHistory: [
        {
          status: free ? 'accepted' : 'new_order',
          note: free ? 'Free order confirmed automatically' : 'Order request received',
          updatedAt: new Date(),
        },
      ],
      paymentStatus: free ? 'fully_paid' : 'pending',
      paymentMethod: body.paymentMethod || 'upi',
    })

    const order = await Order.create({
      orderRef,
      booking: booking._id,
      customer: user?.role === 'customer' ? user._id : null,
      organizer: event.owner,
      event: event._id,
      name: booking.name,
      email: booking.email,
      phone: booking.phone,
      eventDate,
      venue: booking.venue,
      specialRequirements: booking.specialRequirements,
      items: orderItems,
      subtotal,
      discountAmount,
      platformFee,
      gstAmount,
      totalAmount,
      amountPaise,
      couponCode: coupon?.code || '',
      status: free ? 'paid' : 'pending',
      paymentStatus: free ? 'fully_paid' : 'pending',
      holdExpiresAt,
    })

    booking.order = order._id
    await booking.save()
    await notifyAdminsAndEmitNewBooking(booking, event).catch(() => {})

    const hold = await Hold.create({
      event: event._id,
      order: order._id,
      booking: booking._id,
      customer: user?.role === 'customer' ? user._id : null,
      items: orderItems.map((i) => ({ ticketType: i.ticketType, quantity: i.quantity })),
      totalQuantity,
      status: free ? 'converted' : 'active',
      expiresAt: holdExpiresAt || new Date(Date.now() + 60 * 1000),
    })

    if (free) {
      await convertHeldToSoldForOrder(order)
      const issuedTickets = await issueTicketsForBooking(booking, order)
      await sendBookingConfirmationEmail(
        booking,
        event,
        issuedTickets,
        'Your Tickety tickets are confirmed',
        'Your free reservation is confirmed and your QR tickets are ready.',
      )
      emitOrderPaid({
        eventId: String(event._id),
        organizerId: String(event.owner),
        customerId: booking.customer ? String(booking.customer) : '',
        orderRef: order.orderRef,
        bookingRef: booking.bookingRef,
        amount: 0,
        quantity: booking.quantity,
        customerName: booking.name,
        eventTitle: event.title,
      })
    }

    await emitEventUpdate(event._id)
    await notifyAdminsAndEmitNewBooking(booking, event).catch(() => {})

    return {
      data: {
        orderRef: order.orderRef,
        bookingRef: booking.bookingRef,
        bookingAccessToken,
        holdId: hold._id,
        holdExpiresAt,
        remainingSeconds: free ? 0 : HOLD_MINUTES * 60,
        countdownSeconds: free ? 0 : HOLD_MINUTES * 60,
        status: order.status,
        bookingStatus: booking.bookingStatus,
        paymentStatus: order.paymentStatus,
        items: orderItems,
        pricing: {
          currency: 'INR',
          subtotal,
          discountAmount,
          platformFee,
          gstAmount,
          totalAmount,
          amountPaise,
          couponCode: order.couponCode,
        },
        event: {
          _id: event._id,
          publicId: event.publicId,
          slug: event.slug,
          title: event.title,
          startDate: event.startDate,
          venue: booking.venue,
          city: event.city,
          state: event.state,
        },
      },
      message: free
        ? 'Reservation confirmed! Your QR tickets are ready.'
        : `Seats held for ${HOLD_MINUTES} minutes. Complete UPI or card payment before the timer ends.`,
    }
  } catch (error) {
    if (!(error instanceof AppError)) {
      await restoreAllSeats()
      if (reservedCouponId) {
        await Coupon.updateOne(
          { _id: reservedCouponId, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 } },
        )
      }
    }
    throw error
  }
}

async function generateOrderInvoicePdf(ref, tokenQuery = '', user = null) {
  let order = await Order.findOne({ orderRef: ref })
    .populate('event', 'publicId slug title startDate venue city state')
    .populate('booking', '+accessTokenHash bookingRef bookingStatus paymentStatus name email phone packageName totalAmount advancePaid remainingAmount subtotal discountAmount platformFee gstAmount selectedServices venue eventDate quantity')
  let booking = order?.booking || null

  if (!order) {
    booking = await Booking.findOne({ bookingRef: ref })
      .select('+accessTokenHash')
      .populate('event', 'publicId slug title startDate venue city state')
      .populate('order')
    if (!booking) throw new AppError('Order or booking not found.', 404)
    order = booking.order || null
  }

  const event = order?.event || booking?.event || {}
  const customerId = booking?.customer || order?.customer
  const organizerId = booking?.organizer || order?.organizer
  const customerOwns = user?.role === 'customer' && customerId && String(customerId) === String(user._id)
  const organizerOwns =
    user?.role === 'organizer' && organizerId && String(organizerId) === String(user._id)
  const isAdmin = user?.role === 'admin'
  const tokenOk = booking && bookingTokenIsValid(booking, tokenQuery)

  if (!customerOwns && !organizerOwns && !isAdmin && !tokenOk) {
    throw new AppError('Booking access could not be verified.', 403)
  }

  const verifiedPayment = booking
    ? await Payment.findOne({ booking: booking._id, status: { $in: ['verified', 'refunded'] } })
        .sort({ createdAt: -1 })
        .lean()
    : null

  const refCode = booking?.bookingRef || order?.orderRef || ref
  const invoiceNo = `INV-${refCode}`
  const legalName = process.env.COMPANY_LEGAL_NAME || 'Tickety Events Pvt. Ltd.'
  const companyGstin = process.env.COMPANY_GSTIN || '27AABCT0000A1Z5'
  const companyAddress = process.env.COMPANY_ADDRESS || 'Bengaluru, Karnataka 560001, India'
  const sacCode = process.env.COMPANY_SAC_CODE || '998596'

  const subtotal = Number(order?.subtotal ?? booking?.subtotal ?? booking?.totalAmount ?? 0)
  const discountAmount = Number(order?.discountAmount ?? booking?.discountAmount ?? 0)
  const platformFee = Number(order?.platformFee ?? booking?.platformFee ?? 0)
  const gstAmount = Number(order?.gstAmount ?? booking?.gstAmount ?? 0)
  const totalAmount = Number(order?.totalAmount ?? booking?.totalAmount ?? 0)
  const paidAmount = Number(booking?.advancePaid ?? (order?.status === 'paid' ? totalAmount : 0))
  const balanceDue = Math.max(0, totalAmount - paidAmount)

  const halfGst = Math.round((gstAmount / 2) * 100) / 100
  const secondHalfGst = Math.round((gstAmount - halfGst) * 100) / 100
  const formatMoney = (val) =>
    `INR ${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const items = order?.items?.length
    ? order.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice,
      }))
    : [
        {
          name: booking?.packageName || event?.title || 'Event Pass',
          quantity: booking?.quantity || 1,
          unitPrice: Math.round((subtotal / Math.max(1, booking?.quantity || 1)) * 100) / 100,
          totalPrice: subtotal,
        },
      ]

  const issueDate = new Date(booking?.createdAt || order?.createdAt || Date.now()).toLocaleDateString('en-IN', {
    dateStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  })
  const eventDateText =
    booking?.eventDate || order?.eventDate || event?.startDate
      ? new Date(booking?.eventDate || order?.eventDate || event?.startDate).toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Kolkata',
        })
      : 'Schedule TBD'

  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 })
    const chunks = []
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    doc.rect(0, 0, doc.page.width, 96).fill('#1E1B4B')
    doc.fillColor('#F4A300').fontSize(10).text(`TAX INVOICE · SAC ${sacCode}`, 40, 24)
    doc.fillColor('#FAFAFC').fontSize(20).text(legalName, 40, 40)
    doc.fontSize(9).fillColor('#D8D4F2').text(`GSTIN: ${companyGstin} · ${companyAddress}`, 40, 66)

    doc.fillColor('#FAFAFC').fontSize(10).text(`Invoice No: ${invoiceNo}`, 360, 30, { width: 195, align: 'right' })
    doc.fontSize(9).text(`Issue Date: ${issueDate}`, 360, 48, { width: 195, align: 'right' })
    doc.text(`Place of Supply: ${event?.state || event?.city || 'India'}`, 360, 64, { width: 195, align: 'right' })

    doc.fillColor('#1E1B4B').fontSize(10).text('BILL TO', 40, 118)
    doc.fontSize(11).text(booking?.name || order?.name || 'Customer', 40, 134)
    doc.fontSize(9).fillColor('#524F7A')
      .text(booking?.email || order?.email || '', 40, 150)
      .text(booking?.phone || order?.phone || '', 40, 164)

    doc.fillColor('#1E1B4B').fontSize(10).text('EVENT & ORDER DETAILS', 310, 118)
    doc.fontSize(11).text(event?.title || 'Tickety Event', 310, 134, { width: 245 })
    doc.fontSize(9).fillColor('#524F7A')
      .text(`Date: ${eventDateText} IST`, 310, 152, { width: 245 })
      .text(`Venue: ${booking?.venue || order?.venue || event?.city || 'Venue TBD'}`, 310, 166, { width: 245 })
      .text(`Booking Ref: ${booking?.bookingRef || '—'}${order?.orderRef ? ` · Order: ${order.orderRef}` : ''}`, 310, 180, { width: 245 })

    let y = 216
    doc.rect(40, y, 515, 24).fill('#F2F0FA')
    doc.fillColor('#1E1B4B').fontSize(9)
      .text('Description', 48, y + 7, { width: 220 })
      .text('SAC', 270, y + 7, { width: 55 })
      .text('Qty', 330, y + 7, { width: 45, align: 'right' })
      .text('Unit Rate', 385, y + 7, { width: 75, align: 'right' })
      .text('Amount', 465, y + 7, { width: 82, align: 'right' })
    y += 32

    for (const item of items) {
      doc.fillColor('#1E1B4B').fontSize(9.5)
        .text(item.name, 48, y, { width: 215 })
        .text(sacCode, 270, y, { width: 55 })
        .text(String(item.quantity), 330, y, { width: 45, align: 'right' })
        .text(formatMoney(item.unitPrice), 385, y, { width: 75, align: 'right' })
        .text(formatMoney(item.totalPrice), 465, y, { width: 82, align: 'right' })
      y += 22
      doc.moveTo(40, y - 4).lineTo(555, y - 4).strokeColor('#ECEAF5').stroke()
    }

    y += 14
    const drawSummaryRow = (label, value, bold = false, color = '#1E1B4B') => {
      doc.fillColor('#524F7A').fontSize(bold ? 10.5 : 9.5).text(label, 310, y, { width: 145 })
      doc.fillColor(color).fontSize(bold ? 10.5 : 9.5).text(value, 455, y, { width: 92, align: 'right' })
      y += bold ? 20 : 17
    }

    drawSummaryRow('Subtotal', formatMoney(subtotal))
    if (discountAmount > 0) {
      drawSummaryRow(`Coupon Discount${booking?.couponCode ? ` (${booking.couponCode})` : ''}`, `- ${formatMoney(discountAmount)}`, false, '#C2185B')
    }
    if (platformFee > 0) {
      drawSummaryRow('Platform & Convenience Fee', formatMoney(platformFee))
    }
    if (gstAmount > 0) {
      drawSummaryRow('CGST (9%)', formatMoney(halfGst))
      drawSummaryRow('SGST (9%)', formatMoney(secondHalfGst))
    } else {
      drawSummaryRow('GST (Exempt / 0%)', formatMoney(0))
    }
    doc.moveTo(310, y).lineTo(555, y).strokeColor('#1E1B4B').stroke()
    y += 8
    drawSummaryRow('Total Invoice Amount', formatMoney(totalAmount), true, '#1E1B4B')
    drawSummaryRow('Amount Paid', formatMoney(paidAmount), true, '#00796B')
    if (balanceDue > 0) {
      drawSummaryRow('Balance Due', formatMoney(balanceDue), false, '#C2185B')
    }

    y += 22
    doc.moveTo(40, y).lineTo(555, y).dash(4, { space: 4 }).strokeColor('#C9C5E3').stroke()
    doc.undash()
    y += 12
    doc.fillColor('#524F7A').fontSize(8.5)
      .text(
        `Payment Status: ${String(booking?.paymentStatus || order?.paymentStatus || 'pending').toUpperCase()}${verifiedPayment?.gatewayPaymentId || verifiedPayment?.paymentId ? ` · Txn Ref: ${verifiedPayment.gatewayPaymentId || verifiedPayment.paymentId}` : ''}`,
        40,
        y,
      )
      .text(
        'This is a computer-generated GST tax invoice issued by Tickety and requires no physical signature.',
        40,
        y + 15,
      )

    doc.end()
  })

  return { buffer, filename: `${invoiceNo}.pdf` }
}

async function getOrderByRef(orderRef, tokenQuery, user) {
  const order = await Order.findOne({ orderRef })
    .populate('event', 'publicId slug title startDate endDate city state venue cancellationPolicy refundPolicyRule')
    .populate('booking', '+accessTokenHash bookingRef bookingStatus paymentStatus')
  if (!order) throw new AppError('Order not found.', 404)

  const booking = order.booking
  const customerOwns = user?.role === 'customer' && order.customer?.equals(user._id)
  if (!customerOwns && (!booking || !bookingTokenIsValid(booking, tokenQuery))) {
    throw new AppError('Order access could not be verified.', 403)
  }

  await releaseExpiredHolds(order.event?._id || order.event)
  const fresh = await Order.findById(order._id).populate(
    'event',
    'publicId slug title startDate endDate city state venue cancellationPolicy refundPolicyRule',
  )
  const remainingSeconds = fresh.holdExpiresAt
    ? Math.max(0, Math.floor((new Date(fresh.holdExpiresAt).getTime() - Date.now()) / 1000))
    : 0

  return {
    orderRef: fresh.orderRef,
    bookingRef: booking?.bookingRef || '',
    status: fresh.status,
    paymentStatus: fresh.paymentStatus,
    holdExpiresAt: fresh.holdExpiresAt,
    remainingSeconds,
    items: fresh.items,
    pricing: {
      currency: 'INR',
      subtotal: fresh.subtotal,
      discountAmount: fresh.discountAmount,
      platformFee: fresh.platformFee,
      gstAmount: fresh.gstAmount,
      totalAmount: fresh.totalAmount,
      amountPaise: fresh.amountPaise,
      couponCode: fresh.couponCode,
    },
    attendee: {
      name: fresh.name,
      email: fresh.email,
      phone: fresh.phone,
      eventDate: fresh.eventDate,
      venue: fresh.venue,
    },
    event: fresh.event,
  }
}

async function createBooking(publicId, body, user) {
  const quantity = Number(body.quantity)
  const candidate = await Event.findOne({
    publicId,
    status: 'published',
    startDate: { $gte: new Date() },
  }).select('_id')
  if (candidate) await releaseExpiredHolds(candidate._id)

  const event = await Event.findOneAndUpdate(
    {
      publicId,
      status: 'published',
      moderationStatus: { $ne: 'taken_down' },
      startDate: { $gte: new Date() },
      availableSeats: { $gte: quantity },
    },
    { $inc: { availableSeats: -quantity } },
    { new: true },
  )
  if (!event) {
    const exists = await Event.exists({
      publicId,
      status: 'published',
      startDate: { $gte: new Date() },
    })
    throw new AppError(
      exists ? 'There are not enough seats available.' : 'This event is not available for booking.',
      exists ? 409 : 404,
    )
  }

  const restoreSeats = () =>
    Event.updateOne({ _id: event._id }, { $inc: { availableSeats: quantity } })

  let reservedCouponId = null
  try {
    const selectedPackage = body.packageId ? event.packages.id(body.packageId) : null
    if (body.packageId && !selectedPackage) {
      await restoreSeats()
      throw new AppError('The selected package is no longer available.', 409)
    }
    if (event.packages.length && !selectedPackage) {
      await restoreSeats()
      throw new AppError('Choose an event package before booking.', 400)
    }

    const serviceIds = body.serviceIds || []
    const selectedServices = serviceIds.map((id) => event.services.id(id)).filter(Boolean)
    if (selectedServices.length !== serviceIds.length) {
      await restoreSeats()
      throw new AppError('One or more selected services are unavailable.', 409)
    }

    const allowedVenues = event.venues?.length
      ? event.venues
      : event.venue
        ? [event.venue]
        : []
    const venue = (body.venue || event.venue || '').trim()
    if (allowedVenues.length && !allowedVenues.includes(venue)) {
      await restoreSeats()
      throw new AppError('Choose a venue offered for this event.', 400)
    }

    const eventDate = body.eventDate ? indiaDate(body.eventDate) : event.startDate
    if (
      indiaCalendarDay(eventDate) < indiaCalendarDay(event.startDate) ||
      indiaCalendarDay(eventDate) > indiaCalendarDay(event.endDate)
    ) {
      await restoreSeats()
      throw new AppError('Choose a date within the event availability.', 400)
    }

    const selectedDay = indiaCalendarDay(eventDate)
    if ((event.unavailableDates || []).some((date) => indiaCalendarDay(date) === selectedDay)) {
      await restoreSeats()
      throw new AppError('This event is unavailable on the selected date. Choose another date.', 409)
    }

    const dayStart = new Date(`${selectedDay}T00:00:00+05:30`)
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000)
    const identityFilters = [{ email: body.email.toLowerCase() }]
    if (user?.role === 'customer') identityFilters.push({ customer: user._id })

    const duplicateBooking = await Booking.exists({
      event: event._id,
      eventDate: { $gte: dayStart, $lt: dayEnd },
      bookingStatus: { $nin: ['cancelled', 'refunded', 'rejected'] },
      $or: identityFilters,
    })
    if (duplicateBooking) {
      await restoreSeats()
      throw new AppError('You already have a booking for this event on that date.', 409)
    }

    const isEarlyBirdActive =
      selectedPackage &&
      selectedPackage.earlyBirdPrice !== null &&
      selectedPackage.earlyBirdPrice !== undefined &&
      (!selectedPackage.earlyBirdEndsAt || new Date() <= new Date(selectedPackage.earlyBirdEndsAt))
    const packagePrice = isEarlyBirdActive
      ? Number(selectedPackage.earlyBirdPrice)
      : Number(selectedPackage?.price ?? event.ticketPrice ?? 0)
    const servicePrice = selectedServices.reduce((total, s) => total + Number(s.price || 0), 0)
    const unitPrice = packagePrice + servicePrice
    const subtotal = Math.round(unitPrice * quantity * 100) / 100

    let coupon = null
    let discountAmount = 0
    if (body.couponCode?.trim()) {
      coupon = await Coupon.findOne({ code: body.couponCode.trim().toUpperCase(), active: true })
      const now = new Date()
      if (
        !coupon ||
        now < coupon.startsAt ||
        now > coupon.expiresAt ||
        (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) ||
        subtotal < coupon.minimumAmount ||
        (coupon.event && String(coupon.event) !== String(event._id)) ||
        (coupon.owner && !coupon.event && String(coupon.owner) !== String(event.owner))
      ) {
        await restoreSeats()
        throw new AppError('The coupon is no longer valid for this booking.', 409)
      }
      discountAmount = Math.min(
        subtotal,
        coupon.discountType === 'percentage'
          ? (subtotal * coupon.discountValue) / 100
          : coupon.discountValue,
        coupon.maximumDiscount > 0 ? coupon.maximumDiscount : Number.MAX_SAFE_INTEGER,
      )
      discountAmount = Math.round(discountAmount * 100) / 100

      if (coupon.usageLimit > 0) {
        const reserved = await Coupon.findOneAndUpdate(
          { _id: coupon._id, active: true, usedCount: { $lt: coupon.usageLimit } },
          { $inc: { usedCount: 1 } },
          { new: true },
        )
        if (!reserved) {
          await restoreSeats()
          throw new AppError('This coupon has just reached its usage limit.', 409)
        }
        reservedCouponId = coupon._id
      } else {
        const reserved = await Coupon.updateOne(
          { _id: coupon._id, active: true },
          { $inc: { usedCount: 1 } },
        )
        if (!reserved.modifiedCount) {
          await restoreSeats()
          throw new AppError('This coupon is no longer active.', 409)
        }
        reservedCouponId = coupon._id
      }
    }

    const totalAmount = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100)
    const configuredAdvance = Number(selectedPackage?.advanceAmount || event.advanceAmount || 0)
    const perTicketAdvance = Math.min(
      unitPrice,
      (configuredAdvance > 0 ? configuredAdvance : packagePrice) + servicePrice,
    )
    const advanceAmount = Math.min(
      totalAmount,
      Math.round(perTicketAdvance * quantity * (subtotal ? totalAmount / subtotal : 0) * 100) / 100,
    )

    const year = new Date().getFullYear()
    const counter = await Counter.findByIdAndUpdate(
      `booking-${year}`,
      { $inc: { sequence: 1 } },
      { new: true, upsert: true },
    )
    const bookingRef = `EVT-${year}-${String(counter.sequence).padStart(6, '0')}`
    const free = totalAmount === 0
    const requiresApproval = Boolean(event.requiresApproval)
    const initialStatus = requiresApproval ? 'pending' : free ? 'confirmed' : 'advance_pending'
    const bookingAccessToken = randomBytes(32).toString('base64url')
    const holdExpiresAt =
      free || requiresApproval ? null : new Date(Date.now() + HOLD_MINUTES * 60 * 1000)

    const booking = await Booking.create({
      bookingRef,
      accessTokenHash: createHash('sha256').update(bookingAccessToken).digest('hex'),
      customer: user?.role === 'customer' ? user._id : undefined,
      organizer: event.owner,
      event: event._id,
      name: body.name,
      email: body.email,
      phone: body.phone.replace(/^\+91[-\s]?/, ''),
      quantity,
      eventDate,
      venue,
      packageName: selectedPackage?.name || 'Standard',
      packagePrice,
      selectedServices: selectedServices.map((service) => ({
        name: service.name,
        price: service.price,
      })),
      specialRequirements: body.specialRequirements || '',
      couponCode: coupon?.code || '',
      discountAmount,
      totalAmount,
      advanceAmount,
      advancePaid: 0,
      remainingAmount: totalAmount,
      holdExpiresAt,
      bookingStatus: initialStatus,
      fulfillmentStatus: free ? 'accepted' : 'new_order',
      fulfillmentHistory: [
        {
          status: free ? 'accepted' : 'new_order',
          note: free ? 'Booking confirmed automatically' : 'Order request received',
          updatedAt: new Date(),
        },
      ],
      paymentStatus: free ? 'fully_paid' : 'pending',
      paymentMethod: body.paymentMethod || 'upi',
    })

    let issuedFreeTickets = []
    if (free && !requiresApproval) {
      issuedFreeTickets = await issueTicketsForBooking(booking)
    }

    await notify(
      event.owner,
      'New event booking',
      `${booking.name} booked ${event.title}.`,
      'booking',
      '/admin/bookings',
    ).catch((err) => console.error('Notification failed:', err.message))
    await notify(
      booking.customer,
      'Booking received',
      `Your booking ${booking.bookingRef} is reserved.`,
      'booking',
      '/bookings',
    ).catch((err) => console.error('Notification failed:', err.message))

    const owner = await User.findById(event.owner).select('paymentAccounts')
    const accounts = (owner?.paymentAccounts || [])
      .filter((account) => ['upi', 'phonepe', 'googlepay'].includes(account.provider))
      .map(({ provider, label, value }) => ({ provider, label, value }))

    await sendBookingEmail(
      booking,
      event,
      free ? 'Your Tickety booking is confirmed' : 'Your Tickety reservation is received',
      free
        ? 'Your free event reservation is confirmed.'
        : `Your seat is held for ${HOLD_MINUTES} minutes while the advance payment is completed.`,
      issuedFreeTickets,
    )
    await emitEventUpdate(event._id)
    await notifyAdminsAndEmitNewBooking(booking, event).catch(() => {})

    return {
      data: {
        bookingRef: booking.bookingRef,
        name: booking.name,
        email: booking.email,
        phone: booking.phone,
        quantity: booking.quantity,
        eventDate: booking.eventDate,
        venue: booking.venue,
        packageName: booking.packageName,
        packagePrice: booking.packagePrice,
        selectedServices: booking.selectedServices,
        couponCode: booking.couponCode,
        discountAmount: booking.discountAmount,
        totalAmount: booking.totalAmount,
        advanceAmount: booking.advanceAmount,
        advancePaid: booking.advancePaid,
        remainingAmount: booking.remainingAmount,
        holdExpiresAt: booking.holdExpiresAt,
        status: booking.bookingStatus,
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        paymentMethod: booking.paymentMethod,
        createdAt: booking.createdAt,
        bookingAccessToken,
        event: {
          _id: event._id,
          title: event.title,
          startDate: event.startDate,
          city: event.city,
          state: event.state,
        },
        paymentInstructions: { accounts },
      },
      message: free
        ? 'Booking confirmed successfully.'
        : `Your reservation is held for ${HOLD_MINUTES} minutes. Pay the advance and submit the payment reference for verification.`,
    }
  } catch (error) {
    if (!(error instanceof AppError)) {
      await restoreSeats()
      if (reservedCouponId) {
        await Coupon.updateOne(
          { _id: reservedCouponId, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 } },
        )
      }
    }
    throw error
  }
}

async function listBookingHistory(user, query) {
  await releaseExpiredHolds()
  const result = await paged(Booking, bookingForRole(user), query)
  const data = await Booking.populate(result.data, [
    {
      path: 'event',
      select: 'title startDate city state venue featuredImage publicId cancellationPolicy refundPolicyRule',
    },
    { path: 'organizer', select: 'paymentAccounts' },
  ])
  const submittedBookingIds = new Set(
    (
      await Payment.find({
        booking: { $in: data.map((booking) => booking._id) },
        status: 'submitted',
      }).distinct('booking')
    ).map((id) => id.toString()),
  )
  for (const booking of data) {
    booking.set('manualPaymentPending', submittedBookingIds.has(booking._id.toString()), {
      strict: false,
    })
    booking.set('refundPreview', computeRefundForBooking(booking, booking.event), {
      strict: false,
    })
    if (user.role === 'customer') {
      const accounts = (booking.organizer?.paymentAccounts || [])
        .filter((account) => ['upi', 'phonepe', 'googlepay'].includes(account.provider))
        .map(({ provider, label, value }) => ({ provider, label, value }))
      booking.set('paymentInstructions', { accounts }, { strict: false })
      booking.set('organizer', undefined)
    }
  }
  return { data, pagination: result.pagination }
}

async function getBookingByRef(bookingRef, user) {
  const booking = await Booking.findOne({ bookingRef }).populate(
    'event',
    'title startDate city state venue featuredImage publicId cancellationPolicy refundPolicyRule',
  )
  if (!booking) throw new AppError('Booking not found.', 404)
  const permitted =
    user.role === 'admin' ||
    (user.role === 'organizer' && booking.organizer.equals(user._id)) ||
    (user.role === 'customer' && booking.customer?.equals(user._id))
  if (!permitted) throw new AppError('Booking not found.', 404)
  booking.set('refundPreview', computeRefundForBooking(booking, booking.event), {
    strict: false,
  })
  return booking
}

async function cancelBooking(bookingRef, body, user) {
  const booking = await Booking.findOne({ bookingRef }).select('+accessTokenHash')
  if (!booking) throw new AppError('Booking not found.', 404)

  const customerOwns = user?.role === 'customer' && booking.customer?.equals(user._id)
  if (!customerOwns && !bookingTokenIsValid(booking, body.bookingAccessToken)) {
    throw new AppError('Booking access could not be verified.', 403)
  }
  if (
    ['cancelled', 'refunded', 'completed', 'rejected', 'cancellation_requested'].includes(
      booking.bookingStatus,
    )
  ) {
    throw new AppError('This booking cannot be cancelled in its current state.', 409)
  }

  const event = await Event.findById(booking.event)
  const refundInfo = computeRefundForBooking(booking, event)
  if (!refundInfo.allowCancellation) {
    throw new AppError(refundInfo.policyText || 'Cancellations are not permitted for this event.', 409)
  }

  const hadConfirmedOrder = booking.order
    ? await Order.findById(booking.order)
    : null

  booking.cancellationReason = body.reason || ''
  booking.eligibleRefundAmount = refundInfo.eligibleRefundAmount
  booking.holdExpiresAt = null

  if (booking.advancePaid > 0 && refundInfo.eligibleRefundAmount > 0) {
    // Check if there is an online verified Razorpay payment when gateway is configured for instant policy refund
    const razorpay = getRazorpay()
    const onlinePayments = await Payment.find({
      booking: booking._id,
      status: 'verified',
      gatewayPaymentId: { $exists: true, $ne: '' },
    })

    if (razorpay && onlinePayments.length > 0 && onlinePayments.length === 1) {
      const payment = onlinePayments[0]
      const refundPaise = Math.min(
        Math.round(payment.amount * 100),
        Math.round(refundInfo.eligibleRefundAmount * 100),
      )
      const refund = await razorpay.payments.refund(payment.gatewayPaymentId, {
        amount: refundPaise,
        notes: { bookingRef: booking.bookingRef, reason: booking.cancellationReason || 'Customer cancelled' },
      })
      const actualRefundAmount = refundPaise / 100
      payment.status = 'refunded'
      payment.refundId = refund.id
      payment.refundedAmount = actualRefundAmount
      await payment.save()

      booking.bookingStatus = 'refunded'
      booking.fulfillmentStatus = 'cancelled'
      booking.paymentStatus = 'refunded'
      booking.refundedAmount = actualRefundAmount
      await booking.save()

      const postTasks = [
        cancelTicketsForBooking(booking._id),
        Event.updateOne({ _id: booking.event }, { $inc: { availableSeats: booking.quantity } }),
      ]
      if (hadConfirmedOrder) {
        await Order.updateOne(
          { _id: hadConfirmedOrder._id },
          { $set: { status: 'refunded', paymentStatus: 'refunded', holdExpiresAt: null } },
        )
        await Hold.updateMany({ order: hadConfirmedOrder._id }, { $set: { status: 'released' } })
        await restoreSoldForOrder(hadConfirmedOrder)
      }
      await Promise.all(postTasks)
      await notify(
        booking.customer,
        'Refund initiated',
        `Your cancellation for ${booking.bookingRef} is complete. Refund of ₹${refundInfo.eligibleRefundAmount} (${refundInfo.refundPercent}%) has been initiated.`,
        'payment',
        '/payments',
      ).catch(() => {})
      await sendRefundProcessedEmail(booking, event, {
        refundAmount: refundInfo.eligibleRefundAmount,
        refundId: refund.id,
      }).catch(() => {})
      await emitEventUpdate(booking.event)
      return {
        data: booking,
        refundInfo,
        message: `Booking cancelled. Refund of ₹${refundInfo.eligibleRefundAmount} (${refundInfo.refundPercent}%) initiated per event policy.`,
      }
    }

    booking.bookingStatus = 'cancellation_requested'
    await booking.save()
    await notify(
      booking.organizer,
      'Cancellation request',
      `${booking.bookingRef} requested cancellation. Eligible refund per policy: ₹${refundInfo.eligibleRefundAmount} (${refundInfo.refundPercent}%).`,
      'booking',
      '/admin/bookings',
    ).catch(() => {})
    await sendBookingCancellationEmail(booking, event, {
      reason: booking.cancellationReason,
      refundAmount: refundInfo.eligibleRefundAmount,
      refundPercent: refundInfo.refundPercent,
      statusLabel: 'Cancellation Requested',
    }).catch(() => {})
    return {
      data: booking,
      refundInfo,
      message: `Cancellation request sent. Eligible refund per policy: ₹${refundInfo.eligibleRefundAmount}.`,
    }
  }

  booking.bookingStatus = 'cancelled'
  booking.fulfillmentStatus = 'cancelled'
  if (booking.advancePaid === 0) booking.paymentStatus = 'pending'
  await booking.save()

  const cancelTasks = [
    Payment.updateMany(
      { booking: booking._id, status: { $in: ['pending', 'submitted'] } },
      { $set: { status: 'failed' } },
    ),
    cancelTicketsForBooking(booking._id),
    Event.updateOne({ _id: booking.event }, { $inc: { availableSeats: booking.quantity } }),
    Hold.updateMany({ booking: booking._id, status: 'active' }, { $set: { status: 'released' } }),
  ]
  if (hadConfirmedOrder) {
    await Order.updateOne(
      { _id: hadConfirmedOrder._id },
      { $set: { status: 'cancelled', ...(booking.advancePaid === 0 ? { paymentStatus: 'failed' } : {}), holdExpiresAt: null } },
    )
    if (['paid', 'confirmed'].includes(hadConfirmedOrder.status)) {
      await restoreSoldForOrder(hadConfirmedOrder)
    } else {
      await restoreHeldForOrder(hadConfirmedOrder)
    }
  }
  await Promise.all(cancelTasks)
  await sendBookingCancellationEmail(booking, event, {
    reason: booking.cancellationReason,
    refundAmount: 0,
    refundPercent: refundInfo.refundPercent || 0,
    statusLabel: 'Cancelled',
  }).catch(() => {})
  await emitEventUpdate(booking.event)
  return {
    data: booking,
    refundInfo,
    message:
      booking.advancePaid > 0 && refundInfo.eligibleRefundAmount === 0
        ? 'Booking cancelled. Cancellation occurred past the refundable window per event policy.'
        : 'Booking cancelled.',
  }
}

function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function buildAdminBookingFilter(user, query) {
  const filter = user.role === 'admin' ? {} : { organizer: user._id }
  if (query.status) filter.bookingStatus = String(query.status)
  if (query.paymentMethod) filter.paymentMethod = String(query.paymentMethod)
  if (query.eventId && /^[a-f0-9]{24}$/i.test(String(query.eventId))) {
    filter.event = String(query.eventId)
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
  if (typeof query.search === 'string' && query.search.trim()) {
    const expression = escapeRegex(query.search.trim())
    filter.$or = ['bookingRef', 'name', 'email', 'phone'].map((key) => ({
      [key]: { $regex: expression, $options: 'i' },
    }))
  }
  return filter
}

async function listAdminBookings(user, query) {
  await releaseExpiredHolds()
  const filter = buildAdminBookingFilter(user, query)
  const result = await paged(Booking, filter, query)
  const data = await Booking.populate(result.data, [
    { path: 'event', select: 'title startDate city' },
    { path: 'customer', select: 'name email phone' },
  ])
  return { data, pagination: result.pagination }
}

async function getAdminBookingDetail(booking) {
  await Booking.populate(booking, [
    { path: 'event', select: 'title startDate endDate city state venue publicId' },
    { path: 'customer', select: 'name email phone city state' },
    { path: 'organizer', select: 'name email' },
  ])
  const [payments, tickets] = await Promise.all([
    Payment.find({ booking: booking._id }).sort({ createdAt: -1 }).lean(),
    Ticket.find({ booking: booking._id }).sort({ createdAt: 1 }).lean(),
  ])
  return { booking, payments, tickets }
}

async function exportAdminBookingsCsv(user, query) {
  await releaseExpiredHolds()
  const filter = buildAdminBookingFilter(user, query)
  const bookings = await Booking.find(filter)
    .sort({ createdAt: -1 })
    .limit(5000)
    .populate('event', 'title startDate city')
    .lean()

  const headers = [
    'Booking ID',
    'Customer',
    'Email',
    'Phone',
    'Event',
    'Event date',
    'Tickets',
    'Total INR',
    'Paid INR',
    'Balance INR',
    'Payment method',
    'Payment status',
    'Booking status',
  ]
  const rows = bookings.map((b) => [
    b.bookingRef,
    b.name,
    b.email,
    b.phone,
    b.event?.title || '',
    b.event?.startDate ? new Date(b.event.startDate).toISOString() : '',
    b.quantity,
    b.totalAmount,
    b.advancePaid,
    b.remainingAmount,
    b.paymentMethod || '',
    b.paymentStatus,
    b.bookingStatus,
  ])
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`
}

async function updateBookingStatus(booking, nextStatus, actor) {
  if (
    ['cancelled', 'rejected', 'completed', 'refunded'].includes(booking.bookingStatus) &&
    booking.bookingStatus !== nextStatus
  ) {
    throw new AppError('This booking is already closed and cannot be changed.', 409)
  }
  if (['cancelled', 'rejected'].includes(nextStatus) && booking.advancePaid > 0) {
    throw new AppError(
      'This booking has a verified payment. Process a refund before rejecting or cancelling it.',
      409,
    )
  }
  if (nextStatus === 'completed' && booking.bookingStatus !== 'confirmed') {
    throw new AppError('Only confirmed bookings can be completed.', 409)
  }
  if (
    ['cancelled', 'rejected'].includes(nextStatus) &&
    !['cancelled', 'rejected'].includes(booking.bookingStatus)
  ) {
    await Promise.all([
      Event.updateOne({ _id: booking.event }, { $inc: { availableSeats: booking.quantity } }),
      Payment.updateMany(
        { booking: booking._id, status: { $in: ['pending', 'submitted'] } },
        { $set: { status: 'failed' } },
      ),
      cancelTicketsForBooking(booking._id),
    ])
  }

  booking.bookingStatus = nextStatus
  if (nextStatus === 'cancelled' || nextStatus === 'completed') {
    booking.fulfillmentStatus = nextStatus
  }
  if (nextStatus !== 'advance_pending') booking.holdExpiresAt = null
  await booking.save()

  if (nextStatus === 'confirmed') {
    await issueTicketsForBooking(booking)
  }

  if (booking.customer && ['confirmed', 'rejected'].includes(nextStatus)) {
    await notify(
      booking.customer,
      `Booking ${nextStatus}`,
      nextStatus === 'confirmed'
        ? `Your booking ${booking.bookingRef} has been confirmed.`
        : `Your booking ${booking.bookingRef} was rejected by the organizer.`,
      'booking',
      '/bookings',
    ).catch(() => {})
  }

  await recordAuditLog({
    actor,
    action: 'booking.status.updated',
    targetType: 'Booking',
    targetId: booking.bookingRef,
    details: { status: nextStatus },
  })
  await emitEventUpdate(booking.event)
  return booking
}

const FULFILLMENT_LABELS = {
  new_order: 'New Order',
  pending: 'Pending',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

async function updateBookingFulfillment(booking, { fulfillmentStatus, note = '' }, actor) {
  if (fulfillmentStatus === 'cancelled') {
    await updateBookingStatus(booking, 'cancelled', actor)
  } else if (fulfillmentStatus === 'completed' && booking.bookingStatus !== 'completed') {
    await updateBookingStatus(booking, 'completed', actor)
  } else if (
    fulfillmentStatus === 'accepted' &&
    ['pending', 'advance_pending'].includes(booking.bookingStatus) &&
    Number(booking.totalAmount || 0) === 0
  ) {
    await updateBookingStatus(booking, 'confirmed', actor)
  }

  booking.fulfillmentStatus = fulfillmentStatus
  booking.fulfillmentHistory = [
    ...(booking.fulfillmentHistory || []),
    {
      status: fulfillmentStatus,
      note: String(note || FULFILLMENT_LABELS[fulfillmentStatus] || fulfillmentStatus).trim(),
      updatedAt: new Date(),
    },
  ]
  await booking.save()

  if (booking.customer) {
    await notify(
      booking.customer,
      `Order ${FULFILLMENT_LABELS[fulfillmentStatus] || fulfillmentStatus}`,
      `Order ${booking.bookingRef} status is now: ${FULFILLMENT_LABELS[fulfillmentStatus] || fulfillmentStatus}.`,
      'booking',
      `/bookings/${booking.bookingRef}`,
    ).catch(() => {})
  }

  emitBookingFulfillment({
    bookingId: String(booking._id),
    bookingRef: booking.bookingRef,
    customerId: booking.customer ? String(booking.customer) : '',
    organizerId: booking.organizer ? String(booking.organizer) : '',
    fulfillmentStatus,
    bookingStatus: booking.bookingStatus,
  })

  await recordAuditLog({
    actor,
    action: `booking.fulfillment.${fulfillmentStatus}`,
    targetType: 'Booking',
    targetId: booking.bookingRef,
    details: { fulfillmentStatus, note },
  })
  return booking
}

async function rejectBookingCancellation(booking, reason, actor) {
  if (booking.bookingStatus !== 'cancellation_requested') {
    throw new AppError('This booking has no pending cancellation request.', 409)
  }
  if (/^event cancelled by organizer/i.test(String(booking.cancellationReason || ''))) {
    throw new AppError('Organizer-cancelled event refunds cannot be rejected.', 409)
  }

  const rejectionReason = String(reason || '').trim()
  if (rejectionReason.length < 3 || rejectionReason.length > 500) {
    throw new AppError('A rejection reason between 3 and 500 characters is required.', 400)
  }

  booking.bookingStatus =
    Number(booking.advancePaid || 0) >= Number(booking.advanceAmount || 0)
      ? 'confirmed'
      : Number(booking.advancePaid || 0) > 0
        ? 'advance_pending'
        : 'pending'
  booking.cancellationRejectionReason = rejectionReason
  booking.cancellationRejectedAt = new Date()
  booking.cancellationRejectedBy = actor._id
  await booking.save()

  if (booking.customer) {
    await notify(
      booking.customer,
      'Cancellation request declined',
      `Your cancellation request for ${booking.bookingRef} was declined: ${rejectionReason}`,
      'booking',
      '/bookings',
    ).catch(() => {})
  }
  await recordAuditLog({
    actor,
    action: 'booking.cancellation.rejected',
    targetType: 'Booking',
    targetId: booking.bookingRef,
    details: { reason: rejectionReason },
  })
  emitBookingFulfillment({
    bookingRef: booking.bookingRef,
    customerId: booking.customer ? String(booking.customer) : '',
    organizerId: String(booking.organizer),
    bookingStatus: booking.bookingStatus,
    fulfillmentStatus: booking.fulfillmentStatus,
  })
  await emitEventUpdate(booking.event)
  return booking
}

async function completeBookingRefund(booking, body, actor) {
  const razorpay = getRazorpay()
  const eligibleRefundAmount =
    Number(booking.eligibleRefundAmount || 0) > 0
      ? Number(booking.eligibleRefundAmount)
      : booking.bookingStatus === 'cancellation_requested'
        ? Number(booking.advancePaid || 0)
        : 0
  const requestedRefund = Math.min(
    eligibleRefundAmount,
    Number(booking.advancePaid),
  )
  if (
    !['cancellation_requested', 'cancelled'].includes(booking.bookingStatus) ||
    requestedRefund <= 0
  ) {
    throw new AppError('This booking has no refundable cancellation request.', 409)
  }
  const payments = await Payment.find({ booking: booking._id, status: 'verified' }).sort({
    createdAt: 1,
  })
  if (!payments.length) {
    throw new AppError('No verified payments were found for this booking.', 409)
  }

  let remainingRefund = requestedRefund
  let refundedAmount = 0
  for (const payment of payments) {
    if (remainingRefund <= 0) break
    const amountToRefund = Math.min(Number(payment.amount || 0), remainingRefund)
    if (amountToRefund <= 0) continue

    if (payment.gatewayPaymentId) {
      if (!razorpay) {
        throw new AppError(
          'Razorpay is unavailable. Configure the gateway before processing this refund.',
          503,
        )
      }
      if (!payment.refundId) {
        const refund = await razorpay.payments.refund(payment.gatewayPaymentId, {
          amount: Math.round(amountToRefund * 100),
          notes: { bookingRef: booking.bookingRef },
        })
        payment.refundId = refund.id
      }
    } else if (body.confirmManualRefund !== true) {
      throw new AppError('Send the manual refund to the customer, then confirm it here.', 409)
    }
    payment.refundedAmount = amountToRefund
    payment.status = 'refunded'
    await payment.save()
    refundedAmount = Math.round((refundedAmount + amountToRefund) * 100) / 100
    remainingRefund = Math.max(0, Math.round((remainingRefund - amountToRefund) * 100) / 100)
  }
  if (remainingRefund > 0.01) {
    throw new AppError('Verified payments do not cover the eligible refund amount.', 409)
  }

  booking.bookingStatus = 'refunded'
  booking.fulfillmentStatus = 'cancelled'
  booking.paymentStatus = 'refunded'
  booking.refundedAmount = refundedAmount
  booking.holdExpiresAt = null
  await booking.save()
  if (booking.order) {
    const orderDoc = await Order.findByIdAndUpdate(
      booking.order,
      { $set: { status: 'refunded', paymentStatus: 'refunded', holdExpiresAt: null } },
      { new: false },
    )
    await Hold.updateMany({ order: booking.order }, { $set: { status: 'released' } })
    await restoreSoldForOrder(orderDoc)
  }
  await Promise.all([
    cancelTicketsForBooking(booking._id),
    Event.updateOne({ _id: booking.event }, { $inc: { availableSeats: booking.quantity } }),
  ])
  await notify(
    booking.customer,
    'Refund completed',
    `Your refund for ${booking.bookingRef} has been processed.`,
    'payment',
    '/payments',
  ).catch(() => {})
  const refundEvent = await Event.findById(booking.event).select('title startDate venue city state').lean()
  await sendRefundProcessedEmail(booking, refundEvent, {
    refundAmount: booking.refundedAmount,
    refundId: payments.find((p) => p.refundId)?.refundId || '',
  }).catch(() => {})
  await recordAuditLog({
    actor,
    action: 'booking.refund.completed',
    targetType: 'Booking',
    targetId: booking.bookingRef,
    details: { amount: booking.refundedAmount },
  })
  await emitEventUpdate(booking.event)
  return booking
}

async function cancelEventBookings(event) {
  const activeBookings = await Booking.find({
    event: event._id,
    bookingStatus: { $in: ['pending', 'advance_pending', 'advance_paid', 'confirmed'] },
  })

  for (const booking of activeBookings) {
    if (Number(booking.advancePaid || 0) > 0) {
      booking.bookingStatus = 'cancellation_requested'
      booking.cancellationReason = 'Event cancelled by organizer — refund pending'
      booking.holdExpiresAt = null
      await booking.save()
      await notify(
        booking.customer,
        'Event cancelled — refund pending',
        `${event.title} was cancelled. Your booking ${booking.bookingRef} has been queued for a refund of ₹${booking.advancePaid}.`,
        'booking',
        `/bookings/${booking.bookingRef}`,
      ).catch(() => {})
      await sendBookingCancellationEmail(booking, event, {
        reason: booking.cancellationReason,
        refundAmount: booking.advancePaid,
        refundPercent: 100,
        statusLabel: 'Refund Pending',
      }).catch(() => {})
    } else {
      booking.bookingStatus = 'cancelled'
      booking.paymentStatus = 'failed'
      booking.cancellationReason = 'Event cancelled by organizer'
      booking.holdExpiresAt = null
      await booking.save()
      await Promise.all([
        Payment.updateMany(
          { booking: booking._id, status: { $in: ['pending', 'submitted'] } },
          { $set: { status: 'failed' } },
        ),
        cancelTicketsForBooking(booking._id),
        Event.updateOne({ _id: event._id }, { $inc: { availableSeats: booking.quantity } }),
      ])
      await notify(
        booking.customer,
        'Event cancelled',
        `${event.title} was cancelled. Your unpaid reservation ${booking.bookingRef} has been closed.`,
        'booking',
        '/bookings',
      ).catch(() => {})
    }
  }
}

module.exports = {
  bookingTokenIsValid,
  bookingForRole,
  reserveOrder,
  getOrderByRef,
  generateOrderInvoicePdf,
  convertHeldToSoldForOrder,
  restoreSoldForOrder,
  createBooking,
  listBookingHistory,
  getBookingByRef,
  cancelBooking,
  listAdminBookings,
  getAdminBookingDetail,
  exportAdminBookingsCsv,
  updateBookingStatus,
  updateBookingFulfillment,
  rejectBookingCancellation,
  completeBookingRefund,
  cancelEventBookings,
}
