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

describe('Phase 6 Organizer & Admin Operations API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('duplicates an event as a fresh draft with reset seats and synced ticket types', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Jaipur Craft Bazaar',
        category: 'exhibition',
        location: 'MI Road',
        venue: 'Jawahar Kala Kendra',
        city: 'Jaipur',
        state: 'Rajasthan',
        startDate: futureIsoDate(15, 10),
        endDate: futureIsoDate(15, 20),
        capacity: 50,
        ticketPrice: 500,
        status: 'published',
        packages: [{ name: 'Day Pass', price: 500, earlyBirdPrice: 350, earlyBirdEndsAt: futureIsoDate(5, 23) }],
      })
    expect(createRes.status).toBe(201)

    const dupRes = await request(app)
      .post(`/api/events/${createRes.body.data._id}/duplicate`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(dupRes.status).toBe(201)
    expect(dupRes.body.data.status).toBe('draft')
    expect(dupRes.body.data.title).toContain('Copy')
    expect(dupRes.body.data.publicId).not.toBe(createRes.body.data.publicId)
    expect(dupRes.body.data.availableSeats).toBe(50)
  })

  test('applies early-bird package pricing, organizer coupons, and optional registration approval', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const eventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Kochi Maker Meetup',
        category: 'workshop',
        location: 'Fort Kochi',
        venue: 'Pepper House',
        city: 'Kochi',
        state: 'Kerala',
        startDate: futureIsoDate(20, 14),
        endDate: futureIsoDate(20, 18),
        capacity: 20,
        ticketPrice: 1000,
        requiresApproval: true,
        status: 'published',
        packages: [
          {
            name: 'Early Bird Builder',
            price: 1000,
            earlyBirdPrice: 600,
            earlyBirdEndsAt: futureIsoDate(10, 23),
            advanceAmount: 300,
          },
        ],
      })
    expect(eventRes.status).toBe(201)
    const event = eventRes.body.data
    const packageId = event.packages[0]._id

    const couponRes = await request(app)
      .post('/api/organizer/coupons')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        code: 'KOCHI100',
        discountType: 'fixed',
        discountValue: 100,
        startsAt: new Date(Date.now() - 60000).toISOString(),
        expiresAt: futureIsoDate(15, 23),
        event: event._id,
      })
    expect(couponRes.status).toBe(201)

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        packageId,
        venue: 'Pepper House',
        couponCode: 'KOCHI100',
      })
    expect(bookRes.status).toBe(201)
    // Early bird 600 - 100 coupon = 500
    expect(bookRes.body.data.totalAmount).toBe(500)
    // Optional approval holds booking as pending with zero tickets issued yet
    expect(bookRes.body.data.bookingStatus).toBe('pending')

    const beforeTickets = await request(app)
      .get('/api/tickets/my')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(beforeTickets.body.data).toHaveLength(0)

    const adminBookingsRes = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${orgToken}`)
    expect(adminBookingsRes.status).toBe(200)
    const bookingId = adminBookingsRes.body.data.find(
      (b) => b.bookingRef === bookRes.body.data.bookingRef,
    )._id

    const approveRes = await request(app)
      .patch(`/api/admin/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'confirmed' })
    expect(approveRes.status).toBe(200)

    const afterTickets = await request(app)
      .get('/api/tickets/my')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(afterTickets.body.data).toHaveLength(1)

    const statsRes = await request(app)
      .get('/api/stats/dashboard')
      .set('Authorization', `Bearer ${orgToken}`)
    expect(statsRes.status).toBe(200)
    expect(statsRes.body.data.conversionRate).toBe(100)
    expect(statsRes.body.data.totalIssuedTickets).toBe(1)
  })

  test('guards CSV attendee export against formula injection and broadcasts email announcements', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Formula Safe Concert',
      location: 'Park Street',
      venue: 'Music Room',
      city: 'Kolkata',
      state: 'West Bengal',
      startDate: new Date(futureIsoDate(7, 19)),
      endDate: new Date(futureIsoDate(7, 22)),
      capacity: 40,
      availableSeats: 40,
      ticketPrice: 0,
      status: 'published',
      publicId: `kolkata-safe-${Date.now()}`,
    })

    await request(app)
      .post(`/api/events/${event._id}/attendees`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: '=HYPERLINK("http://evil.com","Click")',
        email: 'formula@tickety.test',
        phone: '9000000044',
        rsvpStatus: 'confirmed',
      })
      .expect(201)

    const csvRes = await request(app)
      .get(`/api/events/${event._id}/attendees/export`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(csvRes.status).toBe(200)
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/)
    expect(csvRes.text).toContain("'=HYPERLINK(")

    await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Music Room',
      })
      .expect(201)

    const announceRes = await request(app)
      .post(`/api/events/${event._id}/announce`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        subject: 'Gate opens at 6:30 PM',
        message: 'Bring your signed QR code pass and arrive 20 minutes before doors open.',
      })
    expect(announceRes.status).toBe(200)
    expect(announceRes.body.data.recipientCount).toBe(2)

    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(notifRes.body.data.some((n) => n.type === 'announcement')).toBe(true)
  })

  test('staff accounts can lookup and check in employer tickets but cannot edit events', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Staff Scoped Festival',
      location: 'Gachibowli',
      venue: 'Arena',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(4, 18)),
      endDate: new Date(futureIsoDate(4, 22)),
      capacity: 50,
      availableSeats: 50,
      ticketPrice: 0,
      status: 'published',
      publicId: `staff-fest-${Date.now()}`,
    })

    await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Arena',
      })
      .expect(201)

    const ticketsRes = await request(app)
      .get('/api/tickets/my')
      .set('Authorization', `Bearer ${customerToken}`)
    const ticket = ticketsRes.body.data[0]

    const staffCreateRes = await request(app)
      .post('/api/organizer/staff')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Gate Volunteer',
        email: `staff-${Date.now()}@tickety.test`,
        password: 'StaffPassword123!',
      })
    expect(staffCreateRes.status).toBe(201)

    const staffLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: staffCreateRes.body.data.email, password: 'StaffPassword123!' })
    expect(staffLoginRes.status).toBe(200)
    const staffToken = staffLoginRes.body.data.token

    // Staff cannot list/create/edit events
    const forbiddenEvents = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${staffToken}`)
    expect(forbiddenEvents.status).toBe(403)

    // Staff CAN lookup signed QR payload and check in ticket
    const lookupRes = await request(app)
      .get('/api/tickets/lookup')
      .query({ code: ticket.qrPayload })
      .set('Authorization', `Bearer ${staffToken}`)
    expect(lookupRes.status).toBe(200)
    expect(lookupRes.body.data.ticketCode).toBe(ticket.ticketCode)
    expect(lookupRes.body.data.signatureValid).toBe(true)

    const checkinRes = await request(app)
      .patch(`/api/tickets/${ticket.ticketCode}/checkin`)
      .set('Authorization', `Bearer ${staffToken}`)
    expect(checkinRes.status).toBe(200)
    expect(checkinRes.body.data.status).toBe('checked_in')
  })

  test('admin moderates events, suspends users, reviews refunds overview, and manages cities', async () => {
    const { user: organizer } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Policy Takedown Event',
      location: 'Marine Drive',
      venue: 'Promenade',
      city: 'Mumbai',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(9, 18)),
      endDate: new Date(futureIsoDate(9, 22)),
      capacity: 30,
      availableSeats: 30,
      ticketPrice: 500,
      status: 'published',
      publicId: `takedown-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Promenade',
      })
    expect(bookRes.status).toBe(201)

    const takedownRes = await request(app)
      .patch(`/api/admin/events/${event._id}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ moderationStatus: 'taken_down' })
    expect(takedownRes.status).toBe(200)
    expect(takedownRes.body.data.moderationStatus).toBe('taken_down')
    expect(takedownRes.body.data.status).toBe('cancelled')

    const refundsRes = await request(app)
      .get('/api/admin/refunds')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(refundsRes.status).toBe(200)
    expect(refundsRes.body.data.length).toBeGreaterThanOrEqual(1)

    const suspendRes = await request(app)
      .patch(`/api/admin/users/${organizer._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false })
    expect(suspendRes.status).toBe(200)
    expect(suspendRes.body.data.isActive).toBe(false)

    const cityRes = await request(app)
      .post('/api/admin/cities')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Udaipur', state: 'Rajasthan' })
    expect(cityRes.status).toBe(201)

    const publicCities = await request(app).get('/api/cities')
    expect(publicCities.status).toBe(200)
    expect(publicCities.body.data.some((c) => c.name === 'Udaipur')).toBe(true)
  })

  test('admin inspects customer history, filters suspended users, updates contact status, and exports formula-safe bookings CSV', async () => {
    const { user: organizer } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer', name: '=CMD|calc' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Admin Operations Gala',
      location: 'Banjara Hills',
      venue: 'Main Pavilion',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(12, 18)),
      endDate: new Date(futureIsoDate(12, 22)),
      capacity: 60,
      availableSeats: 60,
      ticketPrice: 0,
      status: 'published',
      publicId: `admin-ops-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: '=HYPERLINK("http://bad.test","Me")',
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Main Pavilion',
      })
    expect(bookRes.status).toBe(201)

    const customerDetailRes = await request(app)
      .get(`/api/admin/users/${customer._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(customerDetailRes.status).toBe(200)
    expect(customerDetailRes.body.data.summary.totalBookings).toBe(1)
    expect(customerDetailRes.body.data.bookings).toHaveLength(1)

    const forbiddenDetail = await request(app)
      .get(`/api/admin/users/${customer._id}`)
      .set('Authorization', `Bearer ${customerToken}`)
    expect(forbiddenDetail.status).toBe(403)

    await request(app)
      .patch(`/api/admin/users/${customer._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false })

    const suspendedOnly = await request(app)
      .get('/api/admin/users?isActive=false')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(suspendedOnly.status).toBe(200)
    expect(suspendedOnly.body.data.some((u) => String(u._id) === String(customer._id))).toBe(true)

    const csvRes = await request(app)
      .get('/api/admin/bookings/export')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(csvRes.status).toBe(200)
    expect(csvRes.text).toContain("'=HYPERLINK(")
    const bookingDate = new Date().toISOString().slice(0, 10)
    const filteredBookingCsv = await request(app)
      .get(
        `/api/admin/bookings/export?search=${encodeURIComponent(bookRes.body.data.bookingRef)}&eventId=${event._id}&paymentMethod=upi&from=${bookingDate}&to=${bookingDate}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
    expect(filteredBookingCsv.status).toBe(200)
    expect(filteredBookingCsv.text).toContain(bookRes.body.data.bookingRef)

    const contactMsg = await mongoose.model('ContactMessage').create({
      kind: 'inquiry',
      name: 'Customer Inquiry',
      email: 'inquiry@tickety.test',
      subject: 'Invoice copy',
      message: 'Please send me a copy of my invoice.',
    })
    const resolveRes = await request(app)
      .patch(`/api/admin/contact/${contactMsg._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'resolved' })
    expect(resolveRes.status).toBe(200)
    expect(resolveRes.body.data.status).toBe('resolved')

    const reopenRes = await request(app)
      .patch(`/api/admin/contact/${contactMsg._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'new' })
    expect(reopenRes.status).toBe(200)
    expect(reopenRes.body.data.status).toBe('new')
  })

  test('admin uses financial reports, payment rejection, booking detail tickets, featured toggle, roles, broadcasts, and security session revocation', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({
      role: 'customer',
      password: 'Password123!',
    })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Executive Summit Live',
      location: 'Gachibowli',
      venue: 'Main Arena',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(15, 18)),
      endDate: new Date(futureIsoDate(15, 22)),
      capacity: 100,
      availableSeats: 100,
      ticketPrice: 1000,
      advanceAmount: 500,
      status: 'published',
      publicId: `exec-summit-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Main Arena',
      })
    expect(bookRes.status).toBe(201)
    const bookingRef = bookRes.body.data.bookingRef

    // Customer submits invalid manual UPI ref, admin rejects it
    const manualPay = await request(app)
      .post(`/api/bookings/${bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-INVALID-001' })
    expect(manualPay.status).toBe(201)
    const paymentId = manualPay.body.data.paymentId

    const rejectRes = await request(app)
      .patch(`/api/admin/payments/${paymentId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'UTR not found' })
    expect(rejectRes.status).toBe(200)
    expect(rejectRes.body.data.status).toBe('failed')

    // Feature event
    const featRes = await request(app)
      .patch(`/api/admin/events/${event._id}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isFeatured: true })
    expect(featRes.status).toBe(200)
    expect(featRes.body.data.isFeatured).toBe(true)

    // Booking detail shows booking + payment
    const bookingsList = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${adminToken}`)
    const bookingId = bookingsList.body.data.find((b) => b.bookingRef === bookingRef)._id
    const detailRes = await request(app)
      .get(`/api/admin/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.payments).toHaveLength(1)

    // Financial reports + CSV exports
    const reportRes = await request(app)
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(reportRes.status).toBe(200)
    expect(reportRes.body.data.summary.totalTicketsSold).toBe(2)

    const csvUsers = await request(app)
      .get('/api/admin/reports/export?type=users')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(csvUsers.status).toBe(200)
    expect(csvUsers.text).toContain(customer.email)

    // Broadcast announcement
    const announcementMessage =
      'Arrival gates open 45 minutes ahead of showtime. '.repeat(15).trim()
    const annRes = await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        audience: 'customers',
        title: 'Gates open early',
        message: announcementMessage,
      })
    expect(annRes.status).toBe(201)
    expect(annRes.body.data.recipientCount).toBeGreaterThanOrEqual(1)
    expect(annRes.body.data.inAppCount).toBeGreaterThanOrEqual(1)

    const announcementNotifications = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(
      announcementNotifications.body.data.find((notification) => notification.title === 'Gates open early')
        ?.message,
    ).toBe(announcementMessage)

    // Role change & security endpoints + customer blocking check
    const custBlocked = await request(app)
      .get('/api/admin/security')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(custBlocked.status).toBe(403)

    const secRes = await request(app)
      .get('/api/admin/security')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(secRes.status).toBe(200)

    const roleChange = await request(app)
      .patch(`/api/admin/users/${customer._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'organizer' })
    expect(roleChange.status).toBe(200)
    expect(roleChange.body.data.role).toBe('organizer')

    const revokeRes = await request(app)
      .post('/api/admin/security/revoke-sessions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
    expect(revokeRes.status).toBe(200)

    // Dashboard range query
    const rangeStats = await request(app)
      .get('/api/stats/dashboard?range=30d')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(rangeStats.status).toBe(200)
    expect(rangeStats.body.data.totalUsers).toBeGreaterThanOrEqual(3)

    expect(orgToken).toBeTruthy()
  })

  test('customer analytics is admin-only and groups consented location data from MongoDB', async () => {
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })
    await mongoose.model('User').updateOne(
      { _id: customer._id },
      { $set: {
        location: {
          country: 'India', state: 'Karnataka', district: 'Bengaluru Urban',
          city: 'Bengaluru', area: 'Indiranagar', pincode: '560038', locationConsent: true,
          locationConsentAt: new Date(),
        },
      } },
    )

    const forbidden = await request(app)
      .get('/api/admin/customer-analytics')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(forbidden.status).toBe(403)

    const analytics = await request(app)
      .get('/api/admin/customer-analytics')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(analytics.status).toBe(200)
    expect(analytics.body.data.totalCustomers).toBe(1)
    expect(analytics.body.data.activeCustomers).toBe(1)
    expect(analytics.body.data.location.byArea[0]).toMatchObject({
      country: 'India', state: 'Karnataka', city: 'Bengaluru', customers: 1,
    })
    expect(analytics.body.data.location.gpsCustomers).toBe(0)
  })
})
