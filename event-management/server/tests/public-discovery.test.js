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

describe('Public Discovery API', () => {
  beforeAll(async () => {
    await connectTestDb()
  })

  beforeEach(async () => {
    await clearTestDb()
  })

  afterAll(async () => {
    await disconnectTestDb()
  })

  async function seedEvent(ownerId, overrides = {}) {
    const Event = mongoose.model('Event')
    const unique = `${Date.now()}-${Math.floor(Math.random() * 100000)}`
    return Event.create({
      owner: ownerId,
      organizer: ownerId,
      publicId: overrides.publicId || `pub-${unique}`,
      slug: overrides.slug || `slug-${unique}`,
      title: overrides.title || `Event ${unique}`,
      description: overrides.description || 'Live community gathering.',
      category: overrides.category || 'music',
      tags: overrides.tags || [],
      location: overrides.location || '100 Feet Road, Indiranagar',
      venue: overrides.venue || 'Courtyard Stage',
      city: overrides.city || 'Bengaluru',
      state: overrides.state || 'Karnataka',
      startDate: overrides.startDate || futureIsoDate(10, 18),
      endDate: overrides.endDate || futureIsoDate(10, 22),
      capacity: overrides.capacity ?? 100,
      availableSeats: overrides.availableSeats ?? overrides.capacity ?? 100,
      ticketPrice: overrides.ticketPrice ?? 500,
      advanceAmount: overrides.advanceAmount ?? 200,
      status: overrides.status || 'published',
      approvalStatus: overrides.approvalStatus || 'approved',
      ...(overrides.moderationStatus ? { moderationStatus: overrides.moderationStatus } : {}),
      isFeatured: Boolean(overrides.isFeatured),
    })
  }

  test('filters approved + published/live events, freeOnly, organizer, tags, and sort=popular', async () => {
    const { user: org1 } = await createUserAndToken({
      role: 'organizer',
      name: 'Indigo Stages',
      city: 'Bengaluru',
    })
    const { user: org2 } = await createUserAndToken({
      role: 'organizer',
      name: 'Deccan Folk Guild',
      city: 'Hyderabad',
    })

    await seedEvent(org1._id, {
      title: 'Free Acoustic Circle',
      tags: ['acoustic', 'rooftop'],
      ticketPrice: 0,
      advanceAmount: 0,
      status: 'live',
      capacity: 50,
      availableSeats: 40,
    })
    await seedEvent(org1._id, {
      title: 'Popular Jazz Night',
      tags: ['jazz', 'brass'],
      ticketPrice: 999,
      advanceAmount: 500,
      status: 'published',
      capacity: 100,
      availableSeats: 20,
      isFeatured: true,
    })
    await seedEvent(org2._id, {
      title: 'Hyderabad Poetry Jam',
      city: 'Hyderabad',
      state: 'Telangana',
      ticketPrice: 300,
      advanceAmount: 100,
      status: 'published',
    })
    // Hidden states must never leak to public list
    await seedEvent(org1._id, { title: 'Hidden Draft Event', status: 'draft' })
    await seedEvent(org1._id, { title: 'Hidden Pending Event', approvalStatus: 'pending' })
    await seedEvent(org1._id, { title: 'Hidden Rejected Event', approvalStatus: 'rejected' })
    await seedEvent(org1._id, { title: 'Taken Down Event', moderationStatus: 'taken_down' })

    const allRes = await request(app).get('/api/public/events')
    expect(allRes.status).toBe(200)
    expect(allRes.body.data.map((e) => e.title)).toEqual(
      expect.arrayContaining(['Free Acoustic Circle', 'Popular Jazz Night', 'Hyderabad Poetry Jam']),
    )
    expect(allRes.body.data.map((e) => e.title)).not.toEqual(
      expect.arrayContaining([
        'Hidden Draft Event',
        'Hidden Pending Event',
        'Hidden Rejected Event',
        'Taken Down Event',
      ]),
    )

    const freeRes = await request(app).get('/api/public/events?freeOnly=true')
    expect(freeRes.status).toBe(200)
    expect(freeRes.body.data).toHaveLength(1)
    expect(freeRes.body.data[0].title).toBe('Free Acoustic Circle')

    const orgRes = await request(app).get(`/api/public/events?organizer=${org2._id}`)
    expect(orgRes.status).toBe(200)
    expect(orgRes.body.data).toHaveLength(1)
    expect(orgRes.body.data[0].title).toBe('Hyderabad Poetry Jam')

    const tagRes = await request(app).get('/api/public/events?q=rooftop')
    expect(tagRes.status).toBe(200)
    expect(tagRes.body.data).toHaveLength(1)
    expect(tagRes.body.data[0].title).toBe('Free Acoustic Circle')

    const popularRes = await request(app).get('/api/public/events?sort=popular')
    expect(popularRes.status).toBe(200)
    expect(popularRes.body.data[0].title).toBe('Popular Jazz Night')
    expect(popularRes.body.pagination.total).toBe(3)
  })

  test('GET /api/public/events/:slug resolves by slug or publicId and returns relatedEvents', async () => {
    const { user: org } = await createUserAndToken({ role: 'organizer', name: 'Summit Makers' })
    const primary = await seedEvent(org._id, {
      publicId: 'summit-blr-2027',
      slug: 'india-design-summit-bengaluru',
      title: 'India Design Summit Bengaluru',
      category: 'conference',
      city: 'Bengaluru',
    })
    await seedEvent(org._id, {
      publicId: 'ux-roundtable-blr',
      slug: 'ux-roundtable-bengaluru',
      title: 'UX Roundtable Bengaluru',
      category: 'conference',
      city: 'Bengaluru',
    })
    await seedEvent(org._id, {
      title: 'Pending Related Should Stay Hidden',
      category: 'conference',
      city: 'Bengaluru',
      approvalStatus: 'pending',
    })

    const bySlugRes = await request(app).get(`/api/public/events/${primary.slug}`)
    expect(bySlugRes.status).toBe(200)
    expect(bySlugRes.body.data.title).toBe('India Design Summit Bengaluru')
    expect(bySlugRes.body.data.relatedEvents.map((e) => e.title)).toEqual(['UX Roundtable Bengaluru'])

    const byPublicIdRes = await request(app).get(`/api/public/events/${primary.publicId}`)
    expect(byPublicIdRes.status).toBe(200)
    expect(byPublicIdRes.body.data._id).toBe(primary._id.toString())
  })

  test('GET /api/public/organizers lists approved active organizers without exposing sensitive fields', async () => {
    const { user: approvedOrg } = await createUserAndToken({
      role: 'organizer',
      name: 'Verified Arts Collective',
      organizerStatus: 'approved',
      isActive: true,
    })
    const { user: pendingOrg } = await createUserAndToken({
      role: 'organizer',
      name: 'Pending Collective',
      organizerStatus: 'pending',
      isActive: true,
    })

    await seedEvent(approvedOrg._id, { title: 'Verified Live Show', status: 'published' })
    await seedEvent(pendingOrg._id, { title: 'Pending Org Event', status: 'published' })

    const res = await request(app).get('/api/public/organizers')
    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(1)
    expect(res.body.data[0].name).toBe('Verified Arts Collective')
    expect(res.body.data[0].upcomingEventsCount).toBe(1)
    expect(res.body.data[0].email).toBeUndefined()
    expect(res.body.data[0].phone).toBeUndefined()
    expect(res.body.data[0].password).toBeUndefined()
  })
})
