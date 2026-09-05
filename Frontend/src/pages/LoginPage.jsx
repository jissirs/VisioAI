import { useState, useEffect } from "react"
import { useNavigate, Link, useLocation } from 'react-router-dom'
import Swal from 'sweetalert2'
import 'sweetalert2/dist/sweetalert2.min.css'
import './LoginPage.css'
import Button from '../components/Button'
import { useAuth } from '../AuthContext'

function LoginPage() {
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [failures, setFailures] = useState(0)

    const navigate = useNavigate()
    const location = useLocation()
    const { login, isAuthenticated, isLoading } = useAuth()

    useEffect(() => {
        // Already signed in — no need to show this page
        if (!isLoading && isAuthenticated) navigate('/', { replace: true })
    }, [isLoading, isAuthenticated, navigate])

    useEffect(() => {
        // Prefill the username if redirected here from the register page
        if (location.state?.username) setUsername(location.state.username)

        // Reset-password flow finished successfully — say so instead of
        // silently dropping the confirmation and landing on a blank form
        if (location.state?.passwordReset) {
            Swal.fire({
                icon: 'success',
                title: 'Password changed',
                text: 'You can now sign in with your new password.',
                confirmButtonColor: '#22c55e',
            })
        }
    }, [location.state])

    const handleLogin = async () => {
        if (!username || !password) {
            Swal.fire({ icon: 'warning', title: 'Please fill in all fields', confirmButtonColor: '#22c55e' })
            return
        }

        setSubmitting(true)
        try {
            await login(username, password)
            // Return to the page the user was trying to reach, or the dashboard
            navigate(location.state?.from || '/', { replace: true })
        } catch (err) {
            const attempts = failures + 1
            setFailures(attempts)

            // After 3 failed attempts, send them straight to forgot password
            if (attempts >= 3 && err.code === 'INVALID_CREDENTIALS') {
                navigate('/forgot-password')
                return
            }

            Swal.fire({
                icon: 'error',
                title: err.code === 'INVALID_CREDENTIALS' ? 'Sign in failed' : 'Something went wrong',
                text:
                    err.code === 'INVALID_CREDENTIALS'
                        ? `${err.message} (attempt ${attempts}/3)`
                        : err.message,
                confirmButtonColor: '#ef4444',
            })
        } finally {
            setSubmitting(false)
        }
    }

    const handleKeyDown = e => {
        if (e.key === 'Enter') handleLogin()
    }

    return (
        <div className="login-shell">
            <div className="auth-page">
                <h1>Sign in</h1>
                <div className="field">
                    <label htmlFor="username">Username</label>
                    <input
                        id="username"
                        value={username}
                        onChange={e => setUsername(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Username"
                    />
                </div>

                <div className="field">
                    <label htmlFor="password">Password</label>
                    <div className="password-input-wrapper">
                        <input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder="Password"
                        />
                        <button
                            type="button"
                            className="password-toggle"
                            onClick={() => setShowPassword(prev => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                            {showPassword ? '🙈' : '👁️'}
                        </button>
                    </div>
                </div>

                <Link to="/forgot-password" className="forgot-link">Forgot password?</Link>

                <Button className="btn--block" onClick={handleLogin} disabled={submitting}>
                    {submitting ? 'Signing in…' : 'SIGN IN'}
                </Button>

                <div className="bottom-row">
                    <span>No account?</span>
                    <Link to="/register" className="register-link">Register</Link>
                </div>
            </div>
        </div>
    )
}
export default LoginPage
