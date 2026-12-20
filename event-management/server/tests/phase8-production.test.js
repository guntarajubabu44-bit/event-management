const { EmailJob } = require('../src/modules/notifications/model')
const { Booking, Order } = require('../src/modules/bookings/model')
const { Event, TicketType } = require('../src/modules/events/model')
const { sendUpcomingEventReminders } = require('../src/shared/jobs/reminderJob')
const {
  enqueueEmail,
  processEmailQueue,
  setMailTransportOverride,
} = require('../src/shared/utils/mailer')
const {
  app,
  request,
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
  futureIsoDate,
  createUserAndToken,
} = require('./helpers/testApp')

describe('Phase 8 Production Email Queue, 24h/2h Reminders & GST PDF Invoices', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
    setMailTransportOverride(null)
  })

  afterAll(async () => {
    setMailTransportOverride(null)
    await disconnectTestDb()
  })

  it('queues failed email with backoff retry and recovers via processEmailQueue', async () => {
    let attempts = 0
    setMailTransportOverride(async () => {
      attempts += 1
      if (attempts === 1) throw new Error('Temporary SMTP timeout')
      return { provider: 'custom' }
    })

    await enqueueEmail({
      to: 'buyer@example.com',
      subject: 'Retryable Ticket Stub',
      text: 'Hello',
      html: '<p>Hello</p>',
      category: 'booking_confirmation',
      refId: 'BK-TEST-RETRY',
      maxAttempts: 3,
    })

    const queued = await EmailJob.findOne({ refId: 'BK-TEST-RETRY' })
    expect(queued).toBeTruthy()
    expect(queued.status).toBe('pending')
    expect(queued.attempts).toBe(1)
    expect(queued.lastError).toMatch(/Temporary SMTP timeout/)

    // Fast-forward nextAttemptAt and sweep queue
    queued.nextAttemptAt = new Date(Date.now() - 1000)
    await queued.save()

    const swept = await processEmailQueue()
    expect(swept.sent).toBe(1)

    const delivered = await EmailJob.findById(queued._id)
    expect(delivered.status).toBe('sent')
    expect(delivered.attempts).toBe(2)
    expect(delivered.sentAt).toBeTruthy()
  })

  it('marks EmailJob failed once maxAttempts are exhausted', async () => {
    setMailTransportOverride(async () => {
      throw new Error('Permanent mailbox bounce')
    })

    await enqueueEmail({
      to: 'bounce@example.com',
      subject: 'Bounce Check',
      text: 'Bounce',
      maxAttempts: 2,
    })

    const job = await EmailJob.findOne({ to: 'bounce@example.com' })
    expect(job.status).toBe('pending')
    job.nextAttemptAt = new Date(Date.now() - 1000)
    await job.save()

    await processEmailQueue()
    const failedJob = await EmailJob.findById(job._id)
    expect(failedJob.status).toBe('failed')
    expect(failedJob.attempts).toBe(2)
  })

  it('sends branded confirmation email with inline QR attachment, 24h & 2h reminders, and moderation approval email', async () => {
    const sent = []
    setMailTransportOverride(async (payload) => {
      sent.push(payload)
      return { provider: 'custom' }
    })

    const { user: admin, token: adminToken } = await createUserAndToken({
      role: 'admin',
      email: 'admin8@example.com',
    })
    const { user: organizer } = await createUserAndToken({
      role: 'organizer',
      email: 'org8@example.com',
    })
    const { user: customer, token: custToken } = await createUserAndToken({
      role: 'customer',
      email: 'cust8@example.com',
    })

    // Event starts in 90 minutes -> qualifies for both 24h and 2h reminder windows
    const event = await Event.create({
      owner: organizer._id,
      title: 'Pune Acoustic Evening',
      category: 'concert',
      startDate: new Date(Date.now() + 90 * 60 * 1000),
      endDate: new Date(Date.now() + 210 * 60 * 1000),
      venue: 'Balgandharva Sabhagruha',
      location: 'Balgandharva Sabhagruha, Pune',
      city: 'Pune',
      state: 'Maharashtra',
      capacity: 100,
      availableSeats: 100,
      ticketPrice: 0,
      advanceAmount: 0,
      status: 'published',
      approvalStatus: 'pending',
      moderationStatus: 'pending',
    })

    const tier = await TicketType.create({
      event: event._id,
      name: 'Free Pass',
      price: 0,
      capacity: 100,
      availableSeats: 100,
      isActive: true,
    })

    // Admin approves event -> sends approval email to organizer
    const modRes = await request(app)
      .patch(`/api/admin/events/${event._id}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ approvalStatus: 'approved' })
    expect(modRes.status).toBe(200)
    expect(sent.some((m) => m.to === organizer.email && m.html.includes('Approved'))).toBe(true)

    // Customer books free ticket -> sends branded confirmation with PNG QR attachment
    const bookRes = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        eventId: String(event._id),
        items: [{ ticketTypeId: String(tier._id), quantity: 1 }],
        name: customer.name,
        email: customer.email,
        phone: '9876543210',
      })
    expect(bookRes.status).toBe(201)
    const confirmEmail = sent.find(
      (m) => m.to === customer.email && m.subject.includes('confirmed'),
    )
    expect(confirmEmail).toBeTruthy()
    expect(confirmEmail.attachments?.length).toBeGreaterThan(0)
    expect(confirmEmail.attachments[0].contentType).toBe('image/png')

    // 24h reminder pass
    const count24h = await sendUpcomingEventReminders(24)
    expect(count24h).toBe(1)
    expect(await sendUpcomingEventReminders(24)).toBe(0)

    // 2h reminder pass
    const count2h = await sendUpcomingEventReminders(2)
    expect(count2h).toBe(1)
    expect(await sendUpcomingEventReminders(2)).toBe(0)

    const refreshed = await Booking.findOne({ bookingRef: bookRes.body.data.bookingRef })
    expect(refreshed.reminderSentAt).toBeTruthy()
    expect(refreshed.reminder2hSentAt).toBeTruthy()
    expect(admin._id).toBeTruthy()
  })

  it('generates GST-compliant PDF invoice per order/booking and enforces ownership', async () => {
    const { user: organizer } = await createUserAndToken({
      role: 'organizer',
      email: 'org-inv@example.com',
    })
    const { user: buyer, token: buyerToken } = await createUserAndToken({
      role: 'customer',
      email: 'buyer-inv@example.com',
    })
    const { token: otherToken } = await createUserAndToken({
      role: 'customer',
      email: 'other-inv@example.com',
    })

    const event = await Event.create({
      owner: organizer._id,
      title: 'Mumbai Synth Live',
      category: 'concert',
      startDate: futureIsoDate(10),
      endDate: futureIsoDate(11),
      venue: 'NSCI Dome',
      location: 'NSCI Dome, Mumbai',
      city: 'Mumbai',
      state: 'Maharashtra',
      capacity: 150,
      availableSeats: 150,
      ticketPrice: 1000,
      advanceAmount: 1000,
      status: 'published',
      approvalStatus: 'approved',
      moderationStatus: 'approved',
    })

    const tier = await TicketType.create({
      event: event._id,
      name: 'VIP Pass',
      price: 1000,
      capacity: 150,
      availableSeats: 150,
      isActive: true,
    })

    const reserveRes = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        eventId: String(event._id),
        items: [{ ticketTypeId: String(tier._id), quantity: 2 }],
        name: buyer.name,
        email: buyer.email,
        phone: '9876543210',
      })
    expect(reserveRes.status).toBe(201)
    const { orderRef, bookingRef, bookingAccessToken } = reserveRes.body.data
    const storedOrder = await Order.findOne({ orderRef })
    expect(storedOrder).toBeTruthy()

    // Owner customer downloads PDF via orderRef and bookingRef
    const pdfOrderRes = await request(app)
      .get(`/api/orders/${orderRef}/invoice`)
      .set('Authorization', `Bearer ${buyerToken}`)
    expect(pdfOrderRes.status).toBe(200)
    expect(pdfOrderRes.headers['content-type']).toMatch(/application\/pdf/)
    expect(pdfOrderRes.body.slice(0, 5).toString()).toBe('%PDF-')

    const pdfBookingRes = await request(app)
      .get(`/api/bookings/${bookingRef}/invoice`)
      .set('Authorization', `Bearer ${buyerToken}`)
    expect(pdfBookingRes.status).toBe(200)
    expect(pdfBookingRes.body.slice(0, 5).toString()).toBe('%PDF-')

    // Guest token access works cleanly
    const guestPdfRes = await request(app).get(
      `/api/orders/${orderRef}/invoice?token=${encodeURIComponent(bookingAccessToken)}`,
    )
    expect(guestPdfRes.status).toBe(200)

    // Another customer is rejected with 403
    const forbiddenRes = await request(app)
      .get(`/api/orders/${orderRef}/invoice`)
      .set('Authorization', `Bearer ${otherToken}`)
    expect(forbiddenRes.status).toBe(403)
  })

  it('serves active emailQueue status in /api/health and XML sitemap', async () => {
    const healthRes = await request(app).get('/api/health')
    expect(healthRes.status).toBe(200)
    expect(healthRes.body.data.jobs.emailQueue).toBe('active')

    const sitemapRes = await request(app).get('/sitemap.xml')
    expect(sitemapRes.status).toBe(200)
    expect(sitemapRes.headers['content-type']).toMatch(/xml/)
    expect(sitemapRes.text).toContain('<urlset')
  })
})
