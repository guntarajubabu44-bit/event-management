const mongoose = require('mongoose')

const reviewSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    experienceRating: { type: Number, min: 1, max: 5, default: null },
    venueRating: { type: Number, min: 1, max: 5, default: null },
    organizationRating: { type: Number, min: 1, max: 5, default: null },
    title: { type: String, trim: true, maxlength: 120, default: '' },
    description: { type: String, trim: true, maxlength: 1500, default: '' },
    comment: { type: String, required: true, trim: true, maxlength: 1500 },
    photos: { type: [String], default: [] },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    adminResponse: { type: String, trim: true, maxlength: 1500, default: '' },
    respondedAt: { type: Date, default: null },
    respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
)
reviewSchema.index({ event: 1, status: 1, createdAt: -1 })
reviewSchema.index({ status: 1, createdAt: -1 })

const siteContentSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'public', unique: true },
    heroKicker: { type: String, maxlength: 80, default: 'YOUR NEXT GREAT EVENT STARTS HERE' },
    heroTitle: { type: String, maxlength: 100, default: 'Plan. Book. Celebrate.' },
    heroSubtitle: {
      type: String,
      maxlength: 300,
      default:
        'Discover and book unforgettable events across India. Find your city, choose your moment, and make plans worth looking forward to.',
    },
    supportEmail: { type: String, maxlength: 120, default: 'support@tickety.app' },
    announcement: { type: String, maxlength: 180, default: '' },
  },
  { timestamps: true },
)

const platformSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'platform', unique: true },
    commissionPercent: { type: Number, min: 0, max: 50, default: 0 },
    gstPercent: { type: Number, min: 0, max: 50, default: 18 },
    payoutSchedule: {
      type: String,
      enum: ['daily', 'weekly', 'biweekly', 'monthly'],
      default: 'weekly',
    },
    emailConfig: {
      enabled: { type: Boolean, default: false },
      provider: { type: String, enum: ['gmail', 'smtp'], default: 'gmail' },
      host: { type: String, trim: true, maxlength: 160, default: 'smtp.gmail.com' },
      port: { type: Number, min: 1, max: 65535, default: 587 },
      secure: { type: Boolean, default: false },
      user: { type: String, trim: true, maxlength: 160, default: '' },
      passwordEncrypted: { type: String, default: '', select: false },
      from: { type: String, trim: true, maxlength: 180, default: '' },
      updatedAt: { type: Date, default: null },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

const contactMessageSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ['inquiry', 'complaint', 'suggestion'],
      default: 'inquiry',
      index: true,
    },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
    referenceId: { type: String, trim: true, default: undefined },
    category: {
      type: String,
      enum: ['events', 'booking', 'payments', 'accessibility', 'feature_request', 'other'],
      default: 'other',
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, maxlength: 20 },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 3000 },
    status: {
      type: String,
      enum: ['new', 'pending', 'in_review', 'accepted', 'rejected', 'resolved'],
      default: 'new',
      index: true,
    },
    adminNote: { type: String, trim: true, maxlength: 2000, default: '' },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true },
)
contactMessageSchema.index({ referenceId: 1 }, { unique: true, sparse: true })
contactMessageSchema.index({ status: 1, kind: 1, createdAt: -1 })

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, maxlength: 240, default: '' },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
)
categorySchema.index({ isActive: 1, sortOrder: 1, name: 1 })

const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9_-]{3,32}$/,
    },
    discountType: { type: String, enum: ['percentage', 'fixed'], required: true },
    discountValue: { type: Number, required: true, min: 0.01 },
    minimumAmount: { type: Number, default: 0, min: 0 },
    maximumDiscount: { type: Number, default: 0, min: 0 },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    usageLimit: { type: Number, default: 0, min: 0 },
    usedCount: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
  },
  { timestamps: true },
)
couponSchema.index({ active: 1, expiresAt: 1 })
couponSchema.index({ owner: 1, createdAt: -1 })

const citySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
)
citySchema.index({ isActive: 1, sortOrder: 1, name: 1 })

const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorRole: { type: String, default: 'system' },
    action: { type: String, required: true, trim: true },
    targetType: { type: String, required: true, trim: true },
    targetId: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
)
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 })
auditLogSchema.index({ createdAt: -1 })

const Review = mongoose.models.Review || mongoose.model('Review', reviewSchema)
const SiteContent = mongoose.models.SiteContent || mongoose.model('SiteContent', siteContentSchema)
const PlatformSettings =
  mongoose.models.PlatformSettings || mongoose.model('PlatformSettings', platformSettingsSchema)
const ContactMessage =
  mongoose.models.ContactMessage || mongoose.model('ContactMessage', contactMessageSchema)
const Category = mongoose.models.Category || mongoose.model('Category', categorySchema)
const City = mongoose.models.City || mongoose.model('City', citySchema)
const Coupon = mongoose.models.Coupon || mongoose.model('Coupon', couponSchema)
const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema)

module.exports = {
  Review,
  SiteContent,
  PlatformSettings,
  ContactMessage,
  Category,
  City,
  Coupon,
  AuditLog,
}
