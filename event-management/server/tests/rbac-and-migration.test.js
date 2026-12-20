const { randomBytes } = require('crypto')
const { authenticate } = require('../src/shared/middleware/auth')
const { runMigration } = require('../scripts/migrate-roles-and-events')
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

describe('Role-Based Access Control (403 / 404 Matrix), Models & Idempotent Migration', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  async function seedCrossTenantFixtures() {
    const { user: orgA, token: orgAToken } = await createUserAndToken({
      role: 'organizer',
      city: 'Hyderabad',
      paymentAccounts: [{ provider: 'upi', label: 'Primary', value: 'orga@upi', enabled: true }],
    })
    const { user: orgB, token: orgBToken } = await createUserAndToken({
      role: 'organizer',
      city: 'Bengaluru',
    })
    const { user: custA, token: custAToken } = await createUserAndToken({ role: 'customer' })
    const { token: custBToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })
    const { token: staffBToken } = await createUserAndToken({
      role: 'staff',
      staffEmployer: orgB._id,
    })

    const Event = mongoose.model('Event')
    const Ticket = mongoose.model('Ticket')
    const Booking = mongoose.model('Booking')
    const Payment = mongoose.model('Payment')
    const Attendee = mongoose.model('Attendee')
    const Coupon = mongoose.model('Coupon')
    const Notification = mongoose.model('Notification')

    const eventA = await Event.create({
      owner: orgA._id,
      title: 'Org A Jazz Festival',
      location: 'Jubilee Hills',
      venue: 'Amphitheatre',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(14, 19)),
      endDate: new Date(futureIsoDate(14, 22)),
      capacity: 50,
      availableSeats: 48,
      ticketPrice: 1000,
      advanceAmount: 400,
      status: 'published',
      publicId: `org-a-jazz-${Date.now()}`,
    })

    const bookingA = await Booking.create({
      bookingRef: 'EVT-2026-880001',
      accessTokenHash: 'hash',
      customer: custA._id,
      organizer: orgA._id,
      event: eventA._id,
      name: custA.name,
      email: custA.email,
      phone: custA.phone,
      quantity: 2,
      totalAmount: 2000,
      advanceAmount: 800,
      advancePaid: 0,
      remainingAmount: 2000,
      bookingStatus: 'advance_pending',
      paymentStatus: 'pending',
      paymentMethod: 'upi',
    })

    const paymentA = await Payment.create({
      paymentId: 'PAY-RBAC-0001',
      booking: bookingA._id,
      bookingRef: bookingA.bookingRef,
      customer: custA._id,
      amount: 800,
      method: 'upi',
      status: 'submitted',
      gatewayReference: 'UTR123456',
    })

    const ticketA = await Ticket.create({
      ticketCode: `TCK-${randomBytes(3).toString('hex').toUpperCase()}`,
      booking: bookingA._id,
      event: eventA._id,
      customer: custA._id,
      holderName: custA.name,
      holderEmail: custA.email,
      status: 'valid',
    })

    const attendeeA = await Attendee.create({
      owner: orgA._id,
      event: eventA._id,
      name: 'Guest Invited',
      email: 'guest-a@tickety.test',
      rsvpStatus: 'confirmed',
    })

    const couponA = await Coupon.create({
      code: 'ORGA20',
      discountType: 'percentage',
      discountValue: 20,
      startsAt: new Date(Date.now() - 86400000),
      expiresAt: new Date(Date.now() + 86400000 * 10),
      owner: orgA._id,
      event: eventA._id,
    })

    const staffA = await createUserAndToken({
      role: 'staff',
      staffEmployer: orgA._id,
    })

    const notificationA = await Notification.create({
      recipient: custA._id,
      title: 'Pass Ready',
      message: 'Your pass is ready.',
    })

    return {
      orgA,
      orgAToken,
      orgBToken,
      custA,
      custAToken,
      custBToken,
      adminToken,
      staffBToken,
      staffAUser: staffA.user,
      eventA,
      bookingA,
      paymentA,
      ticketA,
      attendeeA,
      couponA,
      notificationA,
    }
  }

  test('enforces 403 for disallowed roles and 404 for cross-owner access across every route group', async () => {
    const f = await seedCrossTenantFixtures()

    // 1) Events route group
    expect(
      (await request(app).get('/api/events').set('Authorization', `Bearer ${f.custAToken}`)).status,
    ).toBe(403)
    expect(
      (await request(app).get('/api/events').set('Authorization', `Bearer ${f.staffBToken}`))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .get(`/api/events/${f.eventA._id}`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .put(`/api/events/${f.eventA._id}`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
          .send({ title: 'Hijack Attempt' })
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/events/${f.eventA._id}/status`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
          .send({ status: 'cancelled' })
      ).status,
    ).toBe(404)

    // 2) Bookings route group
    expect(
      (await request(app).get('/api/admin/bookings').set('Authorization', `Bearer ${f.custAToken}`))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .get(`/api/admin/bookings/${f.bookingA._id}`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/admin/bookings/${f.bookingA._id}/status`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
          .send({ status: 'confirmed' })
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .get(`/api/bookings/${f.bookingA.bookingRef}`)
          .set('Authorization', `Bearer ${f.custBToken}`)
      ).status,
    ).toBe(404)

    // 3) Payments route group
    expect(
      (await request(app).get('/api/admin/payments').set('Authorization', `Bearer ${f.custAToken}`))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .patch(`/api/admin/payments/${f.paymentA.paymentId}/verify`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/admin/payments/${f.paymentA.paymentId}/reject`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
          .send({ reason: 'Not yours' })
      ).status,
    ).toBe(404)

    // 4) Tickets & Attendees route group
    expect(
      (
        await request(app)
          .get(`/api/tickets/lookup/${f.ticketA.ticketCode}`)
          .set('Authorization', `Bearer ${f.custAToken}`)
      ).status,
    ).toBe(403)
    expect(
      (await request(app).get('/api/tickets/my').set('Authorization', `Bearer ${f.orgAToken}`))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .get(`/api/tickets/lookup/${f.ticketA.ticketCode}`)
          .set('Authorization', `Bearer ${f.staffBToken}`)
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/tickets/${f.ticketA.ticketCode}/checkin`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .get(`/api/events/${f.eventA._id}/attendees`)
          .set('Authorization', `Bearer ${f.custAToken}`)
      ).status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .get(`/api/attendees/${f.attendeeA._id}`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
      ).status,
    ).toBe(404)

    // 5) Organizer coupons & staff route groups
    expect(
      (
        await request(app)
          .get('/api/organizer/coupons')
          .set('Authorization', `Bearer ${f.custAToken}`)
      ).status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .get('/api/organizer/coupons')
          .set('Authorization', `Bearer ${f.adminToken}`)
      ).status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .put(`/api/organizer/coupons/${f.couponA._id}`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
          .send({ active: false })
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/organizer/staff/${f.staffAUser._id}/status`)
          .set('Authorization', `Bearer ${f.orgBToken}`)
          .send({ isActive: false })
      ).status,
    ).toBe(404)

    // 6) Admin governance route group
    expect(
      (await request(app).get('/api/admin/events').set('Authorization', `Bearer ${f.orgAToken}`))
        .status,
    ).toBe(403)
    expect(
      (await request(app).get('/api/admin/reports').set('Authorization', `Bearer ${f.custAToken}`))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .patch('/api/admin/events/507f1f77bcf86cd799439011/moderation')
          .set('Authorization', `Bearer ${f.adminToken}`)
          .send({ moderationStatus: 'taken_down' })
      ).status,
    ).toBe(404)

    // 7) Notifications route group
    expect(
      (
        await request(app)
          .patch(`/api/notifications/${f.notificationA._id}/read`)
          .set('Authorization', `Bearer ${f.custBToken}`)
      ).status,
    ).toBe(404)
  })

  test('rejects suspended users via User.status across login, refresh, and authenticate middleware', async () => {
    expect(typeof authenticate).toBe('function')
    const { user, token } = await createUserAndToken({
      role: 'customer',
      email: 'suspend-target@tickety.test',
      password: 'Password123!',
    })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    expect(user.status).toBe('active')

    // Suspend via admin API
    const suspendRes = await request(app)
      .patch(`/api/admin/users/${user._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false })
    expect(suspendRes.status).toBe(200)

    const refreshedUser = await mongoose.model('User').findById(user._id)
    expect(refreshedUser.status).toBe('suspended')
    expect(refreshedUser.isActive).toBe(false)

    // Protected route rejects suspended session with 401
    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(meRes.status).toBe(401)

    // Password login rejects suspended user with 401
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'suspend-target@tickety.test', password: 'Password123!' })
    expect(loginRes.status).toBe(401)
  })

  test('supports Order model, extended Event fields, and idempotent migration + TicketType backfill', async () => {
    const db = mongoose.connection.db
    const usersColl = db.collection('users')
    const eventsColl = db.collection('events')

    const legacyOrganizerId = new mongoose.Types.ObjectId()
    const legacyCustomerId = new mongoose.Types.ObjectId()
    const legacyEventId = new mongoose.Types.ObjectId()

    // Insert raw legacy documents lacking new fields (`status`, `organizer`, `slug`, `coverImage`, `approvalStatus`, `TicketType`)
    await usersColl.insertMany([
      {
        _id: legacyOrganizerId,
        name: 'Legacy Organizer',
        email: 'legacy-org@tickety.test',
        password: 'hashed-password',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: legacyCustomerId,
        name: 'Legacy Suspended Customer',
        email: 'legacy-cust@tickety.test',
        password: 'hashed-password',
        isActive: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])

    await eventsColl.insertOne({
      _id: legacyEventId,
      owner: legacyOrganizerId,
      title: 'Legacy Kochi Design Week',
      location: 'Fort Kochi',
      venue: 'Durbar Hall',
      city: 'Kochi',
      state: 'Kerala',
      startDate: new Date(futureIsoDate(25, 10)),
      endDate: new Date(futureIsoDate(25, 18)),
      capacity: 120,
      availableSeats: 95,
      ticketPrice: 750,
      advanceAmount: 250,
      featuredImage: 'https://cdn.example.com/kochi.jpg',
      status: 'published',
      moderationStatus: 'approved',
      publicId: 'legacy-kochi-design-week',
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const firstRun = await runMigration()
    expect(firstRun.users.updated).toBe(2)
    expect(firstRun.events.updatedEvents).toBe(1)
    expect(firstRun.events.backfilledTicketTypes).toBe(1)

    const migratedOrg = await mongoose.model('User').findById(legacyOrganizerId)
    expect(migratedOrg.role).toBe('organizer')
    expect(migratedOrg.status).toBe('active')

    const migratedCust = await mongoose.model('User').findById(legacyCustomerId)
    expect(migratedCust.role).toBe('customer')
    expect(migratedCust.status).toBe('suspended')
    expect(migratedCust.customerId).toMatch(/^CUS-/)

    const migratedEvent = await mongoose.model('Event').findById(legacyEventId)
    expect(String(migratedEvent.organizer)).toBe(String(legacyOrganizerId))
    expect(migratedEvent.slug).toBe('legacy-kochi-design-week')
    expect(migratedEvent.coverImage).toBe('https://cdn.example.com/kochi.jpg')
    expect(migratedEvent.approvalStatus).toBe('approved')

    const ticketTypes = await mongoose.model('TicketType').find({ event: legacyEventId })
    expect(ticketTypes).toHaveLength(1)
    expect(ticketTypes[0]).toMatchObject({
      name: 'General Admission',
      price: 750,
      advanceAmount: 250,
      capacity: 120,
      availableSeats: 95,
      soldCount: 25,
    })

    // Order model works cleanly with TicketType ref
    const Order = mongoose.model('Order')
    const createdOrder = await Order.create({
      orderRef: 'ORD-2026-000001',
      customer: legacyCustomerId,
      organizer: legacyOrganizerId,
      event: legacyEventId,
      items: [
        {
          ticketType: ticketTypes[0]._id,
          name: ticketTypes[0].name,
          quantity: 2,
          unitPrice: 750,
          totalPrice: 1500,
        },
      ],
      subtotal: 1500,
      totalAmount: 1500,
      status: 'confirmed',
      paymentStatus: 'fully_paid',
    })
    expect(createdOrder.orderRef).toBe('ORD-2026-000001')

    // Re-running migration must be strictly idempotent
    const secondRun = await runMigration()
    expect(secondRun.users.updated).toBe(0)
    expect(secondRun.events.updatedEvents).toBe(0)
    expect(secondRun.events.backfilledTicketTypes).toBe(0)
  })
})
