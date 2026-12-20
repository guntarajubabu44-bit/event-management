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

describe('Events API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('organizer creates, updates, publishes, lists, and deletes an event without bookings', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Hyderabad Indie Music Fest',
        description: 'Live indie bands and food stalls.',
        category: 'concert',
        location: 'Jubilee Hills Road 36',
        venue: 'Heart Cup Lawn',
        city: 'Hyderabad',
        state: 'Telangana',
        startDate: futureIsoDate(20, 18),
        endDate: futureIsoDate(20, 22),
        capacity: 150,
        ticketPrice: 1200,
        advanceAmount: 400,
        status: 'draft',
      })

    expect(createRes.status).toBe(201)
    const eventId = createRes.body.data._id
    const publicId = createRes.body.data.publicId
    expect(createRes.body.data.availableSeats).toBe(150)

    const updateRes = await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ title: 'Hyderabad Indie Music Fest 2027', ticketPrice: 1350 })
    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.title).toBe('Hyderabad Indie Music Fest 2027')
    expect(updateRes.body.data.ticketPrice).toBe(1350)

    const publishRes = await request(app)
      .patch(`/api/events/${eventId}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'published' })
    expect(publishRes.status).toBe(200)
    expect(publishRes.body.data.status).toBe('published')

    // Regex characters in search query q must not crash MongoDB regex
    const regexSearch = await request(app)
      .get('/api/events?q=[Hyderabad')
      .set('Authorization', `Bearer ${orgToken}`)
    expect(regexSearch.status).toBe(200)

    const publicList = await request(app).get('/api/public/events?city=Hyderabad')
    expect(publicList.status).toBe(200)
    expect(publicList.body.data.some((ev) => ev.publicId === publicId)).toBe(true)

    const publicDetail = await request(app).get(`/api/public/events/${publicId}`)
    expect(publicDetail.status).toBe(200)
    expect(publicDetail.body.data.title).toBe('Hyderabad Indie Music Fest 2027')

    const deleteRes = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(deleteRes.status).toBe(200)
    expect(deleteRes.body.data.deleted).toBe(true)
  })

  test('admin-created published events appear publicly and can be booked by customers', async () => {
    const { user: admin, token: adminToken } = await createUserAndToken({ role: 'admin' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Admin Published Event',
        location: 'Hitech City',
        venue: 'Convention Hall',
        city: 'Hyderabad',
        state: 'Telangana',
        startDate: futureIsoDate(20, 18),
        endDate: futureIsoDate(20, 22),
        capacity: 5,
        ticketPrice: 500,
        status: 'published',
      })

    expect(createRes.status).toBe(201)
    expect(createRes.body.data.status).toBe('published')

    const savedEvent = await mongoose.model('Event').findById(createRes.body.data._id)
    expect(savedEvent).toBeTruthy()
    expect(String(savedEvent.owner)).toBe(String(admin._id))
    expect(await mongoose.model('TicketType').exists({ event: savedEvent._id })).toBeTruthy()

    const publicEventsRes = await request(app).get('/api/public/events')
    expect(publicEventsRes.status).toBe(200)
    expect(publicEventsRes.body.data.some((event) => event.publicId === savedEvent.publicId)).toBe(
      true,
    )

    const bookingRes = await request(app)
      .post(`/api/bookings/events/${savedEvent.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
      })

    expect(bookingRes.status).toBe(201)
    expect(bookingRes.body.data.bookingRef).toBeTruthy()
    expect((await mongoose.model('Event').findById(savedEvent._id)).availableSeats).toBe(4)
  })

  test('saves an incomplete draft and allows it to be completed before publishing', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'draft', title: '' })

    expect(createRes.status).toBe(201)
    const eventId = createRes.body.data._id
    expect(createRes.body.data.status).toBe('draft')
    expect(createRes.body.data.title).toBeUndefined()
    expect(createRes.body.data.startDate).toBeUndefined()
    expect(createRes.body.data.capacity).toBeUndefined()

    const incompletePublishRes = await request(app)
      .patch(`/api/events/${eventId}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'published' })
    expect(incompletePublishRes.status).toBe(400)
    expect(incompletePublishRes.body.message).toMatch(/complete the event title/i)

    const updateRes = await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Complete Draft Event',
        location: 'MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        startDate: futureIsoDate(10, 18),
        endDate: futureIsoDate(10, 21),
        capacity: 25,
      })
    expect(updateRes.body).toMatchObject({ success: true })
    expect(updateRes.status).toBe(200)

    const publishRes = await request(app)
      .patch(`/api/events/${eventId}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'published' })
    expect(publishRes.status).toBe(200)
    expect(publishRes.body.data.status).toBe('published')
  })

  test('validates event date range, advance amount, and status transitions', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })

    const invalidDateRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Bad Dates Event',
        location: 'MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        startDate: futureIsoDate(15),
        endDate: futureIsoDate(10),
        capacity: 50,
        status: 'draft',
      })
    expect(invalidDateRes.status).toBe(400)

    const invalidAdvanceRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Bad Advance Event',
        location: 'MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        startDate: futureIsoDate(10),
        endDate: futureIsoDate(11),
        capacity: 50,
        ticketPrice: 500,
        advanceAmount: 700,
        status: 'draft',
      })
    expect(invalidAdvanceRes.status).toBe(400)

    const pastPublishRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Past Event',
        location: 'MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        startDate: '2020-01-10T10:00',
        endDate: '2020-01-10T18:00',
        capacity: 50,
        status: 'published',
      })
    expect(pastPublishRes.status).toBe(400)
  })

  test('rejects invalid event video URLs and incomplete add-on service prices', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const eventPayload = {
      title: 'Event Media Validation',
      location: 'MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: futureIsoDate(10),
      endDate: futureIsoDate(11),
      capacity: 50,
      ticketPrice: 500,
      status: 'draft',
    }

    const invalidVideoRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ ...eventPayload, videos: ['https://'] })
    expect(invalidVideoRes.status).toBe(400)

    const invalidServiceRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        ...eventPayload,
        services: [{ name: 'Valet parking', price: 'not-a-price' }],
      })
    expect(invalidServiceRes.status).toBe(400)
    expect(invalidServiceRes.body.message).toMatch(/services with valid names and prices/i)
  })

  test('supports idempotent check-in with timestamp and separate undo action, plus RSVP capacity check', async () => {
    const { user: org, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const Event = mongoose.model('Event')

    const event = await Event.create({
      owner: org._id,
      title: 'Tech Workshop',
      location: 'Hitech City',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(5)),
      endDate: new Date(futureIsoDate(6)),
      capacity: 1,
      availableSeats: 1,
      status: 'published',
      publicId: 'tech-workshop-checkin',
    })

    const addRes = await request(app)
      .post(`/api/events/${event._id}/attendees`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Guest One', email: 'guest1@example.com', rsvpStatus: 'confirmed' })
    expect(addRes.status).toBe(201)
    const attendeeId = addRes.body.data._id

    // Declined attendee doesn't take capacity, but updating RSVP back to confirmed respects capacity
    const declinedRes = await request(app)
      .post(`/api/events/${event._id}/attendees`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Guest Two', email: 'guest2@example.com', rsvpStatus: 'declined' })
    expect(declinedRes.status).toBe(201)

    const bypassRes = await request(app)
      .put(`/api/attendees/${declinedRes.body.data._id}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ rsvpStatus: 'confirmed' })
    expect(bypassRes.status).toBe(400)

    // Unescaped regex in attendee search must not fail
    const attendeeSearch = await request(app)
      .get(`/api/events/${event._id}/attendees?q=(Guest`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(attendeeSearch.status).toBe(200)

    // First scan checks in
    const firstCheckin = await request(app)
      .patch(`/api/attendees/${attendeeId}/checkin`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(firstCheckin.status).toBe(200)
    expect(firstCheckin.body.data.checkedIn).toBe(true)
    expect(firstCheckin.body.data.alreadyCheckedIn).toBe(false)
    expect(firstCheckin.body.data.checkedInAt).toBeTruthy()

    // Second scan is idempotent and says already checked in with time
    const secondCheckin = await request(app)
      .patch(`/api/attendees/${attendeeId}/checkin`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(secondCheckin.status).toBe(200)
    expect(secondCheckin.body.data.checkedIn).toBe(true)
    expect(secondCheckin.body.data.alreadyCheckedIn).toBe(true)
    expect(secondCheckin.body.message).toMatch(/Already checked in at/i)

    // Undo is a separate action
    const undoRes = await request(app)
      .patch(`/api/attendees/${attendeeId}/checkin/undo`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(undoRes.status).toBe(200)
    expect(undoRes.body.data.checkedIn).toBe(false)
    expect(undoRes.body.data.checkedInAt).toBeNull()
  })

  test('cancels/archives an event with bookings instead of deleting it and handles affected bookings', async () => {
    const { user: org, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const Event = mongoose.model('Event')

    const event = await Event.create({
      owner: org._id,
      title: 'Protected Event With Bookings',
      location: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(15)),
      endDate: new Date(futureIsoDate(15)),
      capacity: 20,
      availableSeats: 20,
      ticketPrice: 1000,
      advanceAmount: 500,
      status: 'published',
      publicId: `protected-event-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
      })
    expect(bookRes.status).toBe(201)

    // Calling DELETE cancels the event instead of removing it
    const deleteRes = await request(app)
      .delete(`/api/events/${event._id}`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(deleteRes.status).toBe(200)
    expect(deleteRes.body.data.deleted).toBe(false)
    expect(deleteRes.body.data.cancelled).toBe(true)

    const cancelledBooking = await mongoose
      .model('Booking')
      .findOne({ bookingRef: bookRes.body.data.bookingRef })
    expect(cancelledBooking.bookingStatus).toBe('cancelled')

    // Calling DELETE again on cancelled/completed event archives it
    const archiveRes = await request(app)
      .delete(`/api/events/${event._id}`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(archiveRes.status).toBe(200)
    expect(archiveRes.body.data.deleted).toBe(false)
    expect(archiveRes.body.data.archived).toBe(true)
    expect(archiveRes.body.data.event.status).toBe('archived')
  })

  test('rejects disallowed SVG image upload MIME type', async () => {
    const { user: org, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const event = await mongoose.model('Event').create({
      owner: org._id,
      title: 'Upload Validation Event',
      location: 'Main St',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(10)),
      endDate: new Date(futureIsoDate(11)),
      capacity: 20,
      availableSeats: 20,
      status: 'draft',
      publicId: `upload-val-${Date.now()}`,
    })

    const res = await request(app)
      .post(`/api/events/${event._id}/images`)
      .set('Authorization', `Bearer ${orgToken}`)
      .attach('images', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
        filename: 'xss.svg',
        contentType: 'image/svg+xml',
      })
    expect(res.status).toBe(400)
  })

  test('PUT /api/events/:id recalculates availableSeats from prior capacity when capacity increases', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Capacity Update Event',
        location: 'Jubilee Hills',
        city: 'Hyderabad',
        state: 'Telangana',
        startDate: futureIsoDate(20, 18),
        endDate: futureIsoDate(20, 22),
        capacity: 150,
        status: 'draft',
      })
    expect(createRes.status).toBe(201)

    const updateRes = await request(app)
      .put(`/api/events/${createRes.body.data._id}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ capacity: 200 })

    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.availableSeats).toBe(200)
  })

  test('POST /api/events defaults omitted status to draft and ignores organizer isFeatured=true', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Default Draft Event',
        location: 'Park Street',
        city: 'Kolkata',
        state: 'West Bengal',
        startDate: futureIsoDate(12),
        endDate: futureIsoDate(13),
        capacity: 40,
        isFeatured: true,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.status).toBe('draft')
    expect(res.body.data.isFeatured).toBe(false)
  })

  test('GET /api/public/events?to=... does not leak past published events', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer' })
    const Event = mongoose.model('Event')

    await Event.create({
      owner: org._id,
      title: 'Already Happened Event',
      location: 'Old Venue',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date('2021-05-01T10:00:00Z'),
      endDate: new Date('2021-05-01T16:00:00Z'),
      capacity: 50,
      availableSeats: 50,
      status: 'published',
      publicId: 'already-happened-event',
    })

    const res = await request(app).get('/api/public/events?to=2030-01-01')
    expect(res.status).toBe(200)
    expect(res.body.data.some((ev) => ev.publicId === 'already-happened-event')).toBe(false)
  })
})
