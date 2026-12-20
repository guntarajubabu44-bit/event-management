# Tickety API & Real-Time Reference

All JSON API responses follow `{ "success": true, "data": ..., "message": ..., "pagination": ... }` on success or `{ "success": false, "message": ..., "errors": [...] }` on failure.

## Health, Sitemap & Telemetry

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Pings MongoDB (`200` if healthy, `503` if degraded); returns uptime, memory, DB latency, active jobs, and Socket.IO status. |
| `GET` | `/sitemap.xml` / `/api/sitemap.xml` | Public | Dynamic XML sitemap including legal/static routes and all published upcoming events. |
| `POST` | `/api/client-errors` | Public | Records sanitized runtime boundary errors from client browsers. |

## Authentication & User Account

Short-lived JWT access tokens (`Authorization: Bearer <token>`) paired with rotating `httpOnly` refresh cookies (`tickety_refresh`) and CSRF double-submit header (`X-CSRF-Token` matching `tickety_csrf`).

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Registers `customer` or `organizer` (supports `marketingConsent`), sends email verification code. |
| `POST` | `/api/auth/login` | Public | Password login (email or phone) with `rememberMe` session TTL. |
| `POST` | `/api/auth/login-otp/request` & `/verify` | Public | 6-digit OTP login via email or SMS (MSG91). |
| `POST` | `/api/auth/refresh` | Cookie + CSRF | Rotates refresh token family cleanly with reuse detection. |
| `POST` | `/api/auth/logout` | Cookie + CSRF | Revokes active refresh token and clears cookies. |
| `POST` | `/api/auth/verify-email` & `/resend-verification` | Public | Verifies email address OTP. |
| `POST` | `/api/auth/forgot-password` & `/reset-password` | Public | OTP password recovery; revokes prior tokens on reset. |
| `GET` | `/api/auth/me` | Authenticated | Current user profile (including `marketingConsent` and payment accounts). |
| `PUT` | `/api/auth/me` | Authenticated | Updates phone, `marketingConsent`, and organizer UPI/PhonePe/GPay accounts. |
| `DELETE` | `/api/auth/me` | Authenticated | Requires `{ "confirm": "DELETE" }` (and password if provided); cancels unpaid holds, anonymizes/unlinks past records, deletes user, clears cookies. |

## Public Discovery, Event Details, Waitlist & Bookmarks

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/public/site-content` | Public | CMS hero copy, support email, and announcement banner. |
| `GET` | `/api/categories` / `/api/cities` | Public | Active event categories and featured Indian cities. |
| `GET` | `/api/public/events` | Public | Paginated discovery (`q`, `category`, `city`, `state`, `from`, `to`, `minPrice`, `maxPrice`, `available`, `sort`). |
| `GET` | `/api/public/events/:publicId` | Public | Full event detail, active `ticketTypes` (with early-bird pricing), `organizerProfile`, and `waitlistCount`. |
| `POST` | `/api/public/events/:publicId/waitlist` | Optional Auth | Joins waitlist when `availableSeats === 0`; returns position. |
| `POST` | `/api/public/events/:publicId/save` | Authenticated | Toggles event bookmark on the current user. |
| `GET` | `/api/events/saved` | Authenticated | Lists customer's saved upcoming events. |
| `POST` | `/api/public/coupons/validate` | Public | Computes server-verified coupon discount preview. |
| `GET` | `/api/public/events/:publicId/reviews` | Public | Approved reviews and aggregate rating. |
| `GET` | `/api/public/events/:publicId/review-eligibility` | Customer | Lists checked-in `bookingRef`s eligible to review. |
| `POST` | `/api/public/events/:publicId/reviews` | Customer | Submits review (enforces checked-in `Ticket` or `Attendee`). |

## Bookings, Payments & Webhooks

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/bookings/events/:publicId/book` | Optional Auth | Atomic seat decrement, early-bird & coupon pricing, optional `requiresApproval` gating, 10-minute seat hold. |
| `GET` | `/api/bookings/history` / `/:bookingRef` | Authenticated | Role-scoped booking list and detail view. |
| `PATCH` | `/api/bookings/:bookingRef/cancel` | Owner / Token | Cancels unpaid holds (restoring seats) or queues paid bookings for refund review. |
| `POST` | `/api/bookings/:bookingRef/payment` | Owner / Token | Submits manual UPI/cash reference for organizer verification. |
| `POST` | `/api/bookings/:bookingRef/razorpay/order` & `/verify` | Owner / Token | Creates Razorpay order and verifies payment signature + capture server-side. |
| `POST` | `/api/webhooks/razorpay` | HMAC Raw Body | Verifies `X-Razorpay-Signature` against `req.rawBody` and deduplicates by event ID. |

## Tickets, QR Verification, PDF & Gate Check-In

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/tickets/my` | Customer | Returns issued tickets with HMAC-signed `qrPayload`, `qrSignature`, and `qrDataUrl`; supports `scope=upcoming|past`. |
| `GET` | `/api/tickets/:ticketCode/pdf` | Owner / Org / Admin | Streams downloadable A5 landscape ticket-stub PDF with embedded signed QR code. |
| `GET` | `/api/tickets/lookup` | Organizer / Staff / Admin | Resolves raw ticket code or signed JSON QR payload with signature verification. |
| `PATCH` | `/api/tickets/:ticketCode/checkin` & `/undo` | Organizer / Staff / Admin | Idempotent gate check-in (returns timestamp on repeat scan) and separate explicit undo. |
| `GET` | `/api/events/:eventId/attendees/export` | Organizer / Admin | Formula-injection-safe UTF-8 CSV download of attendees. |

## Organizer & Admin Operations

- **Organizer events**: `POST /api/events`, `GET /api/events`, `PUT /api/events/:id`, `PATCH /api/events/:id/status`, `POST /api/events/:id/duplicate`, `POST /api/events/:id/announce`, `GET /api/events/:id/waitlist`.
- **Organizer coupons & gate staff**: `GET/POST/PUT/DELETE /api/organizer/coupons`, `GET/POST /api/organizer/staff`, `PATCH /api/organizer/staff/:id/status`.
- **Admin**:
  - Organizers & Users: `/api/admin/organizers`, `/api/admin/users`, `/api/admin/customers` (`PATCH .../status` with token revocation).
  - Customer management: `GET /api/admin/customer-analytics` (admin-only database aggregates), `/api/admin/users` (search, filters, pagination, allowlisted sorting), and `/api/admin/users/:id` (audited profile, booking and payment history). Customers can save optional location only with consent through `PUT /api/auth/me`; foreground GPS is opt-in and can be cleared by revoking consent.
  - Event Moderation: `GET /api/admin/events`, `PATCH /api/admin/events/:id/moderation` (`approved | taken_down`).
  - Finance, Refunds & Stats: `GET /api/admin/refunds`, `POST /api/admin/bookings/:id/refund-complete`, `/api/admin/finance/settings`, `/api/stats/dashboard`.
  - Taxonomy, Audit Logs & CMS: `/api/admin/categories`, `/api/admin/cities`, `/api/admin/coupons`, `/api/admin/reviews`, `/api/admin/contact`, `/api/admin/audit-logs`, `/api/admin/site-content`.

## Socket.IO Events

Connect with `auth: { token: "<accessToken>" }`. Unauthenticated sockets are rejected.

- Emit `event:join` with `<eventIdOrPublicId>` to join `event:<eventId>` (and `event:<eventId>:ops` if authorized as owner/staff/admin).
- Server emits:
  - `event:seats` -> `{ eventId, publicId, availableSeats, capacity, status }`
  - `event:metrics` -> `{ eventId, availableSeats, totalBookings, ticketsSold, revenue, checkedInCount, totalTickets }`
  - `notification:new` -> persisted `Notification` document in `user:<userId>`
