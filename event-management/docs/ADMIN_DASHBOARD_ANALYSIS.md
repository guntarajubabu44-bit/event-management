# Admin Dashboard Analysis and Research

**Project:** Tickety event management platform  
**Review date:** 2026-12-17  
**Scope:** Current frontend under `client/src/`, current Express modules under `server/src/`, admin API wiring, dashboard data flow, role checks, and responsive/theme behavior.

## Executive summary

The current project already has a broad, database-backed admin workspace. It is not missing a basic dashboard or the core event-management admin model. Admin workflows cover platform events, organizers, users and roles, bookings, refunds, reports, finance settings, categories and cities, coupons, reviews, support, announcements, security, and audit history.

The most important gaps were reliability and clarity around real data: failed requests could appear as empty data or zero totals; platform activity did not invalidate the global admin dashboard; mobile navigation hid logout; and the workspace did not provide an admin-wide persistent theme. These have been addressed. The dashboard now also reports live API, MongoDB, realtime, and uptime values from the existing health endpoint, and labels period-based metrics separately from current/all-time totals. Remaining work should focus on full responsive review and safeguards for higher-risk administrative actions.

No missing MongoDB model or API was found that blocks the existing core admin flows. A system-health API already exists, though the dashboard does not yet present its status.

## Current architecture and feature coverage

### Frontend

- `client/src/app/Router.jsx` defines lazy-loaded routes and role guards.
- Shared workspace shell and navigation live in `client/src/app/ProtectedLayout.jsx` and `client/src/app/Navbar.jsx`.
- Admin pages live in `client/src/features/admin/` and call `client/src/features/admin/api.js`.
- The admin-only `Platform analysis & roadmap` page is available at `/admin/analysis`; it summarizes findings in-product and displays live API, MongoDB, realtime, and payment-gateway configuration status.
- TanStack Query manages server data; Socket.IO invalidation is handled in `client/src/app/SocketSync.jsx`.
- Recharts powers revenue, booking, and category charts in `AdminDashboard.jsx`.

### Backend

- Admin endpoints are defined in `server/src/modules/admin/routes.js`; controllers and business logic are in the same module.
- Admin data models include `Review`, `SiteContent`, `PlatformSettings`, `ContactMessage`, `Category`, `City`, `Coupon`, and `AuditLog` in `server/src/modules/admin/model.js`.
- Core platform models for users, events, bookings, payments, tickets, and notifications are registered by `server/src/app.js`.
- Admin endpoints apply `requireAuth` and `requireRole('admin')`; dashboard stats explicitly allow the roles that have dashboard views.
- API health is reported at `/api/health`, including database connectivity, latency, socket status, and background-job status.
- The admin dashboard now reads `/api/health` for API state, MongoDB ping latency, realtime status, and server uptime; it does not present hardcoded job state as a live measurement.

### Existing admin capabilities

| Area | Existing capability | Backend/data source |
|---|---|---|
| Overview | Range selector, MongoDB-backed KPIs, trend charts, pending work, top events, upcoming events, recent bookings, audit trail | `GET /api/stats/dashboard`, `GET /api/admin/audit-logs` |
| Events | Platform event search/listing, moderation, lifecycle and deletion actions | `/api/admin/events`, event services/models |
| Users | Search, details, role changes, activate/deactivate | `/api/admin/users` |
| Organizers | Application review and approval/rejection | `/api/admin/organizers` |
| Bookings and payments | Booking queue, manual payment verification, booking status and refund workflows | Admin booking/payment endpoints |
| Refunds | Cancellation/refund queue, completion action, pagination | `/api/admin/refunds`, refund-completion endpoint |
| Finance and reports | Commission setting, totals, date filtering, CSV exports | `/api/admin/finance/settings`, `/api/admin/reports` |
| Platform content | Homepage copy, support email, announcement banner | `/api/admin/site-content` |
| Catalog and promotion | Categories, cities, coupons | `/api/admin/categories`, `/api/admin/cities`, `/api/admin/coupons` |
| Trust and support | Review moderation, inquiry/complaint resolution, announcements | Admin reviews/contact/announcement endpoints |
| Governance | Audit log viewer, session revocation, password change, role-permission summary | `/api/admin/audit-logs`, `/api/admin/security` |

## Findings

### Correctness and data trust

1. **Dashboard errors could look like valid zeros.** The dashboard merged default zero values into its view. If the API failed, operators could read those values as actual totals. This now displays an error with retry and hides the metrics until data loads.
2. **Audit errors could look like an empty audit history.** The dashboard and audit page now distinguish errors from successful empty results and offer retry.
3. **The dashboard range does not apply uniformly to every statistic.** In `getDashboardStats`, booking and payment aggregates use the selected date range, while user totals, event totals, pending queues, ticket/check-in totals, and category counts are all-time/current-state figures. This can be correct, but the interface should state which values are period-based and which are current/all-time.
4. **Global live updates previously missed the admin overview.** Event metrics were sent to event operations and organizer rooms, not to an admin-wide room. Admins now receive a detail-free invalidation signal for event updates, audited admin actions, and new registrations. Dashboard statistics and audit queries refresh without broadcasting user/payment details.
5. **“Real-time” has a limited scope.** User registration, support changes, category changes, and some moderation/configuration actions do not necessarily emit the same event metric signal. Those totals may update on explicit refresh or a later query refetch. Avoid describing every dashboard value as live until all relevant mutations trigger invalidation.
6. **Admin finance settings and CMS forms depend on successful initial reads.** They now show retry states instead of inviting edits against blank/default form values. Finance statistics also distinguish loading/error from actual zero values.
7. **System health was available but absent from the admin overview.** The dashboard now polls the existing health endpoint every 30 seconds and shows API, MongoDB, realtime, and uptime states with error/retry feedback.

### UI and interaction

1. The sidebar had many role-specific destinations and used corrupted-looking icon glyphs in its source presentation. Navigation glyphs were replaced, and the current route is explicitly marked active.
2. The mobile breakpoint hid the account block containing logout. Logout is now visible at mobile widths.
3. A dark-theme token set existed but did not cover the authenticated admin workspace. A persisted workspace theme toggle and shared dark surface styles are now present.
4. The dashboard already includes real analytics, operational queues, upcoming events, recent bookings, and audit activity. The current pass adds a manual refresh control and last-refreshed time; it does not replace the existing dashboard with sample data.
5. Admin pages use a shared style sheet with multiple legacy and newer rule layers. This increases the chance of inconsistent overrides. Consolidating the CSS should be a separate, visually reviewed change.
6. Responsive behavior needs browser review at narrow widths. Wide operational tables can use a scrollable table container; the surrounding page should still reflow and preserve access to controls.

### Security and backend integration

1. Admin routes have server-side authentication and admin role guards; frontend route guards are supplemental, not the security boundary.
2. The server uses configured CORS, Helmet, rate limits, input sanitization, JWT access tokens, refresh sessions in HTTP-only cookies, CSRF verification, and file upload size/type checks including magic-byte checks.
3. Audit logs are persisted and the admin UI exposes filters and pagination. Review retention, sensitive-field exclusion, and export controls as operational policy before production scale.
4. The security page provides session revocation and password change, but no admin-specific step-up prompt or MFA configuration was found in the admin interface. Consider stronger verification for role changes, session revocation, and refund completion.
5. Razorpay, email, and SMS integrations depend on provider credentials. Automated tests can validate local logic, but live provider behavior must be validated separately in a controlled environment.

## Prioritized implementation plan

### P0 — Keep data truthful and protect privileged actions

- **Implemented:** show request failures separately from real empty/zero results; provide retry for admin analytics and management data.
- **Implemented:** send a detail-free admin-wide Socket.IO signal for event activity, audited administrative changes, and registrations; invalidate live dashboard and audit queries.
- **Next:** label each metric as selected-period, all-time, or current-state; review refund idempotency, role-change safeguards, and audit coverage for every privileged mutation.

### P1 — Workspace usability and consistent states

- **Implemented:** persistent light/dark workspace theme, mobile logout, clearer navigation glyphs, dashboard manual refresh and freshness timestamp.
- **Implemented:** operational health status panel and explicit selected-range versus current/all-time KPI labels.
- **Next:** verify keyboard navigation/focus, reduced motion, contrast, 320 CSS pixel reflow, table scroll containment, and mobile menu density in a browser.
- Consolidate overlapping CSS rules only after capturing the current UI and checking public, customer, organizer, and admin pages for regressions.

### P2 — Dashboard metric semantics and operational monitoring

- Mark period-based chart/booking/revenue values versus current/all-time user/event/queue values.
- Add an admin-visible API health panel using the existing health endpoint; show database, realtime, and job state without exposing internal secrets.
- Decide whether all administrative mutations should invalidate shared dashboard data immediately or whether a documented refresh interval is sufficient.
- Review aggregate query cost and MongoDB indexes with realistic data volume before adding additional chart series.

### P3 — Admin workflow completeness

- Walk each workflow end-to-end: search/filter, pagination, validation, confirmation, pending state, success/error feedback, and permission denial.
- Consider platform-wide search and bulk actions only where the operation can be audited and safely undone.
- Add audit export/retention policy and security monitoring if required by the platform's operating model.

### P4 — Production verification

- Maintain role/ownership and financial workflow tests.
- Run browser checks on desktop, tablet, and mobile; test keyboard-only navigation and light/dark mode.
- Verify Razorpay signatures/webhooks and outbound email/SMS with provider test credentials before production rollout.

## Research basis

- OWASP recommends deny-by-default authorization, least privilege, permission checks on each request, and logging authorization events. See the [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) and [OWASP Developer Guide access-control checklist](https://devguide.owasp.org/en/04-design/02-web-app-checklist/07-access-controls/).
- OWASP logging guidance distinguishes audit/transaction trails from security-event logs and emphasizes attributable administrative actions. See the [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
- WCAG 2.2 reflow guidance targets presentation at 320 CSS pixels without loss of information or functionality; data tables may need their own contained horizontal scroll. See [W3C Understanding Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html). Keyboard-operable controls should retain visible focus as described in [W3C Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible).

## Verification record

- Client production build: passed after the current UI changes.
- Client lint: 0 errors; 9 warnings remain in other pages, primarily existing hook/dependency and render-purity warnings.
- Backend integration suite: 61 tests passed across 10 files after customer consent/location and admin analytics coverage was added.
- Playwright role smoke tests: all three customer, organizer, and admin scenarios reported `ok`; the runner stalled during shutdown without printing its final summary, so it was interrupted after confirming the isolated E2E ports had closed.
- Browser visual/responsive review and live third-party provider verification remain to be performed.
