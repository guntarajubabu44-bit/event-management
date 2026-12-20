const path = require('path')
const fs = require('fs')
const { spawn } = require('child_process')

const rootDir = path.resolve(__dirname, '..')
const isWin = process.platform === 'win32'
const npmCmd = isWin ? 'npm.cmd' : 'npm'

const children = []
let shuttingDown = false
const SERVER_DIR = path.join(rootDir, 'server')

function readServerPort() {
  if (process.env.API_PORT || process.env.PORT) return process.env.API_PORT || process.env.PORT
  const envPath = path.join(SERVER_DIR, '.env')
  if (!fs.existsSync(envPath)) return '5000'
  const line = fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .find((entry) => /^\s*PORT\s*=/.test(entry))
  const value = line
    ?.slice(line.indexOf('=') + 1)
    .split('#')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '')
  return value || '5000'
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM')
    }
  }
  process.exit(code)
}

function launch(name, command, args, cwd, extraEnv = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: isWin && command.endsWith('.cmd'),
  })

  child.on('exit', (code) => {
    if (!shuttingDown) {
      if (code !== 0) console.error(`[${name}] exited with code ${code}`)
      shutdown(code || 1)
    }
  })

  children.push(child)
  return child
}

async function waitForBackend(apiUrl, serverProcess, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs
  let lastFailure = 'no health response'
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`API process exited with code ${serverProcess.exitCode}.`)
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 2000)
    try {
      const response = await fetch(apiUrl, { signal: controller.signal })
      const body = await response.json().catch(() => null)
      if (response.ok && body?.success) return
      lastFailure = `health endpoint returned HTTP ${response.status}`
    } catch (error) {
      lastFailure = error.cause?.code || error.name || 'connection failed'
    } finally {
      clearTimeout(timeout)
    }
    await wait(500)
  }
  throw new Error(`API did not become healthy at ${apiUrl} within ${timeoutMs}ms (${lastFailure}).`)
}

async function startDevelopmentServers() {
  const apiPort = readServerPort()
  const apiTarget = `http://127.0.0.1:${apiPort}`
  const serverProcess = launch('server', process.execPath, ['server.js'], SERVER_DIR, {
    PORT: apiPort,
  })

  try {
    await waitForBackend(`${apiTarget}/api/health`, serverProcess)
  } catch (error) {
    console.error(`[dev] ${error.message} The frontend was not started.`)
    shutdown(1)
    return
  }

  console.log(`[dev] API health check passed at ${apiTarget}/api/health`)
  launch('client', npmCmd, ['run', 'dev'], path.join(rootDir, 'client'), {
    VITE_API_PROXY_TARGET: apiTarget,
  })
}

// Keep Mongo configuration in server/.env; only wait on the API health endpoint
// before exposing Vite so startup/restarts do not generate proxy 502s.
startDevelopmentServers().catch((error) => {
  console.error(`[dev] ${error.message}`)
  shutdown(1)
})

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
