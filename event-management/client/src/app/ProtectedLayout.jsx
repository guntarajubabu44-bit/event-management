import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { AdminLayout, CustomerLayout, OrganizerLayout } from '../shared/layouts'
import { applyDocumentTheme, readStoredTheme } from '../shared/ui'

function ProtectedLayout() {
  const { user } = useAuth()
  const [theme, setTheme] = useState(() =>
    readStoredTheme(user?.role === 'admin' ? 'dark' : 'light'),
  )

  useEffect(() => {
    applyDocumentTheme(theme)
  }, [theme])

  const handleToggleTheme = () => setTheme((current) => (current === 'light' ? 'dark' : 'light'))

  if (user?.role === 'admin') {
    return (
      <AdminLayout theme={theme} onToggleTheme={handleToggleTheme}>
        <Outlet />
      </AdminLayout>
    )
  }
  if (user?.role === 'organizer' || user?.role === 'staff') {
    return (
      <OrganizerLayout theme={theme} onToggleTheme={handleToggleTheme}>
        <Outlet />
      </OrganizerLayout>
    )
  }
  return (
    <CustomerLayout theme={theme} onToggleTheme={handleToggleTheme}>
      <Outlet />
    </CustomerLayout>
  )
}

export default ProtectedLayout
