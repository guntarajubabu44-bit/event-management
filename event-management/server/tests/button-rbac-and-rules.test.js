const { Booking } = require('../src/modules/bookings/model')
const { Event } = require('../src/modules/events/model')
const {
  app,
  request,
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
  futureIsoDate,
  createUserAndToken,
} = require('./helpers/testApp')

describe('Button Inventory RBAC, Ownership & Business Rules', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  it('enforces 401/403/404 and business rules on profile name update and logout-all', async () => {
    const unauth = await request(app).post('/api/auth/logout-all')
    expect(unauth.status).toBe(401)

    const { user, token } = await createUserAndToken({ role: 'customer', name: 'Old Name' })

    const nameRes = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Updated Customer Name' })
    expect(nameRes.status).toBe(200)
    expect(nameRes.body.data.name).toBe('Updated Customer Name')

    const logoutAllRes = await request(app)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${token}`)
    expect(logoutAllRes.status).toBe(200)
    expect(logoutAllRes.body.data.loggedOutEverywhere).toBe(true)

    // Existing JWT is now invalidated by tokenVersion bump
    const afterLogoutMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
    expect(afterLogoutMe.status).toBe(401)
    expect(user._id).toBeTruthy()
  })

  it('rejects DELETE /api/events/:id with 409 when paid/confirmed bookings exist, 403 wrong role, 404 not-yours', async () => {
    const { user: orgA, token: orgAToken } = await createUserAndToken({ role: 'organizer' })
    const { token: orgBToken } = await createUserAndToken({ role: 'organizer' })
    const { user: customer, token: custToken } = await createUserAndToken({ role: 'customer' })

    const paidEvent = await Event.create({
      owner: orgA._id,
      title: 'Paid Gala Night',
      location: 'Indiranagar, Bengaluru',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: futureIsoDate(12),
      endDate: futureIsoDate(13),
      capacity: 100,
      availableSeats: 98,
      ticketPrice: 1200,
      advanceAmount: 1200,
      status: 'published',
      approvalStatus: 'approved',
      moderationStatus: 'approved',
    })

    await Booking.create({
      bookingRef: `EVT-PAID-${Date.now()}`,
      accessTokenHash: 'deadbeef'.repeat(8),
      customer: customer._id,
      organizer: orgA._id,
      event: paidEvent._id,
      name: customer.name,
      email: customer.email,
      phone: '9876543210',
      quantity: 2,
      eventDate: paidEvent.startDate,
      venue: 'Indiranagar Hall',
      packageName: 'Standard',
      packagePrice: 1200,
      totalAmount: 2400,
      advanceAmount: 2400,
      advancePaid: 2400,
      remainingAmount: 0,
      bookingStatus: 'confirmed',
      paymentStatus: 'fully_paid',
    })

    // 401 unauth
    expect((await request(app).delete(`/api/events/${paidEvent._id}`)).status).toBe(401)
    // 403 customer
    expect(
      (await request(app).delete(`/api/events/${paidEvent._id}`).set('Authorization', `Bearer ${custToken}`)).status,
    ).toBe(403)
    // 404 other organizer
    expect(
      (await request(app).delete(`/api/events/${paidEvent._id}`).set('Authorization', `Bearer ${orgBToken}`)).status,
    ).toBe(404)

    // GET event includes activePaidBookingsCount
    const detailRes = await request(app)
      .get(`/api/events/${paidEvent._id}`)
      .set('Authorization', `Bearer ${orgAToken}`)
    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.activePaidBookingsCount).toBe(1)

    // 409 blocked delete with active paid bookings
    const delBlocked = await request(app)
      .delete(`/api/events/${paidEvent._id}`)
      .set('Authorization', `Bearer ${orgAToken}`)
    expect(delBlocked.status).toBe(409)
    expect(delBlocked.body.message).toMatch(/Cancel the event instead/i)

    // Draft / unbooked event deletes cleanly (200)
    const emptyEvent = await Event.create({
      owner: orgA._id,
      title: 'Empty Draft',
      location: 'Pune',
      startDate: futureIsoDate(20),
      endDate: futureIsoDate(21),
      capacity: 50,
      availableSeats: 50,
      status: 'draft',
    })
    const delOk = await request(app)
      .delete(`/api/events/${emptyEvent._id}`)
      .set('Authorization', `Bearer ${orgAToken}`)
    expect(delOk.status).toBe(200)
    expect(delOk.body.data.deleted).toBe(true)
  })

  it('requires non-empty reason when admin rejects event and enforces role scoping on reports', async () => {
    const { user: org, token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { token: custToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const ev = await Event.create({
      owner: org._id,
      title: 'Pending Moderation Event',
      location: 'Kochi',
      startDate: futureIsoDate(15),
      endDate: futureIsoDate(16),
      capacity: 80,
      availableSeats: 80,
      status: 'published',
      approvalStatus: 'pending',
      moderationStatus: 'pending',
    })

    // 403 organizer/customer on admin moderation & reports
    expect(
      (
        await request(app)
          .patch(`/api/admin/events/${ev._id}/moderation`)
          .set('Authorization', `Bearer ${orgToken}`)
          .send({ approvalStatus: 'approved' })
      ).status,
    ).toBe(403)
    expect(
      (await request(app).get('/api/admin/reports').set('Authorization', `Bearer ${orgToken}`)).status,
    ).toBe(403)
    expect(
      (await request(app).get('/api/organizer/earnings').set('Authorization', `Bearer ${custToken}`)).status,
    ).toBe(403)

    // 400 when rejecting without reason
    const noReasonRes = await request(app)
      .patch(`/api/admin/events/${ev._id}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ approvalStatus: 'rejected', moderationStatus: 'taken_down', reason: '   ' })
    expect(noReasonRes.status).toBe(400)
    expect(noReasonRes.body.message).toMatch(/reason is required/i)

    // 404 when event does not exist
    const notFoundMod = await request(app)
      .patch('/api/admin/events/507f1f77bcf86cd799439011/moderation')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ approvalStatus: 'approved' })
    expect(notFoundMod.status).toBe(404)

    // 200 reject with valid reason
    const validReject = await request(app)
      .patch(`/api/admin/events/${ev._id}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ approvalStatus: 'rejected', moderationStatus: 'taken_down', reason: 'Missing permit' })
    expect(validReject.status).toBe(200)
    expect(validReject.body.data.approvalStatus).toBe('rejected')
    expect(validReject.body.data.rejectionReason).toBe('Missing permit')
  })
})
