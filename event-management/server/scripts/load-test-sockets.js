const http = require('http')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')
const { io: ioClient } = require('socket.io-client')

process.env.NODE_ENV = 'test'
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'tickety-loadtest-jwt-secret-at-least-32-chars'

const app = require('../server')
const { initSocketServer, closeSocketServer, emitEventUpdate } = require('../src/shared/realtime/socket')
const { getJwtSecret } = require('../src/shared/config/env')

const CONCURRENT_SOCKETS = Number(process.env.LOAD_SOCKETS || 200)

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return Math.round(sorted[idx] * 100) / 100
}

async function main() {
  const memServer = await MongoMemoryServer.create()
  await mongoose.connect(memServer.getUri('tickety-socket-load'))

  const User = mongoose.model('User')
  const Event = mongoose.model('Event')

  const organizer = await User.create({
    name: 'Load Test Organizer',
    email: 'load-org@tickety.test',
    password: 'Password123!',
    phone: '9876543210',
    role: 'organizer',
    organizerStatus: 'approved',
    isActive: true,
  })

  const event = await Event.create({
    owner: organizer._id,
    organizer: organizer._id,
    title: 'Socket Load Test Concert',
    location: 'Bengaluru Palace',
    venue: 'Main Lawn',
    city: 'Bengaluru',
    state: 'Karnataka',
    startDate: new Date(Date.now() + 7 * 86400000),
    endDate: new Date(Date.now() + 8 * 86400000),
    capacity: 5000,
    availableSeats: 5000,
    ticketPrice: 999,
    status: 'published',
    approvalStatus: 'approved',
    publicId: 'load-test-concert',
    slug: 'load-test-concert',
  })

  const customer = await User.create({
    name: 'Load Buyer',
    email: 'load-buyer@tickety.test',
    password: 'Password123!',
    phone: '9876543211',
    role: 'customer',
    isActive: true,
  })

  const token = jwt.sign(
    { sub: customer._id.toString(), role: 'customer', tv: customer.tokenVersion || 0, type: 'access' },
    getJwtSecret(),
    { expiresIn: '1h' },
  )

  const httpServer = http.createServer(app)
  initSocketServer(httpServer)
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  const { port } = httpServer.address()
  const serverUrl = `http://127.0.0.1:${port}`

  const clients = []
  const connectLatencies = []
  const joinLatencies = []
  let connectErrors = 0
  let broadcastReceived = 0

  const startConnectAt = performance.now()
  await Promise.all(
    Array.from({ length: CONCURRENT_SOCKETS }, () => {
      return new Promise((resolve) => {
        const t0 = performance.now()
        const sock = ioClient(serverUrl, {
          auth: { token },
          transports: ['websocket'],
          reconnection: false,
        })
        clients.push(sock)
        sock.once('connect', () => {
          connectLatencies.push(performance.now() - t0)
          const j0 = performance.now()
          sock.emit('room:join', `event:${event._id}`, (ack) => {
            joinLatencies.push(performance.now() - j0)
            if (!ack?.ok) connectErrors += 1
            resolve()
          })
        })
        sock.once('connect_error', () => {
          connectErrors += 1
          resolve()
        })
      })
    }),
  )
  const totalConnectMs = Math.round((performance.now() - startConnectAt) * 100) / 100

  // Measure fan-out broadcast delivery of ticket:availability to all 200 sockets simultaneously
  const broadcastPromises = clients.map(
    (sock) =>
      new Promise((resolve) => {
        const timer = setTimeout(resolve, 4000)
        sock.once('ticket:availability', () => {
          clearTimeout(timer)
          broadcastReceived += 1
          resolve()
        })
      }),
  )

  const broadcastStart = performance.now()
  await emitEventUpdate(event._id)
  await Promise.all(broadcastPromises)
  const broadcastMs = Math.round((performance.now() - broadcastStart) * 100) / 100

  const memMb = Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10
  connectLatencies.sort((a, b) => a - b)
  joinLatencies.sort((a, b) => a - b)

  const report = {
    concurrentSockets: CONCURRENT_SOCKETS,
    connectedAndJoined: CONCURRENT_SOCKETS - connectErrors,
    errors: connectErrors,
    totalConnectAndJoinMs: totalConnectMs,
    connectLatencyMs: {
      p50: percentile(connectLatencies, 50),
      p95: percentile(connectLatencies, 95),
      p99: percentile(connectLatencies, 99),
    },
    roomJoinLatencyMs: {
      p50: percentile(joinLatencies, 50),
      p95: percentile(joinLatencies, 95),
      p99: percentile(joinLatencies, 99),
    },
    broadcastFanout: {
      event: 'ticket:availability',
      delivered: broadcastReceived,
      expected: CONCURRENT_SOCKETS,
      fanoutDurationMs: broadcastMs,
    },
    serverProcessRssMb: memMb,
  }

  console.log(JSON.stringify(report, null, 2))

  for (const sock of clients) sock.disconnect()
  await closeSocketServer()
  await new Promise((resolve) => httpServer.close(resolve))
  await mongoose.disconnect()
  await memServer.stop()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
