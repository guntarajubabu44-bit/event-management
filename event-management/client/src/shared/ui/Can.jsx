import { useAuth } from '../../app/AuthContext'

export function Can({ role, roles, children, fallback = null }) {
  const { user, loading } = useAuth()
  if (loading) return fallback

  const allowed = roles?.length ? roles : role ? [role] : []
  if (!allowed.length) return user ? children : fallback

  if (!user?.role || !allowed.includes(user.role)) {
    return fallback
  }
  return children
}
