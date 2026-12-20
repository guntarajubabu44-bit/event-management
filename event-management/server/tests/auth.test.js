const jwt = require('jsonwebtoken')
const {
  app,
  request,
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
  createUserAndToken,
} = require('./helpers/testApp')

describe('Auth API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('registers a customer, issues access token + httpOnly refresh & CSRF cookies, and verifies email', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Kiran Rao',
      email: 'kiran@example.com',
      password: 'Password123!',
      phone: '+91 9876543210',
      state: 'Telangana',
      city: 'Hyderabad',
    })

    expect(res.status).toBe(201)
    expect(res.body.success).toBe(true)
    expect(res.body.data.token).toBeTruthy()
    expect(res.body.data.user.role).toBe('customer')
    expect(res.body.data.user.phone).toBe('9876543210')
    expect(res.body.data.user.emailVerified).toBe(false)

    const cookies = res.headers['set-cookie'] || []
    expect(cookies.some((c) => c.startsWith('tickety_refresh=') && c.includes('HttpOnly'))).toBe(
      true,
    )
    expect(cookies.some((c) => c.startsWith('tickety_csrf='))).toBe(true)

    const verificationToken = res.body.data.verificationToken
    expect(verificationToken).toMatch(/^\d{6}$/)

    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ email: 'kiran@example.com', otp: verificationToken })
    expect(verifyRes.status).toBe(200)
    expect(verifyRes.body.data.emailVerified).toBe(true)
  })

  test('rejects duplicate email registration with 409', async () => {
    await createUserAndToken({ email: 'dup@example.com' })

    const res = await request(app).post('/api/auth/register').send({
      name: 'Duplicate User',
      email: 'dup@example.com',
      password: 'Password123!',
      phone: '9876543211',
      state: 'Karnataka',
      city: 'Bengaluru',
    })

    expect(res.status).toBe(409)
    expect(res.body.success).toBe(false)
  })

  test('registers an organizer in pending status without issuing a token', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Organizer Pending',
      email: 'org-pending@example.com',
      password: 'Password123!',
      phone: '9876543212',
      state: 'Maharashtra',
      city: 'Pune',
      role: 'organizer',
    })

    expect(res.status).toBe(201)
    expect(res.body.data.approvalRequired).toBe(true)
    expect(res.body.data.token).toBeUndefined()
    expect(res.body.data.user.organizerStatus).toBe('pending')
  })

  test('logs in with email or phone password and rejects invalid credentials', async () => {
    await createUserAndToken({
      email: 'login-user@example.com',
      phone: '9876501234',
      password: 'Password123!',
    })

    const emailLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'login-user@example.com', password: 'Password123!' })
    expect(emailLogin.status).toBe(200)
    expect(emailLogin.body.data.token).toBeTruthy()

    const phoneLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: '+91 9876501234', password: 'Password123!' })
    expect(phoneLogin.status).toBe(200)
    expect(phoneLogin.body.data.token).toBeTruthy()

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'login-user@example.com', password: 'WrongPassword!' })
    expect(badLogin.status).toBe(401)
  })

  test('supports rotating refresh tokens with CSRF protection and detects token reuse', async () => {
    await createUserAndToken({
      email: 'refresh-user@example.com',
      password: 'Password123!',
    })

    const agent = request.agent(app)
    const loginRes = await agent
      .post('/api/auth/login')
      .send({ identifier: 'refresh-user@example.com', password: 'Password123!' })
    expect(loginRes.status).toBe(200)

    const initialCookies = loginRes.headers['set-cookie'] || []
    const csrfCookie = initialCookies
      .find((c) => c.startsWith('tickety_csrf='))
      ?.split(';')[0]
      .split('=')[1]
    const initialRefreshCookie = initialCookies
      .find((c) => c.startsWith('tickety_refresh='))
      ?.split(';')[0]
    expect(csrfCookie).toBeTruthy()

    // Missing CSRF header must be blocked
    const noCsrfRes = await agent.post('/api/auth/refresh').send({})
    expect(noCsrfRes.status).toBe(403)

    // Valid CSRF rotates refresh token and issues new access token
    const refreshRes = await agent
      .post('/api/auth/refresh')
      .set('X-CSRF-Token', csrfCookie)
      .send({})
    expect(refreshRes.status).toBe(200)
    expect(refreshRes.body.data.token).toBeTruthy()

    const rotatedCookies = refreshRes.headers['set-cookie'] || []
    const nextCsrfCookie = rotatedCookies
      .find((c) => c.startsWith('tickety_csrf='))
      ?.split(';')[0]
      .split('=')[1]

    // Replaying the already-used refresh token revokes the entire session family
    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [initialRefreshCookie, `tickety_csrf=${csrfCookie}`])
      .set('X-CSRF-Token', csrfCookie)
      .send({})
    expect(replayRes.status).toBe(401)

    // Because the family was revoked on replay, even the newly rotated cookie is now invalid
    const postReplayRes = await agent
      .post('/api/auth/refresh')
      .set('X-CSRF-Token', nextCsrfCookie)
      .send({})
    expect(postReplayRes.status).toBe(401)
  })

  test('keeps pre-Phase-2 legacy JWT sessions working while rejecting refresh tokens as access tokens', async () => {
    const { user } = await createUserAndToken({ email: 'legacy@example.com' })
    const legacyToken = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '7d' },
    )

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${legacyToken}`)
    expect(meRes.status).toBe(200)
    expect(meRes.body.data.email).toBe('legacy@example.com')

    const bogusRefreshAsAccess = jwt.sign(
      { sub: user._id.toString(), role: user.role, type: 'refresh' },
      process.env.JWT_SECRET,
      { expiresIn: '7d' },
    )
    const rejectedRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${bogusRefreshAsAccess}`)
    expect(rejectedRes.status).toBe(401)
  })

  test('supports email & phone OTP login in non-production and invalidates OTP after failure/consumption', async () => {
    await createUserAndToken({
      email: 'otp@example.com',
      phone: '9876509999',
      role: 'customer',
    })

    const reqRes = await request(app)
      .post('/api/auth/login-otp/request')
      .send({ channel: 'email', identifier: 'otp@example.com' })
    expect(reqRes.status).toBe(200)
    const otp = reqRes.body.data.developmentOtp
    expect(otp).toMatch(/^\d{6}$/)

    const wrongVerify = await request(app)
      .post('/api/auth/login-otp/verify')
      .send({ channel: 'email', identifier: 'otp@example.com', otp: '000000' })
    expect(wrongVerify.status).toBe(400)

    const okVerify = await request(app)
      .post('/api/auth/login-otp/verify')
      .send({ channel: 'email', identifier: 'otp@example.com', otp })
    expect(okVerify.status).toBe(200)
    expect(okVerify.body.data.token).toBeTruthy()
    expect(okVerify.body.data.user.emailVerified).toBe(true)

    const replayVerify = await request(app)
      .post('/api/auth/login-otp/verify')
      .send({ channel: 'email', identifier: 'otp@example.com', otp })
    expect(replayVerify.status).toBe(400)
  })

  test('supports forgot-password and reset-password flow and revokes prior tokens', async () => {
    const { token: oldToken } = await createUserAndToken({
      email: 'reset@example.com',
      password: 'OldPassword123!',
    })

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'reset@example.com' })
    expect(forgotRes.status).toBe(200)
    const resetToken = forgotRes.body.data.resetToken
    expect(resetToken).toMatch(/^\d{6}$/)

    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'reset@example.com', otp: resetToken, password: 'NewPassword123!' })
    expect(resetRes.status).toBe(200)

    // Old access token must be rejected after password reset
    const oldMeRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldToken}`)
    expect(oldMeRes.status).toBe(401)

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'reset@example.com', password: 'NewPassword123!' })
    expect(loginRes.status).toBe(200)
  })

  test('returns current user on GET /api/auth/me and logs out on POST /api/auth/logout', async () => {
    const { user, token } = await createUserAndToken({ email: 'me@example.com' })

    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(meRes.status).toBe(200)
    expect(meRes.body.data.email).toBe(user.email)

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`)
    expect(logoutRes.status).toBe(200)
    expect(logoutRes.body.data.loggedOut).toBe(true)
  })

  test('rejects expired access tokens', async () => {
    const { user } = await createUserAndToken({ email: 'expired-access@example.com' })
    const expiredToken = jwt.sign(
      { sub: user._id.toString(), role: user.role, tv: user.tokenVersion || 0, type: 'access' },
      process.env.JWT_SECRET,
      { expiresIn: '-1s' },
    )

    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`)

    expect(response.status).toBe(401)
    expect(response.body.message).toMatch(/expired/i)
  })

  test('PUT /api/auth/me preserves existing phone when updating only paymentAccounts', async () => {
    const { token } = await createUserAndToken({ role: 'organizer', phone: '9876543222' })

    const res = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        paymentAccounts: [{ provider: 'upi', label: 'Desk UPI', value: 'desk@upi', enabled: true }],
      })

    expect(res.status).toBe(200)
    expect(res.body.data.paymentAccounts).toHaveLength(1)
    expect(res.body.data.phone).toBe('9876543222')
  })

  test('PUT /api/auth/me normalizes +91 phone prefix so phone OTP login still works', async () => {
    const { token } = await createUserAndToken({ role: 'customer', phone: '9876543223' })

    const updateRes = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ phone: '+91 9876543224' })
    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.phone).toBe('9876543224')

    const otpRes = await request(app)
      .post('/api/auth/login-otp/request')
      .send({ channel: 'phone', identifier: '9876543224' })
    expect(otpRes.status).toBe(200)
  })

  test('customer location requires consent and can be explicitly cleared', async () => {
    const { user, token } = await createUserAndToken({ role: 'customer' })
    expect(user.customerId).toMatch(/^CUS-[A-F0-9]{12}$/)

    const denied = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ location: { city: 'Jaipur' } })
    expect(denied.status).toBe(400)

    const saved = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        locationConsent: true,
        location: {
          country: 'India',
          state: 'Rajasthan',
          district: 'Jaipur',
          city: 'Jaipur',
          area: 'Civil Lines',
          pincode: '302006',
          gps: { latitude: 26.9, longitude: 75.8 },
        },
      })
    expect(saved.status).toBe(200)
    expect(saved.body.data.location.locationConsent).toBe(true)
    expect(saved.body.data.location.gps.latitude).toBe(26.9)

    const cleared = await request(app)
      .put('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ locationConsent: false })
    expect(cleared.status).toBe(200)
    expect(cleared.body.data.location.locationConsent).toBe(false)
    expect(cleared.body.data.location.gps.latitude).toBeUndefined()
  })

  test('enforces strict portal-to-role matching on login and OTP requests', async () => {
    await createUserAndToken({
      email: 'portal-cust@example.com',
      password: 'Password123!',
      role: 'customer',
    })
    await createUserAndToken({
      email: 'portal-admin@example.com',
      password: 'Password123!',
      role: 'admin',
    })

    const adminOnUserLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'portal-admin@example.com', password: 'Password123!', portal: 'user' })
    expect(adminOnUserLogin.status).toBe(403)

    const adminOtpOnUser = await request(app)
      .post('/api/auth/login-otp/request')
      .send({ channel: 'email', identifier: 'portal-admin@example.com', portal: 'user' })
    expect(adminOtpOnUser.status).toBe(403)

    const custOnAdminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'portal-cust@example.com', password: 'Password123!', portal: 'admin' })
    expect(custOnAdminLogin.status).toBe(403)

    const custOtpOnAdmin = await request(app)
      .post('/api/auth/login-otp/request')
      .send({ channel: 'email', identifier: 'portal-cust@example.com', portal: 'admin' })
    expect(custOtpOnAdmin.status).toBe(403)

    const validCustomer = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'portal-cust@example.com', password: 'Password123!', portal: 'user' })
    expect(validCustomer.status).toBe(200)
    expect(validCustomer.body.data.user.role).toBe('customer')

    const validAdmin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'portal-admin@example.com', password: 'Password123!', portal: 'admin' })
    expect(validAdmin.status).toBe(200)
    expect(validAdmin.body.data.user.role).toBe('admin')
  })
})
