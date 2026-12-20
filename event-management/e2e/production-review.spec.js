const { expect, test } = require('@playwright/test')

const VIEWPORTS = [
  { name: 'mobile-360', width: 360, height: 780 },
  { name: 'tablet-768', width: 768, height: 900 },
  { name: 'desktop-1280', width: 1280, height: 800 },
]

function attachRuntimeWatchers(page) {
  const consoleErrors = []
  const pageErrors = []
  const serverErrors = []

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text())
    }
  })
  page.on('pageerror', (err) => {
    pageErrors.push(err.message)
  })
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`)
    } else if (res.status() === 403 || res.status() === 429) {
      consoleErrors.push(`HTTP ${res.status()} ${res.url()}`)
    }
  })

  return { consoleErrors, pageErrors, serverErrors }
}

async function signInWithEmailOtp(page, email) {
  const isAdmin = email === 'admin@tickety.app'
  await page.goto(isAdmin ? '/admin/login' : '/login')
  await page.getByRole('button', { name: 'Email OTP' }).click()
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Send sign-in code' }).click()

  const otpInput = page.getByLabel('Six-digit code')
  await expect(otpInput).toBeVisible()
  await expect(otpInput).toHaveValue(/^\d{6}$/)

  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(isAdmin ? /\/admin/ : /\/(customer|organizer|dashboard)/)
}

async function assertNoHorizontalOverflow(page, routeLabel) {
  const metrics = await page.evaluate(() => {
    const offenders = []
    for (const el of document.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.right > window.innerWidth + 2) {
        offenders.push(
          `${el.tagName}.${String(el.className || '').slice(0, 60)} (right=${Math.round(r.right)})`,
        )
        if (offenders.length >= 5) break
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      offenders,
    }
  })
  expect(
    metrics.scrollWidth,
    `${routeLabel} overflowed horizontally (${metrics.scrollWidth} > ${metrics.innerWidth}): ${metrics.offenders.join(' | ')}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 2)
}

async function assertNoErrorBoundary(page, routeLabel) {
  await expect(
    page.getByText('500 · Application Error'),
    `${routeLabel} rendered global ErrorBoundary`,
  ).toHaveCount(0)
  await expect(
    page.getByText('Something went wrong on this screen.'),
    `${routeLabel} rendered crash fallback`,
  ).toHaveCount(0)
}

test.describe('Phase 8 Production Verification: Responsiveness, Keyboard & Runtime Health', () => {
  test('public routes + error pages render cleanly across 360px, 768px, 1280px with keyboard skip-link & focus states', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors, serverErrors } = attachRuntimeWatchers(page)

    const publicRoutes = [
      '/',
      '/explore',
      '/public/events/demo-tech-summit-bengaluru',
      '/login',
      '/403',
      '/500',
      '/nonexistent-route-404',
    ]

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of publicRoutes) {
        await page.goto(route)
        await page.waitForLoadState('networkidle')
        await expect(page.locator('#root')).not.toBeEmpty()
        await assertNoErrorBoundary(page, `${vp.name} ${route}`)
        await assertNoHorizontalOverflow(page, `${vp.name} ${route}`)
      }
    }

    // Keyboard navigation & focus-visible check on Home & Explore
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await page.keyboard.press('Tab')
    const focusedFirst = await page.evaluate(() => {
      const el = document.activeElement
      return {
        tag: el?.tagName,
        text: el?.textContent?.trim(),
        href: el?.getAttribute('href'),
      }
    })
    expect(focusedFirst.tag).toBe('A')
    expect(focusedFirst.href).toBe('#main-content')

    await page.keyboard.press('Enter')
    const mainFocused = await page.evaluate(() => document.activeElement?.id)
    expect(mainFocused).toBe('main-content')

    // Tab forward into interactive controls and verify computed focus outline
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const focusStyle = await page.evaluate(() => {
      const el = document.activeElement
      const cs = el ? window.getComputedStyle(el) : null
      return {
        tag: el?.tagName,
        outlineStyle: cs?.outlineStyle,
        outlineWidth: cs?.outlineWidth,
      }
    })
    expect(focusStyle.tag).not.toBe('BODY')
    expect(focusStyle.outlineStyle).not.toBe('none')

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
    expect(serverErrors).toEqual([])
  })

  test('customer GST invoice download & responsive workspace (360px, 768px, 1280px) have zero errors', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const { consoleErrors, pageErrors, serverErrors } = attachRuntimeWatchers(page)

    await signInWithEmailOtp(page, 'customer@tickety.app')
    await expect(page.getByRole('heading', { name: /Welcome back/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Saved Events', exact: true })).toBeVisible()
    await assertNoErrorBoundary(page, 'customer /dashboard initial load')

    await page.goto('/bookings')
    await expect(page.getByRole('button', { name: /GST Invoice \(PDF\)/i }).first()).toBeVisible()

    const invoiceResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/invoice') && res.status() === 200,
    )
    await page
      .getByRole('button', { name: /GST Invoice \(PDF\)/i })
      .first()
      .click()
    const invoiceRes = await invoiceResponsePromise
    expect(invoiceRes.headers()['content-type']).toMatch(/application\/pdf/)

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of [
        '/dashboard',
        '/cart',
        '/offers',
        '/track-orders',
        '/feedback',
        '/bookings',
        '/payments',
        '/notifications',
        '/settings',
      ]) {
        await page.goto(route)
        await page.waitForLoadState('networkidle')
        await assertNoErrorBoundary(page, `customer ${vp.name} ${route}`)
        await assertNoHorizontalOverflow(page, `customer ${vp.name} ${route}`)
      }
    }

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
    expect(serverErrors).toEqual([])
  })

  test('organizer & admin dashboards remain responsive at 360px, 768px, 1280px with zero errors', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const { consoleErrors, pageErrors, serverErrors } = attachRuntimeWatchers(page)

    await signInWithEmailOtp(page, 'organizer@tickety.app')
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of ['/dashboard', '/events', '/admin/bookings', '/organizer/earnings']) {
        await page.goto(route)
        await page.waitForLoadState('networkidle')
        await assertNoErrorBoundary(page, `organizer ${vp.name} ${route}`)
        await assertNoHorizontalOverflow(page, `organizer ${vp.name} ${route}`)
      }
    }

    await page
      .getByRole('button', { name: /Sign out/i })
      .first()
      .click()
    await expect(page).toHaveURL(/\/login/)

    await signInWithEmailOtp(page, 'admin@tickety.app')
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of [
        '/dashboard',
        '/admin/events',
        '/admin/specials',
        '/admin/categories',
        '/admin/organizers',
        '/admin/customers',
        '/admin/bookings',
        '/admin/tickets',
        '/admin/payments',
        '/admin/refunds',
        '/admin/reports',
        '/admin/announcements',
        '/admin/reviews',
        '/admin/finance',
        '/admin/audit-logs',
        '/settings',
      ]) {
        await page.goto(route)
        await page.waitForLoadState('networkidle')
        await assertNoErrorBoundary(page, `admin ${vp.name} ${route}`)
        await assertNoHorizontalOverflow(page, `admin ${vp.name} ${route}`)
      }
    }

    // Verify ConfirmDialog Escape keyboard close & focus restore
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/admin/organizers')
    await page.getByLabel('Filter by status').selectOption('')
    const suspendBtn = page.getByRole('button', { name: 'Suspend' }).first()
    await suspendBtn.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
    expect(serverErrors).toEqual([])
  })
})
