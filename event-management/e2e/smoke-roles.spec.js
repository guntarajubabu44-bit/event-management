const { expect, test } = require('@playwright/test')

async function signInWithEmailOtp(page, email) {
  const isAdmin = email === 'admin@tickety.app'
  await page.goto('/login')
  await page.getByRole('button', { name: 'Email OTP' }).click()
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Send sign-in code' }).click()

  const otpInput = page.getByLabel('Six-digit code')
  await expect(otpInput).toBeVisible()
  await expect(otpInput).toHaveValue(/^\d{6}$/)

  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(isAdmin ? /\/admin/ : /\/(customer|organizer|dashboard)/)
}

test.describe('Role smoke tests', () => {
  test('role-based login routes User to User Dashboard and Admin to Admin Dashboard', async ({
    page,
  }) => {
    // Unauthenticated users cannot open dashboards and see "Sign in" (not "Dashboard") on Home
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Dashboard' })).toHaveCount(0)

    for (const protectedRoute of ['/dashboard', '/customer', '/admin']) {
      await page.goto(protectedRoute)
      await expect(page).toHaveURL(/\/login/)
    }

    await page.goto('/login')
    await expect(page.getByRole('tab', { name: 'Admin Login' })).toHaveCount(0)

    // Customer email + password -> User Dashboard (/customer) and blocked from /admin
    await page.getByLabel('Username').fill('customer@tickety.app')
    await page.getByLabel('Password', { exact: true }).fill('DemoPass123!')
    await page.getByRole('button', { name: /Log in/i }).click()
    await expect(page).toHaveURL(/\/customer/)
    await expect(page.getByText('Live updates connected')).toBeVisible()
    await page.goto('/admin')
    await expect(page.getByText(/403|Forbidden|permission/i).first()).toBeVisible()

    // Sign out, then Admin email + password on /login -> Admin Dashboard (/admin)
    await page.goto('/customer')
    await page
      .getByRole('button', { name: /Sign out/i })
      .first()
      .click()
    await expect(page).toHaveURL(/\/login/)
    await page.getByLabel('Username').fill('admin@tickety.app')
    await page.getByLabel('Password', { exact: true }).fill('DemoPass123!')
    await page.getByRole('button', { name: /Log in/i }).click()
    await expect(page).toHaveURL(/\/admin/)
  })

  test('customer explores an event, books seats, and submits UPI payment reference', async ({
    page,
  }) => {
    await signInWithEmailOtp(page, 'customer@tickety.app')
    await expect(page).toHaveURL(/\/customer/)

    await page
      .getByRole('navigation', { name: 'Customer navigation' })
      .getByRole('link', { name: 'Explore events' })
      .click()
    await expect(page).toHaveURL(/\/explore/)

    const summitCard = page.getByRole('link', {
      name: 'India Product & Design Summit',
      exact: true,
    })
    await expect(summitCard).toBeVisible()
    await summitCard.click()

    await expect(page).toHaveURL(/\/(customer|public)\/events\/demo-tech-summit-bengaluru/)
    await expect(page.getByRole('heading', { name: 'India Product & Design Summit' })).toBeVisible()

    await page.getByLabel('Full name').fill('Ananya Nair')
    await page.getByLabel('Email').fill('customer@tickety.app')
    await page.getByLabel('Indian mobile number').fill('9000000004')
    await page.getByLabel('Seats').fill('2')

    await page.getByRole('button', { name: /Reserve and pay advance/i }).click()

    await expect(page.getByRole('heading', { name: 'Your seat is held.' })).toBeVisible()
    const bookingRefText = await page.locator('.booking-summary strong').textContent()
    expect(bookingRefText).toMatch(/^EVT-\d{4}-\d{6}$/)

    await page.getByLabel('UPI transaction reference').fill('UPI-SMOKE-987654')
    await page.getByRole('button', { name: 'Send payment for verification' }).click()
    await expect(
      page.getByText('Payment reference received. Waiting for organiser verification.'),
    ).toBeVisible()

    await page.goto('/bookings')
    await expect(page.getByText(bookingRefText)).toBeVisible()
  })

  test('customer completes full 6-step workflow: Explore -> Event -> Cart -> Payment -> My Tickets + QR -> Track Orders', async ({
    page,
  }) => {
    await signInWithEmailOtp(page, 'customer@tickety.app')
    await expect(page).toHaveURL(/\/customer/)

    // 1. Explore Events (stays inside Customer sidebar)
    await page
      .getByRole('navigation', { name: 'Customer navigation' })
      .getByRole('link', { name: 'Explore events' })
      .click()
    await expect(page).toHaveURL(/\/customer\/explore/)
    await expect(page.getByRole('navigation', { name: 'Customer navigation' })).toBeVisible()

    // 2. Select Event & Tickets -> Add to Shopping Cart
    await page.getByRole('link', { name: 'India Product & Design Summit', exact: true }).click()
    await expect(page).toHaveURL(/\/customer\/events\/demo-tech-summit-bengaluru/)
    await expect(page.getByRole('heading', { name: 'India Product & Design Summit' })).toBeVisible()
    await page.getByLabel('Seats', { exact: true }).fill('2')
    await page.getByRole('button', { name: 'Add to Shopping Cart' }).click()

    // 3. Shopping Cart -> Proceed to Payment
    await expect(page).toHaveURL(/\/cart/)
    await expect(page.getByText('India Product & Design Summit')).toBeVisible()
    await page.getByRole('button', { name: /Proceed to Payment/i }).click()

    // 4. Payment -> Atomic Hold & UPI submission
    await expect(page).toHaveURL(/\/customer\/checkout\/demo-tech-summit-bengaluru/)
    await page.getByRole('button', { name: /Reserve 2 Seats · Hold for 10 min/i }).click()
    await expect(page.getByText(/SEAT HOLD ACTIVE/i)).toBeVisible()
    await page.getByLabel('UPI transaction reference').fill('UPI-FLOW-112233')
    await page.getByRole('button', { name: 'Submit UPI Ref' }).click()
    await expect(page.getByRole('link', { name: /Open My Tickets & QR Passes/i })).toBeVisible()

    // 5. My Tickets + QR Code -> 6. Track Orders
    await page.getByRole('link', { name: /Open My Tickets & QR Passes/i }).click()
    await expect(page).toHaveURL(/\/bookings/)
    await page
      .getByRole('link', { name: /Track order →/i })
      .first()
      .click()
    await expect(page).toHaveURL(/\/track-orders/)
    await expect(page.getByRole('heading', { name: 'Track My Orders' })).toBeVisible()
    await expect(page.getByText('India Product & Design Summit').first()).toBeVisible()
  })

  test('organizer creates a draft event, publishes it, and verifies it is publicly visible', async ({
    page,
  }) => {
    await signInWithEmailOtp(page, 'organizer@tickety.app')

    await page
      .getByRole('link', { name: /Create event/i })
      .first()
      .click()
    await expect(page).toHaveURL(/\/events\/new/)

    const eventTitle = 'E2E Hyderabad Startup Mixer'
    await page.getByLabel('Event title').fill(eventTitle)
    await page.getByLabel('Category').selectOption('meetup')
    await page.getByLabel('State / union territory').selectOption('Telangana')
    await page.getByLabel('City or town').fill('Hyderabad')
    await page.getByLabel('Venue', { exact: true }).fill('T-Hub Phase 2')
    await page.getByLabel('Address and location details').fill('Raidurgam, Madhapur')
    await page.getByLabel('Date and start time (Indian local time)').fill('2027-08-15T18:00')
    await page.getByLabel('Date and end time (Indian local time)').fill('2027-08-15T21:00')
    await page.getByLabel('Total capacity').fill('75')
    await page.getByLabel('Total price (₹)').fill('600')
    await page.getByLabel('Advance percentage (%)').fill('50')

    await page.getByRole('button', { name: 'Save Draft' }).click()

    await expect(page).toHaveURL(/\/events\/[a-f0-9]{24}$/)
    await expect(page.getByRole('heading', { name: eventTitle })).toBeVisible()
    await expect(page.locator('.detail-heading .status-badge')).toHaveText(/draft/i)

    await page.getByLabel('Change status').selectOption('published')
    await expect(page.locator('.detail-heading .status-badge')).toHaveText(/published/i)

    await page.goto('/explore')
    await expect(page.getByRole('link', { name: eventTitle, exact: true })).toBeVisible()
  })

  test('organizer can save an incomplete event draft and continue editing it', async ({ page }) => {
    await signInWithEmailOtp(page, 'organizer@tickety.app')
    await page.goto('/events/new')
    await page.getByRole('button', { name: 'Save Draft' }).click()

    await expect(page).toHaveURL(/\/events\/[a-f0-9]{24}\/edit$/)
    await expect(
      page.getByText('Draft saved. Continue adding details before publishing.'),
    ).toBeVisible()
    await expect(page.getByLabel('Event title')).toHaveValue('')
  })

  test('admin moderates pending organizer applications and pending customer reviews', async ({
    page,
  }) => {
    await signInWithEmailOtp(page, 'admin@tickety.app')

    await page
      .getByRole('link', { name: /Organizer applications/i })
      .first()
      .click()
    await expect(page).toHaveURL(/\/admin\/organizers/)
    await expect(page.getByRole('heading', { name: /Organizer/i })).toBeVisible()

    const pendingRow = page
      .locator('tr', { hasText: 'pending-organizer@tickety.app' })
      .filter({ has: page.getByRole('button', { name: 'Approve' }) })
    await expect(pendingRow).toBeVisible()
    await pendingRow.getByRole('button', { name: 'Approve' }).click()
    await expect(page.getByRole('status')).toContainText(/approved/i)
    await expect(pendingRow).toHaveCount(0)

    await page.getByRole('link', { name: /Reviews/i }).click()
    await expect(page).toHaveURL(/\/admin\/reviews/)

    const reviewCard = page.locator('.review-card', { hasText: 'Well-organized acoustic evening' })
    await expect(reviewCard).toBeVisible()
    await reviewCard.getByRole('button', { name: 'Approve' }).click()
    await expect(reviewCard).toHaveCount(0)

    await page.getByLabel('Filter reviews by status').selectOption('approved')
    await expect(
      page.locator('.review-card', { hasText: 'Well-organized acoustic evening' }),
    ).toBeVisible()
  })
})
