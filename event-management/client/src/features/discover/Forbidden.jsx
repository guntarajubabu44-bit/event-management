import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { Badge, Button, Card } from '../../shared/ui'

function Forbidden({ requiredRoles = [] }) {
  const { user } = useAuth()
  const location = useLocation()
  const expected = requiredRoles.length ? requiredRoles : location.state?.requiredRoles || []

  return (
    <main className="mx-auto flex min-h-[65vh] max-w-2xl items-center justify-center px-5 py-12">
      <Card variant="elevated" className="w-full space-y-5 p-8 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge variant="danger">403 · Access Restricted</Badge>
          {user?.role && <Badge variant="neutral">Signed in as {user.role}</Badge>}
        </div>

        <h1 className="font-display-wide text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
          This area belongs to another workspace
        </h1>

        <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)]">
          Your current account does not have permission to view this page
          {expected.length > 0 ? ` (requires: ${expected.join(', ')})` : ''}. You can return to your
          dashboard or browse upcoming events across India.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link to={user ? '/dashboard' : '/login'}>
            <Button variant="primary">{user ? 'Go to my dashboard' : 'Sign in'}</Button>
          </Link>
          <Link to="/explore">
            <Button variant="secondary">Explore events</Button>
          </Link>
        </div>
      </Card>
    </main>
  )
}

export default Forbidden
