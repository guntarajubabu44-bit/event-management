import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes, useParams } from 'react-router-dom'
import Loader from '../components/ui/Loader'
import Forbidden from '../features/discover/Forbidden'
import { AdminLayout, OrganizerLayout, PublicLayout } from '../shared/layouts'
import { applyDocumentTheme, readStoredTheme } from '../shared/ui'
import { useAuth } from './AuthContext'
import Dashboard from './Dashboard'
import ProtectedLayout from './ProtectedLayout'
import RequireRole from './RequireRole'

// Discover workspace
const HomePage = lazy(() => import('../features/discover/HomePage'))
const ExploreEvents = lazy(() => import('../features/discover/ExploreEvents'))
const About = lazy(() => import('../features/discover/About'))
const Contact = lazy(() => import('../features/discover/Contact'))
const PrivacyPolicy = lazy(() => import('../features/discover/PrivacyPolicy'))
const TermsPage = lazy(() => import('../features/discover/TermsPage'))
const RefundPolicy = lazy(() => import('../features/discover/RefundPolicy'))
const NotFound = lazy(() => import('../features/discover/NotFound'))
const ServerError = lazy(() => import('../features/discover/ServerError'))
const UiShowcase = lazy(() => import('../features/discover/UiShowcase'))

// Auth workspace
const Login = lazy(() => import('../features/auth/Login'))
const Register = lazy(() => import('../features/auth/Register'))
const ForgotPassword = lazy(() => import('../features/auth/ForgotPassword'))
const ResetPassword = lazy(() => import('../features/auth/ResetPassword'))

// Event detail workspace
const PublicEvent = lazy(() => import('../features/event/PublicEvent'))

// Tickets & attendee workspace
const CustomerDashboard = lazy(() => import('../features/tickets/CustomerDashboard'))
const BookingHistory = lazy(() => import('../features/tickets/BookingHistory'))
const BookingDetails = lazy(() => import('../features/tickets/BookingDetails'))
const CartPage = lazy(() => import('../features/tickets/CartPage'))
const CustomerOffers = lazy(() => import('../features/tickets/CustomerOffers'))
const OrderTracker = lazy(() => import('../features/tickets/OrderTracker'))
const CustomerFeedback = lazy(() => import('../features/tickets/CustomerFeedback'))
const Notifications = lazy(() => import('../features/tickets/Notifications'))
const Settings = lazy(() => import('../features/tickets/Settings'))

// Checkout & payment history workspace
const CheckoutPage = lazy(() => import('../features/checkout/CheckoutPage'))
const PaymentHistory = lazy(() => import('../features/checkout/PaymentHistory'))

// Organizer workspace
const OrganizerDashboard = lazy(() => import('../features/organizer/OrganizerDashboard'))
const Events = lazy(() => import('../features/organizer/Events'))
const EventCreate = lazy(() => import('../features/organizer/EventCreate'))
const EventDetails = lazy(() => import('../features/organizer/EventDetails'))
const EventEdit = lazy(() => import('../features/organizer/EventEdit'))
const AdminBookings = lazy(() => import('../features/organizer/AdminBookings'))
const OrganizerCoupons = lazy(() => import('../features/organizer/OrganizerCoupons'))
const OrganizerStaff = lazy(() => import('../features/organizer/OrganizerStaff'))
const OrganizerEarnings = lazy(() => import('../features/organizer/OrganizerEarnings'))
const CheckInScanner = lazy(() => import('../features/organizer/CheckInScanner'))

// Admin workspace
const AdminDashboard = lazy(() => import('../features/admin/AdminDashboard'))
const AdminCustomers = lazy(() => import('../features/admin/AdminCustomers'))
const AdminOrganizers = lazy(() => import('../features/admin/AdminOrganizers'))
const AdminEvents = lazy(() => import('../features/admin/AdminEvents'))
const AdminSpecials = lazy(() => import('../features/admin/AdminSpecials'))
const AdminTickets = lazy(() => import('../features/admin/AdminTickets'))
const AdminPayments = lazy(() => import('../features/admin/AdminPayments'))
const AdminRefunds = lazy(() => import('../features/admin/AdminRefunds'))
const AdminFinance = lazy(() => import('../features/admin/AdminFinance'))
const AdminContent = lazy(() => import('../features/admin/AdminContent'))
const AdminCategories = lazy(() => import('../features/admin/AdminCategories'))
const AdminContact = lazy(() => import('../features/admin/AdminContact'))
const AdminReviews = lazy(() => import('../features/admin/AdminReviews'))
const AdminCoupons = lazy(() => import('../features/admin/AdminCoupons'))
const AdminReports = lazy(() => import('../features/admin/AdminReports'))
const AdminAnnouncements = lazy(() => import('../features/admin/AdminAnnouncements'))
const AdminAuditLogs = lazy(() => import('../features/admin/AdminAuditLogs'))
const AdminSecurity = lazy(() => import('../features/admin/AdminSecurity'))
const AdminReadiness = lazy(() => import('../features/admin/AdminReadiness'))

function WorkspaceShellRoute({ role, children }) {
  const [theme, setTheme] = useState(() => readStoredTheme(role === 'admin' ? 'dark' : 'light'))

  useEffect(() => {
    applyDocumentTheme(theme)
  }, [theme])

  const handleToggleTheme = () => setTheme((current) => (current === 'light' ? 'dark' : 'light'))

  if (role === 'admin') {
    return (
      <AdminLayout theme={theme} onToggleTheme={handleToggleTheme}>
        {children}
      </AdminLayout>
    )
  }
  return (
    <OrganizerLayout theme={theme} onToggleTheme={handleToggleTheme}>
      {children}
    </OrganizerLayout>
  )
}

function EventsRouteSwitch() {
  const { user, loading } = useAuth()
  if (loading) return <Loader label="Loading events" />
  if (user && (user.role === 'organizer' || user.role === 'admin')) {
    return (
      <WorkspaceShellRoute role={user.role}>
        <Events />
      </WorkspaceShellRoute>
    )
  }
  return <ExploreEvents />
}

function EventSlugRouteSwitch() {
  const { slug } = useParams()
  const { user, loading } = useAuth()
  const isObjectId = /^[a-f0-9]{24}$/i.test(slug || '')

  if (isObjectId && loading) {
    return <Loader label="Loading event" />
  }
  if (isObjectId && user && (user.role === 'organizer' || user.role === 'admin')) {
    return (
      <WorkspaceShellRoute role={user.role}>
        <EventDetails />
      </WorkspaceShellRoute>
    )
  }
  return <PublicEvent />
}

function Router() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loader label="Loading page" />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/explore" element={<ExploreEvents />} />
          <Route path="/events" element={<EventsRouteSwitch />} />
          <Route path="/events/:slug" element={<EventSlugRouteSwitch />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/public/events/:publicId" element={<PublicEvent />} />
          <Route path="/checkout/:slug" element={<CheckoutPage />} />
          <Route path="/dev/ui" element={<UiShowcase />} />
          <Route
            path="/403"
            element={
              <PublicLayout>
                <Forbidden />
              </PublicLayout>
            }
          />
          <Route path="/404" element={<NotFound />} />
          <Route path="/500" element={<ServerError />} />

          <Route path="/login" element={<Login key="user-login" />} />
          <Route path="/admin/login" element={<Login key="admin-login" initialTab="admin" />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          <Route
            element={
              <RequireRole>
                <ProtectedLayout />
              </RequireRole>
            }
          >
            <Route
              path="/dashboard"
              element={
                <RequireRole roles={['customer', 'organizer', 'staff', 'admin']}>
                  <Dashboard />
                </RequireRole>
              }
            />
            <Route
              path="/customer"
              element={
                <RequireRole roles={['customer']}>
                  <CustomerDashboard />
                </RequireRole>
              }
            />
            <Route
              path="/customer/dashboard"
              element={
                <RequireRole roles={['customer']}>
                  <CustomerDashboard />
                </RequireRole>
              }
            />
            <Route
              path="/customer/explore"
              element={
                <RequireRole roles={['customer']}>
                  <ExploreEvents embedded />
                </RequireRole>
              }
            />
            <Route
              path="/customer/events/:slug"
              element={
                <RequireRole roles={['customer']}>
                  <PublicEvent embedded />
                </RequireRole>
              }
            />
            <Route
              path="/customer/checkout/:slug"
              element={
                <RequireRole roles={['customer']}>
                  <CheckoutPage embedded />
                </RequireRole>
              }
            />
            <Route
              path="/organizer"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <OrganizerDashboard />
                </RequireRole>
              }
            />
            <Route
              path="/organizer/dashboard"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <OrganizerDashboard />
                </RequireRole>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRole roles={['admin']}>
                  <AdminDashboard />
                </RequireRole>
              }
            />
            <Route
              path="/admin/dashboard"
              element={
                <RequireRole roles={['admin']}>
                  <AdminDashboard />
                </RequireRole>
              }
            />
            <Route
              path="/scanner"
              element={
                <RequireRole roles={['organizer', 'staff', 'admin']}>
                  <CheckInScanner />
                </RequireRole>
              }
            />
            <Route
              path="/organizer/coupons"
              element={
                <RequireRole roles={['organizer']}>
                  <OrganizerCoupons />
                </RequireRole>
              }
            />
            <Route
              path="/organizer/staff"
              element={
                <RequireRole roles={['organizer']}>
                  <OrganizerStaff />
                </RequireRole>
              }
            />
            <Route
              path="/organizer/earnings"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <OrganizerEarnings />
                </RequireRole>
              }
            />

            <Route
              path="/organizer/events"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <Events />
                </RequireRole>
              }
            />
            <Route
              path="/events/new"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <EventCreate />
                </RequireRole>
              }
            />
            <Route
              path="/organizer/events/:id"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <EventDetails />
                </RequireRole>
              }
            />
            <Route
              path="/events/:id/edit"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <EventEdit />
                </RequireRole>
              }
            />

            <Route
              path="/bookings"
              element={
                <RequireRole roles={['customer']}>
                  <BookingHistory />
                </RequireRole>
              }
            />
            <Route
              path="/tickets"
              element={
                <RequireRole roles={['customer']}>
                  <BookingHistory />
                </RequireRole>
              }
            />
            <Route
              path="/cart"
              element={
                <RequireRole roles={['customer']}>
                  <CartPage />
                </RequireRole>
              }
            />
            <Route
              path="/offers"
              element={
                <RequireRole roles={['customer']}>
                  <CustomerOffers />
                </RequireRole>
              }
            />
            <Route
              path="/track-orders"
              element={
                <RequireRole roles={['customer']}>
                  <OrderTracker />
                </RequireRole>
              }
            />
            <Route
              path="/feedback"
              element={
                <RequireRole roles={['customer']}>
                  <CustomerFeedback />
                </RequireRole>
              }
            />
            <Route
              path="/bookings/:bookingRef"
              element={
                <RequireRole roles={['customer']}>
                  <BookingDetails />
                </RequireRole>
              }
            />
            <Route
              path="/payments"
              element={
                <RequireRole roles={['customer']}>
                  <PaymentHistory />
                </RequireRole>
              }
            />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/settings" element={<Settings />} />

            <Route
              path="/admin/bookings"
              element={
                <RequireRole roles={['organizer', 'admin']}>
                  <AdminBookings />
                </RequireRole>
              }
            />
            <Route
              path="/admin/events"
              element={
                <RequireRole roles={['admin']}>
                  <AdminEvents />
                </RequireRole>
              }
            />
            <Route
              path="/admin/specials"
              element={
                <RequireRole roles={['admin']}>
                  <AdminSpecials />
                </RequireRole>
              }
            />
            <Route
              path="/admin/tickets"
              element={
                <RequireRole roles={['admin']}>
                  <AdminTickets />
                </RequireRole>
              }
            />
            <Route
              path="/admin/payments"
              element={
                <RequireRole roles={['admin']}>
                  <AdminPayments />
                </RequireRole>
              }
            />
            <Route
              path="/admin/refunds"
              element={
                <RequireRole roles={['admin']}>
                  <AdminRefunds />
                </RequireRole>
              }
            />
            <Route
              path="/admin/customers"
              element={
                <RequireRole roles={['admin']}>
                  <AdminCustomers />
                </RequireRole>
              }
            />
            <Route
              path="/admin/organizers"
              element={
                <RequireRole roles={['admin']}>
                  <AdminOrganizers />
                </RequireRole>
              }
            />
            <Route
              path="/admin/finance"
              element={
                <RequireRole roles={['admin']}>
                  <AdminFinance />
                </RequireRole>
              }
            />
            <Route
              path="/admin/content"
              element={
                <RequireRole roles={['admin']}>
                  <AdminContent />
                </RequireRole>
              }
            />
            <Route
              path="/admin/categories"
              element={
                <RequireRole roles={['admin']}>
                  <AdminCategories />
                </RequireRole>
              }
            />
            <Route
              path="/admin/contact"
              element={
                <RequireRole roles={['admin']}>
                  <AdminContact />
                </RequireRole>
              }
            />
            <Route
              path="/admin/reviews"
              element={
                <RequireRole roles={['admin']}>
                  <AdminReviews />
                </RequireRole>
              }
            />
            <Route
              path="/admin/coupons"
              element={
                <RequireRole roles={['admin']}>
                  <AdminCoupons />
                </RequireRole>
              }
            />
            <Route
              path="/admin/reports"
              element={
                <RequireRole roles={['admin']}>
                  <AdminReports />
                </RequireRole>
              }
            />
            <Route
              path="/admin/announcements"
              element={
                <RequireRole roles={['admin']}>
                  <AdminAnnouncements />
                </RequireRole>
              }
            />
            <Route
              path="/admin/audit-logs"
              element={
                <RequireRole roles={['admin']}>
                  <AdminAuditLogs />
                </RequireRole>
              }
            />
            <Route
              path="/admin/security"
              element={
                <RequireRole roles={['admin']}>
                  <AdminSecurity />
                </RequireRole>
              }
            />
            <Route
              path="/admin/analysis"
              element={
                <RequireRole roles={['admin']}>
                  <AdminReadiness />
                </RequireRole>
              }
            />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default Router
