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

describe('Phase 3 Domain Models & Endpoints', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('syncs TicketType documents when creating and updating event packages', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Phase 3 Jazz Summit',
        category: 'concert',
        location: 'Indiranagar 100ft Rd',
        venue: 'Humming Tree Hall',
        city: 'Bengaluru',
        state: 'Karnataka',
        startDate: futureIsoDate(15, 18),
        endDate: futureIsoDate(15, 22),
        capacity: 120,
        ticketPrice: 1500,
        packages: [
          { name: 'Early Bird', price: 1200, advanceAmount: 500 },
          { name: 'VIP Table', price: 3000, advanceAmount: 1000 },
        ],
      })

    expect(createRes.status).toBe(201)
    const eventId = createRes.body.data._id
    const TicketType = mongoose.model('TicketType')
    let types = await TicketType.find({ event: eventId }).sort({ sortOrder: 1 })
    expect(types).toHaveLength(2)
    expect(types.map((t) => t.name)).toEqual(['Early Bird', 'VIP Table'])

    const updateRes = await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        packages: [{ name: 'General Pass', price: 1500, advanceAmount: 600 }],
      })

    expect(updateRes.status).toBe(200)
    types = await TicketType.find({ event: eventId }).sort({ sortOrder: 1 })
    expect(types).toHaveLength(1)
    expect(types[0].name).toBe('General Pass')
  })

  test('issues tickets on confirmed booking and supports idempotent check-in + undo', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      paymentAccounts: [{ provider: 'upi', label: 'Primary UPI', value: 'org@upi', enabled: true }],
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const Event = mongoose.model('Event')
    const event = await Event.create({
      owner: organizer._id,
      title: 'Pune Acoustic Courtyard',
      location: 'Koregaon Park',
      venue: 'Courtyard Stage',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(12, 18)),
      endDate: new Date(futureIsoDate(12, 22)),
      capacity: 40,
      availableSeats: 40,
      ticketPrice: 1000,
      advanceAmount: 400,
      status: 'published',
      publicId: `pune-acoustic-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Courtyard Stage',
        paymentMethod: 'upi',
      })
    expect(bookRes.status).toBe(201)
    const bookingRef = bookRes.body.data.bookingRef

    const payRes = await request(app)
      .post(`/api/bookings/${bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        paymentReference: 'UTR1234567890',
      })
    expect(payRes.status).toBe(201)
    const paymentId = payRes.body.data.paymentId

    const verifyRes = await request(app)
      .patch(`/api/admin/payments/${paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(verifyRes.status).toBe(200)

    const myTicketsRes = await request(app)
      .get('/api/tickets/my')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(myTicketsRes.status).toBe(200)
    expect(myTicketsRes.body.data).toHaveLength(2)
    expect(myTicketsRes.body.pagination.total).toBe(2)

    const ticketCode = myTicketsRes.body.data[0].ticketCode

    // First scan checks in cleanly
    const firstCheckIn = await request(app)
      .patch(`/api/tickets/${ticketCode}/checkin`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(firstCheckIn.status).toBe(200)
    expect(firstCheckIn.body.data.status).toBe('checked_in')
    expect(firstCheckIn.body.message).toMatch(/checked in/i)

    // Second scan is idempotent and does not undo check-in
    const secondCheckIn = await request(app)
      .patch(`/api/tickets/${ticketCode}/checkin`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(secondCheckIn.status).toBe(200)
    expect(secondCheckIn.body.data.status).toBe('checked_in')
    expect(secondCheckIn.body.data.alreadyCheckedIn).toBe(true)
    expect(secondCheckIn.body.message).toMatch(/already checked in/i)

    // Explicit undo reverts status to valid
    const undoRes = await request(app)
      .patch(`/api/tickets/${ticketCode}/checkin/undo`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(undoRes.status).toBe(200)
    expect(undoRes.body.data.status).toBe('valid')
  })

  test('records paginated AuditLog entries on admin moderation actions', async () => {
    const { user: pendingOrg } = await createUserAndToken({
      role: 'organizer',
      organizerStatus: 'pending',
    })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const modRes = await request(app)
      .patch(`/api/admin/organizers/${pendingOrg._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
    expect(modRes.status).toBe(200)

    const auditRes = await request(app)
      .get('/api/admin/audit-logs?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(auditRes.status).toBe(200)
    expect(auditRes.body.pagination.total).toBeGreaterThanOrEqual(1)
    expect(auditRes.body.data[0].action).toBe('organizer.approved')
    expect(auditRes.body.data[0].targetType).toBe('User')
  })
})
