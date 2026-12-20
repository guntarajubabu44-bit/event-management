const { ok, asyncRoute } = require('../../shared/utils/http')
const service = require('./service')

const reserveOrder = asyncRoute(async (req, res) => {
  const result = await service.reserveOrder(req.body, req.user)
  return ok(res, result.data, 201, { message: result.message })
})

const getOrder = asyncRoute(async (req, res) => {
  const token = req.query.token || req.headers['x-booking-token'] || ''
  const data = await service.getOrderByRef(req.params.orderRef, String(token), req.user)
  return ok(res, data)
})

const downloadOrderInvoice = asyncRoute(async (req, res) => {
  const token = req.query.token || req.headers['x-booking-token'] || ''
  const { buffer, filename } = await service.generateOrderInvoicePdf(
    req.params.orderRef,
    String(token),
    req.user,
  )
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  return res.send(buffer)
})

const downloadBookingInvoice = asyncRoute(async (req, res) => {
  const token = req.query.token || req.headers['x-booking-token'] || ''
  const { buffer, filename } = await service.generateOrderInvoicePdf(
    req.params.bookingRef,
    String(token),
    req.user,
  )
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  return res.send(buffer)
})

const createPublicBooking = asyncRoute(async (req, res) => {
  const result = await service.createBooking(req.params.publicId, req.body, req.user)
  return ok(res, result.data, 201, { message: result.message })
})

const listHistory = asyncRoute(async (req, res) => {
  const result = await service.listBookingHistory(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const getOne = asyncRoute(async (req, res) => {
  const booking = await service.getBookingByRef(req.params.bookingRef, req.user)
  return ok(res, booking)
})

const cancel = asyncRoute(async (req, res) => {
  const result = await service.cancelBooking(req.params.bookingRef, req.body, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const listAdmin = asyncRoute(async (req, res) => {
  const result = await service.listAdminBookings(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const exportAdminCsv = asyncRoute(async (req, res) => {
  const csv = await service.exportAdminBookingsCsv(req.user, req.query)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="tickety-bookings-${new Date().toISOString().slice(0, 10)}.csv"`,
  )
  return res.send(csv)
})

const getAdminDetail = asyncRoute(async (req, res) =>
  ok(res, await service.getAdminBookingDetail(req.booking)),
)

const updateStatus = asyncRoute(async (req, res) => {
  const updated = await service.updateBookingStatus(req.booking, req.body.status, req.user)
  return ok(res, updated, 200, { message: `Booking ${req.body.status}.` })
})

const updateFulfillment = asyncRoute(async (req, res) => {
  const updated = await service.updateBookingFulfillment(req.booking, req.body, req.user)
  return ok(res, updated, 200, {
    message: `Order status updated to ${String(updated.fulfillmentStatus).replaceAll('_', ' ')}.`,
  })
})

const refundComplete = asyncRoute(async (req, res) => {
  const updated = await service.completeBookingRefund(req.booking, req.body, req.user)
  return ok(res, updated, 200, { message: `Refund completed: ₹${updated.refundedAmount}.` })
})

const rejectCancellation = asyncRoute(async (req, res) => {
  const updated = await service.rejectBookingCancellation(req.booking, req.body.reason, req.user)
  return ok(res, updated, 200, { message: 'Cancellation request rejected.' })
})

module.exports = {
  reserveOrder,
  getOrder,
  downloadOrderInvoice,
  downloadBookingInvoice,
  createPublicBooking,
  listHistory,
  getOne,
  cancel,
  listAdmin,
  getAdminDetail,
  exportAdminCsv,
  updateStatus,
  updateFulfillment,
  refundComplete,
  rejectCancellation,
}
