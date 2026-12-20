# Tickety Production Deployment Guide

Tickety uses a decoupled architecture:
- **Database**: MongoDB Atlas (replica set recommended for production reliability & TTL indexes)
- **Backend API + Socket.IO + Background Workers**: Render Web Service (always-on Starter plan or higher — **never free sleeping tiers**)
- **Frontend SPA**: Vercel (`client/` with SPA fallback rewrite in `client/vercel.json`)

---

## 1. Why Always-On Backend Hosting Is Required

Tickety runs three continuous responsibilities that fail on hosts that sleep after inactivity:
1. **Payment webhooks (`POST /api/webhooks/razorpay`)**: Cold starts exceed Razorpay delivery timeouts and delay order confirmation & QR ticket issuance.
2. **Background workers (`holdSweep`, `reminderJob` 24h & 2h, `emailQueue`)**: Runs periodic intervals for releasing expired 10-minute seat holds, sending 24h/2h event reminders, and retrying failed transactional emails (all backed by MongoDB so restarts recover gracefully).
3. **Socket.IO WebSockets**: Maintains live rooms (`event:<id>`, `event:<id>:ops`, `user:<id>`, `admin`) for real-time seat availability, gate check-in sync, and notifications.

---

## 2. Step-by-Step Setup

### A. MongoDB Atlas
1. Create a cluster in MongoDB Atlas (Mumbai `ap-south-1` or Singapore `ap-southeast-1` to minimize latency for Indian users).
2. Create a dedicated database user (`tickety_app`) with `readWrite` access to your `tickety` database.
3. Configure **Network Access** to allow your Render outbound IPs (or VPC peering / restricted allowlist) instead of leaving `0.0.0.0/0` open permanently where possible.
4. Enable **Cloud Backups** in Atlas and copy the `mongodb+srv://...` connection string as `MONGO_URI`.

### B. Backend API on Render (`server/`)
A ready-to-use Blueprint is provided in [`render.yaml`](../render.yaml).
1. Connect your repository in Render and create a **Web Service** (or import `render.yaml`).
2. Settings:
   - **Root Directory**: `event-management/server` (or `server` when linking `event-management`)
   - **Plan**: `Starter` (or higher non-sleeping instance)
   - **Build Command**: `npm ci --omit=dev`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
3. Render supports WebSockets (`wss://`) out of the box on Web Services — set `CLIENT_URL` to your exact Vercel URL (`https://your-app.vercel.app`) so both Express CORS and Socket.IO allow connections.
4. After first boot, seed or promote an admin user safely:
   ```bash
   node scripts/promote-admin.js admin@yourdomain.com
   ```
5. Payment proofs are stored privately on the Render disk mounted at `/var/data`; the API verifies this directory is writable before it starts. Render disks preserve files across restarts but are only available to one service instance and disable zero-downtime deploys. Keep this service at one instance; use shared private object storage before horizontal scaling.

### C. Frontend SPA on Vercel (`client/`)
`client/vercel.json` is already configured with the SPA rewrite so deep links (`/explore`, `/events/:slug`, `/bookings/:ref`, `/admin`) do not 404:
```json
{
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```
1. Import the project in Vercel and set **Root Directory** to `event-management/client` (`Framework Preset: Vite`, `Build Command: npm run build`, `Output Directory: dist`).
2. Set `VITE_API_URL=https://<your-render-service>.onrender.com/api`.
3. Redeploy if you later attach a custom domain (`https://tickety.app`), and update `CLIENT_URL` on Render to include the custom domain (`https://tickety.app,https://www.tickety.app`).

---

## 3. Complete Environment Variable Reference

### Backend (`server/`)

| Variable | Required | Default / Example | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `production` | Enables strict `JWT_SECRET` check, `secure` cookies, and production logging |
| `PORT` | No | `10000` (Render) / `5000` | HTTP + Socket.IO listen port |
| `MONGO_URI` | Yes | `mongodb+srv://...` | MongoDB Atlas connection URI |
| `JWT_SECRET` | Yes | 32+ random chars | Signs access tokens and HMAC QR ticket signatures |
| `ACCESS_TOKEN_EXPIRES_IN` | No | `15m` | Short-lived access token lifetime |
| `REFRESH_TOKEN_DAYS` | No | `7` | Rotating `tickety_refresh` cookie TTL in days |
| `PAYMENT_PROOF_DIR` | Yes | `/var/data/payment-proofs` on Render | Private durable proof storage; must be on the mounted disk |
| `BOOKING_HOLD_MINUTES` | No | `10` | Seat reservation hold window before `holdSweep` releases inventory |
| `CLIENT_URL` | Yes | `https://tickety.app` | Comma-separated allowed CORS & Socket.IO origins; also base URL in emails & sitemap |
| `TRUST_PROXY` | Yes | `1` | Required behind Render/Nginx proxies for accurate client IP & rate limiting |
| `COOKIE_SAMESITE` | Yes (cross-domain) | `none` | Use `none` when Vercel frontend & Render API use different domains; `lax` on shared apex domain |
| `RAZORPAY_KEY_ID` | Recommended | `rzp_live_...` | Enables online UPI/card checkout |
| `RAZORPAY_KEY_SECRET` | Recommended | `...` | Verifies checkout payment signatures and issues refunds |
| `RAZORPAY_WEBHOOK_SECRET` | Recommended | `...` | Verifies raw-body HMAC signature on `POST /api/webhooks/razorpay` |
| `CLOUDINARY_CLOUD_NAME` | Recommended | `...` | Cloudinary image/video uploads & responsive `f_auto,q_auto` transforms |
| `CLOUDINARY_API_KEY` | Recommended | `...` | Cloudinary API credential |
| `CLOUDINARY_API_SECRET` | Recommended | `...` | Cloudinary API secret |
| `RESEND_API_KEY` | Recommended | `re_...` | Primary transactional email transport via Resend (HTML stubs + QR attachments) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` | Fallback | `smtp.resend.com` / `587` | Nodemailer SMTP fallback if `RESEND_API_KEY` is unset |
| `MAIL_FROM` | Recommended | `Tickety <no-reply@tickety.app>` | Verified sender identity |
| `COMPANY_LEGAL_NAME` | No | `Tickety Events Pvt. Ltd.` | Printed seller legal name on GST PDF invoices |
| `COMPANY_GSTIN` | No | `27AABCT0000A1Z5` | Printed seller GSTIN on GST PDF invoices |
| `COMPANY_ADDRESS` | No | `Bengaluru, Karnataka 560001, India` | Registered address printed on GST PDF invoices |
| `COMPANY_SAC_CODE` | No | `998596` | SAC code printed on GST PDF invoices |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | Optional | `...` | SMS OTP delivery |
| `CONTACT_EMAIL` | No | `support@tickety.app` | Contact & support footer email |
| `ERROR_WEBHOOK_URL` | Optional | `https://...` | JSON POST webhook destination for critical 5xx / uncaught errors |
| `LOG_LEVEL` | No | `info` | Pino structured log verbosity |

### Frontend (`client/`)

| Variable | Required | Example | Purpose |
| --- | --- | --- | --- |
| `VITE_API_URL` | Yes | `https://tickety-api.onrender.com/api` | Base URL for Axios REST requests & Socket.IO origin derivation |

---

## 4. Legal Content, Backups, SEO & Smoke Verification

1. **Legal Pages**: Replace `[LEGAL TEXT PLACEHOLDER]` sections in `client/src/features/discover/PrivacyPolicy.jsx`, `TermsPage.jsx`, and `RefundPolicy.jsx` before public launch.
2. **Health & Backups**:
   - Monitor `GET /api/health` every 60 seconds (`200` healthy, `503` degraded).
   - Manual / scheduled snapshot script: `cd server && npm run backup` (writes gzipped JSON snapshots + `manifest.json` under `server/backups/<timestamp>/`).
3. **SEO**: `GET /sitemap.xml` dynamically indexes all approved live upcoming events; `client/public/robots.txt` blocks authenticated workspace routes (`/dashboard`, `/admin`, `/events`, `/scanner`, `/bookings`, `/settings`).
4. **Post-Deploy Smoke Test**:
   ```bash
   cd event-management
   node scripts/smoke-deploy.js --api https://tickety-api.onrender.com --client https://tickety.app
   ```
   Verifies `/api/health`, `/api/public/events`, unauthenticated `401` guard on `/api/admin/overview`, `/sitemap.xml`, Razorpay webhook signature rejection, and Vercel SPA deep-link routing (`/explore`).
