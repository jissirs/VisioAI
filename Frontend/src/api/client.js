/**
 * Central HTTP client for talking to the Backend.
 *
 * Every request from the Frontend goes through this file so these concerns
 * are handled in one place:
 *   - Automatically attach Authorization: Bearer <token>
 *   - Convert Backend errors into an ApiError carrying `fields` for inline form errors
 *   - Automatically sign the user out when the token expires (401)
 */

// Dev uses Vite's proxy (/api -> localhost:5000), so no env var is needed.
// In production, set VITE_API_BASE_URL to the Backend's full URL.
const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

const TOKEN_KEY = 'visioai_token'

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* Private browsing can't write to localStorage — ignore */
  }
}

/** Error carrying the Backend's error code / fields */
export class ApiError extends Error {
  constructor(message, { code, fields, status } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code || 'UNKNOWN'
    this.fields = fields || {}
    this.status = status
  }
}

/** Token-expired listeners — AuthContext subscribes to this */
const unauthorizedListeners = new Set()

export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

async function request(path, { method = 'GET', body, headers = {}, isForm = false } = {}) {
  const token = getToken()

  const config = { method, headers: { ...headers } }
  if (token) config.headers.Authorization = `Bearer ${token}`

  if (body !== undefined) {
    if (isForm) {
      // Let the browser set Content-Type for FormData (it needs the boundary)
      config.body = body
    } else {
      config.headers['Content-Type'] = 'application/json'
      config.body = JSON.stringify(body)
    }
  }

  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, config)
  } catch {
    throw new ApiError('Could not reach the server. Please check that the Backend is running.', {
      code: 'NETWORK_ERROR',
    })
  }

  if (response.status === 204) return null

  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    if (!response.ok) {
      throw new ApiError('The server returned an unexpected response.', {
        code: 'BAD_RESPONSE',
        status: response.status,
      })
    }
    return response
  }

  const data = await response.json()

  if (!response.ok) {
    const err = data?.error || {}
    if (response.status === 401) {
      // Token expired/invalid — clear it and notify AuthContext
      // except during login/verify, where a 401 just means "wrong credentials"
      const isAuthAttempt = path.startsWith('/auth/') && path !== '/auth/me'
      if (!isAuthAttempt) {
        setToken(null)
        unauthorizedListeners.forEach(fn => fn())
      }
    }
    throw new ApiError(err.message || 'Something went wrong.', {
      code: err.code,
      fields: err.fields,
      status: response.status,
    })
  }

  return data
}

export const api = {
  get: (path, options) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  delete: (path, options) => request(path, { ...options, method: 'DELETE' }),
  upload: (path, formData) => request(path, { method: 'POST', body: formData, isForm: true }),
}

export default api
