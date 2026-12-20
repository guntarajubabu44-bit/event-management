import { lazy, Suspense } from 'react'
import Loader from '../components/ui/Loader'
import { useAuth } from './AuthContext'

const CustomerDashboard = lazy(() => import('../features/tickets/CustomerDashboard'))
const OrganizerDashboard = lazy(() => import('../features/organizer/OrganizerDashboard'))
const AdminDashboard = lazy(() => import('../features/admin/AdminDashboard'))
const CheckInScanner = lazy(() => import('../features/organizer/CheckInScanner'))

function Dashboard() {
  const { user } = useAuth()

  let Component = OrganizerDashboard
  if (user?.role === 'customer') Component = CustomerDashboard
  else if (user?.role === 'admin') Component = AdminDashboard
  else if (user?.role === 'staff') Component = CheckInScanner

  return (
    <Suspense fallback={<Loader label="Loading dashboard" />}>
      <Component />
    </Suspense>
  )
}

export default Dashboard
