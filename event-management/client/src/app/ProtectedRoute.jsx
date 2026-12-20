import RequireRole from './RequireRole'

function ProtectedRoute({ children, roles }) {
  return <RequireRole roles={roles}>{children}</RequireRole>
}

export default ProtectedRoute
