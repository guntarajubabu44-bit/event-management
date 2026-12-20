# Tickety Customer, Location & UPI Management Audit

**Audited:** existing client features, Express modules, Mongoose schemas, payment flows, admin routing, and integration tests.

## Existing implementation

- `User` is the source of truth for registered accounts. MongoDB `_id` is unique; profile fields currently include name, email, phone, state, city, role, account status, verification and consent timestamps, plus creation/update timestamps. Passwords are hashed and excluded from normal reads. There is no dedicated human-readable customer ID or structured address/GPS consent model.
- Admin customer tooling already supports real database search, pagination, role/status filtering, CSV export, profile inspection, booking counts and verified spend. Suspension revokes active refresh sessions and is audited. The profile view currently omits payment transaction details; address is only city/state; the directory is currently mixed with staff/organizers/admin roles.
- `Booking` holds booking-specific name/contact, event, venue and payment totals. There is no consented booking-location snapshot.
- `Payment` records pending/submitted/verified/failed/refunded transactions, gateway IDs/reference, amount, method, booking/customer, timestamps and verifier. Admin/organizer queues already search/filter/paginate and support manual reference review.
- Razorpay order creation, server-side signature and capture verification, raw-body signed webhook verification, and a unique webhook-event record are already present. Manual UPI reference submissions remain unverified until authorized staff review; they must not be represented as gateway-confirmed transfers. Razorpay-supported UPI modes depend on merchant/gateway configuration. No UPI PIN/OTP/bank password fields exist.
- Admin APIs consistently use `requireAuth` and `requireRole('admin')`; user APIs are authenticated. Existing reports/dashboard aggregate MongoDB records but do not provide the requested customer-location breakdown and one compact customer/payment summary.

## Gaps and recommended improvements

1. Add structured, customer-maintained location fields (country/state/district/city/area/pincode), explicit location consent and optional GPS coordinates only when explicitly requested in the foreground. Do not infer or poll location in the background.
2. Generate a stable, unique public customer reference while retaining Mongo `_id` as the internal primary key. Backfill existing records safely on document save/read migration; never create synthetic customer profiles.
3. Add admin-only, aggregate location analytics with coarse geographic breakdown and consent-aware GPS counts. Restrict exact coordinates to authorized customer profile views and avoid exporting coordinates by default. A map UI should use a configured map tile/provider and disclose third-party data sharing; until a provider/key is configured, show a real location breakdown, not a fake map.
4. Include real payment history and safe transaction references in customer profile detail, with booking/event links and statuses. Never expose gateway secrets or authentication/payment credentials.
5. Add an admin customer/payment overview sourced only from MongoDB: registered/active customers, bookings, UPI transactions and status counts, verified revenue, refunded amount, and location coverage. Define pending as `pending` or `submitted`; verified revenue only sums `verified`; refund sums only completed/refunded records without double counting.
6. Keep the existing Razorpay integration and webhook idempotency; add tests for payment state metrics, customer privacy/authorization, location consent and GPS bounds. Gateway end-to-end verification requires valid provider credentials and webhook secret.

## Prioritized implementation plan

- **P0 — Schema and privacy:** additive customer reference/location schema, strict profile validators, explicit consent timestamps, GPS bounds, safe DTOs; ensure existing data remains readable.
- **P1 — Customer self-service:** address editor and one-time foreground “Use current location” action with browser permission, clear consent text, and ability to clear consent/location.
- **P1 — Admin customer workflows:** customer-only list and filters, profile-safe customer reference and address, booking plus payment history, audited suspension (existing operation retained).
- **P1 — Admin analytics:** protected endpoint aggregating user/booking/payment/location metrics from current database records; add dashboard card and location breakdown.
- **P2 — Payment operations:** preserve gateway-confirmed vs manually submitted distinction, expose transaction reference/history in admin customer profile, clarify UPI method and statuses.
- **P2 — Verification:** unit/API tests for schema validation, role boundaries, aggregation semantics, consent/GPS updates, status transitions and webhook deduplication; run existing regression suite.

## Constraints

- No real Razorpay credentials or webhook signing secret are provided in the workspace; do not claim a live provider transaction was executed.
- Interactive map tiles require choosing/configuring a map provider and API key. Until then, analytics should remain database-backed and location-only.
- Existing customers can be assigned persistent references with `npm --prefix server run migrate:customer-ids` after configuring the intended `MONGO_URI`. New customer registrations receive IDs automatically. The migration is additive and safe to rerun.
