require('dotenv').config()
const mongoose = require('mongoose')
const { connectDb } = require('../src/shared/config/db')
const { User } = require('../src/modules/users/model')

async function backfillCustomerIds() {
  await connectDb()
  const cursor = User.find({ role: 'customer', $or: [{ customerId: { $exists: false } }, { customerId: null }, { customerId: '' }] })
    .select('_id')
    .cursor()
  let updated = 0
  for await (const customer of cursor) {
    const customerId = `CUS-${String(customer._id).toUpperCase()}`
    const result = await User.updateOne(
      { _id: customer._id, role: 'customer', $or: [{ customerId: { $exists: false } }, { customerId: null }, { customerId: '' }] },
      { $set: { customerId } },
    )
    updated += result.modifiedCount || 0
  }
  console.log(`Backfilled ${updated} existing customer IDs.`)
  await mongoose.disconnect()
}

backfillCustomerIds().catch(async (error) => {
  console.error('Customer ID migration failed:', error.message)
  await mongoose.disconnect().catch(() => {})
  process.exitCode = 1
})
