# Tickety Zero-Regression Migration Plan (`docs/PLAN.md`)

**Goal:** Resolve correctness/security/performance defects identified in [AUDIT.md](file:///c:/Users/YTC%20CHINTAPALLI/Desktop/RAJU%20ALL%20PROJECTS/rajubau.projects/event-management/docs/AUDIT.md), migrate UI cleanly to the **Ticket Stub** design system (`#FBF7F0`, `#14121A`, `#F2542D`, `#FFB400`, `#2B59FF`, `#1F9D55`, `#D93025`, `Bricolage Grotesque`, `Inter`), and preserve 100% of existing API contracts and behaviours across every phase.

---

## Prioritized Phase-by-Phase Execution Plan

### Phase 1 — P0 Security, Validation & Concurrency Hotfixes (No Contract Changes)
**Why first:** Fixes overselling/double-seat-restoration bugs and hardens missing input validators without changing any response shapes or UI.

1. **Fix double seat restoration (`bookings/service.js`):**
   - Ensure `availableSeats += booking.quantity` happens at most once per booking lifecycle (e.g., introduce/track `seatsReleased` boolean on `Booking` or disallow seat increment in `completeBookingRefund` when `bookingStatus === 'cancelled'` and seats were already restored).
2. **Atomic `TicketType` / package capacity enforcement (`events/service.js`, `bookings/service.js`):**
   - Replace delete-and-reinsert `syncTicketTypes` with stable upsert matching existing `TicketType` IDs/names and track `availableSeats` per `TicketType`.
   - In `createBooking`, atomically decrement `TicketType.availableSeats` alongside `Event.availableSeats` (with rollback if either fails).
3. **Close route validation & security gaps:**
   - Add `express-validator` schemas for `POST /api/events`, `PUT /api/events/:id`, `DELETE /api/events/:id/images`, `PATCH /api/admin/payments/:paymentId/*`, and missing `:id` `isMongoId()` rules on `admin/routes.js`.
   - Whitelist `sort` keys in `listEvents` (`events/service.js`) matching `listPublicEvents`.
   - Add `verifyCsrf` on `POST /api/auth/logout` and rate-limit / validate payload size + schema on `POST /api/client-errors`.
4. **Tests:** Add Vitest + Supertest regression specs for double-refund seat bounds, package-capacity oversell rejection, and invalid ID/sort rejection.

---

### Phase 2 — API Contract Uniformity & Paise Integer Migration (Backwards-Compatible)
**Why next:** Establishes consistent `{ success: false, message, errors: [] }` responses and exact integer `paise` math (`Rule 5`, `Rule 6`, `Rule 7`) without breaking existing callers during rollout.

1. **Standardize error payload (`shared/utils/http.js`, `shared/middleware/errorHandler.js`):**
   - Update `fail(res, message, status = 400, errors = [])` so all error responses consistently return `{ success: false, message, errors }`.
2. **Paise integer storage + dual-field transition (`events`, `bookings`, `payments`, `admin`):**
   - Write an idempotent database migration script (`server/scripts/migrate-paise.js`) storing integer `*Paise` values (or converting canonical money fields + `schemaVersion: 2`).
   - Add shared `toPaise()` / `fromPaise()` server helpers and update `client/src/lib/format.js` to format INR via `new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
   - Keep adapter compatibility or coordinate server + client + seed update behind a single release boundary, verified across `Razorpay` order (`amount`), webhook verification, commission split, and PDF generation.
3. **Server-side filtering for paginated customer lists:**
   - Add `?q=`, `?status=`, `?scope=` query filters to `GET /api/bookings/history` and `GET /api/payments/history` so `BookingHistory` and `PaymentHistory` search across all pages instead of only the current 10 items.

---

### Phase 3 — "Ticket Stub" Design System, Shared UI Primitives & Accessibility
**Why third:** Establishes the visual system once in tokens + primitives (`Rule 9`) so feature pages migrate cleanly without one-off CSS.

1. **Update theme tokens & fonts (`client/index.html`, `client/src/index.css`):**
   - Load `Bricolage Grotesque` (headings) + `Inter` (UI) and enforce `font-variant-numeric: tabular-nums` utility across prices, counts, timers, and stats.
   - Replace Indigo/Rani tokens in `index.css` with **Ticket Stub** CSS custom properties (`--color-paper: #FBF7F0`, `--color-ink: #14121A`, `--color-accent: #F2542D`, `--color-marigold: #FFB400`, `--color-blue: #2B59FF`, `--color-success: #1F9D55`, `--color-danger: #D93025`), full dark-mode `[data-theme='dark']` variable parity, `8px` spacing scale, `12–20px` radii, soft layered shadows, and `<= 250ms` transitions respecting `prefers-reduced-motion`.
   - Consolidate and retire legacy/conflicting theme blocks in `App.css` and dark-mode overrides inside `AdminLayout`.
2. **Upgrade `<TicketCard />` & extract missing shared UI primitives (`client/src/components/ui/`):**
   - Update `TicketCard.jsx` (perforated divider, circular side notches, `<= 250ms` tear-off stub with price + primary action).
   - Extract accessible `Input`, `Select`, `Textarea`, `Modal` / `ConfirmDialog` (adding `Escape` handler, initial focus, focus trap, scroll lock), `Drawer` (for mobile sidebar/filters), and `Table` components.
   - Update `OrganizerDashboard.jsx` Recharts tooltips to read CSS custom properties instead of inline hex `style={{}}`.
3. **Fix all `oxlint` warnings (9 -> 0) & Staff sidebar navigation:**
   - Replace `Date.now()` inside `useMemo` (`BookingHistory`), move `Events.jsx` toast init out of `useEffect`, stabilize `useMemo` array deps, and add `/dashboard` to `NAV_BY_ROLE.staff.main`.

---

### Phase 4 — Page-by-Page UI Migration & Event Approval / Order Enhancements
**Why fourth:** Migrates UI workspaces incrementally onto the shared primitives while adding missing target workflows cleanly.

1. **Workspace UI migration (presentation-only swaps per workspace):**
   - Public discovery (`HomePage`, `ExploreEvents`), `PublicEvent` (break 1,736-line monolith into subcomponents: `MediaGallery`, `TicketSelector`, `CheckoutStub`, `WaitlistPanel`, `ReviewsSection`), Customer (`CustomerDashboard`, `BookingHistory`, `BookingDetails`, `PaymentHistory`, `Settings`), Organizer (`Events`, `EventCreate`/`Edit`, `AdminBookings`, `OrganizerDashboard`, `CheckInScanner`), and Admin (`AdminLayout`, `AdminDashboard`, + admin management pages).
2. **Pre-publish Event Approval Workflow (`events`, `admin`):**
   - Add configurable platform setting (`requireEventApproval`, default configurable so seeded/existing tests still pass unless enabled) where organizer submissions enter `moderationStatus: 'pending'`, show a clear "Pending Admin Review" badge in organizer/admin UIs, and emit real-time admin notifications upon submission and organizer notifications upon approval/rejection.
3. **Order / Multi-tier Checkout readiness (optional extension if needed):**
   - Allow an `Order` wrapper (`orderRef`, `items[]` referencing `TicketType._id`, `quantity`, `unitPricePaise`) while adapting `Booking` endpoints so existing single-booking payloads remain valid.

---

### Phase 5 — Query Performance, Deduplication & Cleanup
1. **Eliminate N+1 loops:** Batch `cancelEventBookings` updates (`BulkWrite` / `updateMany` + batched `Notification.insertMany`), batch `sendAdminAnnouncement`, remove duplicate `Event.find().distinct()` in `getDashboardStats`, and avoid calling full `releaseExpiredHolds()` synchronously on every public `GET /public/events` request (rely on background sweep + per-event sweep on detail/checkout).
2. **Add missing compound indexes:** `{ status: 1, moderationStatus: 1, startDate: 1 }` on `Event`, `{ booking: 1, gatewayOrderId: 1 }` on `Payment`, `{ owner: 1, createdAt: -1 }` on `Coupon`.
3. **Consolidate shared helpers & remove proven dead code:** Unify `escapeCsvCell` into `server/src/shared/utils/csv.js`, extract a shared `releaseBookingSeatsAndTickets()` helper, remove unused `react.svg` / `vite.svg` and dead `VITE_ADMIN_EMAIL` env reference.
4. **Decide & align test runner:** Confirm whether to keep **Vitest + Supertest** (61 passing specs) or add Jest alias/migration; keep Playwright 3-role E2E suite green (`npm run test:e2e`).

---

## Regression Checklist of Current Behaviours (Must Stay Green After Every Phase)

- [ ] **Auth & RBAC:**
  - Customer & pending organizer registration (`POST /api/auth/register`), pending organizers blocked from `login` and protected endpoints (`403`).
  - Email/Phone OTP request & 6-digit verify (`POST /api/auth/login-otp/*`), email verification (`verify-email`), forgot/reset/change password.
  - Rotating httpOnly `tickety_refresh` cookie + reuse family revocation + `tickety_csrf` double-submit protection (`POST /api/auth/refresh`).
  - Customers cannot hit organizer/admin APIs (`403`); organizers cannot read/mutate other organizers' events, bookings, payments, coupons, or staff (`404`); `staff` can lookup & check in employer tickets only (`403` on event edits).
- [ ] **Public Discovery & Event Details:**
  - `/explore` URL query sync (`q`, `city`, `state`, `category`, `from`, `to`, `minPrice`, `maxPrice`, `available`, `sort`).
  - Public event view exposes `ticketTypes`, early-bird active pricing, `organizerProfile`, `waitlistCount`, Maps links, `.ics` & Google Calendar links, bookmarks (`save`), and review eligibility (`checked_in` or `completed` only).
- [ ] **Atomic Booking, Holds & Cancellation:**
  - Concurrent bookings cannot oversell `Event.availableSeats` (returns `409`).
  - Unpaid `advance_pending` bookings expire after `HOLD_MINUTES`, cancelling booking/tickets/payments and restoring `availableSeats` once (never exceeding `capacity`).
  - Duplicate same-day booking per event + customer/email returns `409`.
  - Coupon discount calculation (`percentage`/`fixed`, min spend, max cap, date bounds, atomic `usageLimit`), guest `bookingAccessToken` access & cancellation.
- [ ] **Payments & Webhooks:**
  - Razorpay order fetch/create, HMAC signature check + gateway capture verify, `POST /api/webhooks/razorpay` raw-body HMAC verification, `WebhookEvent` deduplication, out-of-order `refund.processed` / `payment.captured`.
  - Manual UPI submit (`submitted`), organizer/admin verify (computes `platformCommission` & `organizerNetAmount`, confirms booking, issues `Ticket`s) and reject (`rejectionReason`).
- [ ] **QR Tickets, PDFs & Check-In:**
  - Multi-seat booking issues 1 signed `Ticket` per seat (`TCK-...`), generates PNG QR DataURL and A5 PDF pass (`/api/tickets/:ticketCode/pdf`).
  - Scanning valid QR checks in once; second scan returns `alreadyCheckedIn: true` with timestamp; separate `/checkin/undo` resets and writes `AuditLog`.
- [ ] **Real-Time & Governance:**
  - Socket.IO rejects unauthenticated connections; joins `event:<id>`, `:ops`, `organizer:<id>`, `admin:metrics`; seat updates & notifications sync live and refetch on reconnect.
  - Deleting an event with bookings archives/cancels instead of hard deleting (`Event` retained, paid bookings queued for refund, unpaid closed).
  - Admin controls: user suspend/activate + role change (revokes sessions), organizer approve/reject, event takedown/feature, refunds overview, categories/cities, coupons, reviews, support inbox, broadcasts, CSV formula-injection protection, security revoke-all.
- [ ] **Verification Gates Before Sign-Off:**
  - `cd event-management/server && npm test` (all specs pass)
  - `cd event-management && npm run lint` (`0` errors, target `0` warnings)
  - `cd event-management && npm run build` (`vite build` succeeds)
  - `cd event-management && npm run test:e2e` (Playwright customer, organizer, admin flows pass)
