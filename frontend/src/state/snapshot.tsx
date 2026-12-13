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

function capture(el: HTMLElement, bg: string, ratio: number, w: number, h: number, skipImages: boolean) {
  return toPng(el, {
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
