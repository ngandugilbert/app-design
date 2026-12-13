import { toPng } from 'html-to-image'
import { createRoot } from 'react-dom/client'
import type { Doc, Screen } from '../engine/doc'
import { ScreenView, viewport } from '../engine/Render'

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

export interface Shot {
  png: string
  width: number
  height: number
}

interface Opts {
  maxSide?: number // cap for the longer side of the output, px
  timeoutMs?: number
}

const find = (key: string) => document.querySelector(`.world [data-k="${CSS.escape(key)}"]`) as HTMLElement | null

/** Renders a canvas element (by node key) to a PNG, small enough to attach to prompts. */
export async function snapshot(key: string): Promise<string | undefined> {
  return (await render(key, { maxSide: 900, timeoutMs: 4000 }))?.png
}

/**
 * Renders a canvas element (screen name, '@ds', or node key) to a PNG at up to
 * 2× resolution. External images that don't load in time are dropped on a
 * second attempt so the agent still gets a render.
 */
export async function render(key: string, { maxSide = 1600, timeoutMs = 12000 }: Opts = {}): Promise<Shot | undefined> {
  const el = find(key)
  if (!el) return
  const screen = el.closest('.uil-screen') as HTMLElement | null
  const bg = screen ? getComputedStyle(screen).backgroundColor : '#ffffff'
  const w = el.offsetWidth
  const h = el.offsetHeight
  if (!w || !h) return
  const ratio = Math.min(2, maxSide / Math.max(w, h))
  const attempt = (skipImages: boolean) => {
    const timeout = new Promise<undefined>((r) => setTimeout(() => r(undefined), skipImages ? timeoutMs : timeoutMs / 2))
    return Promise.race([timeout, capture(el, bg, ratio, w, h, skipImages).catch(() => undefined)])
  }
  const png = (await attempt(false)) ?? (await attempt(true))
  return png ? { png, width: Math.round(w * ratio), height: Math.round(h * ratio) } : undefined
}

/**
 * Renders a website / desktop screen at any width without touching the canvas
 * (the agent checking its breakpoints), then captures it like `render`.
 */
export async function renderAt(doc: Doc, screen: Screen, width: number, height?: number, full?: boolean, maxSide = 1600): Promise<Shot | undefined> {
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-30000px;top:0;pointer-events:none;'
  document.body.appendChild(host)
  const root = createRoot(host)
  try {
    const v = viewport(screen, width, height)
    root.render(<ScreenView doc={doc} screen={screen} width={v.w} height={v.h} full={full} />)
    // let React commit, fonts settle and images start loading
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    await document.fonts?.ready
    await new Promise((r) => setTimeout(r, 250))
    const el = host.querySelector('.uil-screen') as HTMLElement | null
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const ratio = Math.min(2, maxSide / Math.max(w, h))
    const bg = getComputedStyle(el).backgroundColor
    const attempt = (skipImages: boolean) => {
      const timeout = new Promise<undefined>((r) => setTimeout(() => r(undefined), skipImages ? 12000 : 6000))
      return Promise.race([timeout, capture(el, bg, ratio, w, h, skipImages).catch(() => undefined)])
    }
    const png = (await attempt(false)) ?? (await attempt(true))
    return png ? { png, width: Math.round(w * ratio), height: Math.round(h * ratio) } : undefined
  } finally {
    root.unmount()
    host.remove()
  }
}

// ---------- fonts ----------
//
// Left alone, html-to-image can't read the Google Fonts stylesheets (they are
// cross-origin), so on EVERY capture it downloads every font file as base64
// and inserts those rules into the page's own stylesheet, never removing
// them: memory grows by megabytes per screenshot. Instead we build the
// @font-face CSS once per set of fonts: only the families the screen uses,
// only the Latin files, each file fetched once.

const dataUrls = new Map<string, Promise<string>>()
const googleSheets = new Map<string, Promise<CSSStyleSheet | null>>()
const fontCss = new Map<string, Promise<string>>()

function dataUrl(url: string): Promise<string> {
  let p = dataUrls.get(url)
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
      .then(
        (b) =>
          new Promise<string>((res, rej) => {
            const fr = new FileReader()
            fr.onload = () => res(String(fr.result))
            fr.onerror = rej
            fr.readAsDataURL(b)
          })
      )
      .catch(() => {
        dataUrls.delete(url) // retry on a later capture
        return ''
      })
    dataUrls.set(url, p)
  }
  return p
}

/** A cross-origin stylesheet's rules, read from a fetched copy (once). */
function readable(href: string): Promise<CSSStyleSheet | null> {
  let p = googleSheets.get(href)
  if (!p) {
    p = fetch(href)
      .then((r) => r.text())
      .then((t) => {
        const sh = new CSSStyleSheet()
        sh.replaceSync(t)
        return sh
      })
      .catch(() => {
        googleSheets.delete(href)
        return null
      })
    googleSheets.set(href, p)
  }
  return p
}

const family = (f: string) => f.trim().replace(/["']/g, '').toLowerCase()

/** Font families used under `el` (every name in each font-family list). */
function usedFamilies(el: HTMLElement): Set<string> {
  const out = new Set<string>()
  const add = (e: Element) => getComputedStyle(e).fontFamily.split(',').forEach((f) => out.add(family(f)))
  add(el)
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) add(n as Element)
  return out
}

/** Whether a unicode-range covers basic Latin letters (or there is none). */
function coversLatin(range: string): boolean {
  if (!range.trim()) return true
  return range.split(',').some((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, '').split('-')
    const lo = parseInt(a.replace(/\?/g, '0'), 16)
    const hi = b ? parseInt(b, 16) : parseInt(a.replace(/\?/g, 'F'), 16)
    return lo <= 0x41 && hi >= 0x7a
  })
}

/** Builds the CSS; `ok` is false if a stylesheet or font couldn't be fetched (don't cache it). */
async function buildFontCss(used: Set<string>): Promise<{ css: string; ok: boolean }> {
  let ok = true
  const faces: { rule: CSSFontFaceRule; base: string }[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | null = null
    let base = sheet.href ?? location.href
    try {
      rules = sheet.cssRules
    } catch {
      if (!sheet.href) continue
      rules = (await readable(sheet.href))?.cssRules ?? null
      if (!rules) ok = false
      base = sheet.href
    }
    for (const r of Array.from(rules ?? []))
      if (r instanceof CSSFontFaceRule && used.has(family(r.style.getPropertyValue('font-family'))) && coversLatin(r.style.getPropertyValue('unicode-range')))
        faces.push({ rule: r, base })
  }
  const out = await Promise.all(
    faces.map(async ({ rule, base }) => {
      let css = rule.cssText
      for (const m of css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) {
        if (m[2].startsWith('data:')) continue
        const d = await dataUrl(new URL(m[2], base).href)
        if (d) css = css.split(m[0]).join(`url("${d}")`)
        else ok = false
      }
      return css
    })
  )
  return { css: out.join('\n'), ok }
}

export function fontEmbedCss(el: HTMLElement): Promise<string> {
  const used = usedFamilies(el)
  const key = [...used].sort().join('|')
  let p = fontCss.get(key)
  if (!p) {
    if (fontCss.size > 24) fontCss.clear()
    p = buildFontCss(used).then(({ css, ok }) => {
      if (!ok) fontCss.delete(key) // try again next capture
      return css
    })
    fontCss.set(key, p)
  }
  return p
}

async function capture(el: HTMLElement, bg: string, ratio: number, w: number, h: number, skipImages: boolean) {
  const fontEmbedCSS = await fontEmbedCss(el)
  return toPng(el, {
    fontEmbedCSS,
    backgroundColor: bg,
    pixelRatio: ratio,
    width: w,
    height: h,
    cacheBust: false,
    imagePlaceholder: PIXEL,
    fetchRequestInit: { mode: 'cors' },
    style: { animation: 'none', margin: '0' }, // don't capture the change-flash
    filter: skipImages ? (n) => !(n instanceof HTMLImageElement) : undefined,
  })
}
