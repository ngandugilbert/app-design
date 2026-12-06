import type { CSSProperties } from 'react'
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
  'wf hf f rf b sb md l i u st up ac as ae jc jb je ja center tc tr clip wrap abs sh bd hide'.split(' ')
)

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
  if (p.r) s.borderRadius = Number(p.r)
  if (p.s) s.fontSize = Number(p.s)
  if (p.o) s.opacity = Number(p.o) / 100
  return s
}

/** First positional word (arg or non-style flag) — e.g. icon name, spacer size. */
export function firstWord(n: UNode): string | undefined {
  return n.a[0] ?? n.f.find((f) => !isStyleAtom(f) && !KNOWN_FLAGS.has(f))
}

/** Flags that are element variants, not style atoms. */
export const KNOWN_FLAGS = new Set(
  'outline ghost tonal danger sm lg full on back large x dark android ios'.split(' ')
)

export const has = (n: UNode, f: string) => n.f.includes(f)
