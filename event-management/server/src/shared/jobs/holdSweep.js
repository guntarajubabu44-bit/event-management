const { Booking, Hold, Order } = require('../../modules/bookings/model')
const { Event, TicketType } = require('../../modules/events/model')
const { Payment } = require('../../modules/payments/model')
const { Ticket } = require('../../modules/tickets/model')
const { emitEventUpdate } = require('../realtime/socket')

async function restoreHeldItemsForOrder(orderDoc) {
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

async function releaseExpiredHolds(eventId = null) {
  let releasedCount = 0
  const touchedEvents = new Set()
  const now = new Date()

  // 1. Release expired Booking holds (both legacy single-booking and Order-linked)
  while (true) {
    const expired = await Booking.findOneAndUpdate(
      {
        ...(eventId ? { event: eventId } : {}),
        bookingStatus: 'advance_pending',
        paymentStatus: 'pending',
        advancePaid: 0,
        holdExpiresAt: { $ne: null, $lte: now },
      },
      {
        $set: {
          bookingStatus: 'cancelled',
          paymentStatus: 'failed',
          cancellationReason: 'Seat reservation hold expired',
          holdExpiresAt: null,
        },
      },
      { new: false },
    )
    if (!expired) break
    releasedCount += 1
    touchedEvents.add(String(expired.event))

    const tasks = [
      Payment.updateMany(
        { booking: expired._id, status: { $in: ['pending', 'submitted'] } },
        { $set: { status: 'failed' } },
      ),
      Ticket.updateMany(
        { booking: expired._id, status: { $ne: 'cancelled' } },
        { $set: { status: 'cancelled' } },
      ),
      Event.updateOne({ _id: expired.event }, { $inc: { availableSeats: expired.quantity } }),
      Hold.updateMany(
        { booking: expired._id, status: 'active' },
        { $set: { status: 'expired' } },
      ),
    ]

    if (expired.order) {
      const expiredOrder = await Order.findOneAndUpdate(
        { _id: expired.order, status: 'pending' },
        { $set: { status: 'expired', paymentStatus: 'failed', holdExpiresAt: null } },
        { new: false },
      )
      if (expiredOrder) {
        await restoreHeldItemsForOrder(expiredOrder)
      }
    }

    await Promise.all(tasks)
  }

  // 2. Clean up any standalone expired Order holds not already attached to an active expired booking
  while (true) {
    const expiredOrder = await Order.findOneAndUpdate(
      {
        ...(eventId ? { event: eventId } : {}),
        status: 'pending',
        paymentStatus: 'pending',
        holdExpiresAt: { $ne: null, $lte: now },
      },
      {
        $set: {
          status: 'expired',
          paymentStatus: 'failed',
          holdExpiresAt: null,
        },
      },
      { new: false },
    )
    if (!expiredOrder) break
    releasedCount += 1
    touchedEvents.add(String(expiredOrder.event))
    const totalQty = (expiredOrder.items || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0)
    await Promise.all([
      restoreHeldItemsForOrder(expiredOrder),
      Hold.updateMany(
        { order: expiredOrder._id, status: 'active' },
        { $set: { status: 'expired' } },
      ),
      ...(totalQty > 0
        ? [Event.updateOne({ _id: expiredOrder.event }, { $inc: { availableSeats: totalQty } })]
        : []),
    ])
  }

  // 3. Ensure any stray Hold docs past expiresAt are marked expired
  await Hold.updateMany(
    { ...(eventId ? { event: eventId } : {}), status: 'active', expiresAt: { $lte: now } },
    { $set: { status: 'expired' } },
  )

  await Promise.all([...touchedEvents].map((evId) => emitEventUpdate(evId)))
  return releasedCount
}

function startHoldSweepJob(intervalMs = 60 * 1000) {
  releaseExpiredHolds().catch((err) =>
    console.error('Initial hold expiration sweep failed:', err.message),
  )
  const timer = setInterval(() => {
    releaseExpiredHolds().catch((err) =>
      console.error('Hold expiration sweep failed:', err.message),
    )
  }, intervalMs)
  timer.unref()
  return timer
}

module.exports = { releaseExpiredHolds, startHoldSweepJob }
