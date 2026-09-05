import { useEffect, useState, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import './Header.css'
import { useAuth } from '../AuthContext'
import { useNavigate } from 'react-router-dom'
import eye from '../assets/eye_logo.png'
import { useTheme } from '../ThemeContext'
import Button from './Button'

function Header() {
    const [time, setTime] = useState(() => new Date())

    useEffect(() => {
        const timer = setInterval(() => setTime(new Date()), 1000)
        return () => clearInterval(timer)
    }, [])

    const formattedTime = time.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    })

        const navigate = useNavigate()
        const { user, logout } = useAuth()

        const handleLogout = () => {
            logout()
            navigate('/login')
        }

        const displayName = user?.displayName || user?.username || null

        const location = useLocation()
        const isActive = path => (path === '/' ? location.pathname === '/' : location.pathname.startsWith(path))

        return (
                <header className="app-header">
            <div className="header-group header-left">
                <div className="brand-block">
                    <span className="brand-icon">
                        <img src={eye} alt="" aria-hidden="true" />
                    </span>
                    <div className="brand-copy">
                        <div className="brand-name">VISIO<span className="brand-accent">AI</span></div>
                        <div className="brand-label">Defect Detection System</div>
                    </div>
                </div>
                <span className="brand-divider" aria-hidden="true" />
                <span className="status-pill online">
                    <span className="status-dot" aria-hidden="true" />
                    System Online
                </span>
            </div>

                {/* center actions removed (REJECT button) */}

                <div className="header-group header-right">
                    <div className="nav-block">
                        <Link to="/" className={`nav-pill ${isActive('/') ? 'active' : ''}`}>DASHBOARD</Link>
                        <Link to="/status" className={`nav-pill ${isActive('/status') ? 'active' : ''}`}>STATUS &amp; CONTROL</Link>
                        <Link to="/defect-log" className={`nav-pill ${isActive('/defect-log') ? 'active' : ''}`}>DEFECT LOG</Link>
                        <Link to="/ai-control" className={`nav-pill ${isActive('/ai-control') ? 'active' : ''}`}>AI CONTROL</Link>
                    </div>

                    <UserMenu user={displayName} onLogout={handleLogout} formattedTime={formattedTime} />
                </div>
        </header>
    )
}

    function UserMenu({ user, onLogout, formattedTime }){
        const { theme, toggle } = useTheme()
        const [open, setOpen] = useState(false)
        const ref = useRef(null)

        useEffect(()=>{
            function onDoc(e){
                if(ref.current && !ref.current.contains(e.target)) setOpen(false)
            }
            document.addEventListener('click', onDoc)
            return ()=> document.removeEventListener('click', onDoc)
        },[])

        return (
            <div className="user-dropdown" ref={ref}>
                <span className="info-label timestamp">{formattedTime}</span>
                {user ? (
                    <>
                        <button className="info-pill user-trigger" onClick={()=>setOpen(s => !s)}>
                            {user.split(' ')[0]}
                        </button>
                        {open && (
                            <div className="user-menu">
                                <div className="user-menu-item">Signed in as <strong>{user}</strong></div>
                                <div className="user-menu-actions">
                                    <Button className="menu-btn" onClick={toggle}>{theme === 'dark' ? 'Light' : 'Dark'}</Button>
                                    <button className="menu-btn logout" onClick={onLogout}>Logout</button>
                                </div>
                            </div>
                        )}
                    </>
                ) : (
                    <Link to="/login" className="nav-pill">Login</Link>
                )}
            </div>
        )
    }

    export default Header