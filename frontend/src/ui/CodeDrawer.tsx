import { FilePlus, Trash2, X } from 'lucide-react'
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { sortFiles } from '../engine/doc'
import { deleteFile, saveFile } from '../state/actions'
import { onFlush } from '../state/history'
import { store, useStore } from '../state/store'

const LH = 19

function highlight(line: string): ReactNode[] {
  const out: ReactNode[] = []
  const m = /^(\s*)(\S+)?(.*)$/.exec(line)!
  const [, ind, head = '', rest] = m
  out.push(ind)
  if (head.startsWith('//')) return [ind, <span key="c" className="hl-com">{head + rest}</span>]
  if (head) out.push(<span key="t" className={/^[A-Z]/.test(head) ? 'hl-def' : 'hl-type'}>{head}</span>)
  const re = /("(?:[^"\\]|\\.)*"?)|(\/\/.*$)|(\s:\s.*$|\s:$)|([\w.-]+=)("(?:[^"\\]|\\.)*"?|\S*)|(#[\w-]+)|(\$\w+)|(\S+)/g
  let last = 0
  let k = 0
  let r: RegExpExecArray | null
  while ((r = re.exec(rest))) {
    if (r.index > last) out.push(rest.slice(last, r.index))
    if (r[1]) out.push(<span key={k++} className="hl-str">{r[1]}</span>)
    else if (r[2]) out.push(<span key={k++} className="hl-com">{r[2]}</span>)
    else if (r[3]) out.push(<span key={k++} className="hl-str">{r[3]}</span>)
    else if (r[4]) out.push(<span key={k++} className="hl-key">{r[4]}</span>, <span key={k++} className={r[5].startsWith('"') ? 'hl-str' : 'hl-val'}>{r[5]}</span>)
    else if (r[6]) out.push(<span key={k++} className="hl-id">{r[6]}</span>)
    else if (r[7]) out.push(<span key={k++} className="hl-var">{r[7]}</span>)
    else out.push(<span key={k++} className="hl-flag">{r[8]}</span>)
    last = r.index + r[0].length
  }
  if (last < rest.length) out.push(rest.slice(last))
  return out
}

export function CodeDrawer() {
  const files = useStore((s) => s.files)
  const active = useStore((s) => s.activeFile)
  const jump = useStore((s) => s.jumpLine)
  const errors = useStore((s) => s.doc.errors)
  const names = useMemo(() => sortFiles(Object.keys(files)), [files])
  const [buf, setBuf] = useState(files[active] ?? '')
  const dirty = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const ta = useRef<HTMLTextAreaElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const [hlLine, setHlLine] = useState<number | null>(null)
  const [height, setHeight] = useState(300)

  // sync external changes when the user isn't mid-edit
  useEffect(() => {
    if (!dirty.current) setBuf(files[active] ?? '')
  }, [files, active])

  useEffect(() => {
    dirty.current = false
    setBuf(store.get().files[active] ?? '')
    setHlLine(null)
  }, [active])

  useEffect(() => {
    if (!jump || jump.file !== active || !ta.current) return
    const el = ta.current
    const lines = (store.get().files[active] ?? '').split('\n')
    const start = lines.slice(0, jump.line - 1).join('\n').length + (jump.line > 1 ? 1 : 0)
    el.setSelectionRange(start, start + (lines[jump.line - 1]?.length ?? 0))
    el.scrollTop = Math.max(0, (jump.line - 4) * LH)
    setHlLine(jump.line)
  }, [jump, active])

  // the edit waiting on the save timer, written early before undo/redo
  const pendingSave = useRef<{ file: string; v: string } | null>(null)
  const flush = () => {
    const p = pendingSave.current
    if (!p) return
    window.clearTimeout(timer.current)
    pendingSave.current = null
    saveFile(p.file, p.v)
    dirty.current = false
  }
  useEffect(() => onFlush(flush), [])
  useEffect(() => flush, [active]) // switching tabs or closing keeps the edit

  const onChange = (v: string) => {
    setBuf(v)
    dirty.current = true
    pendingSave.current = { file: active, v }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 350)
  }

  const syncScroll = () => {
    if (!ta.current) return
    if (pre.current) {
      pre.current.scrollTop = ta.current.scrollTop
      pre.current.scrollLeft = ta.current.scrollLeft
    }
    if (gutter.current) gutter.current.scrollTop = ta.current.scrollTop
  }

  const lines = buf.split('\n')
  const fileErrors = errors.filter((e) => e.file === active)
  const lineLevel = new Map<number, string>()
  for (const e of fileErrors) if (lineLevel.get(e.line) !== 'err') lineLevel.set(e.line, e.level === 'warning' ? 'warn' : 'err')

  const newFile = () => {
    const n = prompt('New file name (e.g. profile.ui)')
    if (!n) return
    const name = n.endsWith('.ui') ? n : n + '.ui'
    const screen = name.replace(/\.ui$/, '').replace(/(^|[-_ ])(\w)/g, (_, __, c) => c.toUpperCase())
    saveFile(name, `screen ${screen}\n  bar "${screen}"\n  col p16 g12\n    text : New screen\n`, false, `New file ${name}`)
    store.set({ activeFile: name })
  }

  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY
    const h0 = height
    const move = (ev: PointerEvent) => setHeight(Math.min(window.innerHeight - 200, Math.max(140, h0 - (ev.clientY - y0))))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div className="code" style={{ height }}>
      <div className="code-resize" onPointerDown={startResize} />
      <div className="code-tabs">
        {names.map((n) => (
          <button key={n} className={n === active ? 'on' : ''} onClick={() => store.set({ activeFile: n })}>
            {n}
            {errors.some((e) => e.file === n) && <span className="dot-err" />}
          </button>
        ))}
        <button className="icon-btn" title="New file" onClick={newFile}><FilePlus size={14} /></button>
        <span style={{ flex: 1 }} />
        <span className="code-stat">{buf.length.toLocaleString()} chars · ~{Math.ceil(buf.length / 3.6).toLocaleString()} tokens</span>
        {active !== 'app.ui' && files[active] !== undefined && (
          <button className="icon-btn" title="Delete file" onClick={() => confirm(`Delete ${active}?`) && deleteFile(active)}><Trash2 size={14} /></button>
        )}
        <button className="icon-btn" title="Close" onClick={() => store.set({ codeOpen: false })}><X size={14} /></button>
      </div>
      <div className="code-body">
        <div className="gutter" ref={gutter}>
          {lines.map((_, i) => (
            <div key={i} className={`${lineLevel.get(i + 1) ?? ''} ${hlLine === i + 1 ? 'cur' : ''}`} style={{ height: LH }}>{i + 1}</div>
          ))}
          <div style={{ height: 200 }} />
        </div>
        <div className="editor">
          <pre ref={pre} aria-hidden>
            {lines.map((l, i) => (
              <div key={i} className={`${hlLine === i + 1 ? 'cur' : ''} ${lineLevel.get(i + 1) ?? ''}`} style={{ height: LH }}>
                {highlight(l)}
              </div>
            ))}
            <div style={{ height: 200 }} />
          </pre>
          <textarea
            ref={ta}
            spellCheck={false}
            wrap="off"
            value={buf}
            onChange={(e) => onChange(e.target.value)}
            onScroll={syncScroll}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault()
                const el = e.currentTarget
                const { selectionStart: s, selectionEnd: en } = el
                const v = buf.slice(0, s) + '  ' + buf.slice(en)
                onChange(v)
                requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2))
              }
            }}
          />
        </div>
      </div>
      {fileErrors.length > 0 && (
        <div className="code-errors">
          {fileErrors.slice(0, 4).map((e, i) => (
            <div key={i} className={e.level === 'warning' ? 'warn' : ''}>Line {e.line}: {e.msg}</div>
          ))}
        </div>
      )}
    </div>
  )
}
