const { ok, asyncRoute } = require('../../shared/utils/http')
const service = require('./service')

const listMyTickets = asyncRoute(async (req, res) => {
  const result = await service.listCustomerTickets(req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const listAdminTickets = asyncRoute(async (req, res) => {
  const result = await service.listAdminTickets(req.query)
  return ok(res, result.data, 200, {
    pagination: result.pagination,
    summary: result.summary,
  })
})

const cancelAdminTicket = asyncRoute(async (req, res) => {
  const ticket = await service.cancelTicketByAdmin(req.params.ticketCode, req.user)
  return ok(res, ticket, 200, { message: `Ticket ${ticket.ticketCode} marked cancelled.` })
})

const downloadTicketPdf = asyncRoute(async (req, res) => {
  const { buffer, filename } = await service.generateTicketPdf(req.params.ticketCode, req.user)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  return res.send(buffer)
})

const lookupTicket = asyncRoute(async (req, res) => {
  const code = req.query.code || req.params.ticketCode
  const ticket = await service.lookupTicket(code, req.user)
  return ok(res, ticket)
})

const checkInTicket = asyncRoute(async (req, res) => {
  const code = req.body?.qrPayload || req.params.ticketCode
  const result = await service.checkInTicket(code, req.user)
  return ok(res, result.ticket, 200, { message: result.message })
})

const undoTicketCheckIn = asyncRoute(async (req, res) => {
  const ticket = await service.undoTicketCheckIn(req.params.ticketCode, req.user)
  return ok(res, ticket, 200, { message: 'Ticket check-in undone.' })
})

const addAttendee = asyncRoute(async (req, res) => {
  const created = await service.addAttendee(req.event, req.body)
  return ok(res, created, 201)
})

const listAttendees = asyncRoute(async (req, res) => {
  const result = await service.listAttendees(req.params.eventId, req.user, req.query)
  return ok(res, result.data, 200, { pagination: result.pagination })
})

const exportAttendees = asyncRoute(async (req, res) => {
  const csv = await service.exportAttendeesCsv(req.event, req.query)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="attendees-${req.event._id.toString().slice(-6)}.csv"`,
  )
  return res.send(csv)
})

const getAttendee = (req, res) => ok(res, req.attendee)

const updateAttendee = asyncRoute(async (req, res) => {
  const updated = await service.updateAttendee(req.attendee, req.body)
  return ok(res, updated)
})

const deleteAttendee = asyncRoute(async (req, res) => {
  await req.attendee.deleteOne()
  return ok(res, { deleted: true })
})

const checkInAttendee = asyncRoute(async (req, res) => {
  const result = await service.checkInAttendee(req.attendee, req.user)
  return ok(res, result.data, 200, { message: result.message })
})

const undoAttendeeCheckIn = asyncRoute(async (req, res) => {
  const updated = await service.undoAttendeeCheckIn(req.attendee, req.user)
  return ok(res, updated, 200, { message: 'Attendee check-in undone.' })
})

const resendAttendeePass = asyncRoute(async (req, res) => {
  const result = await service.resendAttendeeTicket(req.attendee, req.user)
  return ok(res, result, 200, { message: `Ticket pass re-sent to ${result.email}.` })
})

module.exports = {
  listMyTickets,
  listAdminTickets,
  cancelAdminTicket,
  downloadTicketPdf,
  lookupTicket,
  checkInTicket,
  undoTicketCheckIn,
  addAttendee,
  listAttendees,
  exportAttendees,
  getAttendee,
  updateAttendee,
  deleteAttendee,
  checkInAttendee,
  undoAttendeeCheckIn,
  resendAttendeePass,
}
