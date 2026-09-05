/**
 * Keeps login state in a single place.
 *
 * Previously each page hit localStorage directly, which let state drift out
 * of sync. Now every page reads from this one context, and the token is
 * stored/cleared through api/client only.
 */
import { createContext, useContext, useEffect, useState } from 'react'
import { authApi } from './api/endpoints'
import { getToken, onUnauthorized, setToken } from './api/client'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  // 'loading' until the pending token check finishes — avoids a flash to /login
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    let cancelled = false

    async function restoreSession() {
      if (!getToken()) {
        setStatus('anonymous')
        return
      }
      try {
        const { user } = await authApi.me()
        if (!cancelled) {
          setUser(user)
          setStatus('authenticated')
        }
      } catch {
        // Token invalid/expired — the client already cleared it
        if (!cancelled) {
          setUser(null)
          setStatus('anonymous')
        }
      }
    }

    restoreSession()
    return () => {
      cancelled = true
    }
  }, [])

  // If any request gets a 401 mid-session, sign out immediately
  useEffect(
    () =>
      onUnauthorized(() => {
        setUser(null)
        setStatus('anonymous')
      }),
    []
  )

  const login = async (username, password) => {
    const { user, accessToken } = await authApi.login(username, password)
    setToken(accessToken)
    setUser(user)
    setStatus('authenticated')
    return user
  }

  const register = async payload => {
    const { user, accessToken } = await authApi.register(payload)
    setToken(accessToken)
    setUser(user)
    setStatus('authenticated')
    return user
  }

  const logout = () => {
    setToken(null)
    setUser(null)
    setStatus('anonymous')
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        status,
        isAuthenticated: status === 'authenticated',
        isLoading: status === 'loading',
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

export default AuthContext
