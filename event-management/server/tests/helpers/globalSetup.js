const { MongoMemoryServer } = require('mongodb-memory-server')

module.exports = async function globalSetup() {
  if (process.env.TEST_MONGO_URI) return
  const mongoServer = await MongoMemoryServer.create()
  globalThis.__TICKETY_MONGO_SERVER__ = mongoServer
  process.env.TEST_MONGO_URI = mongoServer.getUri('tickety-api-test')
}
