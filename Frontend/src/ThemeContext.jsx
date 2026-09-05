import React, { createContext, useContext, useEffect, useState } from 'react'

const ThemeContext = createContext()

export function ThemeProvider({ children }) {
  // Prefer stored theme if available, otherwise default to light
  const [theme, setTheme] = useState(() => {
    try {
      const stored = localStorage.getItem('theme')
      if (stored) return stored
    } catch {
      /* Private browsing can't read localStorage — fall back to the default */
    }
    return 'light'
  })

  useEffect(() => {
    try {
      localStorage.setItem('theme', theme)
    } catch {
      /* Can't write — the theme still works for this session */
    }
    const root = document.documentElement
    try {
      root.setAttribute('data-theme', theme)
    } catch {
      if (theme === 'dark') root.classList.add('dark')
      else root.classList.remove('dark')
    }
  }, [theme])

  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}

export default ThemeContext
