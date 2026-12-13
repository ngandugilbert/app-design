import { AppWindow, ArrowLeft, ArrowRight, Check, ChevronDown, Eye, Laptop, Monitor, Smartphone, Tablet, LayoutGrid, Lock, Maximize, MessageSquarePlus, Minus, MonitorSmartphone, MousePointer2, MessagesSquare, PanelLeftOpen, Play, Plus, Redo2, RotateCw, Square, UnfoldVertical, Undo2, X } from 'lucide-react'
import { SelectionLoader } from './Loaders'
import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ALL_SIZES, bpOf, Chrome, CHROME_H, clampSize, defaultSize, isPhone, PHONES, Preset, PRESETS, Size, slug } from '../engine/device'
import { Doc, DS, Screen } from '../engine/doc'
import { ScreenView } from '../engine/Render'
import { attachElement, redo, resetLayout, selectNode, setAllSizes, setPosition, setSize, toggleLeft, toggleRight, undo } from '../state/actions'
import { store, Tool, useStore } from '../state/store'
import { CommentThread, commentState, DraftComposer, PendingBar } from './Comments'
import { boardWidth, DesignSystemBoard } from './DesignSystem'

const GAP = 96

const TOOLS: { id: Tool; icon: ReactNode; label: string; key: string }[] = [
  { id: 'select', icon: <MousePointer2 size={15} />, label: 'Select', key: 'V' },
  { id: 'comment', icon: <MessageSquarePlus size={15} />, label: 'Comment', key: 'C' },
  { id: 'play', icon: <Play size={15} />, label: 'Prototype', key: 'P' },
]
const BEZEL = 12
const LABEL_H = 34
/** Space between the copies of a screen in the "All sizes" view. */
const COPY_GAP = 56

type Rect = { x: number; y: number; w: number; h: number }

/** The viewports a screen frame shows: one, or one per width in "All sizes". */
function viewsOf(s: Screen, size: Size, all: boolean): { w: number; h: number; preset?: Preset }[] {
  if (isPhone(s.device)) return [PHONES[s.device as 'ios']]
  if (all) return ALL_SIZES[s.device as 'web'].map((p) => ({ w: p.w, h: p.h, preset: p }))
  return [{ w: size.w, h: size.h }]
}

interface Pin {
  id: string
  x: number // world coords
  y: number
}

const esc = (s: string) => CSS.escape(s)

export function Canvas() {
  const doc = useStore((s) => s.doc)
  const tool = useStore((s) => s.tool)
  const selected = useStore((s) => s.selected)
  const comments = useStore((s) => s.comments)
  const openComment = useStore((s) => s.openComment)
  const draft = useStore((s) => s.draft)
  const focus = useStore((s) => s.focus)
  const changed = useStore((s) => s.changedKeys)
  const chat = useStore((s) => s.chat)
  const busy = useStore((s) => s.busy)
  const streaming = useStore((s) => s.streaming)
  const attachments = useStore((s) => s.attachments)
  const leftOpen = useStore((s) => s.leftOpen)
  const peek = useStore((s) => s.peek)
  const [peeking, setPeeking] = useState<string | null>(null)
  useEffect(() => {
    if (!peek) return
    setPeeking(peek.target)
    const t = setTimeout(() => setPeeking(null), 2500)
    return () => clearTimeout(t)
  }, [peek])
  const rightOpen = useStore((s) => s.rightOpen)

  const vp = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ x: 60, y: 60, z: 0.72 })
  const viewRef = useRef(view)
  viewRef.current = view
  const [hover, setHover] = useState<string | null>(null)
  const [rects, setRects] = useState<Record<string, Rect[]>>({})
  const [pins, setPins] = useState<Pin[]>([])
  const fitted = useRef(false)

  const positions = useStore((s) => s.positions)
  const history = useStore((s) => s.history)
  const boardRef = useRef<HTMLDivElement>(null)
  const [boardH, setBoardH] = useState(1600)
  useLayoutEffect(() => {
    const h = boardRef.current?.offsetHeight
    if (h && Math.abs(h - boardH) > 2) setBoardH(h)
  })

  const BOARD_W = boardWidth(doc)
  const sizes = useStore((s) => s.sizes)
  const allSizes = useStore((s) => s.allSizes)
  const hasResizable = doc.screens.some((s) => !isPhone(s.device))
  // live size while a frame's edge is being dragged
  const [resizing, setResizing] = useState<{ name: string } & Size | null>(null)
  const sizeOf = useCallback(
    (s: Screen): Size => {
      if (isPhone(s.device)) return defaultSize(s.device)
      if (resizing?.name === s.name) return resizing
      return clampSize(s.device, sizes[s.name] ?? defaultSize(s.device))
    },
    [sizes, resizing]
  )
  // Full-page frames grow with their content: measured after each render.
  const [heights, setHeights] = useState<Record<string, number>>({})
  useLayoutEffect(() => {
    const w = world.current
    if (!w) return
    let next: Record<string, number> | null = null
    w.querySelectorAll<HTMLElement>('[data-view]').forEach((el) => {
      const id = el.dataset.view!
      const h = el.offsetHeight
      if (Math.abs((heights[id] ?? 0) - h) > 1) (next ??= { ...heights })[id] = h
    })
    if (next) setHeights(next)
  })
  /** Outer size of one viewport box (bezel or chrome included). */
  const boxOf = (s: Screen, v: { w: number; h: number }, full: boolean) => {
    if (isPhone(s.device)) return { w: v.w + BEZEL * 2, h: v.h + BEZEL * 2 }
    const chromeH = CHROME_H[s.device as 'web']
    const measured = heights[`${s.name}@${v.w}`]
    return { w: v.w + 2, h: full && measured ? measured : chromeH + v.h + 2 }
  }
  const frameBox = (s: Screen) => {
    const size = sizeOf(s)
    const boxes = viewsOf(s, size, allSizes).map((v) => boxOf(s, v, !!size.full))
    return { w: boxes.reduce((a, b) => a + b.w, 0) + COPY_GAP * (boxes.length - 1), h: Math.max(...boxes.map((b) => b.h)) }
  }
  // Frame boxes (world px, top-left of the title bar). Saved positions win; the
  // rest flow left→right after the design-system board, skipping occupied slots.
  const [frameDrag, setDrag] = useState<{ name: string; x: number; y: number } | null>(null)
  const frames = useMemo(() => {
    const out: { name: string; x: number; y: number; w: number; h: number }[] = []
    const board = positions[DS] ?? { x: 0, y: 0 }
    out.push({ name: DS, ...board, w: BOARD_W, h: boardH + LABEL_H })
    const overlaps = (x: number, y: number, w: number, h: number) =>
      out.some((f) => x < f.x + f.w + GAP / 2 && x + w + GAP / 2 > f.x && y < f.y + f.h && y + h > f.y)
    let cursor = BOARD_W + GAP
    for (const s of doc.screens) {
      const { w: frameW, h: frameH } = frameBox(s)
      const p = positions[s.name]
      if (p) {
        out.push({ name: s.name, ...p, w: frameW, h: frameH + LABEL_H })
        continue
      }
      while (overlaps(cursor, 0, frameW, frameH + LABEL_H)) cursor += GAP
      out.push({ name: s.name, x: cursor, y: 0, w: frameW, h: frameH + LABEL_H })
      cursor += frameW + GAP
    }
    if (frameDrag) {
      const f = out.find((o) => o.name === frameDrag.name)
      if (f) Object.assign(f, { x: frameDrag.x, y: frameDrag.y })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.screens, positions, sizes, resizing, allSizes, heights, boardH, frameDrag, BOARD_W])
  const frameOf = (name: string) => frames.find((f) => f.name === name)
  const layout = useMemo(
    () => doc.screens.map((s) => ({ s, x: frameOf(s.name)!.x, y: frameOf(s.name)!.y + LABEL_H })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.screens, frames]
  )

  const startFrameDrag = (name: string, e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const f = frameOf(name)
    if (!f) return
    const sx = e.clientX
    const sy = e.clientY
    let moved = false
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / viewRef.current.z
      const dy = (ev.clientY - sy) / viewRef.current.z
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
      moved = true
      setDrag({ name, x: Math.round((f.x + dx) / 8) * 8, y: Math.round((f.y + dy) / 8) * 8 })
    }
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      if (moved) {
        const dx = (ev.clientX - sx) / viewRef.current.z
        const dy = (ev.clientY - sy) / viewRef.current.z
        setPosition(name, { x: Math.round((f.x + dx) / 8) * 8, y: Math.round((f.y + dy) / 8) * 8 })
        setDrag(null)
      } else if (name !== DS) {
        selectNode(name)
        attachElement(name, ev.shiftKey)
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  // Files currently being edited by the agent → which screens show a live badge.
  const liveFiles = useMemo(() => {
    const m = new Map<string, string>()
    if (!busy) return m
    for (const c of chat.slice(-30)) {
      if (c.kind === 'tool' && (c.status === 'in_progress' || c.status === 'pending')) {
        c.paths?.forEach((p) => m.set(p.replace(/\\/g, '/').split('/').pop()!, 'editing'))
      }
    }
    for (const [f, n] of Object.entries(streaming)) m.set(f.split('/').pop()!, `writing · ${n} lines`)
    return m
  }, [chat, busy, streaming])
  const attachedKeys = useMemo(() => attachments.map((a) => a.key).filter((k): k is string => !!k), [attachments])

  // ---------- view helpers ----------
  const fit = useCallback(() => {
    const el = vp.current
    if (!el || !frames.length) return
    // fit the screens (the tall design board shouldn't shrink everything)
    const fs = frames.length > 1 ? frames.filter((f) => f.name !== DS) : frames
    const x0 = Math.min(...fs.map((f) => f.x))
    const y0 = Math.min(...fs.map((f) => f.y))
    const W = Math.max(...fs.map((f) => f.x + f.w)) - x0
    const H = Math.max(...fs.map((f) => f.y + f.h)) - y0
    const z = Math.min(1, Math.max(0.12, Math.min((el.clientWidth - 80) / W, (el.clientHeight - 80) / H)))
    setView({ z, x: (el.clientWidth - W * z) / 2 - x0 * z, y: Math.max(24, (el.clientHeight - H * z) / 2) - y0 * z })
  }, [frames])

  useEffect(() => {
    if (!fitted.current && doc.screens.length) {
      fitted.current = true
      fit()
    }
  }, [doc.screens.length, fit])

  useEffect(() => {
    if (!focus || !vp.current) return
    const f = frameOf(focus.screen)
    if (!f) return
    const el = vp.current
    const sc = doc.screens.find((x) => x.name === f.name)
    const wideFrame = !!sc && !isPhone(sc.device)
    const tall = f.name === DS || (!!sc && !!sizeOf(sc).full)
    const z = tall
      ? Math.min(1, (el.clientWidth - 80) / f.w)
      : wideFrame
        ? Math.min(1, (el.clientWidth - 80) / f.w, (el.clientHeight - 80) / f.h)
        : Math.max(view.z, Math.min(1, (el.clientHeight - 80) / f.h))
    setView({ z, x: el.clientWidth / 2 - (f.x + f.w / 2) * z, y: tall ? 40 - f.y * z : Math.max(24, (el.clientHeight - f.h * z) / 2) - f.y * z })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])

  // zoom/pan with wheel
  useEffect(() => {
    const el = vp.current!
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.no-canvas')) return
      e.preventDefault()
      const v = viewRef.current
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect()
        const mx = e.clientX - r.left
        const my = e.clientY - r.top
        const z = Math.min(3, Math.max(0.1, v.z * Math.exp(-e.deltaY * 0.0022)))
        setView({ z, x: mx - ((mx - v.x) * z) / v.z, y: my - ((my - v.y) * z) / v.z })
      } else {
        setView({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const zoomBy = (f: number) => {
    const el = vp.current!
    const v = viewRef.current
    const mx = el.clientWidth / 2
    const my = el.clientHeight / 2
    const z = Math.min(3, Math.max(0.1, v.z * f))
    setView({ z, x: mx - ((mx - v.x) * z) / v.z, y: my - ((my - v.y) * z) / v.z })
  }

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable) return
      if (e.key === 'v' || e.key === 'V') store.set({ tool: 'select' })
      else if (e.key === 'c' || e.key === 'C') store.set({ tool: 'comment' })
      else if (e.key === 'p' || e.key === 'P') store.set({ tool: 'play' })
      else if (e.key === 'f' || e.key === 'F') fit()
      else if (e.key === 'Escape') store.set({ draft: null, openComment: null, selected: null })
      else if (e.key === '=' || e.key === '+') zoomBy(1.2)
      else if (e.key === '-') zoomBy(1 / 1.2)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fit])

  // ---------- measuring (world coordinates) ----------
  const measureEl = useCallback((el: Element): Rect | null => {
    const w = world.current
    if (!w) return null
    const wr = w.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const z = viewRef.current.z
    return { x: (r.left - wr.left) / z, y: (r.top - wr.top) / z, w: r.width / z, h: r.height / z }
  }, [])
  const measure = useCallback(
    (key: string) => {
      const el = world.current?.querySelector(`[data-k="${esc(key)}"]`)
      return el ? measureEl(el) : null
    },
    [measureEl]
  )
  /** Every copy of an element (a screen shown at several sizes appears more than once). */
  const measureAll = useCallback(
    (key: string): Rect[] => [...(world.current?.querySelectorAll(`[data-k="${esc(key)}"]`) ?? [])].map(measureEl).filter((r): r is Rect => !!r),
    [measureEl]
  )

  useLayoutEffect(() => {
    const next: typeof rects = {}
    for (const k of [hover, selected, ...attachedKeys]) if (k) {
      const m = measureAll(k)
      if (m.length) next[k] = m
    }
    setRects(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, selected, attachedKeys, doc, view.z, sizes, allSizes, heights, resizing])

  useLayoutEffect(() => {
    const out: Pin[] = []
    for (const c of comments) {
      if (c.resolved && c.id !== openComment) continue
      const el = measure(c.key)
      if (el) out.push({ id: c.id, x: el.x + c.fx * el.w, y: el.y + c.fy * el.h })
      else {
        const sc = measure(c.screen)
        if (sc) out.push({ id: c.id, x: sc.x + c.sx, y: sc.y + c.sy })
      }
    }
    setPins(out)
  }, [comments, doc, openComment, measure, view.z, sizes, allSizes, heights])

  // flash changed nodes
  useEffect(() => {
    if (!changed.keys.length || !world.current) return
    const els: HTMLElement[] = []
    for (const k of changed.keys.slice(0, 200)) {
      const el = world.current.querySelector(`[data-k="${esc(k)}"]`) as HTMLElement | null
      if (el && !el.classList.contains('uil-screen')) els.push(el)
    }
    els.forEach((el) => {
      el.classList.remove('uil-flash')
      void el.offsetWidth
      el.classList.add('uil-flash')
    })
    const t = setTimeout(() => els.forEach((el) => el.classList.remove('uil-flash')), 1400)
    return () => clearTimeout(t)
  }, [changed])

  // ---------- pointer ----------
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)
  const spaceDown = useRef(false)
  useEffect(() => {
    const d = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target as HTMLElement).closest('input,textarea')) spaceDown.current = e.type === 'keydown'
    }
    window.addEventListener('keydown', d)
    window.addEventListener('keyup', d)
    return () => {
      window.removeEventListener('keydown', d)
      window.removeEventListener('keyup', d)
    }
  }, [])

  const keyAt = (target: EventTarget | null): string | null => {
    const el = (target as HTMLElement | null)?.closest?.('[data-k]') as HTMLElement | null
    return el?.dataset.k ?? null
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.no-canvas')) return
    const onScreen = !!(e.target as HTMLElement).closest('.uil-screen')
    if (e.button === 1 || spaceDown.current || (e.button === 0 && !onScreen)) {
      drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      e.preventDefault()
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (d) {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
      setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }))
      return
    }
    if (tool === 'play') {
      setHover(null)
      return
    }
    const k = keyAt(e.target)
    if (k !== hover) setHover(k)
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (d) {
      if (!d.moved && !(e.target as HTMLElement).closest('.uil-screen')) {
        store.set({ selected: null, draft: null, openComment: null })
      }
      return
    }
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    if (target.closest('.no-canvas')) return
    if (tool === 'play') {
      const to = (target.closest('[data-to]') as HTMLElement | null)?.dataset.to
      if (to) store.set({ focus: { screen: to, v: Date.now() } })
      return
    }
    const k = keyAt(target)
    if (!k) return
    if (tool === 'select') {
      selectNode(k)
      attachElement(k, e.shiftKey)
      store.set({ openComment: null, draft: null })
    } else if (tool === 'comment') {
      const screen = k.split('/')[0]
      // measure the copy that was clicked, not the first one
      const hit = target.closest('[data-k]')
      const r = hit ? measureEl(hit) : null
      const scEl = target.closest('.uil-screen')
      const sr = scEl ? measureEl(scEl) : null
      const wr = world.current!.getBoundingClientRect()
      const wx = (e.clientX - wr.left) / view.z
      const wy = (e.clientY - wr.top) / view.z
      if (!r || !sr) return
      store.set({
        openComment: null,
        draft: { screen, key: k, fx: (wx - r.x) / Math.max(1, r.w), fy: (wy - r.y) / Math.max(1, r.h), sx: wx - sr.x, sy: wy - sr.y },
      })
    }
  }

  const toView = (x: number, y: number) => ({ left: view.x + x * view.z, top: view.y + y * view.z })
  const draftPos = useMemo(() => {
    if (!draft) return null
    const r = measure(draft.key)
    return r ? { x: r.x + draft.fx * r.w, y: r.y + draft.fy * r.h } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, doc])
  const openPin = pins.find((p) => p.id === openComment)
  const outline = (k: string, cls: string) =>
    rects[k]?.map((r, i) => <div key={i} className={cls} style={{ left: r.x, top: r.y, width: r.w, height: r.h, borderWidth: 1.5 / view.z }} />)

  /** Drags a frame's right / bottom edge to change its viewport. */
  const startResize = (s: Screen, edge: 'e' | 's' | 'se', e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const start = sizeOf(s)
    const sx = e.clientX
    const sy = e.clientY
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const next = (ev: PointerEvent): Size => {
      const z = viewRef.current.z
      const snap = (v: number) => Math.round(v / 8) * 8
      return clampSize(s.device, {
        w: edge === 's' ? start.w : snap(start.w + (ev.clientX - sx) / z),
        h: edge === 'e' ? start.h : snap(start.h + (ev.clientY - sy) / z),
        full: start.full,
      })
    }
    const move = (ev: PointerEvent) => setResizing({ name: s.name, ...next(ev) })
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      setResizing(null)
      setSize(s.name, next(ev))
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  return (
    <div
      ref={vp}
      className={`canvas tool-${tool}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
      style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.z}px ${24 * view.z}px` }}
    >
      <div ref={world} className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
        {(() => {
          const b = frameOf(DS)!
          return (
            <div className={`frame-wrap ${frameDrag?.name === DS ? 'dragging' : ''} ${peeking === DS ? 'peeked' : ''}`} style={{ left: b.x, top: b.y, width: BOARD_W }}>
              <div className="frame-label no-canvas" style={{ height: LABEL_H, fontSize: 13 / Math.min(1, view.z) }} onPointerDown={(e) => startFrameDrag(DS, e)} title="Drag to move">
                <span className="frame-name">Design system</span>
                {peeking === DS && <span className="frame-peek"><Eye size={12} /> agent is looking</span>}
                <span className="frame-file">app.ui · theme</span>
              </div>
              <div ref={boardRef}>
                <DesignSystemBoard doc={doc} />
              </div>
            </div>
          )
        })()}
        {layout.map(({ s, x, y }) => {
          const size = sizeOf(s)
          const phone = isPhone(s.device)
          const views = viewsOf(s, size, allSizes)
          const single = !phone && views.length === 1
          return (
            <div key={s.name} className={`frame-wrap ${frameDrag?.name === s.name ? 'dragging' : ''} ${peeking === s.name ? 'peeked' : ''}`} style={{ left: x, top: y - LABEL_H, width: frameOf(s.name)!.w }}>
              <div className="frame-label no-canvas" style={{ height: LABEL_H, fontSize: 13 / Math.min(1, view.z) }} onPointerDown={(e) => startFrameDrag(s.name, e)} title="Drag to move · click to attach">
                <span className="frame-name">{s.name}</span>
                <span className="frame-file">{s.file}</span>
                {liveFiles.has(s.file) && <span className="frame-live"><SelectionLoader size={11} /> {liveFiles.get(s.file)}</span>}
                {peeking === s.name && <span className="frame-peek"><Eye size={12} /> agent is looking</span>}
                {!phone && <SizeControls s={s} size={size} all={allSizes} />}
              </div>
              {phone ? (
                <div className={`bezel ${s.device}`} style={{ padding: BEZEL, borderRadius: s.device === 'ios' ? 60 : 40 }}>
                  <div style={{ borderRadius: s.device === 'ios' ? 48 : 28, overflow: 'hidden' }}>
                    <ScreenView doc={doc} screen={s} />
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: COPY_GAP, alignItems: 'flex-start' }}>
                  {views.map((v, i) => (
                    <div key={i} className="vframe-wrap">
                      <WindowFrame doc={doc} s={s} w={v.w} h={v.h} full={!!size.full} caption={v.preset ? `${v.preset.name} · ${v.w}` : undefined} />
                      {single && (
                        <>
                          <div className="rz rz-e no-canvas" style={{ width: 14 / Math.min(1, view.z), right: -8 / Math.min(1, view.z) }} onPointerDown={(e) => startResize(s, 'e', e)} title="Drag to change the width" />
                          {!size.full && <div className="rz rz-s no-canvas" style={{ height: 14 / Math.min(1, view.z), bottom: -8 / Math.min(1, view.z) }} onPointerDown={(e) => startResize(s, 's', e)} title="Drag to change the height" />}
                          {!size.full && <div className="rz rz-se no-canvas" style={{ width: 20 / Math.min(1, view.z), height: 20 / Math.min(1, view.z), right: -10 / Math.min(1, view.z), bottom: -10 / Math.min(1, view.z) }} onPointerDown={(e) => startResize(s, 'se', e)} />}
                          {resizing?.name === s.name && (
                            <span className="rz-badge" style={{ transform: `scale(${1 / view.z})` }}>{size.w} × {size.h} · {bpOf(size.w)}</span>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {!layout.length && (
          <div className="empty-canvas" style={{ left: BOARD_W + GAP, top: LABEL_H }}>
            No screens yet. Ask your agent to design one, or add <code>screen Home</code> to a .ui file.
          </div>
        )}
        {tool !== 'play' && hover && hover !== selected && !attachedKeys.includes(hover) && outline(hover, 'hl hover')}
        {attachedKeys.map((k, i) => (
          <div key={k}>
            {outline(k, 'hl selected')}
            {rects[k]?.[0] && (
              <span className="hl-tag" style={{ left: rects[k][0].x, top: rects[k][0].y, transform: `scale(${1 / view.z}) translateY(-100%)` }}>Image {i + 1}</span>
            )}
          </div>
        ))}
        {selected && !attachedKeys.includes(selected) && outline(selected, 'hl selected')}
      </div>

      {pins.map((p) => {
        const c = comments.find((x) => x.id === p.id)!
        return (
          <button
            key={p.id}
            className={`pin no-canvas ${commentState(c)} ${openComment === p.id ? 'open' : ''}`}
            style={toView(p.x, p.y)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => store.set({ openComment: openComment === p.id ? null : p.id, draft: null })}
            title={c.text}
          >
            {c.n}
          </button>
        )
      })}

      {openPin && (
        <div className="popover no-canvas" style={{ ...toView(openPin.x, openPin.y), transform: 'translate(18px, -12px)' }} onPointerDown={(e) => e.stopPropagation()}>
          <CommentThread id={openPin.id} />
        </div>
      )}

      {draft && draftPos && (
        <>
          <div className="pin new no-canvas" style={toView(draftPos.x, draftPos.y)}>+</div>
          <div className="popover no-canvas" style={{ ...toView(draftPos.x, draftPos.y), transform: 'translate(18px, -12px)' }} onPointerDown={(e) => e.stopPropagation()}>
            <DraftComposer />
          </div>
        </>
      )}

      <PendingBar />
      <Toast />

      <div className="toolbar no-canvas" onPointerDown={(e) => e.stopPropagation()}>
        {TOOLS.map((t) => (
          <button key={t.id} className={`tb-btn ${tool === t.id ? 'on' : ''}`} onClick={() => store.set({ tool: t.id, draft: null })} title={`${t.label} (${t.key})`}>
            {t.icon}
          </button>
        ))}
        <span className="tb-sep" />
        <button className="tb-btn" disabled={!history.undo || busy} onClick={undo} title={busy ? 'Undo is available once the agent finishes' : history.undo ? `Undo ${history.undo} (Ctrl+Z)` : 'Nothing to undo'}><Undo2 size={15} /></button>
        <button className="tb-btn" disabled={!history.redo || busy} onClick={redo} title={busy ? 'Redo is available once the agent finishes' : history.redo ? `Redo ${history.redo} (Ctrl+Shift+Z)` : 'Nothing to redo'}><Redo2 size={15} /></button>
        <span className="tb-sep" />
        <button className="tb-btn" onClick={() => zoomBy(1 / 1.2)} title="Zoom out (-)"><Minus size={15} /></button>
        <button className="tb-zoom" onClick={fit} title="Fit all (F)">{Math.round(view.z * 100)}%</button>
        <button className="tb-btn" onClick={() => zoomBy(1.2)} title="Zoom in (+)"><Plus size={15} /></button>
        <button className="tb-btn" onClick={fit} title="Fit all (F)"><Maximize size={14} /></button>
        {hasResizable && (
          <button className={`tb-btn ${allSizes ? 'on' : ''}`} onClick={() => setAllSizes(!allSizes)} title={allSizes ? 'Show one size per screen' : 'All sizes: show each screen at desktop, tablet and mobile widths'}><MonitorSmartphone size={15} /></button>
        )}
        {Object.keys(positions).length > 0 && (
          <button className="tb-btn" onClick={() => { resetLayout(); setTimeout(fit, 0) }} title="Tidy up: reset frame positions"><LayoutGrid size={14} /></button>
        )}
      </div>

      {!leftOpen && (
        <button className="panel-toggle left no-canvas" onPointerDown={(e) => e.stopPropagation()} onClick={() => toggleLeft(true)} title="Show sidebar">
          <PanelLeftOpen size={16} />
        </button>
      )}
      {!rightOpen && (
        <button className="panel-toggle right no-canvas" onPointerDown={(e) => e.stopPropagation()} onClick={() => toggleRight(true)} title="Show chat">
          <MessagesSquare size={16} />
          {busy && <span className="pt-live" />}
        </button>
      )}
    </div>
  )
}

/** Brief notice above the toolbar (undo/redo results). */
function Toast() {
  const toast = useStore((s) => s.toast)
  const [shown, setShown] = useState<number | null>(null)
  useEffect(() => {
    if (!toast) return
    setShown(toast.v)
    const t = window.setTimeout(() => setShown(null), 2200)
    return () => window.clearTimeout(t)
  }, [toast])
  if (!toast || shown !== toast.v) return null
  return <div key={toast.v} className="canvas-toast no-canvas">{toast.text}</div>
}

const PRESET_ICONS: Record<string, ReactNode> = {
  desktop: <Monitor size={15} />, laptop: <Laptop size={15} />, tablet: <Tablet size={15} />, mobile: <Smartphone size={15} />,
  large: <Monitor size={15} />, default: <AppWindow size={15} />, compact: <AppWindow size={14} />, small: <AppWindow size={13} />,
}

/** Frame label control for website / desktop frames: shows the size, opens the size menu. */
function SizeControls({ s, size, all }: { s: Screen; size: Size; all: boolean }) {
  const presets = PRESETS[s.device as 'web']
  const cur = presets.find((p) => p.w === size.w && p.h === size.h)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  return (
    <span className="frame-size" onPointerDown={(e) => e.stopPropagation()}>
      <button
        className={`frame-size-btn ${anchor ? 'open' : ''}`}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
        title="Screen size"
      >
        {all ? (
          <span className="fs-name">All sizes</span>
        ) : (
          <>
            <span className="fs-name">{cur?.name ?? 'Custom'}</span>
            <span className="fs-dim">{size.w} × {size.full ? 'auto' : size.h}</span>
            <span className="fs-bp">{bpOf(size.w)}</span>
          </>
        )}
        <ChevronDown className="fs-chev" />
      </button>
      {anchor && createPortal(<SizeMenu s={s} size={size} all={all} presets={presets} anchor={anchor} onClose={() => setAnchor(null)} />, document.body)}
    </span>
  )
}

/** The size menu, drawn in screen space so it isn't scaled with the canvas zoom. */
function SizeMenu({ s, size, all, presets, anchor, onClose }: { s: Screen; size: Size; all: boolean; presets: Preset[]; anchor: DOMRect; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('mousedown', down, true)
    window.addEventListener('wheel', onClose, true) // the canvas moves under it
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('wheel', onClose, true)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])
  const left = Math.min(anchor.left, window.innerWidth - 252)
  const pick = (p: Preset) => {
    setSize(s.name, { w: p.w, h: p.h, full: size.full }, p.name)
    onClose()
  }
  return (
    <div ref={ref} className="size-menu" style={{ left, top: anchor.bottom + 6 }} onPointerDown={(e) => e.stopPropagation()}>
      {!all && (
        <>
          <div className="size-menu-head">{s.device === 'web' ? 'Screen size' : 'Window size'}</div>
          {presets.map((p) => {
            const on = p.w === size.w && p.h === size.h
            return (
              <button key={p.id} className={`sel-opt ${on ? 'selected' : ''}`} onClick={() => pick(p)}>
                <span className="sel-opt-icon">{PRESET_ICONS[p.id]}</span>
                <span className="sel-opt-main"><span className="sel-opt-label">{p.name}</span></span>
                <span className="size-menu-dim">{p.w} × {p.h}</span>
                <span className="sel-check">{on && <Check size={13} />}</span>
              </button>
            )
          })}
          <div className="size-menu-note">Or drag the frame's edge to any width</div>
          <div className="size-menu-sep" />
        </>
      )}
      <button className="sel-opt" onClick={() => setSize(s.name, { ...size, full: !size.full }, size.full ? 'Fixed height' : 'Full page')}>
        <span className="sel-opt-icon"><UnfoldVertical size={15} /></span>
        <span className="sel-opt-main">
          <span className="sel-opt-label">Full page</span>
          <span className="size-menu-sub">Grow to fit all content</span>
        </span>
        <span className={`size-switch ${size.full ? 'on' : ''}`}><i /></span>
      </button>
    </div>
  )
}

/** A website in a browser window, or a desktop app in its window, at w × h. */
function WindowFrame({ doc, s, w, h, full, caption }: { doc: Doc; s: Screen; w: number; h: number; full: boolean; caption?: string }) {
  const dark = doc.theme.dark
  const web = s.device === 'web'
  const host = `${slug(doc.appName) || 'myapp'}.com`
  const path = s === doc.screens[0] ? '' : '/' + slug(s.title || s.name)
  return (
    <div className={`vframe ${web ? 'browser' : 'window'} ${dark ? 'dark' : 'light'}`} data-view={`${s.name}@${w}`} style={{ width: w + 2 }}>
      <div className="vframe-bar" style={{ height: CHROME_H[web ? 'web' : 'desktop'] }}>
        {web ? <BrowserBar url={host + path} caption={caption} /> : <TitleBar title={`${s.title || s.name} · ${doc.appName}`} chrome={doc.chrome} caption={caption} />}
      </div>
      <ScreenView doc={doc} screen={s} width={w} height={h} full={full} />
    </div>
  )
}

function BrowserBar({ url, caption }: { url: string; caption?: string }) {
  return (
    <>
      <span className="vf-dots"><i /><i /><i /></span>
      <span className="vf-nav"><ArrowLeft size={14} /><ArrowRight size={14} /><RotateCw size={13} /></span>
      <span className="vf-url"><Lock size={11} /> {url}</span>
      {caption && <span className="vf-caption">{caption}</span>}
    </>
  )
}

function TitleBar({ title, chrome, caption }: { title: string; chrome: Chrome; caption?: string }) {
  if (chrome === 'mac')
    return (
      <>
        <span className="vf-dots mac"><i /><i /><i /></span>
        <span className="vf-title center">{title}</span>
        {caption && <span className="vf-caption">{caption}</span>}
      </>
    )
  return (
    <>
      <span className="vf-title">{title}</span>
      {caption && <span className="vf-caption">{caption}</span>}
      <span className="vf-win"><Minus size={14} /><Square size={11} /><X size={15} /></span>
    </>
  )
}
