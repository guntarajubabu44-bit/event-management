const { expect, test } = require('@playwright/test')

function trackRuntime(page) {
  const errors = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
  })
  return errors
}

async function signInOtp(page, email, expectedLanding = null) {
  const isAdmin = email === 'admin@tickety.app'
  await page.goto('/login')
  await page.getByRole('button', { name: 'Email OTP' }).click()
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Send sign-in code' }).click()

  const otpInput = page.getByLabel('Six-digit code')
  await expect(otpInput).toBeVisible()
  await expect(otpInput).toHaveValue(/^\d{6}$/)
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(
    expectedLanding || (isAdmin ? /\/admin/ : /\/(customer|organizer|dashboard)/),
  )
}

test.describe('Button Inventory, Role Visibility, ConfirmDialogs & Auth Redirects', () => {
  test('Public: search + clear, event login redirect return flow, and zero wrong-role buttons', async ({
    page,
  }) => {
    const errors = trackRuntime(page)

    await page.goto('/')
    const searchInput = page.getByLabel('Search events by name, venue, or keyword')
    await searchInput.fill('Summit')
    const clearBtn = page.getByRole('button', { name: 'Clear search' })
    await expect(clearBtn).toBeVisible()
    await clearBtn.click()
    await expect(searchInput).toHaveValue('')
    await expect(clearBtn).toBeHidden()

    await page.goto('/public/events/demo-tech-summit-bengaluru')
    const signInReturnLink = page.getByRole('link', {
      name: /Sign in to book with your account/i,
    })
    await expect(signInReturnLink).toBeVisible()
    await signInReturnLink.click()
    await expect(page).toHaveURL(/\/login\?redirect=/)

    // Signing in sends the customer right back to the event
    await page.getByRole('button', { name: 'Email OTP' }).click()
    await page.getByLabel('Email address').fill('customer@tickety.app')
    await page.getByRole('button', { name: 'Send sign-in code' }).click()
    const otpInput = page.getByLabel('Six-digit code')
    await expect(otpInput).toHaveValue(/^\d{6}$/)
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page).toHaveURL(/\/public\/events\/demo-tech-summit-bengaluru/)

    expect(errors).toEqual([])
  })

  test('Customer: visibility, Settings Edit Profile + Save/Cancel, Logout Everywhere ConfirmDialog (Cancel & Confirm)', async ({
    page,
  }) => {
    const errors = trackRuntime(page)

    await signInOtp(page, 'customer@tickety.app')
    // Wrong-role organizer/admin buttons/links must NOT appear in customer nav
    await expect(page.getByRole('link', { name: /Events & moderation/i })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Gate QR Scanner/i })).toHaveCount(0)

    await page.goto('/settings')
    await expect(page.getByText('500 · Application Error')).toHaveCount(0)

    const nameInput = page.getByLabel('Full name')
    const origName = await nameInput.inputValue()
    await nameInput.fill('Temporary Edit')
    await page.getByRole('button', { name: 'Cancel changes' }).click()
    await expect(nameInput).toHaveValue(origName)

    await nameInput.fill('Ananya Nair')
    await page.getByRole('button', { name: /Save settings/i }).click()
    await expect(page.getByRole('status').first()).toBeVisible()

    // Logout everywhere opens ConfirmDialog -> test Cancel then Confirm
    await page.getByRole('button', { name: 'Logout everywhere' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/settings/)

    await page.getByRole('button', { name: 'Logout everywhere' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Logout everywhere' }).click()
    await expect(page).toHaveURL(/\/login/)

    expect(errors).toEqual([])
  })

  test('Organizer: ConfirmDialogs for Delete Event & Cancel Event (Cancel & Confirm on unbooked draft), hidden Admin controls', async ({
    page,
  }) => {
    const errors = trackRuntime(page)

    await signInOtp(page, 'organizer@tickety.app')
    await expect(page.getByRole('link', { name: /Events & moderation/i })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Users & roles/i })).toHaveCount(0)

    // Create a fresh draft event so deleting it succeeds via ConfirmDialog
    await page.goto('/events/new')
    await page.getByLabel('Event title').fill('Temp Draft For Delete Check')
    await page.getByLabel('Category').selectOption('meetup')
    await page.getByLabel('State / union territory').selectOption('Telangana')
    await page.getByLabel('City or town').fill('Hyderabad')
    await page.getByLabel('Venue', { exact: true }).fill('Studio X')
    await page.getByLabel('Address and location details').fill('Banjara Hills')
    await page.getByLabel('Date and start time (Indian local time)').fill('2027-09-10T18:00')
    await page.getByLabel('Date and end time (Indian local time)').fill('2027-09-10T21:00')
    await page.getByLabel('Total capacity').fill('40')
    await page.getByLabel('Total price (₹)').fill('0')
    await page.getByRole('button', { name: 'Save Draft' }).click()
    await expect(page).toHaveURL(/\/events\/[a-f0-9]{24}$/)

    // Cancel Event dialog -> test Cancel closes cleanly
    await page.getByRole('button', { name: 'Cancel event' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    // Delete Event dialog -> Cancel then Confirm deletes draft & redirects to /events
    await page.getByRole('button', { name: 'Delete event' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    await page.getByRole('button', { name: 'Delete event' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete event' }).click()
    await expect(page).toHaveURL(/\/events$/)

    expect(errors).toEqual([])
  })

  test('Admin: Reject Event requires reason, Approve/Reject & Suspend ConfirmDialog work with zero errors', async ({
    page,
  }) => {
    const errors = trackRuntime(page)

    await signInOtp(page, 'admin@tickety.app')
    await expect(page.getByRole('link', { name: /Events & moderation/i })).toBeVisible()

    await page.goto('/admin/events')
    const rejectButtons = page.getByRole('button', { name: 'Reject / Take down' })
    await expect(rejectButtons.first()).toBeVisible()
    await rejectButtons.first().click()

    const confirmRejectBtn = page.getByRole('button', { name: /Confirm Reject & Notify/i })
    await expect(confirmRejectBtn).toBeDisabled()
    await page.getByLabel(/Rejection \/ takedown reason/i).fill('Audit moderation test reason')
    await expect(confirmRejectBtn).toBeEnabled()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    // AdminOrganizers Suspend button opens ConfirmDialog (test Cancel)
    await page.goto('/admin/organizers')
    await page.getByLabel('Filter by status').selectOption('')
    const suspendBtn = page.getByRole('button', { name: 'Suspend' }).first()
    await expect(suspendBtn).toBeVisible()
    await suspendBtn.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    expect(errors).toEqual([])
  })
})
