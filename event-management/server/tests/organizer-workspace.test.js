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

describe('Organizer Workspace APIs', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('scopes organizer earnings with fee + 18% GST breakdown strictly to each organizer', async () => {
    const { user: orgA, token: orgAToken } = await createUserAndToken({ role: 'organizer', name: 'Org A' })
    const { user: orgB, token: orgBToken } = await createUserAndToken({ role: 'organizer', name: 'Org B' })
    const { user: cust } = await createUserAndToken({ role: 'customer' })

    const Event = mongoose.model('Event')
    const Booking = mongoose.model('Booking')
    const Payment = mongoose.model('Payment')

    const eventA = await Event.create({
      owner: orgA._id,
      organizer: orgA._id,
      title: 'Org A Concert',
      location: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(10, 19)),
      endDate: new Date(futureIsoDate(10, 22)),
      capacity: 50,
      availableSeats: 48,
      ticketPrice: 1000,
      status: 'published',
      publicId: `org-a-${Date.now()}`,
    })
    const eventB = await Event.create({
      owner: orgB._id,
      organizer: orgB._id,
      title: 'Org B Meetup',
      location: 'Bandra',
      city: 'Mumbai',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(12, 18)),
      endDate: new Date(futureIsoDate(12, 21)),
      capacity: 50,
      availableSeats: 49,
      ticketPrice: 5000,
      status: 'published',
      publicId: `org-b-${Date.now()}`,
    })

    const bookingA = await Booking.create({
      bookingRef: 'EVT-2027-700001',
      accessTokenHash: 'hash-a',
      customer: cust._id,
      organizer: orgA._id,
      event: eventA._id,
      name: cust.name,
      email: cust.email,
      phone: cust.phone,
      quantity: 2,
      subtotal: 2000,
      platformFee: 40,
      gstAmount: 7.2,
      totalAmount: 2047.2,
      advanceAmount: 2047.2,
      advancePaid: 2047.2,
      remainingAmount: 0,
      bookingStatus: 'confirmed',
      paymentStatus: 'fully_paid',
    })
    const bookingB = await Booking.create({
      bookingRef: 'EVT-2027-700002',
      accessTokenHash: 'hash-b',
      customer: cust._id,
      organizer: orgB._id,
      event: eventB._id,
      name: cust.name,
      email: cust.email,
      phone: cust.phone,
      quantity: 1,
      subtotal: 5000,
      platformFee: 100,
      gstAmount: 18,
      totalAmount: 5118,
      advanceAmount: 5118,
      advancePaid: 5118,
      remainingAmount: 0,
      bookingStatus: 'confirmed',
      paymentStatus: 'fully_paid',
    })

    await Payment.create([
      {
        paymentId: 'PAY-ORGA-1',
        booking: bookingA._id,
        bookingRef: bookingA.bookingRef,
        customer: cust._id,
        amount: 2047.2,
        platformCommission: 40,
        method: 'upi',
        status: 'verified',
      },
      {
        paymentId: 'PAY-ORGB-1',
        booking: bookingB._id,
        bookingRef: bookingB.bookingRef,
        customer: cust._id,
        amount: 5118,
        platformCommission: 100,
        method: 'card',
        status: 'verified',
      },
    ])

    // Attempting to pass orgB's organizerId filter while logged in as orgA must still scope strictly to orgA
    const resA = await request(app)
      .get(`/api/organizer/earnings?organizerId=${orgB._id}`)
      .set('Authorization', `Bearer ${orgAToken}`)
    expect(resA.status).toBe(200)
    expect(resA.body.data.summary.grossSales).toBe(2047.2)
    expect(resA.body.data.summary.platformFee).toBe(40)
    expect(resA.body.data.summary.gstAmount).toBe(7.2)
    expect(resA.body.data.summary.netEarnings).toBe(2000)
    expect(resA.body.data.byEvent).toHaveLength(1)
    expect(resA.body.data.byEvent[0].title).toBe('Org A Concert')

    const resB = await request(app)
      .get('/api/organizer/earnings')
      .set('Authorization', `Bearer ${orgBToken}`)
    expect(resB.status).toBe(200)
    expect(resB.body.data.summary.grossSales).toBe(5118)

    const csvRes = await request(app)
      .get('/api/organizer/earnings/export')
      .set('Authorization', `Bearer ${orgAToken}`)
    expect(csvRes.status).toBe(200)
    expect(csvRes.text).toContain('PAY-ORGA-1')
    expect(csvRes.text).not.toContain('PAY-ORGB-1')
  })

  test('supports submit-approval, manual comp ticket attendee creation, resend ticket pass, and event cancellation refunds', async () => {
    const { user: org, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { token: otherOrgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: admin } = await createUserAndToken({ role: 'admin' })
    const { user: cust, token: custToken } = await createUserAndToken({ role: 'customer' })

    const Event = mongoose.model('Event')
    const ev = await Event.create({
      owner: org._id,
      organizer: org._id,
      title: 'Pune Acoustic Showcase',
      location: 'KP Annex',
      venue: 'Garden Stage',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(8, 19)),
      endDate: new Date(futureIsoDate(8, 22)),
      capacity: 10,
      availableSeats: 10,
      ticketPrice: 500,
      advanceAmount: 500,
      status: 'draft',
      publicId: `pune-acoustic-${Date.now()}`,
    })

    // Cross-organizer submit-approval denied (404)
    await request(app)
      .post(`/api/events/${ev._id}/submit-approval`)
      .set('Authorization', `Bearer ${otherOrgToken}`)
      .expect(404)

    // Owner submits draft for admin approval
    const submitRes = await request(app)
      .post(`/api/events/${ev._id}/submit-approval`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(submitRes.status).toBe(200)
    expect(submitRes.body.data.approvalStatus).toBe('pending')

    const adminNotif = await mongoose.model('Notification').findOne({ recipient: admin._id })
    expect(adminNotif).toBeTruthy()
    expect(adminNotif.title).toContain('awaiting approval')

    // Manual add with complimentary QR ticket
    const addCompRes = await request(app)
      .post(`/api/events/${ev._id}/attendees`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'VIP Press Guest',
        email: 'vip-press@tickety.test',
        rsvpStatus: 'confirmed',
        issueCompTicket: true,
      })
    expect(addCompRes.status).toBe(201)
    expect(addCompRes.body.data.isCompTicket).toBe(true)
    expect(addCompRes.body.data.ticketCode).toMatch(/^TCK-/)

    // Resend ticket pass works for owner, denied for other organizer
    await request(app)
      .post(`/api/attendees/${addCompRes.body.data._id}/resend`)
      .set('Authorization', `Bearer ${otherOrgToken}`)
      .expect(404)

    const resendRes = await request(app)
      .post(`/api/attendees/${addCompRes.body.data._id}/resend`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(resendRes.status).toBe(200)
    expect(resendRes.body.data.sent).toBe(true)
    expect(resendRes.body.data.ticketCodes).toContain(addCompRes.body.data.ticketCode)

    // Publish event, accept paid booking, then cancel event -> queues refunds & notifies customer
    await request(app)
      .patch(`/api/events/${ev._id}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'published' })
      .expect(200)

    const bookRes = await request(app)
      .post(`/api/bookings/events/${ev.publicId}/book`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        name: cust.name,
        email: cust.email,
        phone: cust.phone,
        quantity: 1,
        venue: 'Garden Stage',
      })
    expect(bookRes.status).toBe(201)

    await mongoose.model('Booking').updateOne(
      { bookingRef: bookRes.body.data.bookingRef },
      { $set: { advancePaid: 500, remainingAmount: 0, bookingStatus: 'confirmed', paymentStatus: 'fully_paid' } },
    )

    const cancelEventRes = await request(app)
      .patch(`/api/events/${ev._id}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'cancelled' })
    expect(cancelEventRes.status).toBe(200)
    expect(cancelEventRes.body.data.status).toBe('cancelled')

    const updatedBooking = await mongoose
      .model('Booking')
      .findOne({ bookingRef: bookRes.body.data.bookingRef })
    expect(updatedBooking.bookingStatus).toBe('cancellation_requested')

    const cancelNotif = await mongoose.model('Notification').findOne({
      recipient: cust._id,
      title: /Event cancelled/i,
    })
    expect(cancelNotif).toBeTruthy()
  })
})
