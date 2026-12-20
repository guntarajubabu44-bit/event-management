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

describe('Admin Console APIs & Audit Logging', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  test('blocks non-admin callers with 403 across all admin console endpoints', async () => {
    const { token: orgToken } = await createUserAndToken({ role: 'organizer' })
    const { token: custToken } = await createUserAndToken({ role: 'customer' })
    const fakeId = new mongoose.Types.ObjectId().toString()

    for (const token of [orgToken, custToken]) {
      await request(app)
        .get('/api/admin/search?q=test')
        .set('Authorization', `Bearer ${token}`)
        .expect(403)
      await request(app)
        .post(`/api/admin/bookings/${fakeId}/force-cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Test' })
        .expect(403)
      await request(app)
        .patch(`/api/admin/bookings/${fakeId}/fraud-flag`)
        .set('Authorization', `Bearer ${token}`)
        .send({ flagged: true })
        .expect(403)
      await request(app)
        .put('/api/admin/finance/settings')
        .set('Authorization', `Bearer ${token}`)
        .send({ commissionPercent: 5, gstPercent: 18 })
        .expect(403)
    }
  })

  test('returns live finance breakdowns and includes the selected end date in payouts and city exports', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer', name: 'Finance Organizer' })
    const { user: customer, token: customerToken } = await createUserAndToken({
      role: 'customer',
      name: 'Finance Customer',
    })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })
    const date = new Date().toISOString().slice(0, 10)
    const paymentDate = new Date(`${date}T18:00:00.000Z`)
    const event = await mongoose.model('Event').create({
      owner: org._id,
      organizer: org._id,
      title: 'Chennai Music Night',
      location: 'Chennai Convention Hall',
      city: 'Chennai',
      state: 'Tamil Nadu',
      category: 'music',
      startDate: new Date(futureIsoDate(12, 19)),
      endDate: new Date(futureIsoDate(12, 22)),
      capacity: 100,
      availableSeats: 98,
      ticketPrice: 500,
      status: 'published',
      publicId: `finance-${Date.now()}`,
    })
    const booking = await mongoose.model('Booking').create({
      bookingRef: `FIN-${Date.now()}`,
      accessTokenHash: 'finance-test-hash',
      customer: customer._id,
      organizer: org._id,
      event: event._id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      quantity: 2,
      subtotal: 925,
      platformFee: 25,
      gstAmount: 50,
      totalAmount: 1000,
      advanceAmount: 1000,
      advancePaid: 800,
      remainingAmount: 200,
      bookingStatus: 'confirmed',
      paymentStatus: 'partially_paid',
    })
    const verifiedPaymentId = `FIN-VER-${Date.now()}`
    const refundedPaymentId = `FIN-REF-${Date.now()}`
    const verifiedReference = `UTR-${Date.now()}-A`
    const refundedReference = `UTR-${Date.now()}-B`
    await mongoose.model('Payment').create([
      {
        paymentId: verifiedPaymentId,
        manualReference: verifiedReference,
        booking: booking._id,
        bookingRef: booking.bookingRef,
        customer: customer._id,
        amount: 500,
        platformCommission: 25,
        method: 'upi',
        status: 'verified',
        createdAt: paymentDate,
      },
      {
        paymentId: refundedPaymentId,
        manualReference: refundedReference,
        booking: booking._id,
        bookingRef: booking.bookingRef,
        customer: customer._id,
        amount: 300,
        refundedAmount: 100,
        method: 'upi',
        status: 'refunded',
        createdAt: paymentDate,
      },
    ])

    const report = await request(app)
      .get(`/api/admin/reports?from=${date}&to=${date}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(report.body.data.monthly).toEqual([{ month: date.slice(0, 7), revenue: 800 }])
    expect(report.body.data.byCity).toEqual([{ city: 'Chennai', revenue: 800 }])
    expect(report.body.data.byCategory).toEqual([{ category: 'music', revenue: 800 }])

    const byCustomer = await request(app)
      .get(`/api/admin/payments?search=${encodeURIComponent(customer.name)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(byCustomer.body.data.map((payment) => payment.paymentId)).toEqual(
      expect.arrayContaining([verifiedPaymentId, refundedPaymentId]),
    )

    const byEvent = await request(app)
      .get(`/api/admin/payments?event=${encodeURIComponent('Chennai Music Night')}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(byEvent.body.data).toHaveLength(2)

    const combinedFilters = await request(app)
      .get(
        `/api/admin/payments?event=${encodeURIComponent('Chennai Music Night')}&search=${encodeURIComponent(refundedReference)}&status=refunded&from=${date}&to=${date}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(combinedFilters.body.data.map((payment) => payment.paymentId)).toEqual([
      refundedPaymentId,
    ])

    const payouts = await request(app)
      .get(`/api/organizer/earnings?from=${date}&to=${date}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(payouts.body.data.summary.grossSales).toBe(800)
    expect(payouts.body.data.summary.refundedAmount).toBe(100)
    expect(payouts.body.data.summary.netEarnings).toBe(650)

    const citiesCsv = await request(app)
      .get(`/api/admin/reports/export?type=cities&from=${date}&to=${date}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(citiesCsv.text).toContain('"City","Gross Revenue INR"')
    expect(citiesCsv.text).toContain('"Chennai","800"')

    const filteredPaymentsCsv = await request(app)
      .get(
        `/api/admin/reports/export?type=payments&event=${encodeURIComponent('Chennai Music Night')}&search=${encodeURIComponent('Finance Customer')}&status=refunded&from=${date}&to=${date}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    expect(filteredPaymentsCsv.text).toContain(refundedPaymentId)
    expect(filteredPaymentsCsv.text).not.toContain(verifiedPaymentId)
    expect(filteredPaymentsCsv.text).toContain('Refunded INR')

    const customerHistory = await request(app)
      .get('/api/payments/history')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200)
    expect(customerHistory.body.data).toHaveLength(2)
  })

  test('moderates event with reason, notifies organizer, and writes AuditLog with IP & user-agent', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer', name: 'Live Guild' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const ev = await mongoose.model('Event').create({
      owner: org._id,
      organizer: org._id,
      title: 'Suspicious Rooftop Rave',
      location: 'HSR Layout',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(7, 20)),
      endDate: new Date(futureIsoDate(7, 23)),
      capacity: 40,
      availableSeats: 40,
      ticketPrice: 750,
      status: 'published',
      approvalStatus: 'pending',
      moderationStatus: 'pending',
      publicId: `rave-${Date.now()}`,
    })

    const res = await request(app)
      .patch(`/api/admin/events/${ev._id}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('User-Agent', 'TicketyAdminBrowser/2.0')
      .set('X-Forwarded-For', '203.0.113.42')
      .send({
        moderationStatus: 'taken_down',
        approvalStatus: 'rejected',
        reason: 'Missing sound & safety permit',
      })

    expect(res.status).toBe(200)
    expect(res.body.data.moderationStatus).toBe('taken_down')
    expect(res.body.data.approvalStatus).toBe('rejected')
    expect(res.body.data.rejectionReason).toBe('Missing sound & safety permit')
    expect(res.body.data.status).toBe('cancelled')

    const orgNotif = await mongoose.model('Notification').findOne({ recipient: org._id })
    expect(orgNotif).toBeTruthy()
    expect(orgNotif.message).toContain('Missing sound & safety permit')

    const audit = await mongoose.model('AuditLog').findOne({
      targetType: 'Event',
      targetId: ev._id.toString(),
      action: 'event.moderation.taken_down',
    })
    expect(audit).toBeTruthy()
    expect(audit.ipAddress).toBe('203.0.113.42')
    expect(audit.userAgent).toBe('TicketyAdminBrowser/2.0')
    expect(audit.details.reason).toBe('Missing sound & safety permit')
  })

  test('supports fraud flags, booking force-cancel, GST/fee settings, and global command-palette search', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer', name: 'Summit Co' })
    const { user: cust } = await createUserAndToken({
      role: 'customer',
      name: 'Riya Sharma',
      email: 'riya.adminsearch@tickety.test',
    })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const ev = await mongoose.model('Event').create({
      owner: org._id,
      organizer: org._id,
      title: 'Chennai FinTech Summit',
      location: 'OMR Trade Centre',
      city: 'Chennai',
      state: 'Tamil Nadu',
      startDate: new Date(futureIsoDate(9, 10)),
      endDate: new Date(futureIsoDate(9, 18)),
      capacity: 100,
      availableSeats: 98,
      ticketPrice: 1200,
      status: 'published',
      publicId: `chennai-fintech-${Date.now()}`,
    })

    const booking = await mongoose.model('Booking').create({
      bookingRef: 'EVT-2027-888123',
      accessTokenHash: 'token-hash-admin-test',
      customer: cust._id,
      organizer: org._id,
      event: ev._id,
      name: cust.name,
      email: cust.email,
      phone: cust.phone,
      quantity: 2,
      totalAmount: 2400,
      advanceAmount: 2400,
      advancePaid: 2400,
      remainingAmount: 0,
      bookingStatus: 'confirmed',
      paymentStatus: 'fully_paid',
    })

    // 1. Flag suspicious booking
    const flagRes = await request(app)
      .patch(`/api/admin/bookings/${booking._id}/fraud-flag`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ flagged: true, reason: 'Multiple velocity failures' })
    expect(flagRes.status).toBe(200)
    expect(flagRes.body.data.fraudFlagged).toBe(true)
    expect(flagRes.body.data.fraudReason).toBe('Multiple velocity failures')

    // 2. Force-cancel booking
    const forceRes = await request(app)
      .post(`/api/admin/bookings/${booking._id}/force-cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Confirmed chargeback fraud' })
    expect(forceRes.status).toBe(200)
    expect(forceRes.body.data.bookingStatus).toBe('cancellation_requested')
    expect(forceRes.body.data.eligibleRefundAmount).toBe(2400)

    // 3. Finance commission + GST + payout schedule settings
    const finRes = await request(app)
      .put('/api/admin/finance/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ commissionPercent: 5, gstPercent: 18, payoutSchedule: 'biweekly' })
    expect(finRes.status).toBe(200)
    expect(finRes.body.data.commissionPercent).toBe(5)
    expect(finRes.body.data.gstPercent).toBe(18)
    expect(finRes.body.data.payoutSchedule).toBe('biweekly')

    // 4. Global search finds matching user, event, and order cleanly
    const searchUser = await request(app)
      .get('/api/admin/search?q=riya.adminsearch')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(searchUser.status).toBe(200)
    expect(searchUser.body.data.users.map((u) => u.email)).toContain(
      'riya.adminsearch@tickety.test',
    )
    expect(searchUser.body.data.orders.map((o) => o.bookingRef)).toContain('EVT-2027-888123')

    const searchEvent = await request(app)
      .get('/api/admin/search?q=Chennai FinTech')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(searchEvent.status).toBe(200)
    expect(searchEvent.body.data.events.map((e) => e.title)).toContain('Chennai FinTech Summit')

    // Verify all admin actions generated audit entries
    const auditActions = await mongoose.model('AuditLog').distinct('action')
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'booking.fraud.flagged',
        'booking.admin.force_cancel',
        'finance.settings.updated',
      ]),
    )
  })

  test('supports admin ticket & QR manager, payment summary/date filtering, dashboard date filters, and safe category deletion', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer', name: 'Fest Org' })
    const { user: cust, token: custToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const usedCat = await mongoose.model('Category').create({
      name: 'Indie Music',
      slug: 'indie-music',
      description: 'Live gigs',
    })
    const unusedCat = await mongoose.model('Category').create({
      name: 'Pop Up',
      slug: 'pop-up',
      description: 'Popups',
    })

    const ev = await mongoose.model('Event').create({
      owner: org._id,
      organizer: org._id,
      title: 'Pune Indie Night',
      category: 'indie-music',
      location: 'Koregaon Park',
      city: 'Pune',
      state: 'Maharashtra',
      startDate: new Date(futureIsoDate(5, 19)),
      endDate: new Date(futureIsoDate(5, 22)),
      capacity: 100,
      availableSeats: 98,
      ticketPrice: 500,
      status: 'published',
      approvalStatus: 'approved',
      moderationStatus: 'approved',
      publicId: `pune-${Date.now()}`,
    })

    const booking = await mongoose.model('Booking').create({
      bookingRef: 'EVT-2027-999111',
      accessTokenHash: 'token-hash-admin-ticket-test',
      event: ev._id,
      organizer: org._id,
      customer: cust._id,
      name: cust.name,
      email: cust.email,
      phone: '9876543210',
      quantity: 1,
      totalAmount: 500,
      advanceAmount: 500,
      advancePaid: 500,
      remainingAmount: 0,
      paymentMethod: 'upi',
      bookingStatus: 'confirmed',
      paymentStatus: 'fully_paid',
    })

    await mongoose.model('Payment').create({
      paymentId: 'PAY-ADM-991',
      booking: booking._id,
      bookingRef: booking.bookingRef,
      customer: cust._id,
      amount: 500,
      method: 'upi',
      status: 'verified',
    })
    await mongoose.model('Payment').create({
      paymentId: 'PAY-ADM-992',
      booking: booking._id,
      bookingRef: booking.bookingRef,
      customer: cust._id,
      amount: 100,
      method: 'cash',
      status: 'failed',
    })

    const ticket = await mongoose.model('Ticket').create({
      ticketCode: 'TCK-ADM-991',
      booking: booking._id,
      event: ev._id,
      customer: cust._id,
      holderName: cust.name,
      holderEmail: cust.email,
      packageName: 'General',
      status: 'valid',
    })

    // Non-admin blocked from admin ticket manager & category delete
    await request(app)
      .get('/api/admin/tickets')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(403)
    await request(app)
      .delete(`/api/admin/categories/${unusedCat._id}`)
      .set('Authorization', `Bearer ${custToken}`)
      .expect(403)

    // Admin lists tickets with summary and signed QR preview
    const tList = await request(app)
      .get('/api/admin/tickets?search=TCK-ADM-991')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(tList.status).toBe(200)
    expect(tList.body.data).toHaveLength(1)
    expect(tList.body.data[0].qrSignature).toBeTruthy()
    expect(tList.body.summary.valid).toBe(1)

    // Admin voids ticket
    const tCancel = await request(app)
      .patch(`/api/admin/tickets/${ticket.ticketCode}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(tCancel.status).toBe(200)
    expect(tCancel.body.data.status).toBe('cancelled')

    // Admin payments summary & date filter
    const today = new Date().toISOString().slice(0, 10)
    const pList = await request(app)
      .get(`/api/admin/payments?from=${today}&to=${today}`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(pList.status).toBe(200)
    expect(pList.body.summary.verifiedAmount).toBe(500)
    const filteredPayments = await request(app)
      .get(
        `/api/admin/payments?search=PAY-ADM-991&method=upi&status=verified&from=${today}&to=${today}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
    expect(filteredPayments.status).toBe(200)
    expect(filteredPayments.body.data.map((payment) => payment.paymentId)).toEqual(['PAY-ADM-991'])
    const paymentCsv = await request(app)
      .get(
        `/api/admin/reports/export?type=payments&search=PAY-ADM-991&method=upi&status=verified&from=${today}&to=${today}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
    expect(paymentCsv.status).toBe(200)
    expect(paymentCsv.text).toContain('PAY-ADM-991')
    expect(paymentCsv.text).not.toContain('PAY-ADM-992')

    // Single payment detail endpoint (403 customer, 200 admin)
    await request(app)
      .get('/api/admin/payments/PAY-ADM-991')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(403)
    const pDetail = await request(app)
      .get('/api/admin/payments/PAY-ADM-991')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(pDetail.status).toBe(200)
    expect(pDetail.body.data.payment.paymentId).toBe('PAY-ADM-991')
    expect(pDetail.body.data.tickets).toHaveLength(1)

    // Dashboard custom from/to filter
    const statsRes = await request(app)
      .get(`/api/stats/dashboard?from=${today}&to=${today}`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(statsRes.status).toBe(200)
    expect(statsRes.body.data.revenue).toBe(500)
    expect(statsRes.body.data.recentPayments).toHaveLength(2)

    // Safe category delete: 409 when used by event, 200 when unused
    await request(app)
      .delete(`/api/admin/categories/${usedCat._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409)
    await request(app)
      .delete(`/api/admin/categories/${unusedCat._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
  })

  test("supports Today's Specials, public offers, order fulfillment tracking, customer suggestions, and admin feedback responses", async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer', name: 'Live Guild' })
    const { user: cust, token: custToken } = await createUserAndToken({ role: 'customer' })
    const { token: adminToken } = await createUserAndToken({ role: 'admin' })

    const ev = await mongoose.model('Event').create({
      owner: org._id,
      organizer: org._id,
      title: 'Bangalore Midnight Comedy',
      location: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: new Date(futureIsoDate(4, 21)),
      endDate: new Date(futureIsoDate(4, 23)),
      capacity: 120,
      availableSeats: 118,
      ticketPrice: 1000,
      status: 'published',
      approvalStatus: 'approved',
      moderationStatus: 'approved',
      publicId: `blr-comedy-${Date.now()}`,
    })

    // Non-admin blocked from marking specials
    await request(app)
      .patch(`/api/admin/events/${ev._id}/special`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ isFeatured: true, specialDiscountPercent: 25 })
      .expect(403)

    // Admin marks event as Today's Special with 25% discount
    const spRes = await request(app)
      .patch(`/api/admin/events/${ev._id}/special`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        isFeatured: true,
        specialDiscountPercent: 25,
        specialOfferLabel: '25% Flash Special',
      })
    expect(spRes.status).toBe(200)
    expect(spRes.body.data.isFeatured).toBe(true)

    const publicSpecials = await request(app).get('/api/public/events/specials')
    expect(publicSpecials.status).toBe(200)
    expect(publicSpecials.body.data).toHaveLength(1)
    expect(publicSpecials.body.data[0].discountedPrice).toBe(750)

    // Public active offers list
    await mongoose.model('Coupon').create({
      code: 'SPECIAL20',
      discountType: 'percentage',
      discountValue: 20,
      startsAt: new Date(Date.now() - 86400000),
      expiresAt: new Date(Date.now() + 7 * 86400000),
      active: true,
    })
    const offersRes = await request(app).get('/api/public/coupons')
    expect(offersRes.status).toBe(200)
    expect(offersRes.body.data.map((c) => c.code)).toContain('SPECIAL20')

    // Order fulfillment workflow + RBAC
    const booking = await mongoose.model('Booking').create({
      bookingRef: 'EVT-2027-445566',
      accessTokenHash: 'token-hash-fulfill-test',
      event: ev._id,
      organizer: org._id,
      customer: cust._id,
      name: cust.name,
      email: cust.email,
      phone: '9876543210',
      quantity: 2,
      totalAmount: 2000,
      advanceAmount: 2000,
      advancePaid: 2000,
      remainingAmount: 0,
      bookingStatus: 'confirmed',
      fulfillmentStatus: 'new_order',
      paymentStatus: 'fully_paid',
    })

    await request(app)
      .patch(`/api/admin/bookings/${booking._id}/fulfillment`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ fulfillmentStatus: 'accepted' })
      .expect(403)

    const stepRes = await request(app)
      .patch(`/api/admin/bookings/${booking._id}/fulfillment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fulfillmentStatus: 'preparing', note: 'Passes queued at box office' })
    expect(stepRes.status).toBe(200)
    expect(stepRes.body.data.fulfillmentStatus).toBe('preparing')
    expect(stepRes.body.data.fulfillmentHistory.at(-1).status).toBe('preparing')

    // Review rating filter + admin response + customer suggestions
    const review = await mongoose.model('Review').create({
      event: ev._id,
      booking: booking._id,
      customer: cust._id,
      rating: 4.7,
      comment: 'Amazing lineup and super smooth check-in process!',
      status: 'approved',
    })

    const filteredReviews = await request(app)
      .get('/api/admin/reviews?rating=5')
      .set('Authorization', `Bearer ${adminToken}`)
    expect(filteredReviews.status).toBe(200)
    expect(filteredReviews.body.data.map((item) => String(item._id))).toContain(String(review._id))
    expect(filteredReviews.body.ratingStats.averageRating).toBe(4.7)
    expect(filteredReviews.body.ratingStats.positiveReviews).toBe(1)
    expect(filteredReviews.body.ratingStats.distribution[5]).toBe(1)

    const replyRes = await request(app)
      .patch(`/api/admin/reviews/${review._id}/respond`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminResponse: 'Thank you for attending! See you at the next show.' })
    expect(replyRes.status).toBe(200)
    expect(replyRes.body.data.adminResponse).toContain('Thank you for attending')
    expect(
      await mongoose.model('Notification').countDocuments({
        recipient: cust._id,
        title: 'Admin replied to your feedback',
      }),
    ).toBe(1)
    const lockedReview = {
      experienceRating: 5,
      venueRating: 5,
      organizationRating: 5,
      title: 'Updated review title',
      description: 'Updated review description with enough detail.',
    }
    await request(app)
      .patch(`/api/reviews/my/${review._id}`)
      .set('Authorization', `Bearer ${custToken}`)
      .send(lockedReview)
      .expect(409)
    await request(app)
      .delete(`/api/reviews/my/${review._id}`)
      .set('Authorization', `Bearer ${custToken}`)
      .expect(409)

    const sugRes = await request(app)
      .post('/api/contact')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        kind: 'suggestion',
        name: cust.name,
        email: cust.email,
        subject: 'Weekend Matinee',
        message: 'Would love Sunday afternoon standup specials in Bengaluru!',
      })
    expect(sugRes.status).toBe(201)

    const myFb = await request(app)
      .get('/api/reviews/my')
      .set('Authorization', `Bearer ${custToken}`)
    expect(myFb.status).toBe(200)
    expect(myFb.body.data.reviews[0].adminResponse).toContain('Thank you')
    expect(myFb.body.data.suggestions).toHaveLength(1)
  })
})
