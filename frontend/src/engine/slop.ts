// Slop detector: deterministic checks for the tells of generic, machine-made
// design (purple-blue gradients, cards in cards, icon tiles over every
// heading, gray text on color, emoji icons, cliché copy, unreadable text).
// Rules only fire when they are sure: every new warning sends the agent back
// to fix it. Messages start with "design:" so they read apart from syntax.
import type { Doc, UNode } from './doc'
import type { ParseError } from './parser'

type Add = (n: { file: string; line: number }, msg: string) => void

const TEXTISH = new Set(['h1', 'h2', 'h3', 'text', 'cap', 'link', 'btn', 'item', 'chip', 'tab', 'badge', 'section', 'bar', 'input'])
const LABELLED = new Set(['h1', 'h2', 'h3', 'btn', 'tab', 'item', 'chip', 'section', 'bar', 'link'])
const HEADINGS = new Set(['h1', 'h2', 'h3'])
const EMOJI = /^\s*\p{Extended_Pictographic}/u
const LONG_DASH = /[–—]/

// Phrases that mark copy nobody wrote on purpose.
const CLICHES = [
  /\blorem ipsum\b/i,
  /\bunlock (the|your) (full )?(power|potential)\b/i,
  /\b(revolutioni[sz]e|supercharge|turbocharge)\b/i,
  /\belevate your\b/i,
  /\bnext level\b/i,
  /\b(cutting[- ]edge|game[- ]chang(er|ing)|best[- ]in[- ]class)\b/i,
  /\bseamless(ly)?\b/i,
  /\bunleash\b/i,
  /\bdesigned for the (future|modern)\b/i,
  /\bwelcome to the future\b/i,
]

// ---------- colors ----------

type RGB = [number, number, number]

function parseHex(v: string): RGB | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB
}

/** Resolves a token or opaque color to RGB; null when unknown or translucent. */
function resolve(v: string | undefined, doc: Doc): RGB | null {
  if (!v || v.includes('/') || v.includes('$')) return null
  const named: Record<string, string> = { white: '#ffffff', black: '#000000' }
  const hex = doc.theme.colors[v] ?? named[v.toLowerCase()] ?? v
  return parseHex(hex)
}

function luminance([r, g, b]: RGB): number {
  const ch = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

function hsl([r, g, b]: RGB): { h: number; s: number; l: number } {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

const isVivid = (c: RGB) => {
  const { s, l } = hsl(c)
  return s > 0.35 && l > 0.15 && l < 0.85
}
const isGray = (c: RGB) => {
  const { s, l } = hsl(c)
  return s < 0.15 && l > 0.3 && l < 0.75
}
const inBlueViolet = (c: RGB) => {
  const { h } = hsl(c)
  return isVivid(c) && h >= 215 && h <= 300
}

// ---------- helpers ----------

/** Label text of a node: positional strings plus the trailing `: text`. */
const labels = (n: UNode) => n.a.filter((s) => s && !s.includes('$'))

const fontSize = (n: UNode): number | undefined => {
  for (const f of n.f) {
    const m = /^s(\d+(?:\.\d+)?)$/.exec(f)
    if (m) return Number(m[1])
  }
  return n.p.size && /^\d+$/.test(n.p.size) && n.t !== 'icon' && n.t !== 'avatar' ? Number(n.p.size) : undefined
}

/** A small filled square holding just an icon: the "icon tile". */
function isIconTile(n: UNode): boolean {
  if (n.t === 'icon') return !!n.p.bg
  if (!['col', 'stack', 'row', 'card'].includes(n.t)) return false
  return !!(n.p.bg || n.p.grad) && n.c.length === 1 && n.c[0].t === 'icon'
}

const isHeadingish = (n: UNode) => HEADINGS.has(n.t) || (n.t === 'text' && (n.f.includes('b') || n.f.includes('sb')))

// ---------- rules ----------

export function slop(doc: Doc): ParseError[] {
  const out: ParseError[] = []
  const seen = new Set<string>()
  const add: Add = (n, msg) => {
    const k = `${n.file}:${n.line}:${msg}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ file: n.file, line: n.line, msg: 'design: ' + msg, level: 'warning' })
  }

  for (const sc of doc.screens) {
    let tiles = 0
    let tgrads = 0
    const glass: UNode[] = []
    const glows: UNode[] = []

    /**
     * cards: card ancestors; bg: the nearest known opaque background (null when
     * translucent, a gradient or an image: contrast can't be judged).
     */
    const walk = (n: UNode, cards: number, bg: RGB | null, colored: boolean) => {
      // cards in cards
      if (n.t === 'card' && cards > 0) add(n, 'card nested inside a card; make the inner one a plain col (a divider or a tinted bg=bg) so the layout has one level of containers')

      // purple to blue gradients
      for (const k of ['grad', 'tgrad']) {
        const parts = (n.p[k] ?? '').split(',').map((s) => s.trim()).filter((s) => s && !/^-?\d+$/.test(s))
        const cs = parts.map((p) => resolve(p, doc)).filter((c): c is RGB => !!c)
        if (cs.length >= 2 && cs.every(inBlueViolet) && Math.abs(hsl(cs[0]).h - hsl(cs[cs.length - 1]).h) >= 15)
          add(n, `${k}= blends violet into blue, the most common generated look; use one confident brand color, or a gradient inside one hue that the theme owns`)
      }
      if (n.p.tgrad) tgrads++
      if (n.p.bblur) glass.push(n)
      if (n.p.glow) glows.push(n)

      // emoji standing in for icons
      if (LABELLED.has(n.t) && labels(n).some((s) => EMOJI.test(s))) add(n, `emoji used as an icon in a ${n.t}; use icon= with a lucide icon instead`)

      // copy
      for (const s of labels(n)) {
        if (LONG_DASH.test(s)) add(n, 'long dash in copy; use a comma, colon or period')
        if (TEXTISH.has(n.t)) {
          const c = CLICHES.find((r) => r.test(s))
          if (c) add(n, `generic marketing phrase "${s.match(c)![0]}"; say concretely what this product does for this user`)
        }
      }

      // unreadable sizes
      const size = fontSize(n)
      if (size !== undefined && size < 11 && TEXTISH.has(n.t) && n.t !== 'badge') add(n, `s${size} text is too small to read; use 12 or more (11 only for tiny labels)`)

      // background this node paints
      let here = bg
      let vivid = colored
      if (n.p.grad || n.p.bblur || n.p.src || n.t === 'img') {
        here = null
        vivid = !!n.p.grad
      } else if (n.p.bg) {
        here = resolve(n.p.bg, doc)
        vivid = !!here && isVivid(here)
      } else if (n.t === 'card') {
        here = resolve('surface', doc)
        vivid = false
      }

      // gray text on a colored background
      const fg = n.p.c ? resolve(n.p.c, doc) : null
      if (TEXTISH.has(n.t) && vivid && (n.p.c === 'muted' || n.p.c === 'secondary' || (fg && isGray(fg))))
        add(n, `gray text (c=${n.p.c}) on a colored background looks washed out; use onPrimary or white at reduced opacity (white/80), or a light tint of the background`)

      // contrast of an explicit text color against a known background
      if (TEXTISH.has(n.t) && fg && here && n.p.c !== 'muted') {
        const ratio = contrast(fg, here)
        if (ratio < 3) add(n, `c=${n.p.c} on this background has ${ratio.toFixed(1)}:1 contrast; text needs at least 4.5:1 (3:1 for large headings)`)
      }

      n.c.forEach((c, i) => {
        if (isIconTile(c) && n.c[i + 1] && isHeadingish(n.c[i + 1])) tiles++
        walk(c, cards + (n.t === 'card' ? 1 : 0), here, vivid)
      })
    }

    const root = resolve(sc.node.p.bg ?? 'bg', doc)
    walk(sc.node, 0, root, !!root && isVivid(root))

    if (tiles >= 3)
      add(sc, `screen ${sc.name} puts a rounded icon tile above ${tiles} headings, a template tell; vary the layouts, or let a few items lead with an image, a number or the heading itself`)
    if (tgrads > 1) add(sc, `screen ${sc.name} has ${tgrads} gradient headings; keep gradient text to one hero moment at most`)
    if (glass.length > 2) add(glass[2], `screen ${sc.name} uses glass (bblur=) on ${glass.length} elements; keep blur for one overlay over imagery`)
    if (glows.length > 2) add(glows[2], `screen ${sc.name} has ${glows.length} glowing elements; glow loses meaning when everything glows, keep one`)
  }
  return out
}
