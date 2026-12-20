const mongoose = require('mongoose')
const { Category } = require('../../modules/admin/model')
let memoryServer = null

const defaultCategories = [
  'wedding', 'birthday', 'engagement', 'corporate', 'conference', 'seminar',
  'concert', 'cultural', 'college', 'festival', 'baby_shower', 'anniversary',
  'private_party', 'sports', 'workshop', 'meetup', 'housewarming', 'other',
].map((slug, sortOrder) => ({
  name: slug.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
  slug,
  sortOrder,
}))

async function connectDb(uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/event-management') {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  } catch (error) {
    if (process.env.NODE_ENV === 'production') throw error

    await mongoose.disconnect().catch(() => {})
    const { MongoMemoryServer } = require('mongodb-memory-server')
    memoryServer = await MongoMemoryServer.create({
      instance: { dbName: 'event-management', port: 27017 },
    })
    await mongoose.connect(memoryServer.getUri(), { serverSelectionTimeoutMS: 5000 })
  }

  await Category.bulkWrite(
    defaultCategories.map((category) => ({
      updateOne: {
        filter: { slug: category.slug },
        update: { $setOnInsert: category },
        upsert: true,
      },
    })),
  )
}

module.exports = { connectDb, defaultCategories }
