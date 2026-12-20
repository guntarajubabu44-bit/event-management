const { getRazorpay } = require('../../shared/config/env')
const { ok, asyncRoute } = require('../../shared/utils/http')
const service = require('./service')

const getConfig = (req, res) => ok(res, { razorpayEnabled: Boolean(getRazorpay()) })

const createOrder = asyncRoute(async (req, res) => {
  const result = await service.createRazorpayOrder(
    req.params.bookingRef || req.body.bookingRef || req.body.orderRef,
    req.body,
    req.user,
  )
  return ok(res, result.data, result.status)
})

const verifyOrder = asyncRoute(async (req, res) => {
  const result = await service.verifyRazorpayPayment(
    req.params.bookingRef || req.body.bookingRef || req.body.orderRef,
    req.body,
    req.user,
  )
  return ok(res, result.data, 200, { message: result.message })
})

const razorpayWebhook = asyncRoute(async (req, res) => {
  const result = await service.processRazorpayWebhook(req)
  return ok(res, result)
})

const submitManual = asyncRoute(async (req, res) => {
  const result = await service.submitManualPayment(
    req.params.bookingRef,
    req.body,
    req.user,
    req.file,
  )
  return ok(res, result.data, 201, { message: result.message })
})

const listHistory = asyncRoute(async (req, res) => {
  const result = await service.listPaymentHistory(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const listAdmin = asyncRoute(async (req, res) => {
  const result = await service.listAdminPayments(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination, summary: result.summary })
})

const getAdminDetail = asyncRoute(async (req, res) => {
  const data = await service.getAdminPaymentDetail(req.params.paymentId, req.user)
  return ok(res, data)
})

const getAdminProof = asyncRoute(async (req, res) => {
  const proof = await service.getAdminPaymentProof(req.params.paymentId, req.user)
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', 'inline')
  res.setHeader('Content-Type', proof.contentType)
  return res.sendFile(proof.filePath)
})

const verifyManual = asyncRoute(async (req, res) => {
  const data = await service.verifyManualPayment(req.params.paymentId, req.user)
  return ok(res, data, 200, { message: 'Payment verified and booking updated.' })
})

const rejectManual = asyncRoute(async (req, res) => {
  const data = await service.rejectManualPayment(req.params.paymentId, req.body?.reason, req.user)
  return ok(res, data, 200, { message: 'Payment reference marked rejected.' })
})

const organizerEarnings = asyncRoute(async (req, res) => {
  const data = await service.getOrganizerEarnings(req.user, req.query)
  return ok(res, data)
})

const exportOrganizerEarnings = asyncRoute(async (req, res) => {
  const csv = await service.exportOrganizerEarningsCsv(req.user, req.query)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="tickety-earnings-${new Date().toISOString().slice(0, 10)}.csv"`,
  )
  return res.send(csv)
})

module.exports = {
  getConfig,
  createOrder,
  verifyOrder,
  razorpayWebhook,
  submitManual,
  listHistory,
  listAdmin,
  getAdminDetail,
  getAdminProof,
  verifyManual,
  rejectManual,
  organizerEarnings,
  exportOrganizerEarnings,
}
