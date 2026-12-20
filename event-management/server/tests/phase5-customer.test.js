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

describe('Phase 5 Customer Experience API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('toggles and lists saved events for authenticated customer', async () => {
    const { user: organizer } = await createUserAndToken({ role: 'organizer', city: 'Pune' })
    const { token: customerToken } = await createUserAndToken({ role: 'customer' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Pune Indie Vinyl Fair',
      location: 'KP Annexe',
      venue: 'High Spirits',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(10, 18)),
      endDate: new Date(futureIsoDate(10, 22)),
      capacity: 50,
      availableSeats: 50,
      ticketPrice: 499,
      status: 'published',
      publicId: `pune-vinyl-${Date.now()}`,
    })

    const saveRes = await request(app)
      .post(`/api/public/events/${event.publicId}/save`)
      .set('Authorization', `Bearer ${customerToken}`)
    expect(saveRes.status).toBe(200)
    expect(saveRes.body.data.saved).toBe(true)
    expect(saveRes.body.data.savedPublicIds).toContain(event.publicId)

    const listRes = await request(app)
      .get('/api/events/saved')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(listRes.status).toBe(200)
    expect(listRes.body.data.data).toHaveLength(1)

    const unsaveRes = await request(app)
      .post(`/api/public/events/${event.publicId}/save`)
      .set('Authorization', `Bearer ${customerToken}`)
    expect(unsaveRes.status).toBe(200)
    expect(unsaveRes.body.data.saved).toBe(false)
    expect(unsaveRes.body.data.savedPublicIds).toHaveLength(0)
  })

  test('restricts feedback to customers, validates complaint bookings, and tracks Admin replies', async () => {
    const { user: organizer } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })
    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Customer Feedback Event',
      location: 'Indiranagar',
      venue: 'Echo Loft',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(10, 18)),
      endDate: new Date(futureIsoDate(10, 22)),
      capacity: 20,
      availableSeats: 20,
      ticketPrice: 0,
      status: 'published',
      publicId: `feedback-${Date.now()}`,
    })
    const feedback = {
      name: customer.name,
      email: customer.email,
      subject: 'Improve event accessibility',
      message: 'Please add clearer accessibility information to event listings.',
    }

    await request(app)
      .post('/api/contact')
      .send({ ...feedback, kind: 'suggestion' })
      .expect(403)

    const suggestionRes = await request(app)
      .post('/api/contact')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ ...feedback, kind: 'suggestion', category: 'accessibility' })
      .expect(201)
    expect(suggestionRes.body.data.status).toBe('pending')

    await request(app)
      .post('/api/contact')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        ...feedback,
        kind: 'complaint',
        eventPublicId: event.publicId,
      })
      .expect(403)

    await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: event.venue,
      })
      .expect(201)

    const complaintRes = await request(app)
      .post('/api/contact')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        ...feedback,
        kind: 'complaint',
        category: 'events',
        eventPublicId: event.publicId,
      })
      .expect(201)
    expect(complaintRes.body.data.referenceId).toMatch(/^CMP-\d{4}-[A-F0-9]{8}$/)

    const complaint = await mongoose.model('ContactMessage').findOne({
      referenceId: complaintRes.body.data.referenceId,
    })
    expect(complaint.customer.toString()).toBe(customer._id.toString())
    expect(complaint.status).toBe('pending')

    await request(app)
      .patch(`/api/admin/contact/${complaint._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'in_review', adminNote: 'We are investigating this report.' })
      .expect(200)
    expect(
      await mongoose.model('Notification').countDocuments({
        recipient: customer._id,
        title: 'Admin replied to your feedback',
      }),
    ).toBe(1)

    const historyRes = await request(app)
      .get('/api/reviews/my')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200)
    expect(historyRes.body.data.suggestions).toHaveLength(1)
    expect(historyRes.body.data.complaints[0].referenceId).toBe(complaintRes.body.data.referenceId)
    expect(historyRes.body.data.complaints[0].adminNote).toBe('We are investigating this report.')
    expect(historyRes.body.data.complaints[0].status).toBe('in_review')
  })

  test('allows waitlist registration only when sold out and organizer can inspect it', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      city: 'Bengaluru',
      state: 'Karnataka',
    })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Sold Out Synth Lab',
      location: 'Indiranagar',
      venue: 'Echo Loft',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(12, 19)),
      endDate: new Date(futureIsoDate(12, 22)),
      capacity: 10,
      availableSeats: 1,
      ticketPrice: 800,
      status: 'published',
      publicId: `synth-lab-${Date.now()}`,
    })

    const detailRes = await request(app).get(`/api/public/events/${event.publicId}`)
    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.organizerProfile.name).toBe(organizer.name)
    expect(detailRes.body.data.organizerProfile.hostedEventsCount).toBe(1)

    // Seats still available -> rejects waitlist
    const earlyWait = await request(app)
      .post(`/api/public/events/${event.publicId}/waitlist`)
      .send({ name: 'Riya Rao', email: 'riya@tickety.test', phone: '9000000011', quantity: 2 })
    expect(earlyWait.status).toBe(409)

    await mongoose.model('Event').updateOne({ _id: event._id }, { $set: { availableSeats: 0 } })

    const joinRes = await request(app)
      .post(`/api/public/events/${event.publicId}/waitlist`)
      .send({ name: 'Riya Rao', email: 'riya@tickety.test', phone: '9000000011', quantity: 2 })
    expect(joinRes.status).toBe(201)
    expect(joinRes.body.data.position).toBe(1)

    const orgList = await request(app)
      .get(`/api/events/${event._id}/waitlist`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(orgList.status).toBe(200)
    expect(orgList.body.data).toHaveLength(1)
    expect(orgList.body.data[0].email).toBe('riya@tickety.test')
  })

  test('returns signed QR code and downloads printable PDF ticket stub', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      paymentAccounts: [{ provider: 'upi', label: 'Primary UPI', value: 'org@upi', enabled: true }],
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Chennai Filter Coffee Roast',
      location: 'Mylapore',
      venue: 'Kapaleeshwarar Hall',
      city: 'Chennai',
      state: 'Tamil Nadu',
      startDate: new Date(futureIsoDate(8, 17)),
      endDate: new Date(futureIsoDate(8, 21)),
      capacity: 30,
      availableSeats: 30,
      ticketPrice: 600,
      advanceAmount: 300,
      status: 'published',
      publicId: `chennai-roast-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Kapaleeshwarar Hall',
        paymentMethod: 'upi',
      })
    expect(bookRes.status).toBe(201)
    const bookingRef = bookRes.body.data.bookingRef

    const payRes = await request(app)
      .post(`/api/bookings/${bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-PHASE5-12345' })
    expect(payRes.status).toBe(201)

    await request(app)
      .patch(`/api/admin/payments/${payRes.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)

    const ticketsRes = await request(app)
      .get('/api/tickets/my?scope=upcoming')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(ticketsRes.status).toBe(200)
    expect(ticketsRes.body.data).toHaveLength(1)
    const ticket = ticketsRes.body.data[0]
    expect(ticket.qrSignature).toHaveLength(24)
    expect(ticket.qrPayload).toContain(ticket.ticketCode)
    expect(ticket.qrDataUrl).toMatch(/^data:image\/png;base64,/)

    const pdfRes = await request(app)
      .get(`/api/tickets/${ticket.ticketCode}/pdf`)
      .set('Authorization', `Bearer ${customerToken}`)
    expect(pdfRes.status).toBe(200)
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/)
    expect(pdfRes.body.slice(0, 4).toString()).toBe('%PDF')
  })

  test('restricts reviews strictly to attendees who checked in', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Hyderabad Poetry Courtyard',
      location: 'Jubilee Hills',
      venue: 'Lamakaan',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(5, 18)),
      endDate: new Date(futureIsoDate(5, 21)),
      capacity: 25,
      availableSeats: 25,
      ticketPrice: 0,
      status: 'published',
      publicId: `hyd-poetry-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        venue: 'Lamakaan',
      })
    expect(bookRes.status).toBe(201)
    const bookingRef = bookRes.body.data.bookingRef

    // Not completed or checked in yet -> eligibility false & review blocked
    const beforeElig = await request(app)
      .get(`/api/public/events/${event.publicId}/review-eligibility`)
      .set('Authorization', `Bearer ${customerToken}`)
    expect(beforeElig.status).toBe(200)
    expect(beforeElig.body.data.eligible).toBe(false)

    const blockedReview = await request(app)
      .post(`/api/public/events/${event.publicId}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingRef,
        experienceRating: 5,
        venueRating: 5,
        organizationRating: 5,
        title: 'Reviewing too early',
        description: 'Trying to review before checking in at the gate.',
      })
    expect(blockedReview.status).toBe(403)

    // Check in ticket -> eligibility true & review accepted
    const tickets = await request(app)
      .get('/api/tickets/my')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(tickets.body.data).toHaveLength(1)

    await request(app)
      .patch(`/api/tickets/${tickets.body.data[0].ticketCode}/checkin`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)

    await mongoose
      .model('Booking')
      .updateOne({ bookingRef }, { $set: { bookingStatus: 'completed' } })
    await mongoose.model('Event').updateOne({ _id: event._id }, { $set: { status: 'completed' } })

    const afterElig = await request(app)
      .get(`/api/public/events/${event.publicId}/review-eligibility`)
      .set('Authorization', `Bearer ${customerToken}`)
    expect(afterElig.body.data.eligible).toBe(true)
    expect(afterElig.body.data.eligibleBookingRefs).toContain(bookingRef)

    const allowedReview = await request(app)
      .post(`/api/public/events/${event.publicId}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingRef,
        experienceRating: 5,
        venueRating: 4,
        organizationRating: 5,
        title: 'A lovely evening',
        description: 'Checked in at Lamakaan and loved every verse tonight!',
      })
    expect(allowedReview.status).toBe(201)
  })
})
