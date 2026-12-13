// Platforms, frame sizes and breakpoints.
//
// Phones have one fixed viewport. Websites and desktop apps are resizable: a
// frame's width picks the active breakpoint, so the same screen can be shown at
// several sizes on one canvas.

export type Device = 'ios' | 'android' | 'web' | 'desktop'
export type Chrome = 'mac' | 'windows'

export const DEVICE_IDS: Device[] = ['ios', 'android', 'web', 'desktop']
export const isDevice = (v: string | undefined): v is Device => !!v && (DEVICE_IDS as string[]).includes(v)
export const isPhone = (d: Device) => d === 'ios' || d === 'android'

export const DEVICE_NAMES: Record<Device, string> = { ios: 'iPhone', android: 'Android', web: 'Website', desktop: 'Desktop app' }

export const PHONES = {
  ios: { w: 390, h: 844, status: 50, home: 30 },
  android: { w: 412, h: 892, status: 36, home: 22 },
}

export interface Preset {
  id: string
  name: string
  w: number
  h: number
}

export const PRESETS: Record<'web' | 'desktop', Preset[]> = {
  web: [
    { id: 'desktop', name: 'Desktop', w: 1440, h: 900 },
    { id: 'laptop', name: 'Laptop', w: 1280, h: 800 },
    { id: 'tablet', name: 'Tablet', w: 768, h: 1024 },
    { id: 'mobile', name: 'Mobile', w: 390, h: 844 },
  ],
  desktop: [
    { id: 'large', name: 'Large', w: 1440, h: 900 },
    { id: 'default', name: 'Default', w: 1280, h: 800 },
    { id: 'compact', name: 'Compact', w: 1024, h: 720 },
    { id: 'small', name: 'Small', w: 800, h: 600 },
  ],
}

/** Widths shown side by side in the "All sizes" view. */
export const ALL_SIZES: Record<'web' | 'desktop', Preset[]> = {
  web: [PRESETS.web[0], PRESETS.web[2], PRESETS.web[3]],
  desktop: [PRESETS.desktop[1], PRESETS.desktop[2], PRESETS.desktop[3]],
}

export const MIN_W: Record<'web' | 'desktop', number> = { web: 320, desktop: 640 }
export const MIN_H = 320
export const MAX_W = 2560
export const MAX_H = 2400

/** Height of the browser bar / window title bar drawn around a frame. */
export const CHROME_H: Record<'web' | 'desktop', number> = { web: 40, desktop: 34 }

/** A frame's viewport. `full` = the frame grows to fit the whole page. */
export interface Size {
  w: number
  h: number
  full?: boolean
}

export function defaultSize(d: Device): Size {
  if (isPhone(d)) return { w: PHONES[d as 'ios'].w, h: PHONES[d as 'ios'].h }
  const p = d === 'web' ? PRESETS.web[0] : PRESETS.desktop[1]
  return { w: p.w, h: p.h }
}

export const clampSize = (d: Device, s: Size): Size => {
  if (isPhone(d)) return defaultSize(d)
  const k = d as 'web' | 'desktop'
  return {
    w: Math.round(Math.min(MAX_W, Math.max(MIN_W[k], s.w))),
    h: Math.round(Math.min(MAX_H, Math.max(MIN_H, s.h))),
    ...(s.full ? { full: true } : {}),
  }
}

// ---------- breakpoints (mobile first) ----------

export type Bp = 'base' | 'sm' | 'md' | 'lg' | 'xl'
export const BREAKPOINTS: [Exclude<Bp, 'base'>, number][] = [
  ['sm', 640],
  ['md', 768],
  ['lg', 1024],
  ['xl', 1280],
]
export const BP_NAMES = new Set(BREAKPOINTS.map(([b]) => b))
/** `md:row`, `lg:cols` … */
export const BP_PREFIX = /^([a-z0-9]+):(.+)$/

export function bpOf(w: number): Bp {
  let out: Bp = 'base'
  for (const [b, min] of BREAKPOINTS) if (w >= min) out = b
  return out
}

/** Window controls follow the user's OS unless the app sets chrome=. */
export function hostChrome(): Chrome {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'mac' : 'windows'
}

/** URL-ish slug for the browser bar: "Pricing Plans" → pricing-plans. */
export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Guesses the platform from an app description. */
export function guessDevice(text: string): Device | null {
  const t = text.toLowerCase()
  if (/\b(desktop app|desktop application|desktop client|windows app|mac app|macos app|electron|native desktop)\b/.test(t)) return 'desktop'
  if (/\b(website|web ?site|landing page|web app|webapp|web application|saas|homepage|home page|blog|portfolio site|marketing site|web dashboard|admin panel|web portal)\b/.test(t)) return 'web'
  if (/\bandroid\b/.test(t)) return 'android'
  if (/\b(iphone|ios|mobile app|phone app)\b/.test(t)) return 'ios'
  return null
}
