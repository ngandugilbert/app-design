import { Check, ChevronDown } from 'lucide-react'
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface Option {
  value: string
  label: string
  hint?: string // secondary line, e.g. the command
  icon?: ReactNode
  /** Shorter text for the closed trigger (the menu shows `label`). */
  trigger?: string
}

interface Props {
  value: string
  options: Option[]
  onChange: (v: string) => void
  disabled?: boolean
  /** Visual style of the trigger. */
  variant?: 'pill' | 'plain' | 'ghost'
  placeholder?: string
  title?: string
  /** Menu opens upward when there is no room below (auto by default). */
  align?: 'start' | 'end'
}

/** App-styled dropdown: replaces the native <select>. Keyboard: ↑ ↓ Enter Esc, type to jump. */
export function Select({ value, options, onChange, disabled, variant = 'pill', placeholder = 'Select…', title, align = 'start' }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [up, setUp] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    const onDoc = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open, options, value])

  // open upward if the menu would run off the bottom of the window
  useLayoutEffect(() => {
    if (!open || !root.current) return
    const r = root.current.getBoundingClientRect()
    const h = Math.min(320, options.length * 40 + 12)
    setUp(r.bottom + h + 8 > window.innerHeight && r.top > h)
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    // scroll only the menu (scrollIntoView would also scroll clipped ancestors like the sidebar)
    const m = menu.current
    const el = m?.children[active] as HTMLElement | undefined
    if (!m || !el) return
    if (el.offsetTop < m.scrollTop) m.scrollTop = el.offsetTop - 4
    else if (el.offsetTop + el.offsetHeight > m.scrollTop + m.clientHeight) m.scrollTop = el.offsetTop + el.offsetHeight - m.clientHeight + 4
  }, [active, open])

  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (!open && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setOpen(true)
      return
    }
    if (!open) return
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (a + 1) % options.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (a - 1 + options.length) % options.length)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (options[active]) pick(options[active].value)
    } else if (e.key.length === 1) {
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()))
      if (i >= 0) setActive(i)
    }
  }

  return (
    <div className={`sel ${variant} ${open ? 'open' : ''}`} ref={root} onKeyDown={onKey}>
      <button
        type="button"
        className="sel-trigger"
        disabled={disabled}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(!open)
        }}
      >
        {current?.icon}
        <span className="sel-value">{current?.trigger ?? current?.label ?? placeholder}</span>
        <ChevronDown size={13} className="sel-chevron" />
      </button>
      {open && (
        <div className={`sel-menu ${up ? 'up' : ''} ${align}`} role="listbox" ref={menu} onClick={(e) => e.stopPropagation()}>
          {options.map((o, i) => (
            <button
              type="button"
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`sel-opt ${i === active ? 'active' : ''} ${o.value === value ? 'selected' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o.value)}
            >
              {o.icon && <span className="sel-opt-icon">{o.icon}</span>}
              <span className="sel-opt-main">
                <span className="sel-opt-label">{o.label}</span>
                {o.hint && <span className="sel-opt-hint">{o.hint}</span>}
              </span>
              <span className="sel-check">{o.value === value && <Check size={13} />}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
