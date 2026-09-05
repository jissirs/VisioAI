import { useState } from 'react'
import { useLocation, Link, useNavigate } from 'react-router-dom'
import './LoginPage.css'
import Button from '../components/Button'
import PinInput from '../components/PinInput'
import { authApi } from '../api/endpoints'

function ResetPasswordPage() {
  const { state } = useLocation()
  const navigate = useNavigate()

  const email = state?.email || ''
  const requiresPin = !!state?.requiresPin
  const demoCode = state?.demoCode

  // Received after identity verification succeeds — signals we can move to the next step
  const [resetToken, setResetToken] = useState(null)
  const [codeInput, setCodeInput] = useState('')
  const [pinInput, setPinInput] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (!email) {
    return (
      <div className="login-shell">
        <div className="auth-page">
          <h1>Verify identity to reset password</h1>
          <p className="pin-note">
            This link must come from the Forgot Password page — please start there.
          </p>
          <Link
            to="/forgot-password"
            className="primary-button"
            style={{ textAlign: 'center', textDecoration: 'none' }}
          >
            Go to forgot password
          </Link>
        </div>
      </div>
    )
  }

  const handleVerify = async () => {
    setError('')
    const value = requiresPin ? pinInput : codeInput
    if (value.length !== 4) {
      setError(requiresPin ? 'Please enter your 4-digit PIN' : 'Please enter the 4-digit code')
      return
    }

    setSubmitting(true)
    try {
      const res = requiresPin
        ? await authApi.verifyPin(email, pinInput)
        : await authApi.verifyCode(email, codeInput)
      setResetToken(res.resetToken)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleReset = async () => {
    setError('')
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    setSubmitting(true)
    try {
      await authApi.resetPassword(resetToken, newPassword, confirmPassword)
      navigate('/login', { state: { passwordReset: true } })
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-shell">
      <div className="auth-page">
        {!resetToken && (
          <>
            <h1>{requiresPin ? 'Verify PIN' : 'Enter the 4-digit code'}</h1>
            <p className="pin-note">
              {requiresPin
                ? `Enter the PIN for ${email}`
                : `We sent a verification code to ${email}`}
            </p>
            {demoCode && (
              <p className="pin-note">Demo mode — your code is <strong>{demoCode}</strong></p>
            )}

            <div className="pin-field">
              <label>{requiresPin ? '4-digit PIN' : '4-digit verification code'}</label>
              <PinInput
                value={requiresPin ? pinInput : codeInput}
                onChange={requiresPin ? setPinInput : setCodeInput}
                autoFocus
              />
            </div>
            {requiresPin && <p className="pin-note">Note: this PIN cannot be changed.</p>}
            {error && <div className="error">{error}</div>}
            <Button className="btn--block" onClick={handleVerify} disabled={submitting}>
              {submitting ? 'Verifying…' : requiresPin ? 'Verify PIN' : 'Verify code'}
            </Button>
          </>
        )}

        {resetToken && (
          <>
            <h1>Set a new password</h1>
            <input
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="New password"
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleReset()}
              placeholder="Confirm password"
            />
            {error && <div className="error">{error}</div>}
            <Button className="btn--block" onClick={handleReset} disabled={submitting}>
              {submitting ? 'Saving…' : 'Change password'}
            </Button>
          </>
        )}

        <div className="bottom-row">
          <span>Back to sign in?</span>
          <Link to="/login" className="register-link">Sign in</Link>
        </div>
      </div>
    </div>
  )
}

export default ResetPasswordPage
