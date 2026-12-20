require('dotenv').config()
const { createHash, randomBytes } = require('crypto')
const mongoose = require('mongoose')
require('../server')

const defaultCategories = [
  'wedding', 'birthday', 'engagement', 'corporate', 'conference', 'seminar',
  'concert', 'cultural', 'college', 'festival', 'baby_shower', 'anniversary',
  'private_party', 'sports', 'workshop', 'meetup', 'housewarming', 'other',
].map((slug, sortOrder) => ({
  name: slug.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
  slug,
  sortOrder,
  isActive: true,
}))

function futureDate(daysFromNow, hours = 18) {
  const date = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000)
  date.setUTCHours(hours - 5, 30, 0, 0)
  return date
}

async function upsertUser(User, data) {
  let user = await User.findOne({ email: data.email })
  if (!user) {
    user = new User(data)
  } else {
    Object.assign(user, data)
  }
  await user.save()
  return user
}

async function seedDemoData({ reset = false } = {}) {
  const User = mongoose.model('User')
  const Event = mongoose.model('Event')
  const Attendee = mongoose.model('Attendee')
  const Booking = mongoose.model('Booking')
  const Payment = mongoose.model('Payment')
  const Category = mongoose.model('Category')
  const Coupon = mongoose.model('Coupon')
  const Review = mongoose.model('Review')
  const ContactMessage = mongoose.model('ContactMessage')
  const PlatformSettings = mongoose.model('PlatformSettings')
  const SiteContent = mongoose.model('SiteContent')

  if (reset) {
    await Promise.all([
      User.deleteMany({}),
      Event.deleteMany({}),
      Attendee.deleteMany({}),
      Booking.deleteMany({}),
      Payment.deleteMany({}),
      Category.deleteMany({}),
      Coupon.deleteMany({}),
      Review.deleteMany({}),
      ContactMessage.deleteMany({}),
      PlatformSettings.deleteMany({}),
      SiteContent.deleteMany({}),
    ])
  }

  await Category.bulkWrite(
    defaultCategories.map((category) => ({
      updateOne: {
        filter: { slug: category.slug },
        update: { $setOnInsert: category },
        upsert: true,
      },
    })),
  )

  const demoPassword = process.env.SEED_DEMO_PASSWORD || 'DemoPass123!'

  const admin = await upsertUser(User, {
    name: 'Aarav Mehta',
    email: 'admin@tickety.app',
    password: demoPassword,
    phone: '9000000001',
    state: 'Maharashtra',
    city: 'Mumbai',
    role: 'admin',
    organizerStatus: 'approved',
    isActive: true,
    emailVerified: true,
  })

  const organizer = await upsertUser(User, {
    name: 'Priya Sharma',
    email: 'organizer@tickety.app',
    password: demoPassword,
    phone: '9000000002',
    state: 'Telangana',
    city: 'Hyderabad',
    role: 'organizer',
    organizerStatus: 'approved',
    isActive: true,
    emailVerified: true,
    paymentAccounts: [
      {
        provider: 'upi',
        label: 'Tickety Demo UPI',
        value: 'tickety.demo@upi',
        details: 'Primary organizer UPI',
        enabled: true,
      },
    ],
  })

  const pendingOrganizer = await upsertUser(User, {
    name: 'Rohan Verma',
    email: 'pending-organizer@tickety.app',
    password: demoPassword,
    phone: '9000000003',
    state: 'Karnataka',
    city: 'Bengaluru',
    role: 'organizer',
    organizerStatus: 'pending',
    isActive: true,
    emailVerified: true,
  })

  const customer = await upsertUser(User, {
    name: 'Ananya Nair',
    email: 'customer@tickety.app',
    password: demoPassword,
    phone: '9000000004',
    state: 'Kerala',
    city: 'Kochi',
    role: 'customer',
    organizerStatus: 'approved',
    isActive: true,
    emailVerified: true,
  })

  await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: { commissionPercent: 5, updatedBy: admin._id } },
    { upsert: true, new: true },
  )

  await SiteContent.findOneAndUpdate(
    { key: 'public' },
    {
      $setOnInsert: {
        heroKicker: 'YOUR NEXT GREAT EVENT STARTS HERE',
        heroTitle: 'Plan. Book. Celebrate.',
        heroSubtitle: 'Discover and book unforgettable events across India. Find your city, choose your moment, and make plans worth looking forward to.',
        supportEmail: 'support@tickety.app',
        announcement: '',
      },
    },
    { upsert: true, new: true },
  )

  const eventDefinitions = [
    {
      publicId: 'demo-sufi-night-hyderabad',
      owner: organizer._id,
      title: 'Deccan Sufi & Acoustic Night',
      description: 'An evening of live Sufi and acoustic performances under the stars in Hyderabad.',
      category: 'concert',
      location: 'Hitech City Main Rd, Madhapur',
      venue: 'Shilpakala Vedika',
      venues: ['Shilpakala Vedika', 'Gachibowli Amphitheatre'],
      city: 'Hyderabad',
      state: 'Telangana',
      startDate: futureDate(30, 18),
      endDate: futureDate(30, 22),
      capacity: 120,
      availableSeats: 118,
      ticketPrice: 1500,
      advanceAmount: 500,
      packages: [
        { name: 'Silver Pass', description: 'General seating access', price: 1500, advanceAmount: 500 },
        { name: 'VIP Lounge', description: 'Front-row seating and refreshments', price: 3000, advanceAmount: 1000 },
      ],
      services: [
        { name: 'Valet Parking', description: 'Priority gate parking', price: 250 },
      ],
      status: 'published',
      isFeatured: true,
      termsAndConditions: 'Gates open 45 minutes prior to start time.',
      cancellationPolicy: 'Full refund available up to 48 hours before the event.',
    },
    {
      publicId: 'demo-tech-summit-bengaluru',
      owner: organizer._id,
      title: 'India Product & Design Summit',
      description: 'Two days of product engineering talks, design workshops, and networking.',
      category: 'conference',
      location: 'Hosur Road, Lakkasandra',
      venue: 'NIMHANS Convention Centre',
      venues: ['NIMHANS Convention Centre'],
      city: 'Bengaluru',
      state: 'Karnataka',
      startDate: futureDate(45, 10),
      endDate: futureDate(46, 17),
      capacity: 200,
      availableSeats: 200,
      ticketPrice: 2000,
      advanceAmount: 1000,
      status: 'published',
      isFeatured: false,
      termsAndConditions: 'Carry a valid government photo ID for badge pickup.',
      cancellationPolicy: 'Cancellations permitted up to 7 days before the summit.',
    },
    {
      publicId: 'demo-community-meetup-pune',
      owner: organizer._id,
      title: 'Sunday Creators Coffee Meetup',
      description: 'Free community coffee and showcase for local artists and builders.',
      category: 'meetup',
      location: 'Lane 7, Koregaon Park',
      venue: 'Koregaon Park Studio',
      venues: ['Koregaon Park Studio'],
      city: 'Pune',
      state: 'Maharashtra',
      startDate: futureDate(15, 11),
      endDate: futureDate(15, 14),
      capacity: 50,
      availableSeats: 50,
      ticketPrice: 0,
      advanceAmount: 0,
      status: 'published',
      isFeatured: false,
    },
    {
      publicId: 'demo-heritage-wedding-draft',
      owner: organizer._id,
      title: 'Royal Udaipur Courtyard Showcase',
      description: 'Curated destination wedding decor and hospitality showcase.',
      category: 'wedding',
      location: 'Lake Pichola',
      venue: 'Jagmandir Courtyard',
      venues: ['Jagmandir Courtyard'],
      city: 'Udaipur',
      state: 'Rajasthan',
      startDate: futureDate(60, 17),
      endDate: futureDate(61, 22),
      capacity: 80,
      availableSeats: 80,
      ticketPrice: 5000,
      advanceAmount: 1500,
      status: 'draft',
    },
  ]

  const events = {}
  for (const eventDef of eventDefinitions) {
    const event = await Event.findOneAndUpdate(
      { publicId: eventDef.publicId },
      { $set: eventDef },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    )
    events[eventDef.publicId] = event
  }

  const sufiEvent = events['demo-sufi-night-hyderabad']

  await Coupon.findOneAndUpdate(
    { code: 'WELCOME10' },
    {
      $setOnInsert: {
        code: 'WELCOME10',
        discountType: 'percentage',
        discountValue: 10,
        minimumAmount: 500,
        maximumDiscount: 500,
        startsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
        usageLimit: 100,
        usedCount: 0,
        active: true,
      },
    },
    { upsert: true, new: true },
  )

  await Attendee.findOneAndUpdate(
    { event: sufiEvent._id, email: customer.email },
    {
      $setOnInsert: {
        owner: organizer._id,
        event: sufiEvent._id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        rsvpStatus: 'confirmed',
        checkedIn: false,
      },
    },
    { upsert: true, new: true },
  )

  const year = new Date().getFullYear()
  const confirmedRef = `EVT-${year}-900001`
  const completedRef = `EVT-${year}-900002`

  const accessHash = () => createHash('sha256').update(randomBytes(24).toString('hex')).digest('hex')

  const confirmedBooking = await Booking.findOneAndUpdate(
    { bookingRef: confirmedRef },
    {
      $setOnInsert: {
        bookingRef: confirmedRef,
        accessTokenHash: accessHash(),
        customer: customer._id,
        organizer: organizer._id,
        event: sufiEvent._id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 2,
        eventDate: sufiEvent.startDate,
        venue: sufiEvent.venue,
        packageName: 'Silver Pass',
        packagePrice: 1500,
        totalAmount: 3000,
        advanceAmount: 1000,
        advancePaid: 1000,
        remainingAmount: 2000,
        bookingStatus: 'confirmed',
        paymentStatus: 'partially_paid',
        paymentMethod: 'upi',
      },
    },
    { upsert: true, new: true },
  )

  await Payment.findOneAndUpdate(
    { paymentId: 'PAY-DEMO-900001' },
    {
      $setOnInsert: {
        paymentId: 'PAY-DEMO-900001',
        booking: confirmedBooking._id,
        bookingRef: confirmedBooking.bookingRef,
        customer: customer._id,
        amount: 1000,
        platformCommission: 50,
        organizerNetAmount: 950,
        method: 'upi',
        status: 'verified',
        gatewayReference: 'UPI-DEMO-100001',
        verifiedBy: organizer._id,
        verifiedAt: new Date(),
      },
    },
    { upsert: true, new: true },
  )

  const completedBooking = await Booking.findOneAndUpdate(
    { bookingRef: completedRef },
    {
      $setOnInsert: {
        bookingRef: completedRef,
        accessTokenHash: accessHash(),
        customer: customer._id,
        organizer: organizer._id,
        event: sufiEvent._id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        quantity: 1,
        eventDate: futureDate(31, 18),
        venue: sufiEvent.venue,
        packageName: 'Silver Pass',
        packagePrice: 1500,
        totalAmount: 1500,
        advanceAmount: 500,
        advancePaid: 1500,
        remainingAmount: 0,
        bookingStatus: 'completed',
        paymentStatus: 'fully_paid',
        paymentMethod: 'upi',
      },
    },
    { upsert: true, new: true },
  )

  await Payment.findOneAndUpdate(
    { paymentId: 'PAY-DEMO-900002' },
    {
      $setOnInsert: {
        paymentId: 'PAY-DEMO-900002',
        booking: completedBooking._id,
        bookingRef: completedBooking.bookingRef,
        customer: customer._id,
        amount: 1500,
        platformCommission: 75,
        organizerNetAmount: 1425,
        method: 'upi',
        status: 'verified',
        gatewayReference: 'UPI-DEMO-100002',
        verifiedBy: organizer._id,
        verifiedAt: new Date(),
      },
    },
    { upsert: true, new: true },
  )

  await Review.findOneAndUpdate(
    { booking: completedBooking._id },
    {
      $setOnInsert: {
        event: sufiEvent._id,
        booking: completedBooking._id,
        customer: customer._id,
        rating: 5,
        comment: 'Well-organized acoustic evening with seamless entry and helpful venue staff.',
        status: 'pending',
      },
    },
    { upsert: true, new: true },
  )

  const existingInquiry = await ContactMessage.exists({ email: 'customer@tickety.app', subject: 'Group discount inquiry' })
  if (!existingInquiry) {
    await ContactMessage.create({
      kind: 'inquiry',
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      subject: 'Group discount inquiry',
      message: 'Do you offer corporate group pricing for bookings larger than 10 seats?',
      status: 'new',
    })
  }

  return {
    admin,
    organizer,
    pendingOrganizer,
    customer,
    events,
    bookings: { confirmedBooking, completedBooking },
  }
}

if (require.main === module) {
  const reset = process.argv.includes('--reset')
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/event-management'
  mongoose
    .connect(uri)
    .then(async () => {
      const result = await seedDemoData({ reset })
      process.stdout.write(
        `Seeded demo data: admin=${result.admin.email}, organizer=${result.organizer.email}, pendingOrganizer=${result.pendingOrganizer.email}, customer=${result.customer.email}, events=${Object.keys(result.events).length}\n`,
      )
      await mongoose.disconnect()
    })
    .catch(async (error) => {
      process.stderr.write(`Seed failed: ${error.message}\n`)
      if (mongoose.connection.readyState) await mongoose.disconnect()
      process.exitCode = 1
    })
}

module.exports = { seedDemoData }
