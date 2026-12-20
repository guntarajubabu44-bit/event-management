# Tickety Security Review (OWASP Top 10 & Pre-Launch Audit)

## 1. OWASP Top 10 (2021) Verification Checklist

| Category | Tickety Controls | Primary Files | Status |
| --- | --- | --- | --- |
| **A01: Broken Access Control** | Every protected endpoint enforces `requireAuth`, `requireRole(...)`, and `requireOwnership(...)`; customers only access their own bookings/tickets/invoices; organizers are scoped to their events; admins write to `AuditLog`. Socket.IO room joins verify organizer/staff ownership before joining `event:<id>:ops`. | `server/src/shared/middleware/auth.js`, `server/src/shared/realtime/socket.js` | Verified |
| **A02: Cryptographic Failures** | Passwords hashed with `bcryptjs` (`10` rounds); JWT signing validates `>= 32` char `JWT_SECRET` in production; QR ticket stubs carry HMAC-SHA256 + JWT signatures verified with `timingSafeEqual`; refresh tokens and booking access tokens stored as SHA-256 hashes. | `server/src/modules/users/model.js`, `server/src/modules/tickets/service.js`, `server/src/shared/middleware/auth.js` | Verified |
| **A03: Injection** | `sanitizeInput` recursively strips `$`-prefixed keys, dotted keys (NoSQL operator injection), and null bytes (`\0`); search inputs pass through `escapeRegex(...)`; validation uses `express-validator`; CSV exports escape leading `= + - @ \t \r` cells against formula injection. | `server/src/shared/middleware/security.js`, `server/src/shared/utils/pagination.js`, `server/src/modules/bookings/service.js` | Verified |
| **A04: Insecure Design** | All prices, discounts, GST, and seat deductions are computed server-side from database `TicketType` and `Coupon` records. Concurrent seat reservations use atomic conditional `$inc` + 10-minute `Hold` TTL documents + sweeper cleanup. Events with bookings are archived/cancelled rather than hard-deleted. | `server/src/modules/bookings/service.js`, `server/src/shared/jobs/holdSweep.js` | Verified |
| **A05: Security Misconfiguration** | `helmet()` HTTP security headers, `express.json({ limit: '1mb' })`, strict CORS origin allowlist (`buildCorsOptions`), production startup secret guard, central error handler hiding stack traces from JSON responses, and `trust proxy` configured cleanly. | `server/src/app.js`, `server/src/shared/middleware/errorHandler.js` | Verified |
| **A06: Vulnerable & Outdated Components** | Non-breaking `npm audit fix` run across both `client/` and `server/` (details below). | `server/package-lock.json`, `client/package-lock.json` | Reviewed |
| **A07: Identification & Authentication Failures** | Short-lived access tokens (`15m`) paired with rotating `httpOnly` `tickety_refresh` cookies (`path: /api/auth`), token-version revocation on password reset/logout, double-submit `tickety_csrf` header verification, and strict rate limits on `/api/auth`. | `server/src/shared/middleware/auth.js`, `server/src/modules/auth/` | Verified |
| **A08: Software & Data Integrity Failures** | Razorpay checkout signatures and webhooks (`POST /api/webhooks/razorpay`) verify HMAC-SHA256 signatures against `req.rawBody` using `timingSafeEqual`; `WebhookEvent` deduplicates replayed delivery IDs. | `server/src/modules/payments/service.js`, `server/src/app.js` | Verified |
| **A09: Security Logging & Monitoring Failures** | Structured JSON logging via Pino (`requestLogger`) with sensitive header/secret redaction, `AuditLog` tracking admin & refund operations, client error reporting endpoint `/api/client-errors`, optional `ERROR_WEBHOOK_URL`, and `GET /api/health` readiness check. | `server/src/shared/utils/logger.js`, `server/src/modules/admin/audit.js` | Verified |
| **A10: Server-Side Request Forgery (SSRF)** | Outbound backend HTTP calls target fixed provider endpoints only (Razorpay SDK, Cloudinary SDK, Resend API `https://api.resend.com/emails`, MSG91, optional operator-configured `ERROR_WEBHOOK_URL`); zero user-supplied URLs are fetched server-side. | `server/src/shared/utils/mailer.js`, `server/src/shared/config/env.js` | Verified |

## 2. HTTP Cookies, CORS & Upload Hardening

- **CORS (`buildCorsOptions` in `server/src/shared/middleware/security.js`)**:
  - Production restricts browser origins strictly to comma-separated domains in `CLIENT_URL` (`credentials: true`, allowed headers: `Content-Type`, `Authorization`, `X-CSRF-Token`). Localhost regex matching applies only when `NODE_ENV !== 'production'`.
- **Session Cookies (`cookieSecurityOptions` in `server/src/shared/middleware/auth.js`)**:
  - `tickety_refresh`: `httpOnly: true`, `path: '/api/auth'`, `sameSite: process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax')`, `secure: isProd || sameSite === 'none'`.
  - `tickety_csrf`: `path: '/'`, matched against `X-CSRF-Token` on refresh requests.
- **Upload Limits (`server/src/shared/middleware/security.js`)**:
  - `imageUpload`: JPEG, PNG, WebP, GIF only; `5 MB` per file, max `10` files, plus magic-byte file verification (`hasValidMagicBytes`) before Cloudinary upload and temporary file cleanup.
  - `videoUpload`: MP4, WebM, QuickTime only; `50 MB` per file, max `3` files, plus magic-byte verification.

## 3. Dependency Security Audit (`npm audit`)

Audited after applying non-breaking `npm audit fix` updates on `server/` and `client/`:

- **Client (`event-management/client`)**: `npm audit` and `npm audit --omit=dev` both report **0 vulnerabilities** (`found 0 vulnerabilities`). Patched `react-router` / `react-router-dom`, `follow-redirects`, `vite`.
- **Server (`event-management/server`)**:
  - Patched `body-parser`, `multer`, `nodemailer`, `semver` via `npm audit fix`.
  - Remaining production advisory (`npm audit --omit=dev`): `mongodb` driver transitive under `mongoose` (`8.x`), which requires a breaking major bump to `mongoose@9.13.6` (`npm audit fix --force`). Plan this major Mongoose upgrade in a dedicated testing milestone and restrict Atlas network access + avoid untrusted `mongodb+srv` URIs in env config in the meantime.
  - Remaining dev-only advisories (`glob`, `minimatch` under `jest` / `nodemon`) do not ship in production when installing with `npm ci --omit=dev`.
