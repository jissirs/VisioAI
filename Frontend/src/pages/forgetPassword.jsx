import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import './LoginPage.css'
import './forgetPassword.css'
import Button from '../components/Button'
import { authApi } from '../api/endpoints'

function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const navigate = useNavigate()

  const handleSendEmail = async () => {
    setError('')
    if (!email.includes('@')) {
      setError('Invalid email format')
      return
    }

    setSubmitting(true)
    try {
      const res = await authApi.forgotPassword(email)

      // The Backend decides whether this account verifies via PIN or a 4-digit code
      navigate('/reset-password', {
        state: {
          email: res.email,
          requiresPin: res.requiresPin,
          // Demo mode only — production would email the code instead
          demoCode: res.demoCode,
        },
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-shell">
      <div className="auth-page">
        <h1>Forgot password</h1>
        <input
          value={email}
          onChange={e => setEmail(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSendEmail()}
          placeholder="Email"
        />
        {error && <div className="error">{error}</div>}
        <Button className="btn--block" onClick={handleSendEmail} disabled={submitting}>
          {submitting ? 'Sending…' : 'Send verification code'}
        </Button>
        <div className="bottom-row">
          <span>Back to sign in?</span>
          <Link to="/login" className="register-link">Sign in</Link>
        </div>
      </div>
    </div>
  )
}

export default ForgotPasswordPage
