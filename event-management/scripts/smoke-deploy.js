#!/usr/bin/env node
/*
 * Post-deploy smoke test for Tickety API & Client.
 * Usage:
 *   node scripts/smoke-deploy.js --api https://api.tickety.app --client https://tickety.app
 *   API_URL=http://localhost:5000 CLIENT_URL=http://localhost:5173 node scripts/smoke-deploy.js
 */

function parseArgs(argv) {
  const args = { api: process.env.API_URL || '', client: process.env.CLIENT_URL || '' }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--api' && argv[i + 1]) args.api = argv[++i]
    else if (argv[i] === '--client' && argv[i + 1]) args.client = argv[++i]
  }
  return {
    api: (args.api || 'http://127.0.0.1:5000').replace(/\/+$/, ''),
    client: args.client ? args.client.replace(/\/+$/, '') : '',
  }
}

async function check(label, fn) {
  const started = Date.now()
  try {
    const detail = await fn()
    const ms = Date.now() - started
    console.log(`PASS [${ms}ms] ${label}${detail ? ` — ${detail}` : ''}`)
    return true
  } catch (error) {
    const ms = Date.now() - started
    console.error(`FAIL [${ms}ms] ${label} — ${error.message}`)
    return false
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function main() {
  const { api, client } = parseArgs(process.argv.slice(2))
  console.log(`Running Tickety deployment smoke checks (API: ${api}${client ? `, Client: ${client}` : ''})`)

  const results = []

  results.push(
    await check('GET /api/health returns 200 & active database', async () => {
      const res = await fetchWithTimeout(`${api}/api/health`)
      const body = await res.json().catch(() => ({}))
      if (res.status !== 200 || !body?.success || body?.data?.database !== 'connected') {
        throw new Error(`status=${res.status}, database=${body?.data?.database}`)
      }
      return `uptime=${body.data.uptimeSeconds}s dbLatency=${body.data.databaseLatencyMs}ms`
    }),
  )

  results.push(
    await check('GET /api/public/events returns 200 & JSON array', async () => {
      const res = await fetchWithTimeout(`${api}/api/public/events?limit=5`)
      const body = await res.json().catch(() => ({}))
      if (res.status !== 200 || !body?.success || !Array.isArray(body?.data)) {
        throw new Error(`status=${res.status}`)
      }
      return `count=${body.data.length}`
    }),
  )

  results.push(
    await check('GET /api/admin/overview blocks unauthenticated traffic (401)', async () => {
      const res = await fetchWithTimeout(`${api}/api/admin/overview`)
      if (res.status !== 401) {
        throw new Error(`expected 401, received ${res.status}`)
      }
      return 'auth guard active'
    }),
  )

  results.push(
    await check('GET /sitemap.xml returns XML urlset', async () => {
      const res = await fetchWithTimeout(`${api}/sitemap.xml`)
      const text = await res.text()
      if (res.status !== 200 || !text.includes('<urlset')) {
        throw new Error(`status=${res.status}`)
      }
      return `${text.length} bytes`
    }),
  )

  results.push(
    await check('POST /api/webhooks/razorpay rejects missing signature', async () => {
      const res = await fetchWithTimeout(`${api}/api/webhooks/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'payment.captured' }),
      })
      if (![400, 401, 503].includes(res.status)) {
        throw new Error(`unexpected status=${res.status}`)
      }
      return `status=${res.status}`
    }),
  )

  if (client) {
    results.push(
      await check('Client SPA root & deep link (/explore) serve index.html', async () => {
        const res = await fetchWithTimeout(`${client}/explore`)
        const html = await res.text()
        if (res.status !== 200 || !html.toLowerCase().includes('<div id="root">')) {
          throw new Error(`status=${res.status}`)
        }
        return 'SPA rewrite OK'
      }),
    )
  }

  const failed = results.filter((ok) => !ok).length
  if (failed > 0) {
    console.error(`\nSmoke check finished with ${failed} failure(s).`)
    process.exit(1)
  }
  console.log('\nAll deployment smoke checks passed.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
