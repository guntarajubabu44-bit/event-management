const fs = require('fs')
const os = require('os')
const path = require('path')

process.env.NODE_ENV = 'test'
process.env.JWT_SECRET = process.env.JWT_SECRET || 'tickety-test-jwt-secret-key-at-least-32-chars'
const testPaymentProofDir = path.join(os.tmpdir(), `tickety-payment-proof-tests-${process.pid}`)
process.env.PAYMENT_PROOF_DIR = testPaymentProofDir
delete process.env.RAZORPAY_KEY_ID
delete process.env.RAZORPAY_KEY_SECRET
delete process.env.RAZORPAY_WEBHOOK_SECRET
delete process.env.SMTP_HOST
delete process.env.SMTP_USER
delete process.env.SMTP_PASSWORD
delete process.env.MSG91_AUTH_KEY
delete process.env.MSG91_TEMPLATE_ID

const mongoose = require('mongoose')
const jwt = require('jsonwebtoken')
const request = require('supertest')
const { MongoMemoryServer } = require('mongodb-memory-server')
const app = require('../../server')

let localMemoryServer = null

async function connectTestDb() {
  if (mongoose.connection.readyState === 0) {
    localMemoryServer = await MongoMemoryServer.create()
    process.env.MONGO_URI = localMemoryServer.getUri('tickety-api-test')
    await mongoose.connect(process.env.MONGO_URI)
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()))
  }
}

async function clearTestDb() {
  const collections = Object.values(mongoose.connection.collections)
  await Promise.all(collections.map((collection) => collection.deleteMany({})))
}

async function disconnectTestDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect()
  }
  if (localMemoryServer) {
    await localMemoryServer.stop()
    localMemoryServer = null
  }
  await fs.promises.rm(testPaymentProofDir, { recursive: true, force: true })
}

function futureIsoDate(daysFromNow = 14, hours = 18) {
  const date = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000)
  date.setUTCHours(hours - 5, 30, 0, 0)
  return date.toISOString()
}

async function createUserAndToken(overrides = {}) {
  const User = mongoose.model('User')
  const unique = `${Date.now()}-${Math.floor(Math.random() * 100000)}`
  const role = overrides.role || 'customer'
  const user = await User.create({
    name: overrides.name || `Test ${role}`,
    email: overrides.email || `${role}-${unique}@tickety.test`,
    password: overrides.password || 'Password123!',
    phone: overrides.phone || String(6000000000 + Math.floor(Math.random() * 3999999999)),
    state: overrides.state || 'Telangana',
    city: overrides.city || 'Hyderabad',
    role,
    organizerStatus: overrides.organizerStatus || (role === 'organizer' ? 'approved' : 'approved'),
    isActive: overrides.isActive !== undefined ? overrides.isActive : true,
    paymentAccounts: overrides.paymentAccounts || [],
  })
  const token = jwt.sign(
    { sub: user._id.toString(), role: user.role, tv: user.tokenVersion || 0, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '1d' },
  )
  return { user, token }
}

module.exports = {
  app,
  request,
  mongoose,
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
  futureIsoDate,
  createUserAndToken,
}
