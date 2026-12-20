const {
  app,
  request,
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
  createUserAndToken,
} = require('./helpers/testApp')
const { hydrateRuntimeEmailConfig } = require('../src/modules/admin/service')
const { EmailJob } = require('../src/modules/notifications/model')
const {
  getEffectiveSmtpConfig,
  setRuntimeSmtpConfig,
} = require('../src/shared/config/env')
const { setMailTransportOverride } = require('../src/shared/utils/mailer')

describe('Gmail / SMTP Email Settings & Delivery', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    setMailTransportOverride(null)
    setRuntimeSmtpConfig(null)
    await clearTestDb()
  })

  afterAll(async () => {
    setMailTransportOverride(null)
    setRuntimeSmtpConfig(null)
    await disconnectTestDb()
  })

  test('blocks non-admin access to email settings endpoints (401 & 403)', async () => {
    const { token: customerToken } = await createUserAndToken({
      email: 'cust-email@example.com',
      role: 'customer',
    })

    const unauth = await request(app).get('/api/admin/email-settings')
    expect(unauth.status).toBe(401)

    const custGet = await request(app)
      .get('/api/admin/email-settings')
      .set('Authorization', `Bearer ${customerToken}`)
    expect(custGet.status).toBe(403)

    const custPut = await request(app)
      .put('/api/admin/email-settings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ provider: 'gmail', host: 'smtp.gmail.com', user: 'a@gmail.com', password: 'abcd efgh ijkl mnop' })
    expect(custPut.status).toBe(403)

    const custTest = await request(app)
      .post('/api/admin/email/test')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ to: 'a@gmail.com' })
    expect(custTest.status).toBe(403)
  })

  test('saves encrypted Gmail settings, normalizes App Password spaces, never leaks secret, and hydrates on boot', async () => {
    const { token: adminToken } = await createUserAndToken({
      email: 'admin-mail@tickety.app',
      role: 'admin',
    })

    const saveRes = await request(app)
      .put('/api/admin/email-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        enabled: true,
        provider: 'gmail',
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        user: 'tickety.alerts@gmail.com',
        password: 'abcd efgh ijkl mnop',
        from: 'Tickety <tickety.alerts@gmail.com>',
      })

    expect(saveRes.status).toBe(200)
    expect(saveRes.body.data.configured).toBe(true)
    expect(saveRes.body.data.source).toBe('admin')
    expect(saveRes.body.data.hasPassword).toBe(true)
    expect(saveRes.body.data.password).toBeUndefined()
    expect(saveRes.body.data.passwordEncrypted).toBeUndefined()

    const active = getEffectiveSmtpConfig()
    expect(active).toBeTruthy()
    expect(active.password).toBe('abcdefghijklmnop')

    // Simulate server restart hydration
    setRuntimeSmtpConfig(null)
    expect(getEffectiveSmtpConfig()).toBeNull()
    const hydrated = await hydrateRuntimeEmailConfig()
    expect(hydrated).toBe(true)
    expect(getEffectiveSmtpConfig().password).toBe('abcdefghijklmnop')
  })

  test('dispatches real test email, login OTP, and retries failed jobs when transport is active', async () => {
    const sentMessages = []
    setMailTransportOverride(async (payload) => {
      sentMessages.push(payload)
      return { provider: 'mock-smtp' }
    })

    const { token: adminToken } = await createUserAndToken({
      email: 'admin-dispatch@tickety.app',
      role: 'admin',
    })
    await createUserAndToken({
      email: 'buyer-otp@example.com',
      role: 'customer',
      emailVerified: false,
    })

    const testRes = await request(app)
      .post('/api/admin/email/test')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ to: 'owner@gmail.com' })

    expect(testRes.status).toBe(200)
    expect(testRes.body.data.delivered).toBe(true)
    expect(sentMessages.some((m) => m.to === 'owner@gmail.com' && m.html.includes('EMAIL DELIVERY TEST'))).toBe(true)

    const otpRes = await request(app)
      .post('/api/auth/login-otp/request')
      .send({ channel: 'email', identifier: 'buyer-otp@example.com' })

    expect(otpRes.status).toBe(200)
    expect(otpRes.body.data.developmentOtp).toBeUndefined()
    const otpMail = sentMessages.find((m) => m.to === 'buyer-otp@example.com')
    expect(otpMail).toBeTruthy()
    expect(otpMail.html).toContain('SIGN-IN VERIFICATION')

    const skippedJob = await EmailJob.create({
      to: 'retry@example.com',
      subject: 'Pending ticket pass',
      text: 'Your pass',
      category: 'booking_confirmation',
      status: 'skipped',
    })

    const retryRes = await request(app)
      .post(`/api/admin/email/retry/${skippedJob._id}`)
      .set('Authorization', `Bearer ${adminToken}`)

    expect(retryRes.status).toBe(200)
    expect(retryRes.body.data.result.delivered).toBe(true)
    const updatedJob = await EmailJob.findById(skippedJob._id).lean()
    expect(updatedJob.status).toBe('sent')
  })
})
