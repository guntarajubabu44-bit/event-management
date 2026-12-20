# Tickety Repository Audit (`Phase 0`)

> **Scope & Verification Basis:** Full repository read across `event-management/server/`, `event-management/client/`, `event-management/e2e/`, `.github/workflows/ci.yml`, `README.md`, and git history (`git log`, `git diff`, `git ls-files`). Runtime verification was performed via Vitest + Supertest (`event-management/server/tests/*.test.js` against local MongoDB), Playwright Chromium/Edge smoke tests (`event-management/e2e/smoke-roles.spec.js`), `oxlint`, `vite build`, and `node --check`. Live third-party integrations without credentials in `server/.env` (Razorpay, Cloudinary, SMTP, MSG91) are explicitly marked **unverified**.

---

## 1. Repository Map

### 1.1 Client Pages & Routes (`event-management/client/src/App.jsx`)

| Route | Component | File | Auth / Role Guard | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `/` | `HomePage` | `client/src/pages/HomePage.jsx` | Public | Landing page displaying CMS hero/announcement content (`GET /api/public/site-content`). |
| `/explore` | `ExploreEvents` | `client/src/pages/ExploreEvents.jsx` | Public | Public event discovery with search, category, city, state, date, price, availability, and sort filters. |
| `/public/events/:publicId` | `PublicEvent` | `client/src/pages/PublicEvent.jsx` | Public (optional auth) | Public event detail, gallery/video preview, seat booking, coupon validation, payment follow-up, and reviews. |
| `/about` | `About` | `client/src/pages/About.jsx` | Public | Static brand/mission page. |
| `/contact` | `Contact` | `client/src/pages/Contact.jsx` | Public | Public inquiry/complaint submission form (`POST /api/contact`). |
| `/login` | `Login` | `client/src/pages/Login.jsx` | Public | Email/Phone OTP sign-in (password login UI is not exposed). |
| `/register` | `Register` | `client/src/pages/Register.jsx` | Public | Customer or Organizer registration with Indian state/city selection. |
| `/forgot-password` | `ForgotPassword` | `client/src/pages/ForgotPassword.jsx` | Public | Password recovery request + OTP reset form. |
| `/reset-password` | `ResetPassword` | `client/src/pages/ResetPassword.jsx` | Public | Token-query password reset page (mismatched with backend OTP API). |
| `/dashboard` | `Dashboard` | `client/src/pages/Dashboard.jsx` | Protected (`customer`, `organizer`, `admin`) | Role-switched view: `CustomerDashboard`, `OrganizerDashboard`, or `AdminDashboard`. |
| `/events` | `Events` | `client/src/pages/Events.jsx` | Protected (`organizer`, `admin`; customers redirected to `/explore`) | Paginated event management grid with search/filter/sort. |
| `/events/new` | `EventCreate` | `client/src/pages/EventCreate.jsx` | Protected (`organizer`, `admin`) | Create draft/published event + upload images/videos. |
| `/events/:id` | `EventDetails` | `client/src/pages/EventDetails.jsx` | Protected (`organizer`, `admin`) | Event status transitions, delete, attendee CRUD, RSVP filter, and check-in toggle. |
| `/events/:id/edit` | `EventEdit` | `client/src/pages/EventEdit.jsx` | Protected (`organizer`, `admin`) | Edit event details, packages, services, venues, blocked dates, media. |
| `/bookings` | `BookingHistory` | `client/src/pages/BookingHistory.jsx` | Protected (all roles) | Booking history table, search/status filters, receipt print, cancel, Razorpay/manual UPI follow-up. |
| `/bookings/:bookingRef` | `BookingDetails` | `client/src/pages/BookingDetails.jsx` | Protected (all roles) | Single booking detail view and cancellation request trigger. |
| `/payments` | `PaymentHistory` | `client/src/pages/PaymentHistory.jsx` | Protected (all roles) | Payment history table, search/status filter, printable receipt for verified payments. |
| `/notifications` | `Notifications` | `client/src/pages/Notifications.jsx` | Protected (all roles) | User notification inbox with mark-read and mark-all-read. |
| `/settings` | `Settings` | `client/src/pages/Settings.jsx` | Protected (all roles) | Update phone number and (for organizer/admin) UPI/PhonePe/GPay/bank payment accounts. |
| `/admin/bookings` | `AdminBookings` | `client/src/pages/AdminBookings.jsx` | Protected (`organizer`, `admin`) | Submitted payment verification queue, booking status management, CSV export, manual refund completion. |
| `/admin/organizers` | `AdminOrganizers` | `client/src/pages/AdminOrganizers.jsx` | Protected (`admin`) | Approve/reject organizer applications. |
| `/admin/customers` | `AdminCustomers` | `client/src/pages/AdminCustomers.jsx` | Protected (`admin`) | Search customers and activate/deactivate accounts. |
| `/admin/categories` | `AdminCategories` | `client/src/pages/AdminCategories.jsx` | Protected (`admin`) | Create and activate/hide event categories. |
| `/admin/coupons` | `AdminCoupons` | `client/src/pages/AdminCoupons.jsx` | Protected (`admin`) | Create, toggle active state, and delete discount coupons. |
| `/admin/reviews` | `AdminReviews` | `client/src/pages/AdminReviews.jsx` | Protected (`admin`) | Approve/reject customer event reviews. |
| `/admin/contact` | `AdminContact` | `client/src/pages/AdminContact.jsx` | Protected (`admin`) | Review and resolve/reopen public inquiries and complaints. |
| `/admin/finance` | `AdminFinance` | `client/src/pages/AdminFinance.jsx` | Protected (`admin`) | View volume/commission totals and update platform commission %. |
| `/admin/content` | `AdminContent` | `client/src/pages/AdminContent.jsx` | Protected (`admin`) | Edit public hero copy, announcement banner, and support email. |
| `*` | `NotFound` | `client/src/pages/NotFound.jsx` | Public | Renders `PagePlaceholder` 404 message. |

*(Helper components: `Navbar.jsx`, `ProtectedLayout.jsx`, `ProtectedRoute.jsx`, `ErrorBoundary.jsx`, `EventCard.jsx`, `EventForm.jsx`, `AttendeeForm.jsx`, `AttendeeTable.jsx`, `Pagination.jsx`, `StatusBadge.jsx`, `Loader.jsx`, `Toast.jsx`. Note: `CustomerDashboard.jsx` and `AdminDashboard.jsx` are rendered inside `Dashboard.jsx` rather than separate routes.)*

---

### 1.2 API Routes (`event-management/server/server.js`)

| Method & Path | Auth / Role | Rate Limit | Line(s) | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/health` | Public | — | 82 | Health & MongoDB connection state. |
| `GET /api/payments/config` | Public | — | 83 | Reports `{ razorpayEnabled: Boolean(razorpay) }`. |
| `GET /api/public/site-content` | Public | — | 84 | Public CMS content (`SiteContent`). |
| `GET /api/admin/site-content` | `auth`, `admin` | — | 85 | Fetch CMS content for admin editor. |
| `PUT /api/admin/site-content` | `auth`, `admin` | — | 86 | Upsert public CMS content. |
| `GET /api/admin/finance/settings` | `auth`, `admin` | — | 87 | Fetch `commissionPercent`. |
| `PUT /api/admin/finance/settings` | `auth`, `admin` | — | 88 | Update `commissionPercent` (0–50). |
| `GET /api/admin/coupons` | `auth`, `admin` | — | 89 | Paginated coupon list. |
| `POST /api/admin/coupons` | `auth`, `admin` | — | 90 | Create coupon. |
| `PUT /api/admin/coupons/:id` | `auth`, `admin` | — | 91 | Update allowed coupon fields. |
| `DELETE /api/admin/coupons/:id` | `auth`, `admin` | — | 92 | Delete coupon. |
| `POST /api/public/coupons/validate` | Public | `publicBookingLimit` (20/hr) | 93 | Validate coupon and compute discount for subtotal. |
| `GET /api/notifications` | `auth` | — | 94 | Paginated notifications + unread count for `req.user`. |
| `PATCH /api/notifications/read-all` | `auth` | — | 95 | Mark all user notifications read. |
| `PATCH /api/notifications/:id/read` | `auth` | — | 96 | Mark one owned notification read. |
| `POST /api/contact` | Public | 8/hr | 97 | Store inquiry/complaint and forward email if SMTP + `CONTACT_EMAIL` set. |
| `GET /api/admin/contact` | `auth`, `admin` | — | 98 | Paginated contact messages filtered by `status`/`kind`. |
| `PATCH /api/admin/contact/:id/status` | `auth`, `admin` | — | 99 | Toggle contact message `new`/`resolved`. |
| `GET /api/categories` | Public | — | 101 | Active categories (falls back to `defaultCategories`). |
| `GET /api/admin/categories` | `auth`, `admin` | — | 102 | All categories. |
| `POST /api/admin/categories` | `auth`, `admin` | — | 103 | Create category. |
| `PUT /api/admin/categories/:id` | `auth`, `admin` | — | 104 | Update category. |
| `GET /api/public/events` | Public | — | 105 | Search/filter/paginate published events. |
| `GET /api/public/events/:publicId` | Public | — | 106 | Get single published event by `publicId`. |
| `GET /api/public/events/:publicId/reviews` | Public | — | 107 | Approved reviews + rating summary for published event. |
| `POST /api/public/events/:publicId/reviews` | `auth`, `customer` | — | 108 | Submit pending review for completed booking on published event. |
| `GET /api/admin/reviews` | `auth`, `admin` | — | 109 | Paginated reviews by `status`. |
| `PATCH /api/admin/reviews/:id/status` | `auth`, `admin` | — | 110 | Approve or reject a review. |
| `POST /api/bookings/events/:publicId/book` | `optionalAuth` | `publicBookingLimit` (20/hr) | 111–173 | Create booking, atomically decrement `availableSeats`, apply coupon, issue `bookingAccessToken`. |
| `POST /api/bookings/:bookingRef/payment/order` | `optionalAuth` + owner/token | `publicBookingLimit` (20/hr) | 176–190 | Create/reuse Razorpay order. |
| `POST /api/bookings/:bookingRef/payment/verify` | `optionalAuth` + owner/token | `publicBookingLimit` (20/hr) | 191–213 | Verify Razorpay signature, fetch/capture payment, apply verification. |
| `POST /api/webhooks/razorpay` | Razorpay HMAC signature | — | 214–229 | Handle `payment.captured` and `payment.failed` webhooks. |
| `POST /api/bookings/:bookingRef/payment` | `optionalAuth` + owner/token | `publicBookingLimit` (20/hr) | 230–243 | Submit manual UPI/cash payment reference (`submitted`). |
| `GET /api/bookings/history` | `auth` (`customer`/`organizer`/`admin`) | — | 245 | Role-scoped booking history. |
| `GET /api/payments/history` | `auth` | — | 246 | Role-scoped payment history. |
| `GET /api/bookings/:bookingRef` | `auth` | — | 247 | Role/owner-scoped booking details. |
| `PATCH /api/bookings/:bookingRef/cancel` | `optionalAuth` + customer/token | — | 248 | Cancel unpaid booking (restores seats) or request cancellation/refund if paid. |
| `GET /api/admin/bookings` | `auth`, `organizer`/`admin` | — | 249 | Scoped bookings list with search/status filters. |
| `GET /api/admin/payments` | `auth`, `organizer`/`admin` | — | 250 | Scoped payments list with status filter. |
| `PATCH /api/admin/bookings/:id/status` | `auth`, `organizer`/`admin` | — | 251–265 | Change booking status (`confirmed`, `rejected`, `completed`, `cancelled`). |
| `PATCH /api/admin/payments/:paymentId/verify` | `auth`, `organizer`/`admin` | — | 266 | Verify submitted manual payment, compute commission, update booking. |
| `POST /api/admin/bookings/:id/refund-complete` | `auth`, `organizer`/`admin` | — | 267 | Refund Razorpay payments or confirm manual refund and restore seats. |
| `POST /api/auth/register` | Public | `/api/auth` (60/15m) | 268–277 | Register customer (immediate JWT) or organizer (`pending`, no JWT). |
| `POST /api/auth/login-otp/request` | Public | `/api/auth` + `loginOtpRequestLimit` (10/10m prod) | 278–326 | Generate 6-digit OTP and send via SMTP/MSG91 (or return `developmentOtp` in non-prod). |
| `POST /api/auth/login-otp/verify` | Public | `/api/auth` + `loginOtpVerifyLimit` (15/15m) | 327–349 | Verify 6-digit OTP (max 5 attempts) and issue JWT. |
| `POST /api/auth/login` | Public | `/api/auth` (60/15m) | 350–356 | Email/phone + password login issuing JWT. |
| `GET /api/auth/me` | `auth` | `/api/auth` (60/15m) | 357 | Current user profile + `paymentAccounts`. |
| `PUT /api/auth/me` | `auth` | `/api/auth` (60/15m) | 358 | Update phone and (`organizer`/`admin` only) `paymentAccounts`. |
| `POST /api/auth/logout` | `auth` | `/api/auth` (60/15m) | 359 | Stateless `{ loggedOut: true }` response. |
| `POST /api/auth/forgot-password` | Public | `/api/auth` + `recoveryLimit` (5/hr) | 360 | Generate 6-digit password reset code (returns `resetToken` in non-prod if no SMTP). |
| `POST /api/auth/reset-password` | Public | `/api/auth` + `recoveryLimit` (5/hr) | 361 | Verify email + 6-digit OTP and update hashed password. |
| `POST /api/events` | `auth`, `organizer`/`admin` | — | 363 | Create event (`draft` or `published`). |
| `GET /api/events/search` | `auth` *(missing role check)* | — | 364 | Search owned/all events by `q`. |
| `GET /api/events` | `auth` *(missing role check)* | — | 365 | List/filter owned/all events. |
| `GET /api/events/:id` | `auth` + `ownedEvent` | — | 366 | Fetch single owned/all event. |
| `PUT /api/events/:id` | `auth`, `organizer`/`admin` + `ownedEvent` | — | 367 | Update event fields. |
| `POST /api/events/:id/images` | `auth`, `organizer`/`admin` + `ownedEvent` | — | 368 | Upload up to 10 images (8 MB each) via Multer + Cloudinary. |
| `POST /api/events/:id/videos` | `auth`, `organizer`/`admin` + `ownedEvent` | — | 369 | Upload up to 5 videos (80 MB each) via Multer + Cloudinary. |
| `DELETE /api/events/:id/images` | `auth`, `organizer`/`admin` + `ownedEvent` | — | 370 | Remove image URL from event and Cloudinary. |
| `DELETE /api/events/:id` | `auth`, `organizer`/`admin` + `ownedEvent` | — | 371 | Delete event + attendees if zero bookings exist. |
| `PATCH /api/events/:id/status` | `auth`, `organizer`/`admin` + `ownedEvent` | — | 373 | Transition event status (`draft`→`published`/`cancelled`→`ongoing`→`completed`). |
| `POST /api/events/:eventId/attendees` | `auth`, `organizer`/`admin` | — | 375 | Add attendee to guest list (up to `event.capacity`). |
| `GET /api/events/:eventId/attendees` | `auth`, `organizer`/`admin` | — | 376 | Paginated/filtered attendee list for event. |
| `GET /api/attendees/:id` | `auth`, `organizer`/`admin` | — | 378 | Fetch owned attendee. |
| `PUT /api/attendees/:id` | `auth`, `organizer`/`admin` | — | 379 | Update attendee name, email, phone, `rsvpStatus`. |
| `DELETE /api/attendees/:id` | `auth`, `organizer`/`admin` | — | 380 | Delete attendee. |
| `PATCH /api/attendees/:id/checkin` | `auth`, `organizer`/`admin` | — | 381 | Toggle `checkedIn` on confirmed attendee for published/ongoing event. |
| `GET /api/admin/organizers` | `auth`, `admin` | — | 383–389 | List/search organizers by `organizerStatus`. |
| `PATCH /api/admin/organizers/:id/status` | `auth`, `admin` | — | 390–398 | Approve or reject organizer account. |
| `GET /api/admin/customers` | `auth`, `admin` | — | 399 | List/search customer accounts. |
| `PATCH /api/admin/customers/:id/status` | `auth`, `admin` | — | 400 | Activate/deactivate customer account. |
| `GET /api/stats/dashboard` | `auth` | — | 402–460 | Role-specific dashboard aggregations (`customer`, `admin`, `organizer`). |

*(Missing backend endpoints called by `client/src/services/eventService.js`: `POST /events/:id/invitations`, `GET /events/:id/attendees/export`, and `POST /public/events/:publicId/rsvp` do not exist in `server.js`.)*

---

### 1.3 Mongoose Models (`event-management/server/server.js`, lines 36–66)

| Model | Key Fields & Constraints | Indexes / Hooks |
| :--- | :--- | :--- |
| `User` | `name`, `email` (unique), `password` (`select: false`), `resetCodeHash`/`ExpiresAt`, `loginOtpHash`/`Channel`/`ExpiresAt`/`Attempts`, `phone` (Indian 10-digit regex), `state`, `city`, `role` (`customer`/`organizer`/`admin`), `organizerStatus` (`pending`/`approved`/`rejected`), `isActive`, `paymentAccounts` | `pre('save')` bcryptjs (cost 10); indexed `role`, `organizerStatus` |
| `Event` | `owner` (User ref), `title`, `description`, `category`, `eventType`, `location`, `venue`, `venues[]`, `city`, `state`, `startDate`, `endDate`, `unavailableDates[]`, `capacity`, `availableSeats`, `ticketPrice`, `advanceAmount`, `images[]`, `videos[]`, `packages[]`, `services[]`, `featuredImage`, `termsAndConditions`, `cancellationPolicy`, `isFeatured`, `status` (`draft`/`published`/`ongoing`/`completed`/`cancelled`), `publicId` | Text index `{ title, description, location, city }`; compound `{ status, startDate, city }`; unique sparse `publicId` |
| `Attendee` | `owner` (User ref), `event` (Event ref), `name`, `email`, `phone`, `rsvpStatus` (`invited`/`confirmed`/`declined`), `checkedIn`, `checkedInAt` | Unique compound `{ event: 1, email: 1 }` |
| `Booking` | `bookingRef` (unique), `accessTokenHash` (`select: false`), `customer`, `organizer`, `event`, `name`, `email`, `phone`, `quantity` (1–20), `eventDate`, `venue`, `packageName`, `packagePrice`, `selectedServices[]`, `specialRequirements`, `couponCode`, `discountAmount`, `totalAmount`, `advanceAmount`, `advancePaid`, `remainingAmount`, `bookingStatus` (9 enum states), `cancellationReason`, `paymentStatus`, `paymentMethod` | `{ event: 1, bookingStatus: 1 }`; `bookingRef`, `customer`, `organizer`, `event` |
| `Payment` | `paymentId` (unique), `booking`, `bookingRef`, `customer`, `amount`, `platformCommission`, `organizerNetAmount`, `method`, `status` (`pending`/`submitted`/`verified`/`failed`/`refunded`), `gatewayReference`, `gatewayOrderId`, `gatewayPaymentId`, `refundId`, `verifiedBy`, `verifiedAt` | `booking`, `bookingRef`, `gatewayOrderId`, `gatewayPaymentId` |
| `Notification` | `recipient` (User ref), `title`, `message`, `type`, `link`, `readAt` | `recipient` |
| `Review` | `event` (Event ref), `booking` (Booking ref, unique), `customer`, `rating` (1–5), `comment`, `photos[]`, `status` (`pending`/`approved`/`rejected`) | `event`, unique `booking` |
| `SiteContent` | `key` (unique `'public'`), `heroKicker`, `heroTitle`, `heroSubtitle`, `supportEmail`, `announcement` | `key` |
| `PlatformSettings` | `key` (unique `'platform'`), `commissionPercent` (0–50), `updatedBy` | `key` |
| `ContactMessage` | `kind` (`inquiry`/`complaint`), `name`, `email`, `phone`, `subject`, `message`, `status` (`new`/`resolved`) | `kind` |
| `Category` | `name`, `slug` (unique), `description`, `isActive`, `sortOrder` | `slug` |
| `Coupon` | `code` (unique uppercase regex), `discountType` (`percentage`/`fixed`), `discountValue`, `minimumAmount`, `maximumDiscount`, `startsAt`, `expiresAt`, `usageLimit`, `usedCount`, `active` | `code` |
| `Counter` | `_id` (`booking-YYYY`), `sequence` | `_id` |

---

### 1.4 External & Deployment Integrations

| Integration | Purpose | Configuration Files / Env Vars |
| :--- | :--- | :--- |
| **MongoDB / Mongoose** | Primary database persistence | `MONGO_URI` (`server/server.js`, `server/scripts/promote-admin.js`, `server/scripts/seed.js`) |
| **Razorpay (`razorpay`)** | Online orders, payment verification, capture, refunds, webhooks | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (`server/server.js` + `checkout.razorpay.com` script in `PublicEvent.jsx` & `BookingHistory.jsx`) |
| **Cloudinary (`cloudinary`)** | Event image & video hosting/destruction | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (`server/server.js` lines 26, 33–34, 368–370) |
| **Nodemailer (SMTP)** | Email OTP, password reset codes, booking emails, contact forwarding | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `CONTACT_EMAIL` (`server/server.js` lines 32, 69, 97, 304, 360) |
| **MSG91 Flow API** | SMS OTP delivery via `fetch('https://control.msg91.com/api/v5/flow/')` | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` (`server/server.js` lines 282, 306–313) |
| **Recharts** | Organizer & Admin analytics charts | `client/src/pages/Dashboard.jsx`, `client/src/pages/AdminDashboard.jsx` |
| **Vercel & Render** | SPA rewrite & production API fallback URL | `client/vercel.json`; hardcoded Render fallback `https://event-management-39xe.onrender.com/api` in `client/src/services/api.js` |

---

## 2. Feature Matrix

| Feature | Status | Proof (File & Line) | How Checked |
| :--- | :--- | :--- | :--- |
| Customer & Organizer Registration | **Working** | `server.js:268-277`, `Register.jsx` | Vitest (`auth.test.js`) + code read |
| Password Login (API) | **Working** (API only) / **Missing** (UI) | `server.js:350-356`, `Login.jsx` | Vitest (`auth.test.js`); `Login.jsx` only renders OTP form |
| Email & Phone OTP Login (Non-prod dev OTP) | **Working** | `server.js:278-349`, `Login.jsx` | Vitest (`auth.test.js`) + Playwright (`smoke-roles.spec.js`) |
| Live Email / SMS OTP Delivery (SMTP / MSG91) | **Unverified** | `server.js:32, 282, 303-314` | No SMTP or MSG91 credentials in `server/.env` |
| Forgot / Reset Password (API) | **Working** | `server.js:360-361` | Vitest (`auth.test.js`) |
| Forgot / Reset Password (UI) | **Broken** | `ForgotPassword.jsx:43,47`, `ResetPassword.jsx:23,28` | Code read: `ForgotPassword` omits `email` and allows 6-char password (server requires `email` + 8 chars); `ResetPassword` sends `{ token }` instead of `{ email, otp }` |
| Profile / Payment Accounts Update (`PUT /api/auth/me`) | **Partly working / Broken** | `server.js:358`, `Settings.jsx:26` | Vitest (`auth.test.js` expected failures): clears `phone` to `''` if omitted and doesn't strip `+91 ` prefix; `.account-row` unstyled |
| Role-based Route Guards & Data Isolation | **Partly working** | `server.js:71, 80, 364-366`, `ProtectedRoute.jsx` | Vitest (`permissions.test.js`): `GET /api/events` & `/api/events/search` miss `allowRoles('organizer', 'admin')` (`test.fails`) |
| Event CRUD, Publish, Public Discovery | **Partly working** | `server.js:105-106, 363-373`, `Events.jsx`, `EventCreate.jsx` | Vitest (`events.test.js`) + Playwright (`smoke-roles.spec.js`): `PUT /api/events/:id` capacity bug, `POST /api/events` mass-assignment/default status bug, `/api/public/events?to=` date leak (`test.fails`) |
| Event Image & Video Upload (Cloudinary) | **Unverified** | `server.js:24-26, 33-34, 368-370`, `EventCreate.jsx:19-29` | No Cloudinary credentials in `server/.env`; upload errors swallowed on navigate |
| Guest-List Attendees & Check-in | **Partly working** | `server.js:375-381`, `EventDetails.jsx:48-67`, `AttendeeTable.jsx` | Vitest (`events.test.js`) + code read: second check-in toggles off; `PUT /attendees/:id` bypasses capacity; `EventDetails` caps capacity indicator at 50; `inviteAttendees` & `exportAttendees` in `eventService.js` have no backend routes |
| Public Booking (With Packages) | **Working** | `server.js:111-173`, `PublicEvent.jsx:48,76` | Vitest (`booking.test.js`) |
| Public Booking (Without Packages via UI) | **Broken** | `PublicEvent.jsx:35,76`, `server.js:111` | Playwright customer smoke test failed with `"Please check the highlighted fields."` (`packageId: ''` fails `isMongoId()`) |
| Public RSVP (`submitPublicRsvp`) | **Missing** | `eventService.js:31` | Code read: no `/api/public/events/:publicId/rsvp` route exists |
| Manual UPI / Cash Payment & Verification | **Partly working** | `server.js:230-243, 266`, `AdminBookings.jsx` | Vitest (`payment.test.js`): works end-to-end, but `PATCH /admin/payments/:paymentId/verify` skips confirmation email (unlike `applyVerifiedPayment`) |
| Razorpay Online Checkout & Capture | **Unverified** | `server.js:176-213`, `PublicEvent.jsx:91-109` | No Razorpay keys in `server/.env`; 503 fallback verified in Vitest |
| Razorpay Webhook Signature Verification | **Working (signature logic)** / **Unverified (live)** | `server.js:214-229` | Vitest (`payment.test.js` with mocked secret); live Razorpay webhook unverified |
| Cancellation & Refund Workflow | **Partly working** | `server.js:248, 251-267`, `BookingDetails.jsx` | Vitest (`payment.test.js`): manual refund works, but `PATCH /admin/bookings/:id/status` can re-confirm or double-restore seats on `refunded` bookings (`test.fails`) |
| Reviews Submission & Admin Moderation | **Broken / Partly working** | `server.js:107-110`, `PublicEvent.jsx:56`, `AdminReviews.jsx:44` | Vitest (`booking.test.js` `test.fails`) + Playwright admin test: reviews fail once event becomes `completed`; `/api/admin/reviews` omits `booking.bookingRef` |
| Admin Organizers, Customers, Categories, Coupons, Contact, Finance, Content | **Working (API & core UI)** | `server.js:84-104, 383-400`, `Admin*.jsx` | Vitest (`permissions.test.js`) + Playwright (`smoke-roles.spec.js` organizer approval) + code read |
| Dashboards & Analytics | **Partly working** | `server.js:402-460`, `Dashboard.jsx`, `CustomerDashboard.jsx`, `AdminDashboard.jsx` | Code read: API aggregates work, but `.customer-metrics` lacks base CSS grid rules and `AdminDashboard` ignores `monthlyRevenue` / `recentBookings` / `upcomingEvents` |
| Client Build & Lint | **Working** (15 lint warnings) | `client/package.json` | Ran `npm run lint` (0 errors, 15 warnings) and `npm run build` (exit 0) |

---

## 3. Security Audit

1. **CORS Wildcard (`Critical`)**: `event-management/server/server.js:21` currently has `app.use(cors())` (changed in the working tree from `cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' })`), allowing any origin to make cross-origin API calls.
2. **Event Mass Assignment & Self-Featuring (`Important`)**: `POST /api/events` (`server.js:363`) constructs `payload = { ...req.body, owner: req.user._id, ... }`. An organizer can pass `isFeatured: true` in the request body to feature their own event without admin approval.
3. **Missing Role Check on Organizer Event Routes (`Important`)**: `GET /api/events/search` (`server.js:364`) and `GET /api/events` (`server.js:365`) only attach `auth` without `allowRoles('organizer', 'admin')`.
4. **JWT Lifecycle & Storage (`Important`)**:
   - `server.js:18` falls back to `'local-development-secret-change-before-deploy'` if `NODE_ENV !== 'production'`.
   - `POST /api/auth/logout` (`server.js:359`) and `POST /api/auth/reset-password` (`server.js:361`) do not revoke active JWTs (no token version or blocklist).
   - `AuthContext.jsx:46` stores JWTs in `localStorage`/`sessionStorage`, readable by any injected XSS script.
   - Non-production `developmentOtp` (`server.js:325`) and `resetToken` (`server.js:360`) are returned in API JSON responses if `NODE_ENV` is accidentally not `'production'`.
5. **File Upload Validation & Memory DoS (`Important`)**:
   - `server.js:24-25` checks only client-supplied `file.mimetype.startsWith('image/')` or `'video/'` (no magic-byte verification; allows `image/svg+xml` SVG uploads).
   - Uses `multer.memoryStorage()` for up to 5 × 80 MB videos (400 MB per request in Node heap), creating a memory-exhaustion risk.
6. **Missing `trust proxy` & Incomplete Rate Limiting (`Important`)**:
   - `app.set('trust proxy', 1)` is missing, so behind Render/reverse proxies `express-rate-limit` keys all traffic on the proxy IP.
   - `PATCH /api/bookings/:bookingRef/cancel`, `POST /api/public/events/:publicId/reviews`, and `POST /api/webhooks/razorpay` have no rate limiters.
   - `loginOtpRequestLimit` (`server.js:30`) is skipped whenever `NODE_ENV !== 'production'`.
7. **Unescaped Regex in Search Queries (`Important`)**: `GET /api/events` (`server.js:365`) and `GET /api/events/:eventId/attendees` (`server.js:376`) pass `req.query.q` directly into MongoDB `$regex` without escaping regex metacharacters.
8. **XSS-Safe Receipt Printing (`Verified OK`)**: `BookingHistory.jsx:24` and `PaymentHistory.jsx:6` HTML-escape interpolated values before `receipt.document.write(...)`.
9. **Secrets in Git (`Verified Clean`)**: Checked `git log --stat`, `git ls-files`, and `git grep`. Only `.env.example` placeholder files are tracked; `server/.env` is untracked and gitignored via `event-management/server/.gitignore`.

---

## 4. Specific Risk Checks

1. **Can two buyers get the last seat at the same time?**
   - **No (for bookings):** `POST /api/bookings/events/:publicId/book` (`server.js:113`) uses an atomic conditional `Event.findOneAndUpdate({ ..., availableSeats: { $gte: quantity } }, { $inc: { availableSeats: -quantity } }, { new: true })`, rolling back via `restoreSeats()` on downstream failure (`server.js:115, 172`).
   - **Yes (for guest-list attendees):** `POST /api/events/:eventId/attendees` (`server.js:375`) performs a non-atomic `Attendee.countDocuments` check before `Attendee.create`, allowing concurrent requests to exceed `event.capacity`, and attendee counts are not reconciled with `availableSeats`.

2. **Can editing a booking or RSVP status bypass capacity?**
   - **Yes (for bookings via status manipulation):** `PATCH /api/admin/bookings/:id/status` (`server.js:255`) excludes `'refunded'` from closed statuses. A refunded booking (whose seats were already restored by `refund-complete` at line 267) can be patched back to `'confirmed'` without decrementing `availableSeats`, or patched to `'cancelled'` to increment `availableSeats` a second time (`server.js:258`).
   - **Yes (for RSVP):** `PUT /api/attendees/:id` (`server.js:379`) updates `rsvpStatus` (e.g., `'declined'` → `'confirmed'`) with **no capacity check** against `event.capacity`.

3. **Is the amount charged calculated on the server?**
   - **Yes.** `POST /api/bookings/events/:publicId/book` (`server.js:138-159`) calculates `packagePrice`, `servicePrice`, `discountAmount` (from DB `Coupon`), `totalAmount`, and `advanceAmount` exclusively on the server. Razorpay order creation (`server.js:185-187`), manual payment submission (`server.js:238-240`), payment verification (`server.js:206`), and webhook capture (`server.js:225`) all enforce server-calculated amounts.

4. **Is payment confirmed by a verified webhook, and are duplicate webhooks ignored?**
   - **Signature verified, sequential duplicates ignored, concurrent race possible (live delivery unverified):**
   - `POST /api/webhooks/razorpay` (`server.js:214-229`) validates `x-razorpay-signature` against `req.rawBody` with `RAZORPAY_WEBHOOK_SECRET` and `timingSafeEqual`.
   - Line 225 checks `payment.status !== 'verified'`, so sequential duplicate webhooks are ignored.
   - However, there is no atomic status-claim lock (`findOneAndUpdate({ _id, status: { $ne: 'verified' } }, ...)`) between `payment/verify` and `webhooks/razorpay` (or parallel webhooks); concurrent execution can run `applyVerifiedPayment` twice and send duplicate emails/notifications.

5. **Does a second scan of a ticket undo the check-in?**
   - **Yes.** `PATCH /api/attendees/:id/checkin` (`server.js:381`) blindly toggles `attendee.checkedIn = !attendee.checkedIn` and resets `checkedInAt` to `null` when toggled off. A second scan reverses the check-in. (Additionally, check-in only exists for `Attendee` guest-list records, not for `Booking` tickets.)

6. **What happens to paid bookings when an event is deleted or cancelled?**
   - **Deleted (`DELETE /api/events/:id`, `server.js:371`):** Blocked with `409 Conflict` if any booking (`Booking.exists({ event: event._id })`) exists.
   - **Cancelled (`PATCH /api/events/:id/status`, `server.js:373`):** **Nothing happens to paid (or unpaid) bookings.** Paid bookings stay `confirmed`/`partially_paid`/`fully_paid`, no refunds or cancellation workflows are triggered, and customers receive no notifications or emails.

7. **Is user search input passed into a regular expression unescaped?**
   - **Yes, in two routes:**
     - `GET /api/events` (`server.js:365`): `filter.title = { $regex: req.query.q, $options: 'i' }` (unescaped).
     - `GET /api/events/:eventId/attendees` (`server.js:376`): `{ [field]: { $regex: req.query.q, $options: 'i' } }` (unescaped).
     - (The other 5 regex search routes in `server.js:105, 249, 364, 386, 399` escape metacharacters.)

---

## 5. Page-by-Page UI Problems (Desktop & Mobile)

### Global / Shell (`ProtectedLayout.jsx`, `Navbar.jsx`, `App.css`, `index.css`)
- **Mobile logout missing (`App.css:331`):** At `<= 800px`, `.sidebar-account` (containing the Log out button) and `.sidebar-help` are set to `display: none`. Mobile/tablet users cannot log out from the workspace UI.
- **Mobile nav overflow (`App.css:331-332`):** `.sidebar` hides labels and renders two `.sidebar-nav` rows; for admins (12 links total), `flex: 1` without wrapping squeezes/overflows links at `<= 560px`.
- **Broken breadcrumb title (`ProtectedLayout.jsx:6`):** All `/admin/*` pages (Bookings, Organizers, Finance, Content, Reviews, Coupons, Categories, Contact) display `"Customers"`, while `/payments` and `/notifications` display `"Dashboard"`.
- **Placeholder icons & hardcoded support email (`Navbar.jsx:28,34,41`):** Categories and Platform finance show `?` as their icon, Notifications shows `!`, and support mailto is hardcoded to `support@tickety.app`.
- **CSS hygiene (`index.css:15`, `App.css:1-437`):** `index.css:15` ends with a stray invalid token `object`. `App.css` keeps ~435 lines of legacy/unused theme CSS overridden at line 438.

### Public Pages
- **`HomePage.jsx` (`/`):** Nav bar has 4 items without a collapse/menu pattern on 320px screens; `.landing-float` cards use negative offsets (`right: -4%`, `left: -3%`) at `<= 520px` (`App.css:402`), risking edge clipping.
- **`ExploreEvents.jsx` (`/explore`):** Does not set `loading = true` when filter query params change; 10 filter inputs sit in a 4-column desktop grid (`App.css:482`) creating uneven rows and unlabeled `date` inputs; nav shows `Sign in` / `Join Tickety` even when logged in.
- **`PublicEvent.jsx` (`/public/events/:publicId`):**
  - **Broken booking on events without packages (`PublicEvent.jsx:35,76`):** Sends `packageId: ''`, causing server 400 validation error.
  - **Mojibake (`PublicEvent.jsx:129,162`):** Displays literal `?` separators in booking summary and `â€¹` / `â€º` in gallery arrows.
  - **Misleading pricing copy (`PublicEvent.jsx:123`):** Shows `"Up to ₹{ticketPrice} per seat"` even when packages cost more than `ticketPrice`.
  - **Mobile ordering & 2-col row (`App.css:399-400`):** `.booking-panel` jumps above event details/terms (`order: -1` at `<= 760px`), and `.booking-form-row` remains 2 columns down to 320px.
- **`About.jsx` & `Contact.jsx` (`/about`, `/contact`):** Styled in a green theme (`#418765`, `App.css:410`) inconsistent with Tickety's purple (`#6C63FF`) palette.
- **`NotFound.jsx` (`*`):** No navigation links back to `/` or `/dashboard`.

### Auth Pages
- **`Login.jsx` (`/login`):** Password login UI is completely absent despite `POST /api/auth/login` existing on the backend.
- **`Register.jsx` (`/register`):** Functional; dependent city field clears properly on state change.
- **`ForgotPassword.jsx` & `ResetPassword.jsx`:** Both fail against `/api/auth/reset-password` (missing `email`, `token` vs `otp`, 6-char vs 8-char password check); `ResetPassword.jsx:43` still displays the old name `"Gatherly"`.

### Customer Workspace Pages
- **`CustomerDashboard.jsx` (`/dashboard`):** `.customer-metrics` has **no base desktop CSS grid rule** in `App.css`, causing the 6 summary cards to render unstyled/stacked!
- **`BookingHistory.jsx` (`/bookings`):** 8-column table scrolls horizontally on mobile; `window.open` receipt printing can be blocked by popup blockers; pending manual payment banner (`line 111`) is global rather than clearly tied per row.
- **`BookingDetails.jsx` (`/bookings/:bookingRef`):** Uses unstyled `.customer-metrics`; action buttons sit inline with `.text-link` without clear spacing on mobile.
- **`PaymentHistory.jsx` (`/payments`):** 6-column wide table on mobile; lacks pagination controls (items beyond page 1 / default limit 10 are unreachable).

### Organizer Workspace Pages
- **`Dashboard.jsx` (Organizer `/dashboard`):** `.tickety-metrics` puts 6 cards in a 4-column grid (4 + 2 orphan cards); `.tickety-chart-grid` puts 4 charts in an asymmetric `1.7fr 1fr` grid; at `<= 800px` `1fr 1fr` compresses Recharts panels horizontally.
- **`Events.jsx` (`/events`):** `.event-toolbar` squeezes `datetime-local` inputs into `minmax(100px, 1fr)` tracks (`App.css:49`).
- **`EventCreate.jsx` & `EventEdit.jsx` (`/events/new`, `/events/:id/edit`):** Upload failure toasts for images/videos are immediately overwritten by `navigate(...)` success state (`EventCreate.jsx:23-30`, `EventEdit.jsx:30-37`). `EventForm.jsx:25` accepts `statusOptions` prop but ignores it; `.event-option-row` inputs crowd on small screens.
- **`EventDetails.jsx` (`/events/:id`):** `capacityUsed` (`line 59`) only fetches `limit: 50` attendees (wrong for >50 attendees and ignores booked seats); `.detail-grid` stays 4 columns down to `650px`.

### Admin Workspace Pages
- **`AdminDashboard.jsx` (`/dashboard`):** `.customer-metrics` has no desktop grid CSS (`App.css:407-408` only styles `<= 900px` and `<= 540px`); hardcodes `"Good morning"`; ignores `monthlyRevenue`, `upcomingEvents`, and `recentBookings` returned by the API.
- **`AdminBookings.jsx` (`/admin/bookings`):** 11-column bookings table + 6-column payments table; mojibake `â€”` and `Verifyingâ€¦` (`line 70`); `.admin-booking-filters` has no CSS rules in `App.css`; no pagination controls (capped at 50).
- **`AdminOrganizers.jsx` (`/admin/organizers`):** No pagination controls (capped at 10 default from backend `paged()`); redundant `"Access not enabled"` screen behind `ProtectedRoute`.
- **`AdminCustomers.jsx` (`/admin/customers`):** Has pagination, but fallback message (`line 34`) cites obsolete `ADMIN_EMAIL` / `VITE_ADMIN_EMAIL` env vars.
- **`AdminCategories.jsx`, `AdminCoupons.jsx`, `AdminReviews.jsx`, `AdminContact.jsx`, `AdminFinance.jsx`, `AdminContent.jsx`, `Notifications.jsx`, `Settings.jsx`:**
  - `AdminCategories`, `AdminCoupons`, `AdminReviews`, `AdminContact`, `Notifications` lack pagination controls.
  - `AdminCoupons.jsx:23` puts 3 fields inside 2-column `.booking-form-row`.
  - `AdminReviews` & `AdminContact` use unstyled `.admin-booking-filters`; `AdminFinance` uses unstyled `.customer-metrics`.
  - `Settings.jsx:50` uses unstyled `.account-row`, and submitting settings without a phone number sends `phone: ''` which fails server schema regex validation.

---

## 6. Prioritised Fix List

### Critical (Fix First — Data Integrity, Security & Broken Core Flows)
1. **Fix `PublicEvent.jsx` / `POST /api/bookings/events/:publicId/book` for events without packages:** Omit empty `packageId` on the client and use `.optional({ values: 'falsy' })` on `packageId` (and `couponCode`) on the server. *(Exposed by Playwright customer smoke test.)*
2. **Restrict CORS to `CLIENT_URL` (`server.js:21`):** Restore origin allowlist (`process.env.CLIENT_URL`) instead of `cors()`.
3. **Protect `PUT /api/events/:id` capacity calculation (`server.js:367`):** Compute `soldSeats = event.capacity - event.availableSeats` *before* assigning `event.capacity = req.body.capacity`. *(Vitest `test.fails`)*
4. **Lock down `PATCH /api/admin/bookings/:id/status` (`server.js:255`):** Include `'refunded'` and `'cancellation_requested'` in closed/guarded status transitions so refunded bookings cannot be re-confirmed or double-restore seats. *(Vitest `test.fails`)*
5. **Enforce capacity on `PUT /api/attendees/:id` & atomic check on `POST /api/events/:eventId/attendees` (`server.js:375,379`):** Prevent RSVP edits from exceeding `event.capacity`, and reconcile/isolate guest-list capacity vs ticket bookings.
6. **Prevent second check-in from undoing check-in (`server.js:381`):** Make check-in idempotent or require an explicit `undo`/`checkedIn` parameter rather than blind toggle.
7. **Handle paid bookings when an event is cancelled (`PATCH /api/events/:id/status`, `server.js:373`):** Trigger cancellation/refund workflow or block direct cancellation without handling active paid bookings, and notify customers.
8. **Make webhook + payment verification atomic (`server.js:191-229`):** Use atomic conditional update (`status: { $ne: 'verified' }`) before `applyVerifiedPayment` to eliminate concurrent double-verification races; extract shared helper for manual `PATCH /admin/payments/:paymentId/verify` so confirmation emails are also sent.
9. **Fix `ForgotPassword.jsx` & `ResetPassword.jsx`:** Pass `email` + `otp` + 8-char password validation to match `POST /api/auth/reset-password`, and remove `"Gatherly"` branding.

### Important (Security Hardening & Functional Bugs)
10. **Add `allowRoles('organizer', 'admin')` to `GET /api/events` & `GET /api/events/search` (`server.js:364-365`).** *(Vitest `test.fails`)*
11. **Remove mass-assignment on `POST /api/events` (`server.js:363`):** Whitelist fields (exclude `isFeatured`), and default omitted `status` to `'draft'`. *(Vitest `test.fails`)*
12. **Preserve `startDate >= now` on `GET /api/public/events` when `from`/`to` filters are passed (`server.js:105`).** *(Vitest `test.fails`)*
13. **Escape regex metacharacters in `GET /api/events` (`server.js:365`) and `GET /api/events/:eventId/attendees` (`server.js:376`).**
14. **Fix `PUT /api/auth/me` (`server.js:358`):** Only update `phone` when provided, and normalize `+91` prefix consistently with registration/login. *(Vitest `test.fails`)*
15. **Allow reviews on `completed` events & populate `booking.bookingRef` (`server.js:107-109`).** *(Vitest `test.fails`)*
16. **Harden Multer uploads & proxy rate limiting (`server.js:20-31, 368-369`):** Configure `app.set('trust proxy', 1)`, restrict image MIME allowlist (disallow SVG or sanitize/stream instead of 400 MB RAM buffering), rate-limit cancel/review/webhook routes, and revoke JWTs on password reset (via token version).
17. **Restore mobile Logout button & fix mobile navigation (`App.css:331-332`, `Navbar.jsx`):** Ensure mobile/tablet users can log out and admin links wrap/scroll cleanly.
18. **Add missing CSS grid rules (`App.css`):** Define styles for `.customer-metrics`, `.admin-booking-filters`, and `.account-row`; remove stray `object` in `index.css:15`.

### Nice to Have (UX, Consistency & Maintainability)
19. **Fix mojibake characters (`PublicEvent.jsx`, `AdminBookings.jsx`) and placeholder `?` icons (`Navbar.jsx`), plus breadcrumb titles (`ProtectedLayout.jsx:6`).**
20. **Add pagination UI** to `AdminOrganizers`, `AdminBookings`, `AdminReviews`, `AdminContact`, `AdminCoupons`, `PaymentHistory`, and `Notifications`.
21. **Add password sign-in option on `Login.jsx`** (since `POST /api/auth/login` already supports it) and clean up unused `eventService.js` stubs (`inviteAttendees`, `exportAttendees`, `submitPublicRsvp`) or implement their backend routes.
22. **Surface upload errors in `EventCreate.jsx` / `EventEdit.jsx`** via navigation state instead of discarding them, fix `EventDetails.jsx` `capacityUsed` pagination cap, and unify `About.jsx`/`Contact.jsx` with Tickety's purple visual theme.
23. **Decompose `server.js` (466 dense lines)** into `models/`, `middleware/`, `routes/`, and `controllers/` and clean up dead legacy CSS in `App.css` (lines 1–437) and unused `VITE_ADMIN_EMAIL` / `ADMIN_EMAIL` references (`client/.env.example`, `AdminCustomers.jsx`).
