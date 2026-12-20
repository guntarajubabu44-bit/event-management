const { expect, test } = require('@playwright/test')

async function signInAsAdmin(page) {
  await page.goto('/login')
  await page.getByRole('button', { name: 'Email OTP' }).click()
  await page.getByLabel('Email address').fill('admin@tickety.app')
  await page.getByRole('button', { name: 'Send sign-in code' }).click()
  await expect(page.getByLabel('Six-digit code')).toHaveValue(/^\d{6}$/)
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(/\/admin/)
}

test('refreshes expired access tokens, reconnects authenticated sockets, and clears invalid sessions', async ({
  page,
}) => {
  test.skip(
    process.env.ACCESS_TOKEN_EXPIRES_IN !== '5s',
    'Run with ACCESS_TOKEN_EXPIRES_IN=5s to exercise token expiry.',
  )
  test.setTimeout(60_000)

  await signInAsAdmin(page)
  await page.goto('/admin/security')
  await expect(page.getByText(/Live real-time feed/)).toBeVisible()

  const readAccessToken = () =>
    page.evaluate(() => localStorage.getItem('token') || sessionStorage.getItem('token'))
  const expiredAccessToken = await readAccessToken()
  await page.waitForTimeout(6000)
  await expect(page.getByText(/Polling fallback/)).toBeVisible({ timeout: 5000 })

  await page.route('**/api/auth/refresh', (route) =>
    route.fulfill({
      status: 502,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Temporary refresh outage for E2E verification.' }),
    }),
  )
  await page.goto('/admin/payments')
  await expect(
    page.getByRole('heading', { name: 'Session verification unavailable' }),
  ).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Temporary refresh outage')
  expect(await readAccessToken()).toBe(expiredAccessToken)
  await expect(page).not.toHaveURL(/\/login/)

  await page.unroute('**/api/auth/refresh')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('heading', { name: 'Payment Management' })).toBeVisible()
  const refreshedAccessToken = await readAccessToken()
  expect(refreshedAccessToken).toBeTruthy()
  expect(refreshedAccessToken).not.toBe(expiredAccessToken)

  await page.goto('/admin/security')
  await expect(page.getByText(/Live real-time feed/)).toBeVisible({ timeout: 10_000 })

  await page.waitForTimeout(6000)
  await page.context().clearCookies({ name: 'tickety_refresh' })
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login/)
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('token'))).toBeNull()
})

test('retries safe API reads and shows an actionable backend outage message', async ({ page }) => {
  await signInAsAdmin(page)
  let paymentReadAttempts = 0
  await page.route(
    (url) => new URL(url).pathname === '/api/admin/payments',
    async (route) => {
      if (new URL(route.request().url()).searchParams.get('limit') !== '15') {
        await route.continue()
        return
      }
      paymentReadAttempts += 1
      await route.fulfill({
        status: 502,
        contentType: 'text/plain',
        body: 'Bad Gateway',
      })
    },
  )

  await page.goto('/admin/payments')
  await expect(page.locator('.query-error[role="alert"]')).toContainText(
    'The backend is temporarily unavailable.',
  )
  expect(paymentReadAttempts).toBe(3)
})

test('times out a stalled safe read and retries it once successfully', async ({ page }) => {
  test.setTimeout(60_000)
  await signInAsAdmin(page)
  let paymentReadAttempts = 0
  await page.route(
    (url) => new URL(url).pathname === '/api/admin/payments',
    async (route) => {
      if (new URL(route.request().url()).searchParams.get('limit') !== '15') {
        await route.continue()
        return
      }
      paymentReadAttempts += 1
      if (paymentReadAttempts === 1) {
        await new Promise((resolve) => setTimeout(resolve, 16_000))
        await route.abort().catch(() => {})
        return
      }
      await route.continue()
    },
  )

  await page.goto('/admin/payments')
  await expect(page.getByRole('heading', { name: 'Payment Management' })).toBeVisible({
    timeout: 20_000,
  })
  await expect.poll(() => paymentReadAttempts, { timeout: 20_000 }).toBe(2)
  expect(paymentReadAttempts).toBe(2)
})

test('does not retry payment-independent API mutations and shows backend errors', async ({
  page,
}) => {
  let loginAttempts = 0
  await page.route(
    (url) => new URL(url).pathname === '/api/auth/login',
    async (route) => {
      loginAttempts += 1
      await route.fulfill({
        status: 502,
        contentType: 'text/plain',
        body: 'Bad Gateway',
      })
    },
  )
  await page.goto('/login')
  await page.getByLabel('Username').fill('admin@tickety.app')
  await page.getByLabel('Password', { exact: true }).fill('DemoPass123!')
  await page.getByRole('button', { name: /Log in/i }).click()
  await expect(page.getByRole('alert')).toContainText('The backend is temporarily unavailable.')
  await page.waitForTimeout(750)
  expect(loginAttempts).toBe(1)
})
