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

describe('Booking API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  async function seedPublishedEvent(overrides = {}) {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      paymentAccounts: [{ provider: 'upi', label: 'Desk', value: 'desk@upi', enabled: true }],
    })
    const Event = mongoose.model('Event')
    const start = new Date(futureIsoDate(25, 18))
    const end = new Date(futureIsoDate(27, 22))
    const event = await Event.create({
      owner: organizer._id,
      title: 'Pune Jazz Weekend',
      location: 'Koregaon Park',
      venue: 'Main Lawn',
      venues: ['Main Lawn', 'Indoor Hall'],
      city: 'Pune',
      state: 'Maharashtra',
      startDate: start,
      endDate: end,
      capacity: 10,
      availableSeats: 10,
      ticketPrice: 2000,
      advanceAmount: 500,
      status: 'published',
      publicId: `pune-jazz-${Date.now()}`,
      ...overrides,
    })
    return { organizer, orgToken, event }
  }

  test('customer books seats with package, add-on service, and coupon; sets holdExpiresAt and decrements availableSeats', async () => {
    const { event } = await seedPublishedEvent({
      packages: [{ name: 'Gold', description: 'Front row', price: 2000, advanceAmount: 500 }],
      services: [{ name: 'Parking', description: 'Valet', price: 200 }],
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const Coupon = mongoose.model('Coupon')
    await Coupon.create({
      code: 'SAVE10',
      discountType: 'percentage',
      discountValue: 10,
      minimumAmount: 1000,
      maximumDiscount: 500,
      startsAt: new Date(Date.now() - 86400000),
      expiresAt: new Date(Date.now() + 86400000 * 30),
      usageLimit: 5,
      active: true,
    })

    const res = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Main Lawn',
        packageId: event.packages[0]._id.toString(),
        serviceIds: [event.services[0]._id.toString()],
        couponCode: 'SAVE10',
        paymentMethod: 'upi',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.bookingRef).toMatch(/^EVT-\d{4}-\d{6}$/)
    expect(res.body.data.discountAmount).toBe(440)
    expect(res.body.data.totalAmount).toBe(3960)
    expect(res.body.data.bookingStatus).toBe('advance_pending')
    expect(res.body.data.holdExpiresAt).toBeTruthy()
    expect(res.body.data.paymentInstructions.accounts).toHaveLength(1)

    const updatedEvent = await mongoose.model('Event').findById(event._id)
    expect(updatedEvent.availableSeats).toBe(8)
  })

  test('allows booking an event without packages even when empty packageId string is sent', async () => {
    const { event } = await seedPublishedEvent({ packages: [] })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const res = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Main Lawn',
        packageId: '',
        couponCode: '',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.totalAmount).toBe(4000)
  })

  test('prevents two concurrent buyers from getting the last seat', async () => {
    const { event } = await seedPublishedEvent({ capacity: 1, availableSeats: 1 })
    const { user: buyer1, token: token1 } = await createUserAndToken({ role: 'customer' })
    const { user: buyer2, token: token2 } = await createUserAndToken({ role: 'customer' })

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/bookings/events/${event.publicId}/book`)
        .set('Authorization', `Bearer ${token1}`)
        .send({
          name: buyer1.name,
          email: buyer1.email,
          phone: buyer1.phone,
          quantity: 1,
          venue: 'Main Lawn',
        }),
      request(app)
        .post(`/api/bookings/events/${event.publicId}/book`)
        .set('Authorization', `Bearer ${token2}`)
        .send({
          name: buyer2.name,
          email: buyer2.email,
          phone: buyer2.phone,
          quantity: 1,
          venue: 'Main Lawn',
        }),
    ])

    const statuses = [res1.status, res2.status].sort()
    expect(statuses).toEqual([201, 409])

    const refreshed = await mongoose.model('Event').findById(event._id)
    expect(refreshed.availableSeats).toBe(0)
  })

  test('releases expired 10-minute seat holds automatically for the next buyer', async () => {
    const { event } = await seedPublishedEvent({ capacity: 2, availableSeats: 2 })
    const { user: customer1, token: token1 } = await createUserAndToken({ role: 'customer' })
    const { user: customer2, token: token2 } = await createUserAndToken({ role: 'customer' })

    const holdBooking = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${token1}`)
      .send({
        name: customer1.name,
        email: customer1.email,
        phone: customer1.phone,
        quantity: 2,
        venue: 'Main Lawn',
      })
    expect(holdBooking.status).toBe(201)

    // Backdate holdExpiresAt to simulate 10-minute hold expiration
    await mongoose
      .model('Booking')
      .updateOne(
        { bookingRef: holdBooking.body.data.bookingRef },
        { $set: { holdExpiresAt: new Date(Date.now() - 60_000) } },
      )

    // Next buyer should succeed because the expired hold releases seats before reservation
    const nextBuyer = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${token2}`)
      .send({
        name: customer2.name,
        email: customer2.email,
        phone: customer2.phone,
        quantity: 2,
        venue: 'Main Lawn',
      })
    expect(nextBuyer.status).toBe(201)

    const expiredDoc = await mongoose
      .model('Booking')
      .findOne({ bookingRef: holdBooking.body.data.bookingRef })
    expect(expiredDoc.bookingStatus).toBe('cancelled')
    expect(expiredDoc.paymentStatus).toBe('failed')
  })

  test('auto-confirms free event booking and rejects duplicate same-day booking', async () => {
    const { event } = await seedPublishedEvent({ ticketPrice: 0, advanceAmount: 0 })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const first = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Main Lawn',
      })
    expect(first.status).toBe(201)
    expect(first.body.data.bookingStatus).toBe('confirmed')
    expect(first.body.data.paymentStatus).toBe('fully_paid')

    const duplicate = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Main Lawn',
      })
    expect(duplicate.status).toBe(409)
  })

  test('rejects over-capacity booking and blocked unavailableDates without losing seats', async () => {
    const blockedDay = new Date(futureIsoDate(26, 12))
    const { event } = await seedPublishedEvent({
      capacity: 3,
      availableSeats: 3,
      unavailableDates: [blockedDay],
    })
    const blockedDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
      blockedDay,
    )

    const blockedRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .send({
        name: 'Guest User',
        email: 'guest-blocked@example.com',
        phone: '9876543210',
        quantity: 1,
        venue: 'Main Lawn',
        eventDate: `${blockedDateStr}T18:00`,
      })
    expect(blockedRes.status).toBe(409)

    const overCapRes = await request(app).post(`/api/bookings/events/${event.publicId}/book`).send({
      name: 'Guest User',
      email: 'guest-overcap@example.com',
      phone: '9876543210',
      quantity: 5,
      venue: 'Main Lawn',
    })
    expect(overCapRes.status).toBe(409)

    const refreshed = await mongoose.model('Event').findById(event._id)
    expect(refreshed.availableSeats).toBe(3)
  })

  test('customer cancels unpaid booking and restores event seats', async () => {
    const { event } = await seedPublishedEvent({ capacity: 5, availableSeats: 5 })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Main Lawn',
      })
    expect(bookRes.status).toBe(201)

    const cancelRes = await request(app)
      .patch(`/api/bookings/${bookRes.body.data.bookingRef}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Schedule conflict' })
    expect(cancelRes.status).toBe(200)
    expect(cancelRes.body.data.bookingStatus).toBe('cancelled')

    const refreshed = await mongoose.model('Event').findById(event._id)
    expect(refreshed.availableSeats).toBe(5)
  })

  test('customer with completed booking can review a completed event', async () => {
    const { organizer, event } = await seedPublishedEvent()
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Main Lawn',
      })
    expect(bookRes.status).toBe(201)

    await mongoose
      .model('Booking')
      .updateOne(
        { bookingRef: bookRes.body.data.bookingRef, organizer: organizer._id },
        { $set: { bookingStatus: 'completed' } },
      )
    const completedBooking = await mongoose.model('Booking').findOne({
      bookingRef: bookRes.body.data.bookingRef,
    })
    await mongoose.model('Ticket').create({
      ticketCode: `TCK-REV-${Date.now()}-1`,
      booking: completedBooking._id,
      event: event._id,
      customer: customer._id,
      holderName: customer.name,
      holderEmail: customer.email,
      status: 'checked_in',
      checkedInAt: new Date(),
    })
    await mongoose.model('Event').updateOne({ _id: event._id }, { $set: { status: 'completed' } })

    const reviewRes = await request(app)
      .post(`/api/public/events/${event.publicId}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingRef: bookRes.body.data.bookingRef,
        experienceRating: 5,
        venueRating: 5,
        organizationRating: 4,
        title: 'Fantastic event experience',
        description: 'Fantastic event experience from start to finish!',
      })
    expect(reviewRes.status).toBe(201)
  })

  test('GET /api/admin/reviews populates booking.bookingRef for admin moderation view', async () => {
    const { organizer, event } = await seedPublishedEvent()
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Main Lawn',
      })
    await mongoose
      .model('Booking')
      .updateOne(
        { bookingRef: bookRes.body.data.bookingRef, organizer: organizer._id },
        { $set: { bookingStatus: 'completed' } },
      )
    const reviewedBooking = await mongoose.model('Booking').findOne({
      bookingRef: bookRes.body.data.bookingRef,
    })
    await mongoose.model('Ticket').create({
      ticketCode: `TCK-REV2-${Date.now()}-1`,
      booking: reviewedBooking._id,
      event: event._id,
      customer: customer._id,
      holderName: customer.name,
      holderEmail: customer.email,
      status: 'checked_in',
      checkedInAt: new Date(),
    })
    await mongoose.model('Event').updateOne({ _id: event._id }, { $set: { status: 'completed' } })

    const reviewRes = await request(app)
      .post(`/api/public/events/${event.publicId}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingRef: bookRes.body.data.bookingRef,
        experienceRating: 4,
        venueRating: 4,
        organizationRating: 5,
        title: 'Great live music',
        description: 'Great acoustic setup and smooth entry process.',
      })
    expect(reviewRes.status).toBe(201)

    const adminList = await request(app)
      .get('/api/admin/reviews?status=pending')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(adminList.status).toBe(200)
    expect(adminList.body.data[0].booking.bookingRef).toBe(bookRes.body.data.bookingRef)
  })
})
