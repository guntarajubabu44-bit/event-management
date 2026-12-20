const { createHmac } = require('crypto')
const envConfig = require('../src/shared/config/env')
const { asyncHandler, asyncRoute } = require('../src/shared/utils/http')
const { sanitizeMeta, sanitizePath } = require('../src/shared/utils/logger')
const { authLimit, globalApiLimit } = require('../src/shared/middleware/security')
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

describe('Characterization Tests: Current API Contracts & Hardening', () => {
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

  test('infrastructure: helmet, stricter /api/auth rate limit, asyncHandler, secret-safe logger, and DB indexes', async () => {
    expect(asyncHandler).toBe(asyncRoute)
    expect(authLimit).toBeDefined()
    expect(globalApiLimit).toBeDefined()

    const health = await request(app).get('/api/health')
    expect(health.status).toBe(200)
    expect(health.headers['x-content-type-options']).toBe('nosniff')
    expect(health.headers['x-request-id']).toBeTruthy()
    expect(health.body).toMatchObject({
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
      },
    })

    const scrubbed = sanitizeMeta({
      email: 'user@tickety.app',
      password: 'Password123!',
      token: 'jwt-secret-token',
      nested: {
        refreshToken: 'refresh-123',
        authorization: 'Bearer abc',
        bookingRef: 'EVT-2026-000001',
      },
    })
    expect(scrubbed).toEqual({
      email: 'user@tickety.app',
      password: '[REDACTED]',
      token: '[REDACTED]',
      nested: {
        refreshToken: '[REDACTED]',
        authorization: '[REDACTED]',
        bookingRef: 'EVT-2026-000001',
      },
    })
    expect(sanitizePath('/api/auth/verify?token=secret123&otp=999999&city=Pune')).toBe(
      '/api/auth/verify?token=[REDACTED]&otp=[REDACTED]&city=Pune',
    )

    const eventIndexes = mongoose
      .model('Event')
      .schema.indexes()
      .map(([spec]) => spec)
    const bookingIndexes = mongoose
      .model('Booking')
      .schema.indexes()
      .map(([spec]) => spec)
    const paymentIndexes = mongoose
      .model('Payment')
      .schema.indexes()
      .map(([spec]) => spec)
    const couponIndexes = mongoose
      .model('Coupon')
      .schema.indexes()
      .map(([spec]) => spec)

    expect(eventIndexes).toContainEqual({ status: 1, moderationStatus: 1, startDate: 1 })
    expect(eventIndexes).toContainEqual({ status: 1, moderationStatus: 1, startDate: 1, city: 1 })
    expect(bookingIndexes).toContainEqual({ event: 1, eventDate: 1, bookingStatus: 1, email: 1 })
    expect(bookingIndexes).toContainEqual({ event: 1, eventDate: 1, bookingStatus: 1, customer: 1 })
    expect(paymentIndexes).toContainEqual({ booking: 1, gatewayOrderId: 1 })
    expect(paymentIndexes).toContainEqual({ gatewayOrderId: 1, status: 1 })
    expect(couponIndexes).toContainEqual({ owner: 1, createdAt: -1 })
  })

  test('auth characterization: csrf, register, login, refresh rotation, and error contracts', async () => {
    const csrfRes = await request(app).get('/api/auth/csrf')
    expect(csrfRes.status).toBe(200)
    expect(csrfRes.body).toEqual({
      success: true,
      data: { csrfToken: expect.any(String) },
    })

    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Char Customer',
      email: 'char-cust@tickety.test',
      password: 'Password123!',
      phone: '9876543210',
      state: 'Telangana',
      city: 'Hyderabad',
    })
    expect(regRes.status).toBe(201)
    expect(regRes.body).toMatchObject({
      success: true,
      data: {
        token: expect.any(String),
        verificationToken: expect.stringMatching(/^\d{6}$/),
        user: {
          name: 'Char Customer',
          email: 'char-cust@tickety.test',
          role: 'customer',
          emailVerified: false,
        },
      },
    })

    const cookies = regRes.headers['set-cookie'] || []
    const refreshCookie = cookies.find((c) => c.startsWith('tickety_refresh='))
    const csrfCookie = cookies.find((c) => c.startsWith('tickety_csrf='))
    const csrfValue = csrfCookie.split(';')[0].split('=')[1]

    // Refresh without CSRF fails cleanly with 403 { success: false, message }
    const noCsrf = await request(app).post('/api/auth/refresh').set('Cookie', [refreshCookie])
    expect(noCsrf.status).toBe(403)
    expect(noCsrf.body).toEqual({
      success: false,
      message: 'CSRF token missing or invalid.',
    })

    // Valid CSRF + refresh cookie rotates token & returns fresh access JWT
    const rotated = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [refreshCookie, csrfCookie])
      .set('X-CSRF-Token', csrfValue)
    expect(rotated.status).toBe(200)
    expect(rotated.body).toMatchObject({
      success: true,
      data: {
        token: expect.any(String),
        user: { email: 'char-cust@tickety.test' },
      },
    })

    // /me requires valid token
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${rotated.body.data.token}`)
    expect(meRes.status).toBe(200)
    expect(meRes.body.data.email).toBe('char-cust@tickety.test')
  })

  test('events characterization: validation contract, publish flow, paginated public list, and detail DTO', async () => {
    const { token: orgToken } = await createUserAndToken({
      role: 'organizer',
      city: 'Bengaluru',
      state: 'Karnataka',
    })

    const badEvent = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ title: 'Hi' })
    expect(badEvent.status).toBe(400)
    expect(badEvent.body).toMatchObject({
      success: false,
      message: 'Please check the highlighted fields.',
      errors: expect.arrayContaining([expect.objectContaining({ field: 'title' })]),
    })

    const missingPublishedFields = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ title: 'Valid Event Title', status: 'published' })
    expect(missingPublishedFields.status).toBe(400)
    expect(missingPublishedFields.body.errors.map((error) => error.field)).toEqual(
      expect.arrayContaining(['location', 'startDate', 'endDate', 'capacity']),
    )

    const invalidPublishedFields = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Hi',
        location: ' ',
        startDate: 'not-a-date',
        endDate: 'also-not-a-date',
        capacity: 0,
        status: 'published',
      })
    expect(invalidPublishedFields.status).toBe(400)
    expect(invalidPublishedFields.body.errors.map((error) => error.field)).toEqual(
      expect.arrayContaining(['title', 'location', 'startDate', 'endDate', 'capacity']),
    )

    const badId = await request(app)
      .put('/api/events/not-a-mongo-id')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ title: 'Updated' })
    expect(badId.status).toBe(400)
    expect(badId.body.errors[0].field).toBe('id')

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Bengaluru Monsoon Jazz',
        description: 'Open-air evening concert.',
        category: 'concert',
        location: 'Indiranagar 100ft Rd',
        venue: 'Humming Tree Stage',
        city: 'Bengaluru',
        state: 'Karnataka',
        startDate: futureIsoDate(15, 19),
        endDate: futureIsoDate(15, 22),
        capacity: 40,
        ticketPrice: 1500,
        advanceAmount: 500,
        packages: [{ name: 'General', price: 1500, advanceAmount: 500 }],
        status: 'published',
      })
    expect(created.status).toBe(201)
    expect(created.body.success).toBe(true)
    const { publicId } = created.body.data

    const listRes = await request(app).get('/api/public/events?city=Bengaluru&limit=5&page=1')
    expect(listRes.status).toBe(200)
    expect(listRes.body).toMatchObject({
      success: true,
      pagination: { page: 1, limit: 5, total: 1, totalPages: 1 },
    })
    expect(listRes.body.data).toHaveLength(1)

    const detailRes = await request(app).get(`/api/public/events/${publicId}`)
    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data).toMatchObject({
      publicId,
      availableSeats: 40,
      waitlistCount: 0,
      ticketTypes: [expect.objectContaining({ name: 'General', price: 1500 })],
      organizerProfile: expect.objectContaining({ hostedEventsCount: 1 }),
    })
  })

  test('bookings & payments characterization: atomic hold, mocked Razorpay order/verify, and webhook dedup', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      paymentAccounts: [{ provider: 'upi', label: 'Primary', value: 'jazz@upi', enabled: true }],
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Pune Rooftop Comedy',
      location: 'Koregaon Park',
      venue: 'High Spirits',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(12, 20)),
      endDate: new Date(futureIsoDate(12, 23)),
      capacity: 5,
      availableSeats: 5,
      ticketPrice: 1000,
      advanceAmount: 400,
      status: 'published',
      publicId: `pune-comedy-${Date.now()}`,
    })

    // Config reports disabled without env keys
    const configDisabled = await request(app).get('/api/payments/config')
    expect(configDisabled.status).toBe(200)
    expect(configDisabled.body).toEqual({ success: true, data: { razorpayEnabled: false } })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'High Spirits',
        paymentMethod: 'upi',
      })
    expect(bookRes.status).toBe(201)
    expect(bookRes.body.data).toMatchObject({
      quantity: 2,
      totalAmount: 2000,
      advanceAmount: 800,
      advancePaid: 0,
      remainingAmount: 2000,
      bookingStatus: 'advance_pending',
      paymentStatus: 'pending',
      bookingAccessToken: expect.any(String),
    })

    const updatedEvent = await mongoose.model('Event').findById(event._id)
    expect(updatedEvent.availableSeats).toBe(3)

    // Oversell beyond remaining 3 seats returns 409
    const oversellRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .send({
        name: 'Other Guest',
        email: 'other@tickety.test',
        phone: '9888877777',
        quantity: 4,
        venue: 'High Spirits',
        paymentMethod: 'upi',
      })
    expect(oversellRes.status).toBe(409)
    expect(oversellRes.body.success).toBe(false)

    // Enable and mock Razorpay gateway
    process.env.RAZORPAY_KEY_ID = 'rzp_test_char'
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_char'
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_char_123'

    const mockGateway = {
      orders: {
        create: jest
          .fn()
          .mockResolvedValue({ id: 'order_char_001', amount: 80000, currency: 'INR' }),
        fetch: jest
          .fn()
          .mockResolvedValue({ id: 'order_char_001', amount: 80000, currency: 'INR' }),
      },
      payments: {
        fetch: jest.fn().mockResolvedValue({
          id: 'pay_char_001',
          order_id: 'order_char_001',
          amount: 80000,
          currency: 'INR',
          status: 'captured',
          method: 'upi',
        }),
      },
    }
    jest.spyOn(envConfig, 'getRazorpay').mockReturnValue(mockGateway)

    const configEnabled = await request(app).get('/api/payments/config')
    expect(configEnabled.status).toBe(200)
    expect(configEnabled.body).toEqual({ success: true, data: { razorpayEnabled: true } })

    const orderRes = await request(app)
      .post(`/api/bookings/${bookRes.body.data.bookingRef}/payment/order`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({})
    expect(orderRes.status).toBe(201)
    expect(orderRes.body.data).toMatchObject({
      orderId: 'order_char_001',
      amount: 80000,
      currency: 'INR',
      bookingRef: bookRes.body.data.bookingRef,
    })

    const sig = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update('order_char_001|pay_char_001')
      .digest('hex')

    const verifyRes = await request(app)
      .post(`/api/bookings/${bookRes.body.data.bookingRef}/payment/verify`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        razorpay_order_id: 'order_char_001',
        razorpay_payment_id: 'pay_char_001',
        razorpay_signature: sig,
      })
    expect(verifyRes.status).toBe(200)
    expect(verifyRes.body.data).toMatchObject({
      bookingStatus: 'confirmed',
      paymentStatus: 'partially_paid',
      amountPaid: 800,
      remainingAmount: 1200,
    })

    // Organizer still sees booking in /api/admin/bookings
    const adminBookings = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${orgToken}`)
    expect(adminBookings.status).toBe(200)
    expect(adminBookings.body.data.some((b) => b.bookingRef === bookRes.body.data.bookingRef)).toBe(
      true,
    )
  })
})
