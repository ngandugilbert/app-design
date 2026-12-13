import type { CSSProperties } from 'react'
import { BREAKPOINTS, BP_PREFIX } from './device'
import type { UNode } from './doc'
import { color, gradient, Theme } from './theme'

export type Dir = 'col' | 'row' | 'none'

const NUM = /^([a-z]+)(-?\d+(?:\.\d+)?)(%?)$/

const SHADOWS = [
  'none',
  '0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.08)',
  '0 4px 12px rgba(16,24,40,.08), 0 2px 4px rgba(16,24,40,.05)',
  '0 12px 32px rgba(16,24,40,.14), 0 4px 8px rgba(16,24,40,.06)',
]

const WORD_ATOMS = new Set(
  'wf hf f rf b sb md l i u st up ac as ae jc jb je ja center tc tr clip wrap abs sh bd hide gray dash flipx flipy mxa nowrap'.split(' ')
)

// ---- effects: clip shapes, fades, patterns ----

/** Named clip shapes. Optional amount: clip=slant:12 (percent). */
export const CLIPS: Record<string, (a?: number) => string> = {
  slant: (a = 8) => `polygon(0 ${a}%, 100% 0, 100% ${100 - a}%, 0 100%)`,
  'slant-r': (a = 8) => `polygon(0 0, 100% ${a}%, 100% 100%, 0 ${100 - a}%)`,
  'wedge-b': (a = 14) => `polygon(0 0, 100% 0, 100% ${100 - a}%, 0 100%)`,
  'wedge-t': (a = 14) => `polygon(0 ${a}%, 100% 0, 100% 100%, 0 100%)`,
  'wedge-l': (a = 14) => `polygon(${a}% 0, 100% 0, 100% 100%, 0 100%)`,
  'wedge-r': (a = 14) => `polygon(0 0, 100% 0, ${100 - a}% 100%, 0 100%)`,
  parallelogram: (a = 12) => `polygon(${a}% 0, 100% 0, ${100 - a}% 100%, 0 100%)`,
  circle: () => 'circle(50% at 50% 50%)',
  diamond: () => 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
  hex: () => 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)',
  arch: () => 'inset(0 round 50% 50% 0 0)',
  blob: () => 'polygon(30% 0%, 70% 4%, 96% 28%, 100% 62%, 82% 92%, 48% 100%, 14% 90%, 0% 60%, 4% 24%)',
  ticket: () => 'polygon(0 0, 100% 0, 100% 40%, 96% 50%, 100% 60%, 100% 100%, 0 100%, 0 60%, 4% 50%, 0 40%)',
}

export const FADES = new Set(['top', 'bottom', 'left', 'right'])
export const PATTERNS = new Set(['stripes', 'hstripes', 'diagonal', 'dots', 'grid', 'checks'])

function clipPath(v: string): string | undefined {
  if (v.startsWith('poly:')) {
    // clip="poly:0 10,100 0,100 100,0 90"  (x y pairs in %)
    const pts = v.slice(5).split(',').map((p) => p.trim().split(/\s+/).map((n) => `${parseFloat(n)}%`).join(' '))
    return `polygon(${pts.join(', ')})`
  }
  const [name, amt] = v.split(':')
  return CLIPS[name]?.(amt ? parseFloat(amt) : undefined)
}

function fadeMask(v: string): string | undefined {
  // fade=bottom or fade=bottom:40 (fade over the last 40%)
  const [dir, amt] = v.split(':')
  if (!FADES.has(dir)) return
  const p = Math.max(5, Math.min(100, amt ? parseFloat(amt) : 45))
  return `linear-gradient(to ${dir}, #000 ${100 - p}%, transparent)`
}

function patternImage(kind: string, c: string, size: number): { image: string; size?: string } | undefined {
  switch (kind) {
    case 'stripes': return { image: `repeating-linear-gradient(90deg, ${c} 0 2px, transparent 2px ${size}px)` }
    case 'hstripes': return { image: `repeating-linear-gradient(0deg, ${c} 0 2px, transparent 2px ${size}px)` }
    case 'diagonal': return { image: `repeating-linear-gradient(135deg, ${c} 0 ${Math.max(2, size / 4)}px, transparent ${Math.max(2, size / 4)}px ${size}px)` }
    case 'dots': return { image: `radial-gradient(${c} 1.6px, transparent 1.8px)`, size: `${size}px ${size}px` }
    case 'grid': return { image: `linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`, size: `${size}px ${size}px` }
    case 'checks': return { image: `conic-gradient(${c} 25%, transparent 0 50%, ${c} 0 75%, transparent 0)`, size: `${size * 2}px ${size * 2}px` }
  }
}

/** Transforms, clipping, masks, filters, patterns, glows. Applied after base styles. */
function effects(n: UNode, t: Theme, s: CSSProperties) {
  const p = n.p
  const tf: string[] = []
  if (p.tx || p.ty) tf.push(`translate(${parseFloat(p.tx ?? '0')}px, ${parseFloat(p.ty ?? '0')}px)`)
  if (p.rot) tf.push(`rotate(${parseFloat(p.rot)}deg)`)
  if (p.skew) tf.push(`skewX(${parseFloat(p.skew)}deg)`)
  if (p.skewy) tf.push(`skewY(${parseFloat(p.skewy)}deg)`)
  if (p.scale) tf.push(`scale(${parseFloat(p.scale)})`)
  if (n.f.includes('flipx')) tf.push('scaleX(-1)')
  if (n.f.includes('flipy')) tf.push('scaleY(-1)')
  if (tf.length) s.transform = tf.join(' ')
  if (p.origin) s.transformOrigin = p.origin.replace(/-/g, ' ')

  if (p.clip) {
    const cp = clipPath(p.clip)
    if (cp) s.clipPath = cp
  }
  if (p.fade) {
    const m = fadeMask(p.fade)
    if (m) {
      s.maskImage = m
      s.WebkitMaskImage = m
    }
  }

  const filters: string[] = []
  if (p.blur) filters.push(`blur(${parseFloat(p.blur)}px)`)
  if (n.f.includes('gray')) filters.push('grayscale(1)')
  if (p.bright) filters.push(`brightness(${parseFloat(p.bright)})`)
  if (p.sat) filters.push(`saturate(${parseFloat(p.sat)})`)
  if (p.contrast) filters.push(`contrast(${parseFloat(p.contrast)})`)
  if (filters.length) s.filter = filters.join(' ')
  if (p.bblur) {
    s.backdropFilter = `blur(${parseFloat(p.bblur)}px) saturate(1.4)`
    s.WebkitBackdropFilter = s.backdropFilter
  }
  if (p.blend) s.mixBlendMode = p.blend as CSSProperties['mixBlendMode']

  if (p.pattern) {
    const pat = patternImage(p.pattern, color(p.pc, t) ?? `color-mix(in srgb, ${t.colors.text} 18%, transparent)`, parseFloat(p.ps ?? '12'))
    if (pat) {
      // keep any fill (bg or grad) underneath the pattern
      const under = p.grad ? gradient(p.grad, t) : undefined
      const fill = !p.grad && p.bg ? color(p.bg, t) : undefined
      delete s.background
      s.backgroundImage = under ? `${pat.image}, ${under}` : pat.image
      if (pat.size) s.backgroundSize = under ? `${pat.size}, auto` : pat.size
      if (fill) s.backgroundColor = fill
    }
  }

  const shadows: string[] = []
  if (p.glow) {
    const g = color(p.glow, t)
    shadows.push(`0 12px 32px color-mix(in srgb, ${g} 45%, transparent)`)
  }
  if (p.ring) shadows.push(`0 0 0 ${parseFloat(p.rw ?? '2')}px ${color(p.ring, t)}`)
  if (shadows.length) s.boxShadow = [s.boxShadow, ...shadows].filter((x) => x && x !== 'none').join(', ')
  if (n.f.includes('dash')) s.borderStyle = 'dashed'

  if (p.tgrad) {
    s.backgroundImage = gradient(p.tgrad, t)
    s.WebkitBackgroundClip = 'text'
    s.backgroundClip = 'text'
    s.color = 'transparent'
  }
}

/** True if a bare flag is a styling atom (so it is not used as e.g. an icon name). */
export function isStyleAtom(f: string): boolean {
  return WORD_ATOMS.has(f) || NUM.test(f)
}

const px = (v: string, pct: string) => (pct ? v + '%' : Number(v))

/** Converts UIL flags + style keys into CSS, layered over `base`. */
export function atomStyle(n: UNode, t: Theme, parent: Dir, base: CSSProperties = {}): CSSProperties {
  const s: CSSProperties = { ...base }
  for (const f of n.f) {
    const m = NUM.exec(f)
    if (m) {
      const [, k, v, pct] = m
      const val = px(v, pct)
      switch (k) {
        case 'p': s.padding = val; break
        case 'px': s.paddingLeft = s.paddingRight = val; break
        case 'py': s.paddingTop = s.paddingBottom = val; break
        case 'pt': s.paddingTop = val; break
        case 'pr': s.paddingRight = val; break
        case 'pb': s.paddingBottom = val; break
        case 'pl': s.paddingLeft = val; break
        case 'm': s.margin = val; break
        case 'mx': s.marginLeft = s.marginRight = val; break
        case 'my': s.marginTop = s.marginBottom = val; break
        case 'mt': s.marginTop = val; break
        case 'mr': s.marginRight = val; break
        case 'mb': s.marginBottom = val; break
        case 'ml': s.marginLeft = val; break
        case 'g': s.gap = val; break
        case 'w': s.width = val; s.flexShrink = 0; break
        case 'h': s.height = val; s.flexShrink = 0; break
        case 'r': s.borderRadius = val; break
        case 's': s.fontSize = val; break
        case 'o': s.opacity = Number(v) / 100; break
        case 'sh': s.boxShadow = SHADOWS[Math.max(0, Math.min(3, Number(v)))]; break
        case 'bd': s.border = `${v}px solid ${color(n.p.bc, t) ?? t.colors.border}`; break
        case 'f': s.flex = `${v} 1 0`; s.minWidth = 0; s.minHeight = 0; break
        case 'lines':
          s.display = '-webkit-box'
          s.WebkitLineClamp = Number(v)
          s.WebkitBoxOrient = 'vertical'
          s.overflow = 'hidden'
          break
        case 'z': s.zIndex = Number(v); break
        case 'maxw': s.maxWidth = val; break
        case 'minw': s.minWidth = val; break
        case 'maxh': s.maxHeight = val; break
        case 'minh': s.minHeight = val; break
      }
      continue
    }
    switch (f) {
      case 'wf':
        if (parent === 'row') { s.flex = '1 1 0'; s.minWidth = 0 } else { s.width = '100%'; s.alignSelf = 'stretch' }
        break
      case 'hf':
        if (parent === 'col') { s.flexGrow = 1 } else { s.height = '100%'; s.alignSelf = 'stretch' }
        break
      case 'f': s.flex = '1 1 0'; s.minWidth = 0; s.minHeight = 0; break
      case 'rf': s.borderRadius = 9999; break
      case 'b': s.fontWeight = 700; break
      case 'sb': s.fontWeight = 600; break
      case 'md': s.fontWeight = 500; break
      case 'l': s.fontWeight = 300; break
      case 'i': s.fontStyle = 'italic'; break
      case 'u': s.textDecoration = 'underline'; break
      case 'st': s.textDecoration = 'line-through'; break
      case 'up': s.textTransform = 'uppercase'; s.letterSpacing = '0.04em'; break
      case 'ac': s.alignItems = 'center'; break
      case 'as': s.alignItems = 'flex-start'; break
      case 'ae': s.alignItems = 'flex-end'; break
      case 'jc': s.justifyContent = 'center'; break
      case 'jb': s.justifyContent = 'space-between'; break
      case 'je': s.justifyContent = 'flex-end'; break
      case 'ja': s.justifyContent = 'space-around'; break
      case 'center': s.alignItems = 'center'; s.justifyContent = 'center'; s.textAlign = 'center'; break
      case 'tc': s.textAlign = 'center'; break
      case 'tr': s.textAlign = 'right'; break
      case 'clip': s.overflow = 'hidden'; break
      case 'wrap': s.flexWrap = 'wrap'; break
      case 'nowrap': s.flexWrap = 'nowrap'; break
      case 'mxa': s.marginLeft = s.marginRight = 'auto'; s.width = '100%'; s.alignSelf = 'center'; break
      case 'abs': s.position = 'absolute'; break
      case 'sh': s.boxShadow = SHADOWS[1]; break
      case 'bd': s.border = `1px solid ${color(n.p.bc, t) ?? t.colors.border}`; break
    }
  }
  const p = n.p
  if (p.grad) s.background = gradient(p.grad, t)
  else if (p.bg) s.background = color(p.bg, t)
  if (p.c) s.color = color(p.c, t)
  if (p.bc && !s.border) s.borderColor = color(p.bc, t)
  for (const k of ['top', 'left', 'right', 'bottom'] as const) {
    if (p[k] !== undefined) {
      s[k] = /%$/.test(p[k]) ? p[k] : Number(p[k])
      if (!s.position) s.position = 'absolute'
    }
  }
  if (p.z) s.zIndex = Number(p.z)
  if (p.ls) s.letterSpacing = Number(p.ls)
  if (p.lh) s.lineHeight = Number(p.lh)
  if (p.w) s.width = /%$/.test(p.w) ? p.w : Number(p.w)
  if (p.h) s.height = /%$/.test(p.h) ? p.h : Number(p.h)
  for (const [k, css] of [['maxw', 'maxWidth'], ['minw', 'minWidth'], ['maxh', 'maxHeight'], ['minh', 'minHeight']] as const) {
    if (p[k] !== undefined) (s as Record<string, unknown>)[css] = /%$/.test(p[k]) ? p[k] : Number(p[k])
  }
  if (p.r) s.borderRadius = Number(p.r)
  if (p.s) s.fontSize = Number(p.s)
  if (p.o) s.opacity = Number(p.o) / 100
  effects(n, t, s)
  return s
}

/** First positional word (arg or non-style flag) — e.g. icon name, spacer size. */
export function firstWord(n: UNode): string | undefined {
  return n.a[0] ?? n.f.find((f) => !isStyleAtom(f) && !KNOWN_FLAGS.has(f))
}

/** Flags that are element variants, not style atoms. */
export const KNOWN_FLAGS = new Set(
  'outline ghost tonal danger sm lg full on back large x dark android ios web desktop mac windows show row col open end'.split(' ')
)

const BP_MIN = Object.fromEntries(BREAKPOINTS) as Record<string, number>

/**
 * Applies breakpoint-prefixed flags and keys for a frame `width` px wide
 * (mobile first: `md:` applies from 768px up). Later breakpoints win:
 * `p16 md:p24 lg:p32`, `grid cols=1 md:cols=2`, `col md:row`, `hide md:show`.
 * Returns null when the element is hidden at this width.
 */
export function responsive(n: UNode, width: number): UNode | null {
  const hasBp = n.f.some((f) => f.includes(':')) || Object.keys(n.p).some((k) => k.includes(':'))
  if (!hasBp) return n.f.includes('hide') ? null : n
  const layers: { min: number; f: string[]; p: Record<string, string> }[] = []
  const layer = (min: number) => {
    let l = layers.find((x) => x.min === min)
    if (!l) layers.push((l = { min, f: [], p: {} }))
    return l
  }
  const base = { f: [] as string[], p: {} as Record<string, string> }
  for (const f of n.f) {
    const m = BP_PREFIX.exec(f)
    if (m && BP_MIN[m[1]] !== undefined) layer(BP_MIN[m[1]]).f.push(m[2])
    else base.f.push(f)
  }
  for (const [k, v] of Object.entries(n.p)) {
    const m = BP_PREFIX.exec(k)
    if (m && BP_MIN[m[1]] !== undefined) layer(BP_MIN[m[1]]).p[m[2]] = v
    else base.p[k] = v
  }
  let f = base.f
  const p = { ...base.p }
  for (const l of layers.sort((a, b) => a.min - b.min)) {
    if (width < l.min) continue
    f = [...f, ...l.f]
    Object.assign(p, l.p)
  }
  // the last of hide/show and of row/col wins
  let hidden = false
  let t = n.t
  const out: string[] = []
  for (const x of f) {
    if (x === 'hide') hidden = true
    else if (x === 'show') hidden = false
    else if ((x === 'row' || x === 'col') && (n.t === 'row' || n.t === 'col')) t = x
    else out.push(x)
  }
  return hidden ? null : { ...n, t, f: out, p }
}

export const has = (n: UNode, f: string) => n.f.includes(f)
