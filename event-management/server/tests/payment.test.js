const { createHmac } = require('crypto')
const { spawn } = require('child_process')
const net = require('net')
const path = require('path')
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
const { ensurePaymentProofStorage } = require('../src/modules/payments/service')

async function findFreePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return port
}

function startProofApi(port) {
  return spawn(process.execPath, [path.resolve(__dirname, '../server.js')], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port) },
    stdio: 'ignore',
  })
}

async function waitForProofApi(child, port) {
  const deadline = Date.now() + 15_000
  let lastError = 'health check did not respond'
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Payment-proof test API exited with code ${child.exitCode}.`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`)
      const body = await response.json()
      if (response.ok && body.success) return
      lastError = `health endpoint returned HTTP ${response.status}`
    } catch (error) {
      lastError = error.message
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Payment-proof test API did not become healthy: ${lastError}`)
}

async function stopProofApi(child) {
  if (child.exitCode !== null) return
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Payment-proof test API did not stop promptly.'))
    }, 5000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill('SIGTERM')
  })
}

describe('Payment & Webhook API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('requires an explicit persistent proof directory in production', async () => {
    const previousNodeEnv = process.env.NODE_ENV
    const previousProofDirectory = process.env.PAYMENT_PROOF_DIR
    process.env.NODE_ENV = 'production'
    delete process.env.PAYMENT_PROOF_DIR
    try {
      await expect(ensurePaymentProofStorage()).rejects.toThrow(/PAYMENT_PROOF_DIR/)
    } finally {
      process.env.NODE_ENV = previousNodeEnv
      if (previousProofDirectory === undefined) delete process.env.PAYMENT_PROOF_DIR
      else process.env.PAYMENT_PROOF_DIR = previousProofDirectory
    }
  })

  async function createBookableSetup() {
    const { user: organizer, token: orgToken } = await createUserAndToken({
      role: 'organizer',
      paymentAccounts: [{ provider: 'upi', label: 'Primary UPI', value: 'org@upi', enabled: true }],
    })
    const { user: customer, token: customerToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const Event = mongoose.model('Event')
    const event = await Event.create({
      owner: organizer._id,
      title: 'Mumbai Acoustic Night',
      location: 'Bandra West',
      venue: 'Carter Auditorium',
      city: 'Mumbai',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(20, 19)),
      endDate: new Date(futureIsoDate(20, 23)),
      capacity: 10,
      availableSeats: 10,
      ticketPrice: 1000,
      advanceAmount: 400,
      status: 'published',
      publicId: `mumbai-acoustic-${Date.now()}`,
    })

    const bookingRes = await request(app)
      .post(`/api/bookings/events/${event.publicId}/book`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        venue: 'Carter Auditorium',
        paymentMethod: 'upi',
      })

    expect(bookingRes.status).toBe(201)
    return {
      organizer,
      orgToken,
      customer,
      customerToken,
      adminToken,
      event,
      booking: bookingRes.body.data,
    }
  }

  test('submits manual UPI advance and balance payments, verifies commission, and confirms booking', async () => {
    const { orgToken, customerToken, adminToken, booking } = await createBookableSetup()

    await request(app)
      .put('/api/admin/finance/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ commissionPercent: 10 })
      .expect(200)

    const submitAdvance = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-ADV-123456' })
    expect(submitAdvance.status).toBe(201)
    expect(submitAdvance.body.data.amount).toBe(800)

    const dupSubmit = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-ADV-999999' })
    expect(dupSubmit.status).toBe(409)

    const verifyAdvance = await request(app)
      .patch(`/api/admin/payments/${submitAdvance.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(verifyAdvance.status).toBe(200)
    expect(verifyAdvance.body.data.amountPaid).toBe(800)
    expect(verifyAdvance.body.data.remainingAmount).toBe(1200)
    expect(verifyAdvance.body.data.bookingStatus).toBe('confirmed')
    expect(verifyAdvance.body.data.paymentStatus).toBe('partially_paid')

    const verifiedDoc = await mongoose
      .model('Payment')
      .findOne({ paymentId: submitAdvance.body.data.paymentId })
    expect(verifiedDoc.platformCommission).toBe(80)
    expect(verifiedDoc.organizerNetAmount).toBe(720)

    const submitBalance = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-BAL-654321' })
    expect(submitBalance.status).toBe(201)
    expect(submitBalance.body.data.amount).toBe(1200)

    const verifyBalance = await request(app)
      .patch(`/api/admin/payments/${submitBalance.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
    expect(verifyBalance.status).toBe(200)
    expect(verifyBalance.body.data.remainingAmount).toBe(0)
    expect(verifyBalance.body.data.paymentStatus).toBe('fully_paid')
  })

  test('stores submitted payment proof privately and restricts proof access', async () => {
    const { orgToken, customerToken, adminToken, booking } = await createBookableSetup()
    const proofBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const submission = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .field('paymentReference', 'UPI-PROOF-VALID-101')
      .attach('proof', proofBytes, { filename: 'proof.png', contentType: 'image/png' })
      .expect(201)

    const payment = await mongoose
      .model('Payment')
      .findOne({ paymentId: submission.body.data.paymentId })
      .select('+proofFileKey +proofContentType')
    expect(payment.proofFileKey).toMatch(/^[a-f0-9-]+\.png$/i)
    expect(payment.proofContentType).toBe('image/png')

    const detail = await request(app)
      .get(`/api/admin/payments/${payment.paymentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(detail.body.data.proofAvailable).toBe(true)
    expect(detail.body.data.payment.proofFileKey).toBeUndefined()

    const proof = await request(app)
      .get(`/api/admin/payments/${payment.paymentId}/proof`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(proof.headers['content-type']).toMatch(/^image\/png/)
    expect(proof.headers['cache-control']).toBe('private, no-store')
    expect(proof.body).toEqual(proofBytes)

    await request(app)
      .get(`/api/admin/payments/${payment.paymentId}/proof`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403)

    await request(app)
      .get(`/api/admin/payments/${payment.paymentId}/proof`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)
  })

  test('serves a private proof from a second API instance and after an API process restart', async () => {
    const { customerToken, adminToken, booking } = await createBookableSetup()
    const proofBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const submission = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .field('paymentReference', 'UPI-PROOF-PROCESS-RESTART')
      .attach('proof', proofBytes, { filename: 'proof.png', contentType: 'image/png' })
      .expect(201)
    const payment = await mongoose
      .model('Payment')
      .findOne({ paymentId: submission.body.data.paymentId })
      .select('+proofFileKey')
    const portA = await findFreePort()
    let portB = await findFreePort()
    while (portB === portA) portB = await findFreePort()
    let instanceA = startProofApi(portA)
    let instanceB = null

    try {
      await waitForProofApi(instanceA, portA)
      instanceB = startProofApi(portB)
      await waitForProofApi(instanceB, portB)

      const getProof = (port) =>
        request(`http://127.0.0.1:${port}`)
          .get(`/api/admin/payments/${payment.paymentId}/proof`)
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200)

      expect((await getProof(portA)).body).toEqual(proofBytes)
      expect((await getProof(portB)).body).toEqual(proofBytes)

      await stopProofApi(instanceA)
      expect((await getProof(portB)).body).toEqual(proofBytes)

      await stopProofApi(instanceB)
      instanceB = null
      instanceA = startProofApi(portA)
      await waitForProofApi(instanceA, portA)
      expect((await getProof(portA)).body).toEqual(proofBytes)
    } finally {
      await Promise.all([instanceA, instanceB].filter(Boolean).map((child) => stopProofApi(child)))
    }
  }, 45_000)

  test('rejects invalid payment proof image data without creating a payment', async () => {
    const { customerToken, booking } = await createBookableSetup()
    await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .field('paymentReference', 'UPI-PROOF-INVALID-102')
      .attach('proof', Buffer.from('not an image'), {
        filename: 'proof.png',
        contentType: 'image/png',
      })
      .expect(400)

    expect(
      await mongoose.model('Payment').exists({ manualReference: 'UPI-PROOF-INVALID-102' }),
    ).toBeFalsy()
  })

  test('lets the booking organizer reject an unverified payment with an audited reason', async () => {
    const { orgToken, customerToken, booking } = await createBookableSetup()
    const submission = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-REJECT-REASON-103' })
      .expect(201)

    const rejected = await request(app)
      .patch(`/api/admin/payments/${submission.body.data.paymentId}/reject`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ reason: 'Transaction reference not found.' })
      .expect(200)
    expect(rejected.body.data.status).toBe('failed')
    expect(rejected.body.data.rejectionReason).toBe('Transaction reference not found.')
    expect(
      await mongoose.model('AuditLog').exists({
        action: 'payment.manual.rejected',
        targetId: submission.body.data.paymentId,
      }),
    ).toBeTruthy()
  })

  test('prevents the same UPI transaction reference being submitted on multiple bookings', async () => {
    const first = await createBookableSetup()
    const second = await createBookableSetup()
    const Payment = mongoose.model('Payment')
    await Payment.init()

    const firstSubmission = await request(app)
      .post(`/api/bookings/${first.booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${first.customerToken}`)
      .send({ paymentReference: 'upi-duplicate-reference-9001' })
    expect(firstSubmission.status).toBe(201)

    const duplicateSubmission = await request(app)
      .post(`/api/bookings/${second.booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${second.customerToken}`)
      .send({ paymentReference: 'UPI-DUPLICATE-REFERENCE-9001' })
    expect(duplicateSubmission.status).toBe(409)
    expect(await Payment.countDocuments({ manualReference: 'UPI-DUPLICATE-REFERENCE-9001' })).toBe(
      1,
    )
  })

  test('processes cancellation request and manual refund completion restoring seats', async () => {
    const { orgToken, customerToken, event, booking } = await createBookableSetup()

    const payRes = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-REFUND-1111' })
    await request(app)
      .patch(`/api/admin/payments/${payRes.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)

    const cancelRes = await request(app)
      .patch(`/api/bookings/${booking.bookingRef}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Unable to attend' })
    expect(cancelRes.status).toBe(200)
    expect(cancelRes.body.data.bookingStatus).toBe('cancellation_requested')

    const bookingDoc = await mongoose.model('Booking').findOne({ bookingRef: booking.bookingRef })

    const missingConfirm = await request(app)
      .post(`/api/admin/bookings/${bookingDoc._id}/refund-complete`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({})
    expect(missingConfirm.status).toBe(409)

    const refundRes = await request(app)
      .post(`/api/admin/bookings/${bookingDoc._id}/refund-complete`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ confirmManualRefund: true })
    expect(refundRes.status).toBe(200)
    expect(refundRes.body.data.bookingStatus).toBe('refunded')
    expect(refundRes.body.data.paymentStatus).toBe('refunded')

    const refreshedEvent = await mongoose.model('Event').findById(event._id)
    expect(refreshedEvent.availableSeats).toBe(10)
  })

  test('lets an admin reject a cancellation request with a reason without changing payment or ticket state', async () => {
    const { orgToken, customerToken, adminToken, event, booking } = await createBookableSetup()
    const submitted = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-CANCEL-DECLINE-9901' })
    await request(app)
      .patch(`/api/admin/payments/${submitted.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)
    await request(app)
      .patch(`/api/bookings/${booking.bookingRef}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Requesting a cancellation' })
      .expect(200)

    const bookingDoc = await mongoose.model('Booking').findOne({ bookingRef: booking.bookingRef })
    const unauthorized = await request(app)
      .patch(`/api/admin/bookings/${bookingDoc._id}/cancellation/reject`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Customer cannot make this decision.' })
    expect(unauthorized.status).toBe(403)

    const invalidReason = await request(app)
      .patch(`/api/admin/bookings/${bookingDoc._id}/cancellation/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'no' })
    expect(invalidReason.status).toBe(400)

    const rejected = await request(app)
      .patch(`/api/admin/bookings/${bookingDoc._id}/cancellation/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Refund policy does not allow this request.' })
    expect(rejected.status).toBe(200)
    expect(rejected.body.data.bookingStatus).toBe('confirmed')
    expect(rejected.body.data.cancellationRejectionReason).toBe(
      'Refund policy does not allow this request.',
    )
    expect(
      await mongoose
        .model('Payment')
        .findOne({ paymentId: submitted.body.data.paymentId })
        .then((p) => p.status),
    ).toBe('verified')
    expect(
      await mongoose
        .model('Event')
        .findById(event._id)
        .then((ev) => ev.availableSeats),
    ).toBe(8)
    expect(
      await mongoose.model('AuditLog').exists({
        action: 'booking.cancellation.rejected',
        targetId: booking.bookingRef,
      }),
    ).toBeTruthy()

    const duplicateReject = await request(app)
      .patch(`/api/admin/bookings/${bookingDoc._id}/cancellation/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Repeat decision' })
    expect(duplicateReject.status).toBe(409)
  })

  test('refunds only the cancellation-policy eligible amount and reports the actual refund', async () => {
    const { orgToken, customerToken, adminToken, event, booking } = await createBookableSetup()
    await mongoose.model('Event').updateOne(
      { _id: event._id },
      {
        $set: {
          refundPolicyRule: {
            allowCancellation: true,
            refundableUntilHours: 24,
            refundPercent: 50,
            nonRefundableAfterCutoff: true,
          },
        },
      },
    )

    const submitted = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-PARTIAL-REFUND-1' })
    await request(app)
      .patch(`/api/admin/payments/${submitted.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)

    const cancelRes = await request(app)
      .patch(`/api/bookings/${booking.bookingRef}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Changed plans' })
    expect(cancelRes.status).toBe(200)
    expect(cancelRes.body.data.eligibleRefundAmount).toBe(400)

    const bookingDoc = await mongoose.model('Booking').findOne({ bookingRef: booking.bookingRef })
    const refundRes = await request(app)
      .post(`/api/admin/bookings/${bookingDoc._id}/refund-complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ confirmManualRefund: true })
    expect(refundRes.status).toBe(200)
    expect(refundRes.body.data.refundedAmount).toBe(400)

    const payment = await mongoose
      .model('Payment')
      .findOne({ paymentId: submitted.body.data.paymentId })
    expect(payment.status).toBe('refunded')
    expect(payment.refundedAmount).toBe(400)

    const refundLedger = await request(app)
      .get('/api/admin/payments?status=refunded')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(refundLedger.body.summary.refundedAmount).toBe(400)

    const refundOverview = await request(app)
      .get('/api/admin/refunds?status=refunded')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(refundOverview.body.summary.totalRefundedAmount).toBe(400)

    const report = await request(app)
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(report.body.data.summary.grossRevenue).toBe(800)
    expect(report.body.data.summary.refundedAmount).toBe(400)
    expect(report.body.data.summary.netSettlement).toBe(400)
  })

  test('verifies raw-body webhook signatures, deduplicates events, and handles out-of-order webhooks safely', async () => {
    const { customerToken, booking } = await createBookableSetup()

    const configRes = await request(app).get('/api/payments/config')
    expect(configRes.status).toBe(200)
    expect(configRes.body.data.razorpayEnabled).toBe(false)

    const orderRes = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment/order`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({})
    expect(orderRes.status).toBe(503)

    process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook-test-secret'
    try {
      const bookingDoc = await mongoose.model('Booking').findOne({ bookingRef: booking.bookingRef })
      const payment = await mongoose.model('Payment').create({
        paymentId: 'PAY-WH-TEST-1',
        booking: bookingDoc._id,
        bookingRef: bookingDoc.bookingRef,
        customer: bookingDoc.customer,
        amount: 800,
        method: 'card',
        status: 'pending',
        gatewayOrderId: 'order_wh_test_1',
      })

      const invalidSigRes = await request(app)
        .post('/api/webhooks/razorpay')
        .set('x-razorpay-signature', 'deadbeef')
        .send({ event: 'payment.captured' })
      expect(invalidSigRes.status).toBe(400)

      const signPayload = (body) =>
        createHmac('sha256', 'webhook-test-secret').update(body).digest('hex')

      // 1. Capture arrives
      const capturedBody = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_wh_captured_1',
              order_id: 'order_wh_test_1',
              amount: 80000,
              currency: 'INR',
              method: 'card',
            },
          },
        },
      })
      const validWhRes = await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-event-id', 'evt_cap_1')
        .set('x-razorpay-signature', signPayload(capturedBody))
        .send(capturedBody)
      expect(validWhRes.status).toBe(200)
      expect(validWhRes.body.data.duplicate).toBeUndefined()

      // 2. Duplicate webhook with same event-id is ignored
      const dupWhRes = await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-event-id', 'evt_cap_1')
        .set('x-razorpay-signature', signPayload(capturedBody))
        .send(capturedBody)
      expect(dupWhRes.status).toBe(200)
      expect(dupWhRes.body.data.duplicate).toBe(true)

      // 3. Out-of-order payment.failed arriving AFTER payment.captured must NOT downgrade verified payment
      const lateFailedBody = JSON.stringify({
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: 'pay_wh_captured_1',
              order_id: 'order_wh_test_1',
            },
          },
        },
      })
      await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-event-id', 'evt_fail_late')
        .set('x-razorpay-signature', signPayload(lateFailedBody))
        .send(lateFailedBody)
        .expect(200)

      const updatedPayment = await mongoose.model('Payment').findById(payment._id)
      expect(updatedPayment.status).toBe('verified')
      const updatedBooking = await mongoose.model('Booking').findById(bookingDoc._id)
      expect(updatedBooking.bookingStatus).toBe('confirmed')
      expect(updatedBooking.holdExpiresAt).toBeNull()

      // 4. Out-of-order refund.processed followed by duplicate captured webhook must stay refunded
      const payment2 = await mongoose.model('Payment').create({
        paymentId: 'PAY-WH-TEST-2',
        booking: bookingDoc._id,
        bookingRef: bookingDoc.bookingRef,
        customer: bookingDoc.customer,
        amount: 1200,
        method: 'card',
        status: 'pending',
        gatewayOrderId: 'order_wh_test_2',
      })
      const earlyRefundBody = JSON.stringify({
        event: 'refund.processed',
        payload: {
          refund: { entity: { id: 'rfnd_early_1', payment_id: 'pay_wh_2' } },
          payment: { entity: { id: 'pay_wh_2', order_id: 'order_wh_test_2' } },
        },
      })
      await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-event-id', 'evt_rfnd_early')
        .set('x-razorpay-signature', signPayload(earlyRefundBody))
        .send(earlyRefundBody)
        .expect(200)

      const lateCaptureForRefunded = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_wh_2',
              order_id: 'order_wh_test_2',
              amount: 120000,
              currency: 'INR',
              method: 'card',
            },
          },
        },
      })
      await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-event-id', 'evt_cap_after_rfnd')
        .set('x-razorpay-signature', signPayload(lateCaptureForRefunded))
        .send(lateCaptureForRefunded)
        .expect(200)

      const finalPayment2 = await mongoose.model('Payment').findById(payment2._id)
      expect(finalPayment2.status).toBe('refunded')
    } finally {
      delete process.env.RAZORPAY_WEBHOOK_SECRET
    }
  })

  test('PATCH /api/admin/bookings/:id/status rejects re-confirming an already refunded booking', async () => {
    const { orgToken, customerToken, booking } = await createBookableSetup()

    const payRes = await request(app)
      .post(`/api/bookings/${booking.bookingRef}/payment`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ paymentReference: 'UPI-REFUND-2222' })
    await request(app)
      .patch(`/api/admin/payments/${payRes.body.data.paymentId}/verify`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200)
    await request(app)
      .patch(`/api/bookings/${booking.bookingRef}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Refund test' })
      .expect(200)

    const bookingDoc = await mongoose.model('Booking').findOne({ bookingRef: booking.bookingRef })
    await request(app)
      .post(`/api/admin/bookings/${bookingDoc._id}/refund-complete`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ confirmManualRefund: true })
      .expect(200)

    const reopenRes = await request(app)
      .patch(`/api/admin/bookings/${bookingDoc._id}/status`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ status: 'confirmed' })
    expect(reopenRes.status).toBe(409)
  })
})
