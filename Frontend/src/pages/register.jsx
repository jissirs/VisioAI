import { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import './LoginPage.css'
import Button from '../components/Button'
import PinInput from '../components/PinInput'
import { useAuth } from '../AuthContext'

function RegisterPage() {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pin, setPin] = useState('')
  const [stage, setStage] = useState('form') // 'form' | 'done'
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  const location = useLocation()
  const { register } = useAuth()

  useEffect(() => {
    if (location.state?.email) setEmail(location.state.email)
    if (location.state?.username) setUsername(location.state.username)
  }, [location.state])

  const handleStartRegister = async () => {
    setError('')
    setFieldErrors({})

    // Basic client-side checks so the user sees errors fast
    // (the Backend always re-validates — never trust the client alone)
    if (!username) return setError('Please enter a username')
    if (!email.includes('@')) return setError('Invalid email format')
    if (password.length < 6) return setError('Password must be at least 6 characters')
    if (password !== confirmPassword) return setError('Passwords do not match')
    if (!/^\d{4}$/.test(pin)) return setError('PIN must be 4 digits')

    setSubmitting(true)
    try {
      await register({ username, email, password, confirmPassword, pin })
      setStage('done')
    } catch (err) {
      setError(err.message)
      setFieldErrors(err.fields || {})
    } finally {
      setSubmitting(false)
    }
  }

  if (stage === 'done') {
    return (
      <div className="login-shell">
        <div className="auth-page">
          <h1 className="success-title">Registration successful</h1>
          <p className="pin-note">You are now signed in.</p>
          <Link to="/" className="primary-button" style={{ textAlign: 'center', textDecoration: 'none' }}>
            Go to dashboard
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="login-shell">
      <div className="auth-page">
        <h1>Register</h1>
        <input
          value={username}
          onChange={e => setUsername(e.target.value)}
          placeholder="Username"
          className={fieldErrors.username ? 'invalid' : ''}
        />
        <input
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="Email"
          className={fieldErrors.email ? 'invalid' : ''}
        />
        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="Password"
          className={fieldErrors.password ? 'invalid' : ''}
        />
        <input
          type="password"
          value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)}
          placeholder="Confirm password"
          className={fieldErrors.confirmPassword ? 'invalid' : ''}
        />
        <div className="pin-field">
          <label>Set a 4-digit PIN</label>
          <PinInput value={pin} onChange={setPin} />
        </div>
        <p className="pin-note">Note: this PIN cannot be changed later.</p>
        {error && <div className="error">{error}</div>}
        <Button className="btn--block" onClick={handleStartRegister} disabled={submitting}>
          {submitting ? 'Registering…' : 'Register'}
        </Button>
        <div className="bottom-row">
          <span>Already have an account?</span>
          <Link to="/login" className="register-link">Sign in</Link>
        </div>
      </div>
    </div>
  )
}

export default RegisterPage
