const { createHmac } = require('crypto')
const jwt = require('jsonwebtoken')
const {
  app,
  request,
  mongoose,
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
  futureIsoDate,
  createUserAndToken,
} = require('./helpers/testApp')
const envConfig = require('../src/shared/config/env')
const { releaseExpiredHolds } = require('../src/shared/jobs/holdSweep')

describe('Order Reserve, Atomic Holds, Razorpay Checkout & Webhooks', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
    jest.restoreAllMocks()
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    delete process.env.RAZORPAY_WEBHOOK_SECRET
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  async function seedEventWithTiers(overrides = {}) {
    const { user: organizer, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const Event = mongoose.model('Event')
    const TicketType = mongoose.model('TicketType')

    const event = await Event.create({
      owner: organizer._id,
      organizer: organizer._id,
      title: 'Mumbai Synth Festival',
      location: 'NCPA Marine Drive',
      venue: 'Main Arena',
      city: 'Mumbai',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(15, 19)),
      endDate: new Date(futureIsoDate(15, 23)),
      capacity: overrides.capacity ?? 10,
      availableSeats: overrides.availableSeats ?? overrides.capacity ?? 10,
      ticketPrice: 1000,
      advanceAmount: 1000,
      status: 'published',
      approvalStatus: 'approved',
      publicId: `synth-fest-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      refundPolicyRule: overrides.refundPolicyRule || {
        allowCancellation: true,
        refundableUntilHours: 24,
        refundPercent: 80,
        nonRefundableAfterCutoff: true,
      },
    })

    const vip = await TicketType.create({
      event: event._id,
      name: 'VIP Lounge',
      price: 2000,
      advanceAmount: 2000,
      capacity: overrides.vipCapacity ?? 4,
      availableSeats: overrides.vipAvailable ?? overrides.vipCapacity ?? 4,
      sortOrder: 0,
      isActive: true,
    })

    const ga = await TicketType.create({
      event: event._id,
      name: 'General Admission',
      price: 1000,
      advanceAmount: 1000,
      capacity: overrides.gaCapacity ?? 6,
      availableSeats: overrides.gaAvailable ?? overrides.gaCapacity ?? 6,
      sortOrder: 1,
      isActive: true,
    })

    return { organizer, orgToken, event, vip, ga }
  }

  test('concurrent POST /api/orders/reserve requests never oversell remaining seats', async () => {
    const { event, vip } = await seedEventWithTiers({
      capacity: 3,
      availableSeats: 3,
      vipCapacity: 3,
      vipAvailable: 3,
    })

    const buyers = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        createUserAndToken({
          role: 'customer',
          email: `concurrent-${idx}-${Date.now()}@tickety.test`,
        }),
      ),
    )

    // 4 concurrent buyers each ask for 2 of 3 available VIP seats -> at most 1 can win
    const responses = await Promise.all(
      buyers.map(({ user, token }) =>
        request(app)
          .post('/api/orders/reserve')
          .set('Authorization', `Bearer ${token}`)
          .send({
            eventId: event._id.toString(),
            items: [{ ticketTypeId: vip._id.toString(), quantity: 2 }],
            name: user.name,
            email: user.email,
            phone: user.phone,
          }),
      ),
    )

    const successes = responses.filter((r) => r.status === 201)
    const conflicts = responses.filter((r) => r.status === 409)

    expect(successes).toHaveLength(1)
    expect(conflicts).toHaveLength(3)
    expect(successes[0].body.data.countdownSeconds).toBeGreaterThan(0)
    expect(successes[0].body.data.holdExpiresAt).toBeTruthy()

    const refreshedTier = await mongoose.model('TicketType').findById(vip._id)
    const refreshedEvent = await mongoose.model('Event').findById(event._id)
    expect(refreshedTier.availableSeats).toBe(1)
    expect(refreshedTier.heldCount).toBe(2)
    expect(refreshedEvent.availableSeats).toBe(1)
  })

  test('expired holds release TicketType and Event seats via sweeper and block late payment order', async () => {
    const Hold = mongoose.model('Hold')
    const indexes = await Hold.collection.indexes()
    const ttlIndex = indexes.find((idx) => idx.key && idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0)
    expect(ttlIndex).toBeTruthy()

    const { event, vip, ga } = await seedEventWithTiers({
      capacity: 10,
      availableSeats: 10,
      vipCapacity: 5,
      gaCapacity: 5,
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const reserveRes = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId: event._id.toString(),
        items: [
          { ticketTypeId: vip._id.toString(), quantity: 2 },
          { ticketTypeId: ga._id.toString(), quantity: 1 },
        ],
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      })

    expect(reserveRes.status).toBe(201)
    const { orderRef, bookingRef } = reserveRes.body.data

    // Force hold expiration in the past
    const expiredAt = new Date(Date.now() - 60 * 1000)
    await Promise.all([
      Hold.updateMany({ order: { $ne: null } }, { $set: { expiresAt: expiredAt } }),
      mongoose.model('Order').updateOne({ orderRef }, { $set: { holdExpiresAt: expiredAt } }),
      mongoose.model('Booking').updateOne({ bookingRef }, { $set: { holdExpiresAt: expiredAt } }),
    ])

    const released = await releaseExpiredHolds(event._id)
    expect(released).toBe(1)

    const [freshEvent, freshVip, freshGa, freshOrder, freshHold] = await Promise.all([
      mongoose.model('Event').findById(event._id),
      mongoose.model('TicketType').findById(vip._id),
      mongoose.model('TicketType').findById(ga._id),
      mongoose.model('Order').findOne({ orderRef }),
      Hold.findOne({ order: { $ne: null } }),
    ])

    expect(freshEvent.availableSeats).toBe(10)
    expect(freshVip.availableSeats).toBe(5)
    expect(freshVip.heldCount).toBe(0)
    expect(freshGa.availableSeats).toBe(5)
    expect(freshGa.heldCount).toBe(0)
    expect(freshOrder.status).toBe('expired')
    expect(freshHold.status).toBe('expired')

    // Late Razorpay order creation after expiration must fail cleanly
    process.env.RAZORPAY_KEY_ID = 'rzp_test_123'
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_123'
    jest.spyOn(envConfig, 'getRazorpay').mockReturnValue({
      orders: { create: jest.fn(), fetch: jest.fn() },
    })

    const lateOrderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderRef })
    expect(lateOrderRes.status).toBe(409)
  })

  test('ignores price tampering on /api/orders/reserve and rejects mismatched amount on /api/payments/razorpay/order', async () => {
    const { event, vip } = await seedEventWithTiers()
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const reserveRes = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId: event._id.toString(),
        items: [{ ticketTypeId: vip._id.toString(), quantity: 2 }],
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        // Attempted price tampering
        unitPrice: 1,
        subtotal: 2,
        totalAmount: 2,
        discountAmount: 3998,
      })

    expect(reserveRes.status).toBe(201)
    // 2 * ₹2000 = ₹4000 subtotal; 2% fee = ₹80; 18% GST on ₹80 = ₹14.40 => ₹4094.40 (409440 paise)
    expect(reserveRes.body.data.pricing.subtotal).toBe(4000)
    expect(reserveRes.body.data.pricing.platformFee).toBe(80)
    expect(reserveRes.body.data.pricing.gstAmount).toBe(14.4)
    expect(reserveRes.body.data.pricing.totalAmount).toBe(4094.4)
    expect(reserveRes.body.data.pricing.amountPaise).toBe(409440)

    process.env.RAZORPAY_KEY_ID = 'rzp_test_tamper'
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_tamper'
    jest.spyOn(envConfig, 'getRazorpay').mockReturnValue({
      orders: { create: jest.fn(), fetch: jest.fn() },
    })

    const tamperedOrderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderRef: reserveRes.body.data.orderRef, amountPaise: 100 })
    expect(tamperedOrderRes.status).toBe(400)
  })

  test('rejects tampered Razorpay & webhook signatures, processes /api/payments/webhook idempotently, converts held->sold, and issues signed QR tokens', async () => {
    const { event, vip } = await seedEventWithTiers({ vipCapacity: 5 })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const reserveRes = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId: event._id.toString(),
        items: [{ ticketTypeId: vip._id.toString(), quantity: 2 }],
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      })

    expect(reserveRes.status).toBe(201)
    const { orderRef, bookingRef, pricing } = reserveRes.body.data

    process.env.RAZORPAY_KEY_ID = 'rzp_test_live'
    process.env.RAZORPAY_KEY_SECRET = 'test_key_secret_32_chars_long_123'
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret_key_123456'

    const mockOrderId = 'order_test_999'
    const mockPaymentId = 'pay_test_999'
    jest.spyOn(envConfig, 'getRazorpay').mockReturnValue({
      orders: {
        create: jest.fn(async (opts) => ({ id: mockOrderId, amount: opts.amount, currency: opts.currency })),
        fetch: jest.fn(async () => ({ id: mockOrderId, amount: pricing.amountPaise, currency: 'INR' })),
      },
      payments: {
        fetch: jest.fn(),
        capture: jest.fn(),
        refund: jest.fn(async () => ({ id: 'rfnd_test_999' })),
      },
    })

    const rzpOrderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderRef })
    expect(rzpOrderRes.status).toBe(201)
    expect(rzpOrderRes.body.data.amount).toBe(pricing.amountPaise)
    expect(rzpOrderRes.body.data.orderId).toBe(mockOrderId)

    // 1. Tampered checkout signature must return 400
    const badVerify = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderRef,
        razorpay_order_id: mockOrderId,
        razorpay_payment_id: mockPaymentId,
        razorpay_signature: 'deadbeef'.repeat(8),
      })
    expect(badVerify.status).toBe(400)

    // 2. Tampered webhook signature must return 400
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: mockPaymentId,
            order_id: mockOrderId,
            amount: pricing.amountPaise,
            currency: 'INR',
            method: 'upi',
            status: 'captured',
          },
        },
      },
    })

    await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'bad-signature')
      .set('x-razorpay-event-id', 'evt_webhook_1')
      .send(webhookBody)
      .expect(400)

    // 3. Valid webhook succeeds and marks Order paid, converts held->sold, creates Ticket docs with signed qrToken
    const validSig = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(webhookBody)
      .digest('hex')

    const wh1 = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', 'evt_webhook_1')
      .send(webhookBody)
    expect(wh1.status).toBe(200)
    expect(wh1.body.data.received).toBe(true)

    // 4. Duplicate webhook delivery is ignored cleanly
    const wh2 = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', 'evt_webhook_1')
      .send(webhookBody)
    expect(wh2.status).toBe(200)
    expect(wh2.body.data.duplicate).toBe(true)

    const [paidOrder, confirmedBooking, freshTier, issuedTickets] = await Promise.all([
      mongoose.model('Order').findOne({ orderRef }),
      mongoose.model('Booking').findOne({ bookingRef }),
      mongoose.model('TicketType').findById(vip._id),
      mongoose.model('Ticket').find({ event: event._id }),
    ])

    expect(paidOrder.status).toBe('paid')
    expect(confirmedBooking.bookingStatus).toBe('confirmed')
    expect(freshTier.heldCount).toBe(0)
    expect(freshTier.soldCount).toBe(2)
    expect(freshTier.availableSeats).toBe(3)
    expect(issuedTickets).toHaveLength(2)
    for (const ticket of issuedTickets) {
      expect(ticket.qrToken).toBeTruthy()
      const decoded = jwt.verify(ticket.qrToken, envConfig.getJwtSecret())
      expect(decoded.t).toBe(ticket.ticketCode)
    }
  })

  test('cancels confirmed booking according to event refund policy rule', async () => {
    const { event, vip } = await seedEventWithTiers({
      refundPolicyRule: {
        allowCancellation: true,
        refundableUntilHours: 48,
        refundPercent: 75,
        nonRefundableAfterCutoff: true,
      },
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const reserveRes = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId: event._id.toString(),
        items: [{ ticketTypeId: vip._id.toString(), quantity: 1 }],
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      })
    expect(reserveRes.status).toBe(201)
    const { bookingRef, pricing } = reserveRes.body.data

    // Simulate paid booking directly via Booking/Payment doc without gateway keys to verify policy math
    const bookingDoc = await mongoose.model('Booking').findOne({ bookingRef })
    bookingDoc.advancePaid = pricing.totalAmount
    bookingDoc.remainingAmount = 0
    bookingDoc.bookingStatus = 'confirmed'
    bookingDoc.paymentStatus = 'fully_paid'
    await bookingDoc.save()

    const cancelRes = await request(app)
      .patch(`/api/bookings/${bookingRef}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Travel change' })

    expect(cancelRes.status).toBe(200)
    expect(cancelRes.body.data.bookingStatus).toBe('cancellation_requested')
    const expectedRefund = Math.round(((pricing.totalAmount * 75) / 100) * 100) / 100
    expect(cancelRes.body.data.eligibleRefundAmount).toBe(expectedRefund)
  })
})
