const mongoose = require('mongoose')
const bcrypt = require('bcryptjs')
const { randomUUID } = require('crypto')

const customerLocationSchema = new mongoose.Schema({
  country: { type: String, trim: true, maxlength: 80 },
  state: { type: String, trim: true, maxlength: 80 },
  district: { type: String, trim: true, maxlength: 80 },
  city: { type: String, trim: true, maxlength: 80 },
  area: { type: String, trim: true, maxlength: 120 },
  pincode: { type: String, trim: true, maxlength: 12 },
  locationConsent: { type: Boolean, default: false },
  locationConsentAt: { type: Date, default: null },
  gps: {
    latitude: { type: Number, min: -90, max: 90 },
    longitude: { type: Number, min: -180, max: 180 },
    capturedAt: { type: Date, default: null },
  },
}, { _id: false })

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    tokenVersion: { type: Number, default: 0 },
    passwordChangedAt: { type: Date, default: null },
    emailVerified: { type: Boolean, default: false },
    emailVerificationTokenHash: { type: String, select: false },
    emailVerificationExpiresAt: { type: Date, select: false },
    resetCodeHash: { type: String, select: false },
    resetCodeExpiresAt: { type: Date, select: false },
    loginOtpHash: { type: String, select: false },
    loginOtpChannel: { type: String, enum: ['email', 'phone'], select: false },
    loginOtpExpiresAt: { type: Date, select: false },
    loginOtpAttempts: { type: Number, default: 0, select: false },
    phone: { type: String, trim: true, match: /^(?:\+91[-\s]?)?[6-9]\d{9}$/ },
    customerId: { type: String, unique: true, sparse: true, index: true },
    location: { type: customerLocationSchema, default: () => ({}) },
    state: { type: String, trim: true, maxlength: 60 },
    city: { type: String, trim: true, maxlength: 60 },
    role: { type: String, enum: ['customer', 'organizer', 'staff', 'admin'], default: 'customer', index: true },
    staffEmployer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    organizerStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved', index: true },
    status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
    isActive: { type: Boolean, default: true },
    marketingConsent: { type: Boolean, default: false },
    marketingConsentAt: { type: Date, default: null },
    notificationPreferences: {
      inApp: { type: Boolean, default: true },
      emailBooking: { type: Boolean, default: true },
      emailPayment: { type: Boolean, default: true },
      emailReminders: { type: Boolean, default: true },
    },
    paymentAccounts: { type: Array, default: [] },
    savedEvents: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Event' }],
  },
  { timestamps: true },
)

userSchema.index({ role: 1, organizerStatus: 1, createdAt: -1 })
userSchema.index({ role: 1, createdAt: -1 })
userSchema.index({ phone: 1 })

userSchema.pre('save', async function hashPassword() {
  if (this.isModified('status') && !this.isModified('isActive')) {
    this.isActive = this.status === 'active'
  } else if (this.isModified('isActive') || this.isNew) {
    this.status = this.isActive === false ? 'suspended' : 'active'
  } else if (!this.status) {
    this.status = this.isActive === false ? 'suspended' : 'active'
  }
  if (this.role === 'customer' && !this.customerId) {
    this.customerId = `CUS-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`
  }
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 10)
    if (!this.isNew) this.passwordChangedAt = new Date()
  }
})

const User = mongoose.models.User || mongoose.model('User', userSchema)

module.exports = { User }
