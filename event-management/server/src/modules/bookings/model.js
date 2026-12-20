const mongoose = require('mongoose')

const bookingSchema = new mongoose.Schema(
  {
    bookingRef: { type: String, required: true, unique: true, index: true },
    accessTokenHash: { type: String, required: true, select: false },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, required: true, match: /^(?:\+91[-\s]?)?[6-9]\d{9}$/ },
    quantity: { type: Number, required: true, min: 1, max: 20 },
    eventDate: Date,
    venue: { type: String, trim: true, maxlength: 160, default: '' },
    packageName: { type: String, trim: true, maxlength: 100, default: '' },
    packagePrice: { type: Number, min: 0, default: 0 },
    selectedServices: { type: [{ name: String, price: { type: Number, min: 0 } }], default: [] },
    specialRequirements: { type: String, maxlength: 1000, default: '' },
    couponCode: { type: String, trim: true, uppercase: true, default: '' },
    subtotal: { type: Number, min: 0, default: 0 },
    discountAmount: { type: Number, min: 0, default: 0 },
    platformFee: { type: Number, min: 0, default: 0 },
    gstAmount: { type: Number, min: 0, default: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    advanceAmount: { type: Number, required: true, min: 0 },
    advancePaid: { type: Number, default: 0, min: 0 },
    remainingAmount: { type: Number, required: true, min: 0 },
    eligibleRefundAmount: { type: Number, min: 0, default: 0 },
    refundedAmount: { type: Number, min: 0 },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    holdExpiresAt: { type: Date, default: null, index: true },
    reminderSentAt: { type: Date, default: null },
    reminder2hSentAt: { type: Date, default: null },
    bookingStatus: {
      type: String,
      enum: [
        'pending',
        'advance_pending',
        'advance_paid',
        'confirmed',
        'rejected',
        'completed',
        'cancellation_requested',
        'cancelled',
        'refunded',
      ],
      default: 'pending',
    },
    fulfillmentStatus: {
      type: String,
      enum: ['new_order', 'pending', 'accepted', 'preparing', 'ready', 'completed', 'cancelled'],
      default: 'new_order',
      index: true,
    },
    fulfillmentHistory: {
      type: [
        {
          status: { type: String, required: true },
          note: { type: String, default: '' },
          updatedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    cancellationReason: { type: String, trim: true, maxlength: 500, default: '' },
    cancellationRejectionReason: { type: String, trim: true, maxlength: 500, default: '' },
    cancellationRejectedAt: { type: Date, default: null },
    cancellationRejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    fraudFlagged: { type: Boolean, default: false, index: true },
    fraudReason: { type: String, trim: true, maxlength: 500, default: '' },
    flaggedAt: { type: Date, default: null },
    flaggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    paymentStatus: {
      type: String,
      enum: ['pending', 'partially_paid', 'fully_paid', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentMethod: {
      type: String,
      enum: ['upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cash'],
      default: 'upi',
    },
  },
  { timestamps: true },
)

bookingSchema.index({ event: 1, bookingStatus: 1 })
bookingSchema.index({ customer: 1, createdAt: -1 })
bookingSchema.index({ organizer: 1, bookingStatus: 1, createdAt: -1 })
bookingSchema.index({ event: 1, eventDate: 1, bookingStatus: 1 })
bookingSchema.index({ event: 1, eventDate: 1, bookingStatus: 1, email: 1 })
bookingSchema.index({ event: 1, eventDate: 1, bookingStatus: 1, customer: 1 })
bookingSchema.index({ bookingStatus: 1, paymentStatus: 1, holdExpiresAt: 1 })
bookingSchema.index({ bookingStatus: 1, reminderSentAt: 1, event: 1 })
bookingSchema.index({ bookingStatus: 1, reminder2hSentAt: 1, event: 1 })

const counterSchema = new mongoose.Schema({
  _id: String,
  sequence: { type: Number, default: 0 },
})

const Booking = mongoose.models.Booking || mongoose.model('Booking', bookingSchema)
const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema)

const orderItemSchema = new mongoose.Schema(
  {
    ticketType: { type: mongoose.Schema.Types.ObjectId, ref: 'TicketType', default: null },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
  },
  { _id: false },
)

const orderSchema = new mongoose.Schema(
  {
    orderRef: { type: String, required: true, unique: true, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    name: { type: String, trim: true, default: '' },
    email: { type: String, lowercase: true, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    eventDate: { type: Date, default: null },
    venue: { type: String, trim: true, maxlength: 160, default: '' },
    specialRequirements: { type: String, maxlength: 1000, default: '' },
    items: { type: [orderItemSchema], default: [] },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    platformFee: { type: Number, default: 0, min: 0 },
    gstAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    amountPaise: { type: Number, min: 0, default: 0 },
    couponCode: { type: String, trim: true, uppercase: true, default: '' },
    status: {
      type: String,
      enum: ['pending', 'paid', 'confirmed', 'cancelled', 'expired', 'refunded'],
      default: 'pending',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'partially_paid', 'fully_paid', 'failed', 'refunded'],
      default: 'pending',
    },
    holdExpiresAt: { type: Date, default: null, index: true },
  },
  { timestamps: true },
)

orderSchema.index({ customer: 1, createdAt: -1 })
orderSchema.index({ event: 1, status: 1 })
orderSchema.index({ status: 1, holdExpiresAt: 1 })

const holdItemSchema = new mongoose.Schema(
  {
    ticketType: { type: mongoose.Schema.Types.ObjectId, ref: 'TicketType', required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
)

const holdSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    items: { type: [holdItemSchema], default: [] },
    totalQuantity: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['active', 'converted', 'expired', 'released'],
      default: 'active',
      index: true,
    },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
)

holdSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
holdSchema.index({ event: 1, status: 1, expiresAt: 1 })

const Order = mongoose.models.Order || mongoose.model('Order', orderSchema)
const Hold = mongoose.models.Hold || mongoose.model('Hold', holdSchema)

module.exports = { Booking, Counter, Order, Hold }
