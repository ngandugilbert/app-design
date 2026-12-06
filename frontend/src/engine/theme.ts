export interface Theme {
  colors: Record<string, string>
  font: string
  radius: number
  dark: boolean
}

const LIGHT: Record<string, string> = {
  primary: '#5B5BF0',
  secondary: '#64748B',
  accent: '#FF7A59',
  bg: '#F6F6F9',
  surface: '#FFFFFF',
  text: '#14151A',
  muted: '#6B7280',
  border: '#E6E7EB',
  success: '#16A34A',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#0EA5E9',
  onPrimary: '#FFFFFF',
}

const DARK: Partial<Record<string, string>> = {
  bg: '#0C0C10',
  surface: '#18181F',
  text: '#F4F4F6',
  muted: '#9A9CA8',
  border: '#2A2B35',
}

export function buildTheme(lines: { key: string; value: string }[]): Theme {
  const dark = lines.some((l) => l.key === 'dark' && l.value !== 'false')
  const colors: Record<string, string> = { ...LIGHT, ...(dark ? (DARK as Record<string, string>) : {}) }
  let font = 'Inter'
  let radius = 14
  for (const { key, value } of lines) {
    if (key === 'dark') continue
    if (key === 'font') font = value || font
    else if (key === 'radius') radius = parseFloat(value) || radius
    else if (value) colors[key] = value
  }
  return { colors, font, radius, dark }
}

/** Resolve a UIL color: token, token/alpha, hex, or CSS color. */
export function color(v: string | undefined, t: Theme): string | undefined {
  if (!v) return undefined
  const slash = v.lastIndexOf('/')
  if (slash > 0 && /^\d+$/.test(v.slice(slash + 1))) {
    const base = color(v.slice(0, slash), t)
    return `color-mix(in srgb, ${base} ${v.slice(slash + 1)}%, transparent)`
  }
  const tok = t.colors[v]
  if (tok) return tok.startsWith('#') || !t.colors[tok] ? tok : t.colors[tok]
  if (/^[0-9a-fA-F]{3,8}$/.test(v) && /\d/.test(v)) return '#' + v
  return v
}

/** Gradient from "a,b[,deg]" */
export function gradient(v: string, t: Theme): string {
  const parts = v.split(',').map((s) => s.trim())
  let deg = 135
  if (parts.length > 2 && /^-?\d+$/.test(parts[parts.length - 1])) deg = parseInt(parts.pop()!, 10)
  return `linear-gradient(${deg}deg, ${parts.map((p) => color(p, t)).join(', ')})`
}
