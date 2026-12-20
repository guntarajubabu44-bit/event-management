const { execFileSync } = require('child_process')
const path = require('path')

module.exports = async function globalSetup() {
  const mongoUri = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/tickety-e2e-test'
  const serverDir = path.resolve(__dirname, '../server')
  execFileSync(process.execPath, [path.join(serverDir, 'scripts', 'seed.js'), '--reset'], {
    cwd: serverDir,
    env: {
      ...process.env,
      MONGO_URI: mongoUri,
      NODE_ENV: 'test',
    },
    stdio: 'inherit',
  })
}
