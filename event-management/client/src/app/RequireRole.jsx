import { Navigate, useLocation } from 'react-router-dom'
import Loader from '../components/ui/Loader'
import Forbidden from '../features/discover/Forbidden'
import { Button, Card } from '../shared/ui'
import { useAuth } from './AuthContext'

export function RequireRole({ roles, children }) {
  const { user, loading, sessionError, retrySession } = useAuth()
  const location = useLocation()

  if (loading) return <Loader label="Checking session" />
  if (!user && sessionError) {
    return (
      <main className="page">
        <Card variant="elevated" className="mx-auto max-w-xl space-y-4 p-6">
          <h1 className="m-0 text-xl font-bold text-[var(--text-primary)]">
            Session verification unavailable
          </h1>
          <p className="m-0 text-sm text-[var(--text-muted)]" role="alert">
            {sessionError}
          </p>
          <Button type="button" onClick={retrySession}>
            Retry
          </Button>
        </Card>
      </main>
    )
  }
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  if (roles && !roles.includes(user.role)) {
    return <Forbidden requiredRoles={roles} />
  }
  return children
}

export default RequireRole
