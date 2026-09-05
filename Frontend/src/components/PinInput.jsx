import { useRef } from 'react'
import './PinInput.css'

function PinInput({ length = 4, value, onChange, autoFocus = false, disabled = false }) {
  const inputsRef = useRef([])
  const digits = Array.from({ length }, (_, i) => value[i] || '')

  const focusBox = (index) => {
    inputsRef.current[index]?.focus()
    inputsRef.current[index]?.select()
  }

  const handleChange = (index, e) => {
    const raw = e.target.value.replace(/[^0-9]/g, '')

    if (!raw) {
      const chars = value.split('')
      chars[index] = ''
      onChange(chars.join(''))
      return
    }

    if (raw.length > 1) {
      const combined = (value.slice(0, index) + raw).slice(0, length)
      onChange(combined)
      focusBox(Math.min(combined.length, length - 1))
      return
    }

    const chars = value.split('')
    chars[index] = raw
    onChange(chars.join('').slice(0, length))
    if (index < length - 1) focusBox(index + 1)
  }

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const chars = value.split('')
        chars[index] = ''
        onChange(chars.join(''))
      } else if (index > 0) {
        const chars = value.split('')
        chars[index - 1] = ''
        onChange(chars.join(''))
        focusBox(index - 1)
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      focusBox(index - 1)
    } else if (e.key === 'ArrowRight' && index < length - 1) {
      focusBox(index + 1)
    }
  }

  const handlePaste = (e) => {
    e.preventDefault()
    const pasted = e.clipboardData.getData('text').replace(/[^0-9]/g, '').slice(0, length)
    if (!pasted) return
    onChange(pasted)
    focusBox(Math.min(pasted.length, length - 1))
  }

  return (
    <div className="pin-input" onPaste={handlePaste}>
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={el => (inputsRef.current[i] = el)}
          className="pin-box"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          value={digit}
          autoFocus={autoFocus && i === 0}
          disabled={disabled}
          onChange={e => handleChange(i, e)}
          onKeyDown={e => handleKeyDown(i, e)}
        />
      ))}
    </div>
  )
}

export default PinInput
