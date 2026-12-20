# Tickety Button, Action & Role Audit (`docs/BUTTON-AUDIT.md`)

Read-only inventory auditing every route, layout, button, and action against the target **Button Inventory**, shared component standards (`Button`, `ConfirmDialog`, `ActionButton`, `Can`), and backend RBAC/business rules.

---

## Audit Summary & Key Systemic Gaps

1. **Duplicate / Non-Unified `<Button>` Primitives**:
   - `client/src/shared/ui/Button.jsx` supports `primary | ink | secondary | ghost | danger | success` and `sm | md | lg` with `loading`, while `client/src/components/ui/Button.jsx` is a second divergent copy lacking `ghost`, `success`, `size`, `icon`, `fullWidth`, `loading`, and `min-h-[44px]` mobile touch targets (`sm`/`md` in `shared/ui/Button.jsx` use `min-h-8` / `min-h-10` — below the `44px` target!).
   - Native `.button`, `.secondary-button`, `.danger-button`, `.text-link` CSS classes remain across Organizer/Admin/Settings pages without unified `loading`/`spinner` or `active:scale-[0.98]` feedback.
   - No shared `<ActionButton>` or `<Can role="..." />` role-visibility helper exists yet.
2. **Native `window.confirm()` & Missing Confirmations**:
   - `EventDetails.jsx` still uses native `window.confirm()` in three places (Delete event, Remove attendee, Cancel event) instead of `<ConfirmDialog>`.
   - `WorkspaceShell.jsx` / `CustomerLayout.jsx` Logout and `Settings.jsx` Save/Logout-Everywhere need consistent confirmation/feedback flows (`Logout` / `Logout everywhere` missing from Settings UI despite backend `POST /api/auth/logout` & `POST /api/admin/users/:id/revoke-sessions` / password reset support).
3. **Missing / Incomplete Inventory Actions & Rules**:
   - **Customer `Cancel Booking` (`BookingDetails.jsx`, `BookingHistory.jsx`)**: Currently hides the Cancel button only for final states rather than showing a disabled button with a rule tooltip when `refundPreview.allowCancellation === false` (e.g., past event or non-refundable policy).
   - **Customer `Settings.jsx`**: Has phone/notifications/marketing/delete-account, **missing** Name edit (`name`), Cancel/Reset changes button, and inline Change Password form (`PATCH /api/auth/password` already exists on backend!), plus `"Logout from all devices"` button.
   - **Organizer `Delete Event` (`EventDetails.jsx`, `AdminEvents.jsx`, `events/service.js`)**: Current backend `deleteOrArchiveEvent` silently cancels/archives when bookings exist rather than rejecting `DELETE` with `409 Conflict` when active paid bookings exist (`Cancel event` is a separate explicit action!).
   - **Organizer `View Customers` / `Sales Reports` / `Download Reports` (`Events.jsx`, `OrganizerEarnings.jsx`, `OrganizerDashboard.jsx`)**: `OrganizerEarnings` provides CSV payout export; `EventDetails` exports attendees CSV; PDF report export is not present on organizer sales reports.
   - **Admin `Manage Organizers` (`AdminOrganizers.jsx`)**: Supports Approve/Reject (`organizerStatus`), while Suspend/Reactivate (`isActive`) lives only on `AdminCustomers.jsx` rather than directly on `AdminOrganizers` rows too.
   - **Admin `Reject Event` (`AdminEvents.jsx`)**: Allows submitting blank reason (`reason.trim() || 'Policy or quality review failed'`) instead of enforcing a required non-empty reason in UI and server validator.
   - **Public `Book Tickets` (`PublicEvent.jsx`)**: Supports guest reservation directly when logged out; lacks a `"Sign in to book with your account"` return-to-event flow (`Login.jsx` reads `location.state?.from` only, missing `?next=` / `?redirect=` query param support).

---

## Full Inventory Audit Table

| Page | Role | Button | Route / Endpoint | Status | Fix |
| --- | --- | --- | --- | --- | --- |
| `PublicLayout` / `HomePage` | Public | Home (`tickety.` / Home) | `/` | OK | Unify nav button/link styling & focus ring |
| `PublicLayout` / `HomePage` | Public | Explore Events | `/explore` (`/events` redirects) | OK | Keep both `/explore` & `/events` synced |
| `HomePage` / `ExploreEvents` | Public | Search (submit + clear) | `/explore?q=...`, `GET /api/public/events` | OK (Missing Clear on Home) | Ensure explicit Clear button on both `HomePage` hero & `ExploreEvents` filters |
| `HomePage` / `ExploreEvents` / `PublicEventStub` | Public | View Details | `/public/events/:publicId`, `GET /api/public/events/:publicId` | OK | Unify `<Button>` touch target (`>= 44px`) |
| `PublicLayout` / `Login` | Public | Login | `/login`, `POST /api/auth/login`, `POST /api/auth/login-otp/verify` | OK | Add `?redirect=` query support alongside `state.from` so auth returns back to event |
| `Login` / `Register` | Public | Register | `/register`, `POST /api/auth/register` | OK | Ensure `<Button>` loading + accessible feedback |
| `PublicEvent` | Public | Book Tickets | `POST /api/orders/reserve` / `POST /api/bookings/events/:publicId/book` | Partial | Add explicit "Sign in & return to book" option sending logged-out customers to `/login?redirect=...` (while preserving existing guest checkout API compatibility for existing tests/guests) |
| `Contact` | Public | Contact Us (submit form) | `/contact`, `POST /api/contact` | OK | Standardize `<Button>` with spinner & toast |
| `CustomerLayout` | Customer | Dashboard | `/dashboard`, `GET /api/stats/dashboard` | OK | Keep nav highlight & `>= 44px` hit area |
| `CustomerLayout` / `CustomerDashboard` | Customer | Browse Events | `/explore`, `GET /api/public/events` | OK | Keep synced |
| `CustomerLayout` / `CustomerDashboard` | Customer | My Bookings | `/bookings`, `GET /api/bookings/history` | OK | Keep synced |
| `CustomerLayout` / `BookingHistory` | Customer | My Tickets | `/tickets`, `GET /api/tickets/my` | OK | Keep synced |
| `BookingHistory` / `BookingDetails` | Customer | Download Ticket (PDF/QR) & GST Invoice PDF | `GET /api/tickets/:ticketCode/pdf`, `GET /api/bookings/:bookingRef/invoice` | OK | Migrate raw `<button>` to shared `<Button>` / `<ActionButton>` with toast feedback |
| `BookingDetails` / `BookingHistory` | Customer | Cancel Booking | `PATCH /api/bookings/:bookingRef/cancel` | Partial | Show disabled `<Button>` with `title` tooltip explaining policy/cutoff when `refundPreview.allowCancellation === false`; confirm via `<ConfirmDialog>` |
| `Settings` | Customer / All | Edit Profile (+ Save / Cancel) | `/settings`, `PUT /api/auth/me` | Partial | Add editable `name` field, explicit `Cancel` reset button, and allow `PUT /api/auth/me` to update `name` on backend |
| `Settings` | Customer / All | Change Password | `PATCH /api/auth/password` | Missing (UI) | Add Change Password section wired to `PATCH /api/auth/password` with current/new password validation & toast |
| `Settings` | All | Logout Everywhere | Missing route (`POST /api/auth/logout-all`) | Missing | Add `POST /api/auth/logout-all` revoking `tokenVersion += 1` + all `RefreshToken`s + `<ConfirmDialog>` |
| `CustomerLayout` / `WorkspaceShell` | Customer / Organizer / Admin | Logout | `POST /api/auth/logout` | Partial | Add optional `<ConfirmDialog>` on destructive logout-everywhere and unified `<ActionButton>` / toast feedback |
| `OrganizerLayout` / `Events` | Organizer | Create Event | `/events/new`, `POST /api/events` | OK | Use shared `<Button>` |
| `EventDetails` / `EventEdit` | Organizer | Edit Event | `/events/:id/edit`, `PUT /api/events/:id` | OK | Use shared `<Button>` |
| `EventDetails` / `AdminEvents` | Organizer / Admin | Delete Event | `DELETE /api/events/:id` | Fake/Unsafe Confirm + Rule Gap | Replace `window.confirm()` with `<ConfirmDialog>`. On backend (`deleteOrArchiveEvent`), return `409 Conflict` with clear message when active paid/confirmed bookings exist and prompt "Cancel event" instead |
| `EventDetails` | Organizer | Cancel Event | `PATCH /api/events/:id/status` (`cancelled`) | Fake Confirm (`window.confirm`) | Replace `window.confirm()` with `<ConfirmDialog>` stating attendee notification & refund consequences |
| `EventDetails` | Organizer | Remove Attendee | `DELETE /api/events/:eventId/attendees/:attendeeId` | Fake Confirm (`window.confirm`) | Replace `window.confirm()` with `<ConfirmDialog>` |
| `OrganizerLayout` / `Events` | Organizer | View Events | `/events`, `GET /api/events` | OK | Use shared `<Button>` |
| `OrganizerLayout` / `AdminBookings` | Organizer | Manage Bookings (view, confirm/cancel, payment verify/reject) | `/admin/bookings`, `GET /api/admin/bookings`, `PATCH /api/admin/bookings/:id/status`, `PATCH /api/admin/payments/:paymentId/verify|reject` | Partial | Replace `window.alert` / raw buttons with `<ActionButton>` / `<ConfirmDialog>` for destructive reject/cancel |
| `OrganizerLayout` / `EventDetails` / `AdminBookings` | Organizer | View Customers | `/events/:id` (attendees), `GET /api/events/:id/attendees` | OK | Ensure organizer-only scoping (`404` for not-yours) |
| `OrganizerLayout` / `OrganizerEarnings` | Organizer | Sales Reports & Download Reports (CSV) | `/organizer/earnings`, `GET /api/organizer/earnings`, `GET /api/organizer/earnings/export` | OK (Missing PDF summary) | Add optional print/PDF or keep CSV export with `<ActionButton>` toast + verified role scoping |
| `OrganizerLayout` / `Settings` | Organizer | Manage Profile | `/settings`, `PUT /api/auth/me` | Partial | Shares `Settings` Edit Profile + Change Password + Logout fixes |
| `AdminLayout` / `AdminCustomers` | Admin | Manage Customers (view, suspend/reactivate, role) | `/admin/customers`, `GET /api/admin/customers`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/status` | OK | Confirm suspend & role change via `<ConfirmDialog>` + `<ActionButton>` |
| `AdminLayout` / `AdminOrganizers` | Admin | Manage Organizers (approve, reject, suspend/reactivate) | `/admin/organizers`, `PATCH /api/admin/organizers/:id`, `PATCH /api/admin/users/:id/status` | Partial | Add direct **Suspend / Reactivate** button with `<ConfirmDialog>` on `AdminOrganizers` rows alongside Approve/Reject |
| `AdminLayout` / `AdminEvents` | Admin | Manage Events / Approve / Reject (reason required) | `/admin/events`, `PATCH /api/admin/events/:id/moderation` | Partial | Enforce non-empty `reason` when `moderationStatus === 'taken_down'` or `approvalStatus === 'rejected'` on both UI modal and backend `moderateEventRules` |
| `AdminLayout` / `AdminBookings` / `AdminRefunds` | Admin | Manage Bookings & Manage Payments (view, refund) | `/admin/bookings`, `/admin/refunds`, `POST /api/admin/bookings/:id/refund-complete` | OK | Add `<ConfirmDialog>` / `<ActionButton>` consistency |
| `AdminLayout` / `AdminDashboard` / `AdminReports` | Admin | Analytics & Download Reports | `/dashboard`, `/admin/reports`, `GET /api/admin/reports`, `GET /api/admin/reports/export` | OK | Enforce `requireRole('admin')` (verified) and use `<ActionButton>` feedback |
| `Notifications` | Customer / Organizer / Admin | Notifications (mark read / mark all read) | `/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all` | OK | Migrate raw buttons to `<ActionButton>` with toast & query invalidation |
| `AdminLayout` / `AdminFinance` / `Settings` | Admin | Admin Settings | `/admin/finance`, `/admin/content`, `/admin/categories`, `/settings` | OK | Keep role-gated to `admin` and add `<Can role="admin">` guard |
| `PublicLayout` / `HomePage` / Footer | Wrong-Role Visibility Check | Admin / Organizer Workspace buttons & links | `/admin/*`, `/organizer/*`, `/events/new` | Risk check | Wrap any conditional admin/organizer/customer UI controls with `<Can role={...}>` so wrong roles never render privileged controls |
