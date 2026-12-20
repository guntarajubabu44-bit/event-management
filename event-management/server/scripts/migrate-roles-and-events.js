require('dotenv').config()
const { randomUUID } = require('crypto')
const mongoose = require('mongoose')
const { connectDb } = require('../src/shared/config/db')
const { User } = require('../src/modules/users/model')
const { Event, TicketType } = require('../src/modules/events/model')

const VALID_ROLES = new Set(['customer', 'organizer', 'staff', 'admin'])

function toSlug(title = 'event', id = '') {
  const base = String(title)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  const suffix = String(id).slice(-6).toLowerCase() || randomUUID().slice(0, 6)
  return `${base || 'event'}-${suffix}`
}

async function migrateUserRolesAndStatus() {
  const ownerIds = new Set((await Event.distinct('owner')).filter(Boolean).map((id) => String(id)))
  const users = await User.collection.find({}).toArray()
  let updated = 0

  for (const user of users) {
    const inferredRole = VALID_ROLES.has(user.role)
      ? user.role
      : ownerIds.has(String(user._id))
        ? 'organizer'
        : 'customer'
    const inferredActive = user.status === 'suspended' ? false : user.isActive !== false
    const inferredStatus = inferredActive ? 'active' : 'suspended'

    const setFields = {}
    if (user.role !== inferredRole) setFields.role = inferredRole
    if (user.isActive !== inferredActive) setFields.isActive = inferredActive
    if (user.status !== inferredStatus) setFields.status = inferredStatus
    if (inferredRole === 'customer' && !user.customerId) {
      setFields.customerId = `CUS-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`
    }
    if (Object.keys(setFields).length > 0) {
      await User.collection.updateOne({ _id: user._id }, { $set: setFields })
      updated += 1
    }
  }

  return { scanned: users.length, updated }
}

async function migrateEventsAndTicketTypes() {
  const events = await Event.collection.find({}).toArray()
  let updatedEvents = 0
  let backfilledTicketTypes = 0

  for (const event of events) {
    const nextOrganizer = event.organizer || event.owner
    const nextOwner = event.owner || event.organizer
    const nextCoverImage = event.coverImage || event.featuredImage || event.images?.[0] || ''
    const nextFeaturedImage = event.featuredImage || nextCoverImage
    const nextSlug = (event.slug || event.publicId || toSlug(event.title, event._id)).toLowerCase()
    const nextTags = Array.isArray(event.tags) ? event.tags : []
    const nextApprovalStatus = event.approvalStatus
      ? event.approvalStatus
      : event.moderationStatus === 'taken_down'
        ? 'rejected'
        : event.moderationStatus === 'pending'
          ? 'pending'
          : 'approved'

    const patch = {}
    if (!event.organizer && nextOrganizer) patch.organizer = nextOrganizer
    if (!event.owner && nextOwner) patch.owner = nextOwner
    if (event.coverImage !== nextCoverImage) patch.coverImage = nextCoverImage
    if (event.featuredImage !== nextFeaturedImage) patch.featuredImage = nextFeaturedImage
    if (!event.slug) patch.slug = nextSlug
    if (!Array.isArray(event.tags)) patch.tags = nextTags
    if (!event.approvalStatus) patch.approvalStatus = nextApprovalStatus

    if (Object.keys(patch).length > 0) {
      await Event.collection.updateOne({ _id: event._id }, { $set: patch })
      updatedEvents += 1
    }

    const existingTypes = await TicketType.countDocuments({ event: event._id })
    if (existingTypes === 0) {
      if (Array.isArray(event.packages) && event.packages.length > 0) {
        await TicketType.insertMany(
          event.packages.map((pkg, idx) => ({
            event: event._id,
            name: pkg.name,
            description: pkg.description || '',
            price: Number(pkg.price || 0),
            advanceAmount: Number(pkg.advanceAmount || 0),
            earlyBirdPrice:
              pkg.earlyBirdPrice !== null &&
              pkg.earlyBirdPrice !== undefined &&
              pkg.earlyBirdPrice !== ''
                ? Number(pkg.earlyBirdPrice)
                : null,
            earlyBirdEndsAt: pkg.earlyBirdEndsAt ? new Date(pkg.earlyBirdEndsAt) : null,
            capacity: pkg.capacity ? Number(pkg.capacity) : Number(event.capacity || 1),
            availableSeats: pkg.capacity
              ? Number(pkg.capacity)
              : Number(event.availableSeats ?? event.capacity ?? 1),
            soldCount: 0,
            sortOrder: idx,
            isActive: true,
          })),
        )
        backfilledTicketTypes += event.packages.length
      } else {
        const cap = Math.max(1, Number(event.capacity || 1))
        const avail = Math.max(0, Number(event.availableSeats ?? cap))
        await TicketType.create({
          event: event._id,
          name: 'General Admission',
          description: event.venue ? `Access at ${event.venue}` : '',
          price: Number(event.ticketPrice || 0),
          advanceAmount: Number(event.advanceAmount || 0),
          capacity: cap,
          availableSeats: avail,
          soldCount: Math.max(0, cap - avail),
          sortOrder: 0,
          isActive: true,
        })
        backfilledTicketTypes += 1
      }
    }
  }

  return { scannedEvents: events.length, updatedEvents, backfilledTicketTypes }
}

async function runMigration() {
  const users = await migrateUserRolesAndStatus()
  const events = await migrateEventsAndTicketTypes()
  return { users, events }
}

if (require.main === module) {
  connectDb()
    .then(runMigration)
    .then((summary) => {
      console.log('Migration complete:', JSON.stringify(summary))
      return mongoose.disconnect()
    })
    .catch(async (error) => {
      console.error('Migration failed:', error)
      await mongoose.disconnect().catch(() => {})
      process.exit(1)
    })
}

module.exports = {
  migrateUserRolesAndStatus,
  migrateEventsAndTicketTypes,
  runMigration,
}
