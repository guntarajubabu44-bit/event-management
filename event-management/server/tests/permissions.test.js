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

describe('Role Permissions & Security Middleware', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('rejects unauthenticated access to protected routes with 401', async () => {
    const endpoints = [
      ['get', '/api/auth/me'],
      ['get', '/api/events'],
      ['get', '/api/bookings/history'],
      ['get', '/api/admin/bookings'],
      ['get', '/api/admin/organizers'],
      ['get', '/api/stats/dashboard'],
    ]

    for (const [method, url] of endpoints) {
      const res = await request(app)[method](url)
      expect(res.status).toBe(401)
    }
  })

  test('blocks pending, rejected, and deactivated accounts from protected routes', async () => {
    const { token: pendingToken } = await createUserAndToken({ role: 'organizer', organizerStatus: 'pending' })
    const { token: rejectedToken } = await createUserAndToken({ role: 'organizer', organizerStatus: 'rejected' })
    const { token: inactiveToken } = await createUserAndToken({ role: 'customer', isActive: false })

    const pendingRes = await request(app).get('/api/events').set('Authorization', `Bearer ${pendingToken}`)
    expect(pendingRes.status).toBe(403)

    const rejectedRes = await request(app).get('/api/events').set('Authorization', `Bearer ${rejectedToken}`)
    expect(rejectedRes.status).toBe(403)

    const inactiveRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${inactiveToken}`)
    expect(inactiveRes.status).toBe(401)
  })

  test('prevents customer and organizer from accessing admin-only endpoints', async () => {
    const { token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: organizerToken } = await createUserAndToken({ role: 'organizer' })

    const adminOnlyRequests = [
      ['get', '/api/admin/organizers'],
      ['get', '/api/admin/customers'],
      ['get', '/api/admin/reviews'],
      ['get', '/api/admin/coupons'],
      ['get', '/api/admin/finance/settings'],
      ['get', '/api/admin/site-content'],
    ]

    for (const [method, url] of adminOnlyRequests) {
      const cRes = await request(app)[method](url).set('Authorization', `Bearer ${customerToken}`)
      expect(cRes.status).toBe(403)
      const oRes = await request(app)[method](url).set('Authorization', `Bearer ${organizerToken}`)
      expect(oRes.status).toBe(403)
    }
  })

  test('prevents customer from creating events, listing organizer events, or viewing admin bookings queue', async () => {
    const { token: customerToken } = await createUserAndToken({ role: 'customer' })

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        title: 'Customer Event',
        location: 'Road 1',
        city: 'Hyderabad',
        state: 'Telangana',
        startDate: futureIsoDate(10),
        endDate: futureIsoDate(11),
        capacity: 50,
        status: 'draft',
      })
    expect(createRes.status).toBe(403)

    const listRes = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(listRes.status).toBe(403)

    const searchRes = await request(app)
      .get('/api/events/search?q=test')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(searchRes.status).toBe(403)

    const adminBookingsRes = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(adminBookingsRes.status).toBe(403)
  })

  test('isolates organizer events and bookings from other organizers while allowing admin oversight', async () => {
    const { user: orgA, token: tokenA } = await createUserAndToken({ role: 'organizer' })
    const { token: tokenB } = await createUserAndToken({ role: 'organizer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })
    const Event = mongoose.model('Event')

    const eventA = await Event.create({
      owner: orgA._id,
      title: 'Organizer A Private Gala',
      location: 'Banjara Hills',
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: new Date(futureIsoDate(20)),
      endDate: new Date(futureIsoDate(21)),
      capacity: 100,
      availableSeats: 100,
      status: 'draft',
      publicId: 'org-a-private-gala',
    })

    const otherOrgGet = await request(app)
      .get(`/api/events/${eventA._id}`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(otherOrgGet.status).toBe(404)

    const otherOrgDelete = await request(app)
      .delete(`/api/events/${eventA._id}`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(otherOrgDelete.status).toBe(404)

    const ownGet = await request(app)
      .get(`/api/events/${eventA._id}`)
      .set('Authorization', `Bearer ${tokenA}`)
    expect(ownGet.status).toBe(200)

    const adminGet = await request(app)
      .get(`/api/events/${eventA._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(adminGet.status).toBe(200)
  })

  test('allows admin to approve/reject pending organizer and toggle customer active status', async () => {
    const { user: pendingOrg } = await createUserAndToken({
      role: 'organizer',
      organizerStatus: 'pending',
      email: 'approve-me@example.com',
      password: 'Password123!',
    })
    const { user: customer } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const approveRes = await request(app)
      .patch(`/api/admin/organizers/${pendingOrg._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
    expect(approveRes.status).toBe(200)
    expect(approveRes.body.data.organizerStatus).toBe('approved')

    const loginApproved = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'approve-me@example.com', password: 'Password123!' })
    expect(loginApproved.status).toBe(200)

    const deactivateRes = await request(app)
      .patch(`/api/admin/customers/${customer._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false })
    expect(deactivateRes.status).toBe(200)
    expect(deactivateRes.body.data.isActive).toBe(false)
  })

  test('enforces CORS allowlist, helmet headers, and strips NoSQL operator injection keys', async () => {
    const disallowedCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-attacker.example')
    expect(disallowedCors.status).toBe(403)

    const health = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173')
    expect(health.status).toBe(200)
    expect(health.headers['x-content-type-options']).toBe('nosniff')
    expect(health.headers['access-control-allow-origin']).toBe('http://localhost:5173')

    // NoSQL operator injection in login body is sanitized safely
    const injectionRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: { $gt: '' }, password: 'Password123!' })
    expect(injectionRes.status).toBe(400)
  })
})
