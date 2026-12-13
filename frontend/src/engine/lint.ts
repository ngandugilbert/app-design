// Design linter: checks an expanded document for mistakes that parse fine but
// render wrong (unknown icons, colors, flags, broken prototype links…).
import { BP_NAMES, BP_PREFIX, Device, isPhone } from './device'
import type { Doc, UNode } from './doc'
import { findIcon } from './icons'
import type { ParseError } from './parser'
import { slop } from './slop'
import { CLIPS, FADES, isStyleAtom, KNOWN_FLAGS, PATTERNS } from './style'

// Elements whose bare words are content (icon names, sizes, repeat counts…).
const FREE_WORDS = new Set(['icon', 'iconbtn', 'spacer', 'rep', 'each', 'fab'])
const COLOR_KEYS = ['bg', 'c', 'bc', 'tint', 'pc', 'glow', 'ring']
const ICON_KEYS = ['icon']
/** Flags only meaningful after a breakpoint prefix, or as layout flips. */
const BP_ONLY = new Set(['show', 'row', 'col'])
const WEB_ONLY = new Set(['nav', 'sidebar', 'footer', 'menubar', 'statusbar'])
/** Narrowest frame a screen of each kind is expected to work at. */
const NARROWEST: Partial<Record<Device, number>> = { web: 390, desktop: 800 }

/** Splits a breakpoint prefix off a flag or key: "md:p24" → ["md", "p24"]. */
function splitBp(s: string): [string | null, string] {
  const m = BP_PREFIX.exec(s)
  return m ? [m[1], m[2]] : [null, s]
}

/** Widest fixed width set on a node without a breakpoint (px), if any. */
function fixedWidth(n: UNode): number | undefined {
  let w: number | undefined
  for (const f of n.f) {
    const m = /^w(\d+)$/.exec(f)
    if (m) w = Math.max(w ?? 0, Number(m[1]))
  }
  if (n.p.w && /^\d+$/.test(n.p.w)) w = Math.max(w ?? 0, Number(n.p.w))
  return w
}

function isColor(v: string, doc: Doc): boolean {
  const base = v.replace(/\/\d+$/, '')
  if (doc.theme.colors[base]) return true
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(base)) return true
  if (/^(rgb|rgba|hsl|hsla)\(/i.test(base)) return true
  if (base === 'transparent' || base === 'white' || base === 'black' || base === 'currentColor') return true
  return typeof CSS !== 'undefined' && CSS.supports?.('color', base)
}

export function lint(doc: Doc): ParseError[] {
  const out: ParseError[] = []
  const screens = new Set(doc.screens.map((s) => s.name))
  const seen = new Set<string>() // dedupe: def bodies expand many times
  const add = (n: { file: string; line: number }, msg: string, level: 'error' | 'warning' = 'warning') => {
    const k = `${n.file}:${n.line}:${msg}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ file: n.file, line: n.line, msg, level })
  }

  const walk = (n: UNode, device: Device, scrolls: boolean, parent: string) => {
    // breakpoint prefixes on flags and keys
    for (const s of [...n.f, ...Object.keys(n.p)]) {
      const [bp] = splitBp(s)
      if (bp && !BP_NAMES.has(bp as never)) add(n, `unknown breakpoint "${bp}:" in ${s} (use sm: md: lg: xl:)`)
    }
    // read breakpoint keys as their plain key for the checks below (md:bg=… is a color too)
    const own = n.p
    const props: Record<string, string> = { ...n.p }
    for (const [k, v] of Object.entries(n.p)) {
      const [bp, key] = splitBp(k)
      if (bp) props[key] ??= v
    }
    n = { ...n, p: props }

    // platform fit
    if (isPhone(device) && WEB_ONLY.has(n.t) && n.t !== 'footer') add(n, `${n.t} is for websites and desktop apps; on phones use bar and tabs`)
    if (device === 'web' && (n.t === 'menubar' || n.t === 'statusbar')) add(n, `${n.t} is for desktop apps (app device=desktop)`)
    if (n.t === 'tr' && parent !== 'table') add(n, 'tr belongs inside a table')
    const narrowest = NARROWEST[device]
    if (narrowest && !scrolls) {
      const w = fixedWidth(n)
      if (w && w > narrowest) add(n, `w${w} is wider than the ${device === 'web' ? 'mobile' : 'smallest window'} size (${narrowest}px); use maxw=${w}, wf, or set it from a breakpoint (lg:w${w})`)
    }
    if (device === 'web') {
      if (n.t === 'grid') {
        const cols = parseInt(own.cols ?? '', 10)
        const responsiveCols = Object.keys(own).some((k) => splitBp(k)[0] && splitBp(k)[1] === 'cols')
        if (cols >= 3 && !responsiveCols)
          add(n, `grid cols=${cols} has no small-screen layout; use cols=1 md:cols=2 lg:cols=${cols}, or cols=auto:240`)
      }
      if (n.t === 'row' && !scrolls) {
        const big = n.c.filter((c) => ['card', 'col', 'img', 'section', 'stack', 'grid'].includes(c.t) || c.f.includes('f') || c.f.includes('wf')).length
        const adapts = n.f.some((f) => f === 'wrap' || splitBp(f)[0])
        if (big >= 3 && !adapts) add(n, `row of ${big} blocks doesn't adapt to small screens; use col md:row (or wrap)`)
      }
    }

    // icons
    const iconNames: string[] = []
    for (const k of ICON_KEYS) if (n.p[k]) iconNames.push(n.p[k])
    if (n.t === 'icon' || n.t === 'iconbtn') {
      const w = n.a[0] ?? n.f.find((f) => !isStyleAtom(f) && !KNOWN_FLAGS.has(f))
      if (w && !n.p.icon) iconNames.push(w)
    }
    if (n.t === 'bar' && n.p.act) iconNames.push(...n.p.act.split(',').filter(Boolean))
    for (const name of iconNames) {
      if (name.includes('$')) continue
      if (!findIcon(name)) add(n, `unknown icon "${name}" (use a lucide name, e.g. heart, chevron-right)`)
    }

    // colors
    for (const k of COLOR_KEYS) {
      const v = n.p[k]
      if (v && !v.includes('$') && !isColor(v, doc)) add(n, `unknown color ${k}=${v} (use a theme token, hex, or CSS color)`)
    }
    for (const gk of ['grad', 'tgrad']) {
      if (!n.p[gk]) continue
      for (const part of n.p[gk].split(',').map((s) => s.trim())) {
        if (part && !/^-?\d+$/.test(part) && !part.includes('$') && !isColor(part, doc)) add(n, `unknown color "${part}" in ${gk}=`)
      }
    }

    // effects
    if (n.p.clip && !n.p.clip.startsWith('poly:') && !CLIPS[n.p.clip.split(':')[0]])
      add(n, `unknown clip "${n.p.clip}" (use ${Object.keys(CLIPS).join(', ')}, or clip="poly:x y,x y,…")`)
    if (n.p.fade && !FADES.has(n.p.fade.split(':')[0])) add(n, `unknown fade "${n.p.fade}" (top, bottom, left, right, optionally :percent)`)
    if (n.p.pattern && !PATTERNS.has(n.p.pattern)) add(n, `unknown pattern "${n.p.pattern}" (${[...PATTERNS].join(', ')})`)
    for (const k of ['rot', 'skew', 'skewy', 'scale', 'tx', 'ty', 'blur', 'bblur', 'bright', 'sat', 'contrast']) {
      if (n.p[k] !== undefined && !n.p[k].includes('$') && isNaN(parseFloat(n.p[k]))) add(n, `${k}= needs a number (got "${n.p[k]}")`)
    }

    // prototype links
    if (n.p.to && !n.p.to.includes('$') && !screens.has(n.p.to)) add(n, `to=${n.p.to} links to a screen that doesn't exist`)

    // flags
    if (!FREE_WORDS.has(n.t)) {
      for (const flag of n.f) {
        const [bp, f] = splitBp(flag)
        if (f.includes('$') || isStyleAtom(f) || (KNOWN_FLAGS.has(f) && (bp || !BP_ONLY.has(f) || n.t === 'row' || n.t === 'col'))) continue
        if (bp && BP_ONLY.has(f)) continue
        add(n, `unknown flag "${flag}" on ${n.t}`)
      }
    }

    // unresolved params left by a def
    for (const s of [...n.a, ...Object.values(n.p)]) {
      // params are identifiers ($title); "$48" is a price, not a param
      const m = /\$([A-Za-z_]\w*)/.exec(s)
      if (m && !['it', 'i'].includes(m[1])) add(n, `unresolved "$${m[1]}" (missing def argument?)`)
    }

    // structure
    if (n.t === 'tab' && n.c.length === 0 && !n.a[0] && !n.p.icon) add(n, 'tab needs a label or icon=')
    if (n.t === 'list' && n.c.length === 0) add(n, 'empty list')
    if (n.t === 'img' && n.p.src && !/^(pic:|face:|https?:|data:)/.test(n.p.src)) add(n, `img src="${n.p.src}" isn't a URL, pic:<seed> or face:<n>`)

    const inScroll = scrolls || (n.t === 'scroll' && n.f.includes('x')) || n.t === 'table'
    n.c.forEach((c) => walk(c, device, inScroll, n.t))
  }
  for (const s of doc.screens) {
    s.node.c.forEach((c) => walk(c, s.device, false, 'screen'))
    const bars = s.node.c.filter((c) => c.t === 'bar').length
    const tabs = s.node.c.filter((c) => c.t === 'tabs').length
    if (bars > 1) add(s, `screen ${s.name} has ${bars} bars (only one is pinned)`)
    if (tabs > 1) add(s, `screen ${s.name} has ${tabs} tab bars`)
    if (!s.node.c.length) add(s, `screen ${s.name} is empty`)
  }
  return [...out, ...slop(doc)]
}
