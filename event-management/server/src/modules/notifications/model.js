const mongoose = require('mongoose')

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 1500 },
    type: {
      type: String,
      enum: ['booking', 'payment', 'organizer', 'event', 'announcement', 'system'],
      default: 'system',
    },
    link: { type: String, trim: true, maxlength: 300, default: '' },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
)

notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 })

const emailAttachmentSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true, trim: true, maxlength: 120 },
    contentBase64: { type: String, required: true },
    contentType: { type: String, default: 'application/octet-stream' },
    cid: { type: String, default: '' },
  },
  { _id: false },
)

const emailJobSchema = new mongoose.Schema(
  {
    to: { type: String, required: true, lowercase: true, trim: true },
    replyTo: { type: String, trim: true, default: '' },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    text: { type: String, default: '' },
    html: { type: String, default: '' },
    category: {
      type: String,
      enum: [
        'booking_confirmation',
        'reminder_24h',
        'reminder_2h',
        'cancellation',
        'refund',
        'event_approval',
        'email_verification',
        'login_otp',
        'password_reset',
        'admin_test',
        'general',
      ],
      default: 'general',
    },
    refId: { type: String, trim: true, default: '' },
    attachments: { type: [emailAttachmentSchema], default: [] },
    status: {
      type: String,
      enum: ['pending', 'sent', 'failed', 'skipped'],
      default: 'pending',
      index: true,
    },
    provider: { type: String, enum: ['none', 'smtp', 'resend', 'custom'], default: 'none' },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 4, min: 1, max: 10 },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    sentAt: { type: Date, default: null },
    lastError: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true },
)

emailJobSchema.index({ status: 1, nextAttemptAt: 1 })
emailJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

const Notification = mongoose.models.Notification || mongoose.model('Notification', notificationSchema)
const EmailJob = mongoose.models.EmailJob || mongoose.model('EmailJob', emailJobSchema)

module.exports = { Notification, EmailJob }
