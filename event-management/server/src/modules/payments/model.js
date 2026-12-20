const mongoose = require('mongoose')

const paymentSchema = new mongoose.Schema(
  {
    paymentId: { type: String, required: true, unique: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    bookingRef: { type: String, required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    amount: { type: Number, required: true, min: 0 },
    amountPaise: { type: Number, min: 0, default: 0 },
    currency: { type: String, default: 'INR' },
    manualReference: { type: String, trim: true, uppercase: true, maxlength: 160 },
    proofFileKey: { type: String, select: false },
    proofContentType: { type: String, select: false },
    platformCommission: { type: Number, min: 0, default: 0 },
    organizerNetAmount: { type: Number, min: 0, default: 0 },
    refundedAmount: { type: Number, min: 0 },
    method: {
      type: String,
      enum: ['upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cash'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'submitted', 'verified', 'failed', 'refunded'],
      default: 'pending',
    },
    gatewayReference: { type: String, trim: true, maxlength: 160 },
    gatewayOrderId: { type: String, trim: true, maxlength: 100, index: true },
    gatewayPaymentId: { type: String, trim: true, maxlength: 100, index: true },
    refundId: { type: String, trim: true, maxlength: 100 },
    rejectionReason: { type: String, trim: true, maxlength: 300, default: '' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: Date,
  },
  { timestamps: true },
)

paymentSchema.index({ booking: 1, status: 1, createdAt: -1 })
paymentSchema.index({ booking: 1, gatewayOrderId: 1 })
paymentSchema.index({ gatewayOrderId: 1, status: 1 })
paymentSchema.index({ customer: 1, status: 1 })
paymentSchema.index({ manualReference: 1 }, { unique: true, sparse: true })

const webhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true },
    eventType: { type: String, required: true },
    orderId: { type: String, default: '' },
    paymentEntityId: { type: String, default: '' },
    processedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
)

const Payment = mongoose.models.Payment || mongoose.model('Payment', paymentSchema)
const WebhookEvent = mongoose.models.WebhookEvent || mongoose.model('WebhookEvent', webhookEventSchema)

module.exports = { Payment, WebhookEvent }
