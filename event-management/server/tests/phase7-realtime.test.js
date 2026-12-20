const http = require('http')
const jwt = require('jsonwebtoken')
const { io: ioClient } = require('socket.io-client')
const { releaseExpiredHolds } = require('../src/shared/jobs/holdSweep')
const { sendUpcomingEventReminders } = require('../src/shared/jobs/reminderJob')
const { closeSocketServer, initSocketServer } = require('../src/shared/realtime/socket')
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

describe('Phase 7 Real-Time Socket.IO & Durable Background Jobs', () => {
  let httpServer
  let serverUrl
  const activeClients = []

  beforeAll(async () => {
    await connectTestDb()
    httpServer = http.createServer(app)
    initSocketServer(httpServer)
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const addr = httpServer.address()
    serverUrl = `http://127.0.0.1:${addr.port}`
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterEach(() => {
    while (activeClients.length) {
      const sock = activeClients.pop()
      if (sock.connected) sock.disconnect()
      else sock.close()
    }
  })

  afterAll(async () => {
    await closeSocketServer()
    await new Promise((resolve) => httpServer.close(resolve))
    await disconnectTestDb()
  })

  function connectClient(token) {
    const client = ioClient(serverUrl, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnection: false,
    })
    activeClients.push(client)
    return client
  }

  function waitForEvent(emitter, eventName, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for socket event "${eventName}"`)),
        timeoutMs,
      )
      emitter.once(eventName, (payload) => {
        clearTimeout(timer)
        resolve(payload)
      })
    })
  }

  test('rejects unauthenticated Socket.IO connections cleanly', async () => {
    const guestSocket = connectClient(null)
    const err = await waitForEvent(guestSocket, 'connect_error')
    expect(err.message).toMatch(/authentication required/i)
  })

  test('disconnects sockets at access-token expiry and rejects non-expiring socket tokens', async () => {
    const { user } = await createUserAndToken({ role: 'customer' })
    const payload = {
      sub: user._id.toString(),
      role: user.role,
      tv: user.tokenVersion || 0,
      type: 'access',
    }
    const shortToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '3s' })
    const shortLivedSocket = connectClient(shortToken)
    await waitForEvent(shortLivedSocket, 'connect')

    const expiredDisconnect = await waitForEvent(shortLivedSocket, 'disconnect', 5000)
    expect(expiredDisconnect).toBe('io server disconnect')

    const expiredToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '-1s' })
    const expiredSocket = connectClient(expiredToken)
    const expiredError = await waitForEvent(expiredSocket, 'connect_error')
    expect(expiredError.message).toMatch(/invalid|expired/i)

    const nonExpiringSocket = connectClient(jwt.sign(payload, process.env.JWT_SECRET))
    const nonExpiringError = await waitForEvent(nonExpiringSocket, 'connect_error')
    expect(nonExpiringError.message).toMatch(/invalid|expired/i)
  })

  test('streams live seat availability, check-in counts, sales metrics, and in-app notifications via authenticated rooms', async () => {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      paymentAccounts: [{ provider: 'upi', label: 'Primary UPI', value: 'org@upi', enabled: true }],
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Realtime Hyderabad Live',
      location: 'Banjara Hills',
      venue: 'Tabula Rasa',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(4, 19)),
      endDate: new Date(futureIsoDate(4, 22)),
      capacity: 15,
      availableSeats: 15,
      ticketPrice: 500,
      advanceAmount: 500,
      status: 'published',
      publicId: `rt-hyd-${Date.now()}`,
    })

    const orgSocket = connectClient(orgToken)
    const customerSocket = connectClient(customerToken)
    const adminSocket = connectClient(adminToken)
    await Promise.all([
      waitForEvent(orgSocket, 'connect'),
      waitForEvent(customerSocket, 'connect'),
      waitForEvent(adminSocket, 'connect'),
    ])

    const orgJoin = await new Promise((resolve) =>
      orgSocket.emit('event:join', String(event._id), resolve),
    )
    const customerJoin = await new Promise((resolve) =>
      customerSocket.emit('event:join', event.publicId, resolve),
    )

    expect(orgJoin).toMatchObject({ ok: true, opsJoined: true })
    // Customers must join public event room but NEVER ops metrics room
    expect(customerJoin).toMatchObject({ ok: true, opsJoined: false })

    const seatUpdatePromise = waitForEvent(customerSocket, 'event:seats')
    const orgMetricPromise = waitForEvent(orgSocket, 'event:metrics')
    const adminMetricPromise = waitForEvent(adminSocket, 'admin:metrics')
    const customerNotifPromise = waitForEvent(customerSocket, 'notification:new')

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Tabula Rasa',
        paymentMethod: 'upi',
      })
    expect(bookRes.status).toBe(201)

    const [seatPayload, opsPayload, adminMetricPayload, notifPayload] = await Promise.all([
      seatUpdatePromise,
      orgMetricPromise,
      adminMetricPromise,
      customerNotifPromise,
    ])
    expect(seatPayload.availableSeats).toBe(13)
    expect(opsPayload.ticketsSold).toBe(2)
    expect(adminMetricPayload).toBeUndefined()
    expect(notifPayload.title).toBe('Booking received')

    // Verify UPI payment -> sales figure + ticket check-in count update in real time
    const payRes = await request(app)
      .post(`/api/bookings/${bookRes.body.data.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-RT-55555' })
    expect(payRes.status).toBe(201)

    const salesMetricPromise = waitForEvent(orgSocket, 'event:metrics')
    await request(app)
      .patch(`/api/admin/payments/${payRes.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)
    const salesMetrics = await salesMetricPromise
    expect(salesMetrics.revenue).toBe(1000)

    const myTickets = await request(app)
      .get('/api/tickets/my')
      .set('Authorization', `Bearer ${customerToken}`)
    const checkInMetricPromise = waitForEvent(orgSocket, 'event:metrics')
    await request(app)
      .patch(`/api/tickets/${myTickets.body.data[0].ticketCode}/checkin`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)
    const checkInMetrics = await checkInMetricPromise
    expect(checkInMetrics.checkedInCount).toBe(1)
  })

  test('runs durable upcoming reminder job without duplicates across restarts and sweeps expired holds', async () => {
    const { user: organizer } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })

    const soonStart = new Date(Date.now() + 6 * 60 * 60 * 1000)
    const soonEnd = new Date(Date.now() + 10 * 60 * 60 * 1000)

    const event = await mongoose.model('Event').create({
      owner: organizer._id,
      title: 'Tomorrow Dawn Concert',
      location: 'Cubbon Park',
      venue: 'Bandstand',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: soonStart,
      endDate: soonEnd,
      capacity: 20,
      availableSeats: 20,
      ticketPrice: 0,
      status: 'published',
      publicId: `dawn-${Date.now()}`,
    })

    const bookRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Bandstand',
      })
    expect(bookRes.status).toBe(201)

    // Reminder job sends exactly 1 reminder first run, 0 on restart/re-run
    const firstRun = await sendUpcomingEventReminders(24)
    expect(firstRun).toBe(1)

    const refreshedBooking = await mongoose
      .model('Booking')
      .findOne({ bookingRef: bookRes.body.data.bookingRef })
    expect(refreshedBooking.reminderSentAt).not.toBeNull()

    const secondRun = await sendUpcomingEventReminders(24)
    expect(secondRun).toBe(0)

    // Simulate expired hold persisted in DB across server restart
    const expiredBooking = await mongoose.model('Booking').create({
      bookingRef: `EVT-${new Date().getFullYear()}-999111`,
      accessTokenHash: 'test-hash',
      customer: customer._id,
      organizer: organizer._id,
      event: event._id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      quantity: 3,
      eventDate: soonStart,
      venue: 'Bandstand',
      totalAmount: 900,
      advanceAmount: 300,
      advancePaid: 0,
      remainingAmount: 900,
      bookingStatus: 'advance_pending',
      paymentStatus: 'pending',
      holdExpiresAt: new Date(Date.now() - 60 * 1000),
    })
    await mongoose.model('Event').updateOne({ _id: event._id }, { $inc: { availableSeats: -3 } })

    const released = await releaseExpiredHolds()
    expect(released).toBe(1)

    const updatedEvent = await mongoose.model('Event').findById(event._id)
    expect(updatedEvent.availableSeats).toBe(18)
    const closedHold = await mongoose.model('Booking').findById(expiredBooking._id)
    expect(closedHold.bookingStatus).toBe('cancelled')
  })

  test('authorizes room joins strictly and emits ticket:availability, order:paid, checkin:created, event:status', async () => {
    const { user: orgA, token: orgAToken } = await createUserAndToken({
      role: 'organizer',
      name: 'Org A',
    })
    const { token: orgBToken } = await createUserAndToken({ role: 'organizer', name: 'Org B' })
    const { user: customer, token: custToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const event = await mongoose.model('Event').create({
      owner: orgA._id,
      organizer: orgA._id,
      title: 'Auth Room Showcase',
      location: 'Indiranagar',
      venue: 'Loft Stage',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(5, 19)),
      endDate: new Date(futureIsoDate(5, 22)),
      capacity: 10,
      availableSeats: 10,
      ticketPrice: 0,
      advanceAmount: 0,
      status: 'published',
      approvalStatus: 'approved',
      publicId: `room-auth-${Date.now()}`,
    })
    const tier = await mongoose.model('TicketType').create({
      event: event._id,
      name: 'Free Pass',
      price: 0,
      capacity: 10,
      availableSeats: 10,
      isActive: true,
    })

    const sockOrgA = connectClient(orgAToken)
    const sockOrgB = connectClient(orgBToken)
    const sockCust = connectClient(custToken)
    const sockAdmin = connectClient(adminToken)

    await Promise.all([
      waitForEvent(sockOrgA, 'connect'),
      waitForEvent(sockOrgB, 'connect'),
      waitForEvent(sockCust, 'connect'),
      waitForEvent(sockAdmin, 'connect'),
    ])

    // Organizer B must NOT join Organizer A's room or admin room
    const orgBTryA = await new Promise((resolve) =>
      sockOrgB.emit('room:join', `organizer:${orgA._id}`, resolve),
    )
    const orgBTryAdmin = await new Promise((resolve) =>
      sockOrgB.emit('room:join', 'admin', resolve),
    )
    const custTryOrgA = await new Promise((resolve) =>
      sockCust.emit('room:join', `organizer:${orgA._id}`, resolve),
    )
    const custJoinEvent = await new Promise((resolve) =>
      sockCust.emit('room:join', `event:${event._id}`, resolve),
    )
    expect(orgBTryA.ok).toBe(false)
    expect(orgBTryAdmin.ok).toBe(false)
    expect(custTryOrgA.ok).toBe(false)
    expect(custJoinEvent.ok).toBe(true)

    // Free order emits ticket:availability & order:paid
    const availPromise = waitForEvent(sockCust, 'ticket:availability')
    const paidOrgPromise = waitForEvent(sockOrgA, 'order:paid')
    const paidAdminPromise = waitForEvent(sockAdmin, 'order:paid')

    const resOrder = await request(app)
      .post('/api/orders/reserve')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        eventId: event._id.toString(),
        items: [{ ticketTypeId: tier._id.toString(), quantity: 1 }],
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      })
    expect(resOrder.status).toBe(201)

    const [availPayload, paidOrgPayload, paidAdminPayload] = await Promise.all([
      availPromise,
      paidOrgPromise,
      paidAdminPromise,
    ])
    expect(availPayload.availableSeats).toBe(9)
    expect(paidOrgPayload.orderRef).toBe(resOrder.body.data.orderRef)
    expect(paidAdminPayload.orderRef).toBe(resOrder.body.data.orderRef)

    // Ticket check-in emits checkin:created to organizer & admin
    const ticket = await mongoose.model('Ticket').findOne({ event: event._id })
    const checkinOrgPromise = waitForEvent(sockOrgA, 'checkin:created')
    const checkinAdminPromise = waitForEvent(sockAdmin, 'checkin:created')

    const scanRes = await request(app)
      .patch(`/api/tickets/${ticket.ticketCode}/checkin`)
      .set('Authorization', `Bearer ${orgAToken}`)
    expect(scanRes.status).toBe(200)

    const [chkOrg, chkAdmin] = await Promise.all([checkinOrgPromise, checkinAdminPromise])
    expect(chkOrg.ticketCode).toBe(ticket.ticketCode)
    expect(chkAdmin.ticketCode).toBe(ticket.ticketCode)

    // Status change emits event:status
    const statusCustPromise = waitForEvent(sockCust, 'event:status')
    await request(app)
      .patch(`/api/events/${event._id}/status`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ status: 'ongoing' })
      .expect(200)
    const statusPayload = await statusCustPromise
    expect(statusPayload.status).toBe('ongoing')
  })

  test('persists notification preferences and suppresses disabled in-app alerts', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer' })
    const { user: cust, token: custToken } = await createUserAndToken({ role: 'customer' })

    const initialPrefs = await request(app)
      .get('/api/notifications/preferences')
      .set('Authorization', `Bearer ${custToken}`)
    expect(initialPrefs.status).toBe(200)
    expect(initialPrefs.body.data.inApp).toBe(true)

    const updatedPrefs = await request(app)
      .put('/api/notifications/preferences')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ inApp: false, emailReminders: false })
    expect(updatedPrefs.status).toBe(200)
    expect(updatedPrefs.body.data.inApp).toBe(false)
    expect(updatedPrefs.body.data.emailReminders).toBe(false)

    // Suppresses inApp notifications when inApp === false
    const { notify } = require('../src/modules/notifications/service')
    const suppressed = await notify(cust._id, 'Hidden alert', 'Should not persist', 'system')
    expect(suppressed).toBeNull()

    // Re-enable and verify persistence + mark read
    await request(app)
      .put('/api/notifications/preferences')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ inApp: true })
      .expect(200)

    const created = await notify(cust._id, 'Live alert', `From ${org.name}`, 'system')
    expect(created).toBeTruthy()

    const listRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${custToken}`)
    expect(listRes.status).toBe(200)
    expect(listRes.body.unread).toBe(1)

    await request(app)
      .patch(`/api/notifications/${created._id}/read`)
      .set('Authorization', `Bearer ${custToken}`)
      .expect(200)

    const afterRead = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${custToken}`)
    expect(afterRead.body.unread).toBe(0)
  })
})
