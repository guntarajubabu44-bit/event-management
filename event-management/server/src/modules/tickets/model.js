const mongoose = require('mongoose')

const attendeeSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: String,
    rsvpStatus: { type: String, enum: ['invited', 'confirmed', 'declined'], default: 'invited' },
    checkedIn: { type: Boolean, default: false },
    checkedInAt: Date,
  },
  { timestamps: true },
)

attendeeSchema.index({ event: 1, email: 1 }, { unique: true })
attendeeSchema.index({ event: 1, rsvpStatus: 1, createdAt: -1 })

const ticketSchema = new mongoose.Schema(
  {
    ticketCode: { type: String, required: true, unique: true, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    ticketType: { type: mongoose.Schema.Types.ObjectId, ref: 'TicketType', default: null },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    holderName: { type: String, required: true, trim: true },
    holderEmail: { type: String, required: true, lowercase: true, trim: true },
    packageName: { type: String, trim: true, default: 'Standard' },
    qrToken: { type: String, default: '' },
    status: { type: String, enum: ['valid', 'checked_in', 'cancelled'], default: 'valid' },
    checkedInAt: { type: Date, default: null },
    checkedInBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
)

ticketSchema.index({ event: 1, status: 1 })
ticketSchema.index({ customer: 1, createdAt: -1 })

const Attendee = mongoose.models.Attendee || mongoose.model('Attendee', attendeeSchema)
const Ticket = mongoose.models.Ticket || mongoose.model('Ticket', ticketSchema)

module.exports = { Attendee, Ticket }
