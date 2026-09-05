import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function RequireAuth({ children }) {
  const { isAuthenticated, isLoading } = useAuth()
  const location = useLocation()

  // While checking a pending token, don't redirect to /login yet — that would flash the page
  if (isLoading) {
    return <div className="route-loading">Checking your session…</div>
  }

  if (!isAuthenticated) {
    // Remember where the user was trying to go, to return them there after login
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return children
}
