const mongoose = require('mongoose')

const eventSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    title: {
      type: String,
      required() {
        return this.status !== 'draft'
      },
      trim: true,
      maxlength: 120,
      validate: {
        validator(value) {
          return this.status === 'draft' || (typeof value === 'string' && value.length >= 3)
        },
        message: 'Title must be at least 3 characters.',
      },
    },
    description: { type: String, maxlength: 5000 },
    category: { type: String, default: 'other', trim: true, lowercase: true },
    eventType: { type: String, trim: true, default: '' },
    location: {
      type: String,
      required() {
        return this.status !== 'draft'
      },
      trim: true,
    },
    venue: { type: String, trim: true, maxlength: 160 },
    city: { type: String, trim: true, maxlength: 80, index: true },
    state: { type: String, trim: true, maxlength: 80, index: true },
    startDate: {
      type: Date,
      required() {
        return this.status !== 'draft'
      },
    },
    endDate: {
      type: Date,
      required() {
        return this.status !== 'draft'
      },
    },
    unavailableDates: { type: [Date], default: [] },
    capacity: {
      type: Number,
      required() {
        return this.status !== 'draft'
      },
      validate: {
        validator(value) {
          return this.status === 'draft' || value >= 1
        },
        message: 'Capacity must be at least 1.',
      },
    },
    availableSeats: { type: Number, required: true, min: 0, default: 0 },
    ticketPrice: { type: Number, default: 0, min: 0 },
    advanceAmount: { type: Number, default: 0, min: 0 },
    images: { type: [String], default: [] },
    videos: { type: [String], default: [] },
    venues: { type: [String], default: [] },
    packages: [
      {
        name: { type: String, required: true, trim: true, maxlength: 100 },
        description: { type: String, maxlength: 500, default: '' },
        price: { type: Number, min: 0, required: true },
        advanceAmount: { type: Number, min: 0, default: 0 },
        earlyBirdPrice: { type: Number, min: 0, default: null },
        earlyBirdEndsAt: { type: Date, default: null },
        capacity: { type: Number, min: 0, default: null },
      },
    ],
    services: [
      {
        name: { type: String, required: true, trim: true, maxlength: 100 },
        description: { type: String, maxlength: 500, default: '' },
        price: { type: Number, min: 0, required: true },
      },
    ],
    featuredImage: { type: String, default: '' },
    coverImage: { type: String, default: '' },
    tags: { type: [String], default: [] },
    termsAndConditions: { type: String, maxlength: 5000, default: '' },
    cancellationPolicy: { type: String, maxlength: 3000, default: '' },
    refundPolicyRule: {
      allowCancellation: { type: Boolean, default: true },
      refundableUntilHours: { type: Number, min: 0, max: 720, default: 24 },
      refundPercent: { type: Number, min: 0, max: 100, default: 100 },
      nonRefundableAfterCutoff: { type: Boolean, default: true },
    },
    isFeatured: { type: Boolean, default: false },
    specialDiscountPercent: { type: Number, min: 0, max: 90, default: 0 },
    specialOfferLabel: { type: String, trim: true, maxlength: 80, default: '' },
    requiresApproval: { type: Boolean, default: false },
    approvalStatus: {
      type: String,
      enum: ['draft', 'pending', 'approved', 'rejected'],
      default: 'approved',
      index: true,
    },
    moderationStatus: {
      type: String,
      enum: ['approved', 'pending', 'taken_down'],
      default: 'approved',
      index: true,
    },
    rejectionReason: { type: String, trim: true, maxlength: 500, default: '' },
    status: {
      type: String,
      enum: ['draft', 'published', 'live', 'ongoing', 'completed', 'cancelled', 'archived'],
      default: 'draft',
    },
    publicId: { type: String, unique: true, sparse: true },
    slug: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
  },
  { timestamps: true },
)

eventSchema.index({ title: 'text', description: 'text', location: 'text', city: 'text' })
eventSchema.index({ status: 1, startDate: 1, city: 1 })
eventSchema.index({ status: 1, moderationStatus: 1, startDate: 1 })
eventSchema.index({ status: 1, moderationStatus: 1, startDate: 1, city: 1 })
eventSchema.index({ status: 1, category: 1, startDate: 1 })
eventSchema.index({ owner: 1, status: 1, createdAt: -1 })

eventSchema.pre('validate', function syncEventAliases() {
  if (!this.organizer && this.owner) this.organizer = this.owner
  if (!this.owner && this.organizer) this.owner = this.organizer

  if (!this.coverImage && this.featuredImage) this.coverImage = this.featuredImage
  if (!this.featuredImage && this.coverImage) this.featuredImage = this.coverImage

  if (!this.slug && this.publicId) {
    this.slug = String(this.publicId).trim().toLowerCase()
  }

  if (this.isModified('moderationStatus') && !this.isModified('approvalStatus')) {
    if (this.moderationStatus === 'taken_down') this.approvalStatus = 'rejected'
    else if (this.moderationStatus === 'pending') this.approvalStatus = 'pending'
    else this.approvalStatus = 'approved'
  } else if (this.isModified('approvalStatus') && !this.isModified('moderationStatus')) {
    if (this.approvalStatus === 'rejected') this.moderationStatus = 'taken_down'
    else if (this.approvalStatus === 'pending') this.moderationStatus = 'pending'
    else if (this.approvalStatus === 'approved') this.moderationStatus = 'approved'
  }
})

const ticketTypeSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, maxlength: 500, default: '' },
    price: { type: Number, min: 0, required: true },
    advanceAmount: { type: Number, min: 0, default: 0 },
    earlyBirdPrice: { type: Number, min: 0, default: null },
    earlyBirdEndsAt: { type: Date, default: null },
    capacity: { type: Number, min: 1 },
    availableSeats: { type: Number, min: 0 },
    heldCount: { type: Number, min: 0, default: 0 },
    soldCount: { type: Number, min: 0, default: 0 },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
)
ticketTypeSchema.index({ event: 1, sortOrder: 1 })

const waitlistSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    quantity: { type: Number, min: 1, max: 10, default: 1 },
    status: {
      type: String,
      enum: ['waiting', 'notified', 'converted', 'cancelled'],
      default: 'waiting',
    },
    notifiedAt: { type: Date, default: null },
  },
  { timestamps: true },
)
waitlistSchema.index({ event: 1, email: 1 }, { unique: true })
waitlistSchema.index({ event: 1, status: 1, createdAt: 1 })

const Event = mongoose.models.Event || mongoose.model('Event', eventSchema)
const TicketType = mongoose.models.TicketType || mongoose.model('TicketType', ticketTypeSchema)
const Waitlist = mongoose.models.Waitlist || mongoose.model('Waitlist', waitlistSchema)

module.exports = { Event, TicketType, Waitlist }
