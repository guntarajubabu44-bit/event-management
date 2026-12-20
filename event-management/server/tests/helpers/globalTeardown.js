module.exports = async function globalTeardown() {
  const mongoServer = globalThis.__TICKETY_MONGO_SERVER__
  if (mongoServer) {
    await mongoServer.stop()
    delete globalThis.__TICKETY_MONGO_SERVER__
  }
}
