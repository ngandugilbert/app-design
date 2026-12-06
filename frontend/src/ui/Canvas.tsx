import { Maximize, MessageCircle, Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DEVICES, ScreenView } from '../engine/Render'
import { addComment, selectNode } from '../state/actions'
import { store, useStore } from '../state/store'
import { CommentThread } from './Comments'

const GAP = 96
const BEZEL = 12
const LABEL_H = 34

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

  const vp = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ x: 60, y: 60, z: 0.72 })
  const viewRef = useRef(view)
  viewRef.current = view
  const [hover, setHover] = useState<string | null>(null)
  const [rects, setRects] = useState<Record<string, { x: number; y: number; w: number; h: number }>>({})
  const [pins, setPins] = useState<Pin[]>([])
  const fitted = useRef(false)

  const dev = DEVICES[doc.device]
  const frameW = dev.w + BEZEL * 2
  const frameH = dev.h + BEZEL * 2
  const layout = useMemo(() => doc.screens.map((s, i) => ({ s, x: i * (frameW + GAP), y: LABEL_H })), [doc.screens, frameW])

  // Files currently being edited by the agent → which screens show a live badge.
  const liveFiles = useMemo(() => {
    if (!busy) return new Set<string>()
    const set = new Set<string>()
    for (const c of chat.slice(-30)) {
      if (c.kind === 'tool' && (c.status === 'in_progress' || c.status === 'pending')) {
        c.paths?.forEach((p) => set.add(p.replace(/\\/g, '/').split('/').pop()!))
      }
    }
    return set
  }, [chat, busy])

  // ---------- view helpers ----------
  const fit = useCallback(() => {
    const el = vp.current
    if (!el || !layout.length) return
    const W = layout.length * (frameW + GAP) - GAP
    const H = frameH + LABEL_H
    const z = Math.min(1, Math.max(0.15, Math.min((el.clientWidth - 80) / W, (el.clientHeight - 80) / H)))
    setView({ z, x: (el.clientWidth - W * z) / 2, y: Math.max(24, (el.clientHeight - H * z) / 2) })
  }, [layout.length, frameW, frameH])

  useEffect(() => {
    if (!fitted.current && layout.length) {
      fitted.current = true
      fit()
    }
  }, [layout.length, fit])

  useEffect(() => {
    if (!focus || !vp.current) return
    const item = layout.find((l) => l.s.name === focus.screen)
    if (!item) return
    const el = vp.current
    const z = Math.max(view.z, Math.min(1, (el.clientHeight - 80) / (frameH + LABEL_H)))
    setView({ z, x: el.clientWidth / 2 - (item.x + frameW / 2) * z, y: Math.max(24, (el.clientHeight - (frameH + LABEL_H) * z) / 2) })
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
  const measure = useCallback(
    (key: string) => {
      const w = world.current
      if (!w) return null
      const el = w.querySelector(`[data-k="${esc(key)}"]`) as HTMLElement | null
      if (!el) return null
      const wr = w.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const z = viewRef.current.z
      return { x: (r.left - wr.left) / z, y: (r.top - wr.top) / z, w: r.width / z, h: r.height / z }
    },
    []
  )

  useLayoutEffect(() => {
    const next: typeof rects = {}
    for (const k of [hover, selected]) if (k) {
      const m = measure(k)
      if (m) next[k] = m
    }
    setRects(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, selected, doc, view.z])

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
  }, [comments, doc, openComment, measure, view.z])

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
      store.set({ openComment: null, draft: null })
    } else if (tool === 'comment') {
      const screen = k.split('/')[0]
      const r = measure(k)
      const sr = measure(screen)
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
  const outline = (k: string, cls: string) => {
    const r = rects[k]
    if (!r) return null
    return <div className={cls} style={{ left: r.x, top: r.y, width: r.w, height: r.h, borderWidth: 1.5 / view.z }} />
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
        {layout.map(({ s, x, y }) => (
          <div key={s.name} className="frame-wrap" style={{ left: x, top: y - LABEL_H, width: frameW }}>
            <div className="frame-label no-canvas" style={{ height: LABEL_H, fontSize: 13 / Math.min(1, view.z) }} onClick={() => selectNode(s.name)}>
              <span className="frame-name">{s.name}</span>
              <span className="frame-file">{s.file}</span>
              {liveFiles.has(s.file) && <span className="frame-live">● editing</span>}
            </div>
            <div className={`bezel ${doc.device}`} style={{ padding: BEZEL, borderRadius: doc.device === 'ios' ? 60 : 40 }}>
              <div style={{ borderRadius: doc.device === 'ios' ? 48 : 28, overflow: 'hidden' }}>
                <ScreenView doc={doc} screen={s} />
              </div>
            </div>
          </div>
        ))}
        {!layout.length && (
          <div className="empty-canvas">
            No screens yet. Ask your agent to design one, or add <code>screen Home</code> to a .ui file.
          </div>
        )}
        {tool !== 'play' && hover && hover !== selected && outline(hover, 'hl hover')}
        {selected && outline(selected, 'hl selected')}
      </div>

      {pins.map((p) => {
        const c = comments.find((x) => x.id === p.id)!
        const idx = comments.indexOf(c) + 1
        return (
          <button
            key={p.id}
            className={`pin no-canvas ${c.resolved ? 'resolved' : ''} ${c.status === 'working' ? 'working' : ''} ${openComment === p.id ? 'open' : ''}`}
            style={toView(p.x, p.y)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => store.set({ openComment: openComment === p.id ? null : p.id, draft: null })}
            title={c.text}
          >
            {c.replies.some((r) => r.author === 'agent') ? <MessageCircle size={12} /> : idx}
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
          <div className="pin draft no-canvas" style={toView(draftPos.x, draftPos.y)}>+</div>
          <div className="popover no-canvas" style={{ ...toView(draftPos.x, draftPos.y), transform: 'translate(18px, -12px)' }} onPointerDown={(e) => e.stopPropagation()}>
            <DraftComposer />
          </div>
        </>
      )}

      <div className="zoombar no-canvas" onPointerDown={(e) => e.stopPropagation()}>
        <button onClick={() => zoomBy(1 / 1.2)} title="Zoom out (-)"><Minus size={14} /></button>
        <span>{Math.round(view.z * 100)}%</span>
        <button onClick={() => zoomBy(1.2)} title="Zoom in (+)"><Plus size={14} /></button>
        <button onClick={fit} title="Fit all (F)"><Maximize size={14} /></button>
      </div>
      {layout.length > 1 && (
        <div className="screenbar no-canvas" onPointerDown={(e) => e.stopPropagation()}>
          {layout.map(({ s }) => (
            <button key={s.name} onClick={() => store.set({ focus: { screen: s.name, v: Date.now() } })}>{s.name}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function DraftComposer() {
  const agent = useStore((s) => s.agent)
  const [text, setText] = useState('')
  const [send, setSend] = useState(agent.state === 'connected')
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const submit = () => addComment(text, send && agent.state === 'connected')
  return (
    <div className="thread">
      <textarea
        ref={ref}
        rows={3}
        placeholder="Leave a comment… (Enter to post)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          } else if (e.key === 'Escape') store.set({ draft: null })
        }}
      />
      <div className="thread-actions">
        <label className="chk" title={agent.state === 'connected' ? '' : 'No agent connected'}>
          <input type="checkbox" checked={send && agent.state === 'connected'} disabled={agent.state !== 'connected'} onChange={(e) => setSend(e.target.checked)} />
          Send to agent
        </label>
        <span style={{ flex: 1 }} />
        <button className="btn ghost sm" onClick={() => store.set({ draft: null })}>Cancel</button>
        <button className="btn primary sm" disabled={!text.trim()} onClick={submit}>Post</button>
      </div>
    </div>
  )
}
