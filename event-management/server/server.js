const http = require('http')
const app = require('./src/app')
const { port } = require('./src/shared/config/env')
const { connectDb } = require('./src/shared/config/db')
const { startHoldSweepJob } = require('./src/shared/jobs/holdSweep')
const { startReminderJob } = require('./src/shared/jobs/reminderJob')
const { initSocketServer } = require('./src/shared/realtime/socket')
const { captureException, writeLog } = require('./src/shared/utils/logger')
const { startEmailQueueJob } = require('./src/shared/utils/mailer')
const { hydrateRuntimeEmailConfig } = require('./src/modules/admin/service')
const { ensurePaymentProofStorage } = require('./src/modules/payments/service')

process.on('unhandledRejection', (reason) => {
  captureException(reason, { source: 'unhandledRejection' })
})

process.on('uncaughtException', (error) => {
  captureException(error, { source: 'uncaughtException', level: 'fatal' })
  if (process.env.NODE_ENV === 'production') {
    process.exit(1)
  }
})

if (require.main === module) {
  connectDb()
    .then(async () => {
      await ensurePaymentProofStorage()
      await hydrateRuntimeEmailConfig().catch((err) =>
        captureException(err, { source: 'hydrateRuntimeEmailConfig' }),
      )
      startHoldSweepJob()
      startReminderJob()
      startEmailQueueJob()
      const httpServer = http.createServer(app)
      initSocketServer(httpServer)
      writeLog('info', 'server_started', { port })
      httpServer.listen(port, () =>
        console.log(`API & Socket.IO listening on http://localhost:${port}`),
      )
    })
    .catch((error) => {
      captureException(error, { source: 'startup' })
      process.exit(1)
    })
}

module.exports = app
