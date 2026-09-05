/**
 * All endpoints live here in one place.
 *
 * Components should never write a path string directly — always call
 * through a function in this file, so a Backend path change only needs
 * one edit.
 */
import api from './client'

// ---- Auth ----
export const authApi = {
  register: payload => api.post('/auth/register', payload),
  login: (username, password) => api.post('/auth/login', { username, password }),
  me: () => api.get('/auth/me'),
  forgotPassword: email => api.post('/auth/forgot-password', { email }),
  verifyPin: (email, pin) => api.post('/auth/verify-pin', { email, pin }),
  verifyCode: (email, code) => api.post('/auth/verify-code', { email, code }),
  resetPassword: (resetToken, password, confirmPassword) =>
    api.post('/auth/reset-password', { resetToken, password, confirmPassword }),
}

// ---- Dashboard ----
export const dashboardApi = {
  get: () => api.get('/dashboard'),
}

// ---- Defects ----
export const defectsApi = {
  list: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v != null)
    ).toString()
    return api.get(`/defects${qs ? `?${qs}` : ''}`)
  },
  summary: () => api.get('/defects/summary'),
  review: (id, status) => api.patch(`/defects/${id}/review`, { status }),
  // The export endpoint needs the Authorization header, so a plain <a href>
  // can't reach it — fetch it through the client and hand back a Blob.
  exportCsv: async (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v != null)
    ).toString()
    const response = await api.get(`/defects/export.csv${qs ? `?${qs}` : ''}`)
    return response.blob()
  },
}

// ---- Status & Control ----
export const statusApi = {
  get: () => api.get('/status'),
  // The plug for a real conveyor/PLC connection — nothing calls this from
  // the UI today. A real sensor gateway posts here directly; this is just
  // exposed for testing that pipeline from the browser console if needed.
  postTelemetry: payload => api.post('/status/telemetry', payload),
}

// ---- AI Control ----
export const aiApi = {
  getConfig: () => api.get('/ai/config'),
  updateConfig: patch => api.put('/ai/config', patch),
  listFeedback: status => api.get(`/ai/feedback${status ? `?status=${status}` : ''}`),
  createFeedback: payload => api.post('/ai/feedback', payload),
  retrain: () => api.post('/ai/retrain'),
  distribution: () => api.get('/ai/distribution'),
}

// ---- Inspections ----
export const inspectionsApi = {
  upload: (file, extra = {}) => {
    const form = new FormData()
    form.append('file', file)
    Object.entries(extra).forEach(([k, v]) => form.append(k, v))
    return api.upload('/inspections/upload', form)
  },
}
