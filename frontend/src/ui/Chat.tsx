import { AlertTriangle, Brain, Check, ChevronRight, Circle, CircleDot, FileEdit, Loader2, MessageSquare, Square, SquarePen, Wrench, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { findNode, nodeLabel } from '../engine/doc'
import { authenticate, cancelPrompt, newChat, resolvePermission, sendPrompt } from '../state/actions'
import { ChatItem, store, useStore } from '../state/store'
import { Markdown } from './Markdown'

function ToolRow({ item }: { item: Extract<ChatItem, { kind: 'tool' }> }) {
  const icon =
    item.status === 'completed' ? <Check size={13} className="ok" /> :
    item.status === 'failed' ? <X size={13} className="err" /> :
    <Loader2 size={13} className="spin" />
  const files = item.paths?.map((p) => p.replace(/\\/g, '/').split('/').pop()).filter(Boolean)
  return (
    <div className={`tool-row ${item.status}`}>
      {icon}
      {item.toolKind === 'edit' ? <FileEdit size={13} /> : <Wrench size={13} />}
      <span className="tool-title">{item.title}</span>
      {files && files.length > 0 && <span className="tool-files">{files.join(', ')}</span>}
    </div>
  )
}

function Thought({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="thought">
      <button onClick={() => setOpen(!open)}>
        <Brain size={13} /> Thinking <ChevronRight size={12} style={{ transform: open ? 'rotate(90deg)' : undefined }} />
      </button>
      {open && <div className="pre">{text}</div>}
    </div>
  )
}

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="bubble user">
          {item.commentId && (
            <button className="ref-chip" onClick={() => store.set({ openComment: item.commentId!, rightTab: 'comments' })}>
              <MessageSquare size={11} /> {item.ref?.split('\n')[0].replace(/^\[comment on |\]$/g, '').replace(/ \(.*\)$/, '')}
            </button>
          )}
          {item.images?.map((src, i) => <img key={i} src={src} className="att" />)}
          <div className="pre">{item.text}</div>
        </div>
      )
    case 'agent':
      return <div className="bubble agent"><Markdown text={item.text} /></div>
    case 'thought':
      return <Thought text={item.text} />
    case 'tool':
      return <ToolRow item={item} />
    case 'plan':
      return (
        <div className="plan">
          {item.entries.map((e, i) => (
            <div key={i} className={`plan-row ${e.status}`}>
              {e.status === 'completed' ? <Check size={13} /> : e.status === 'in_progress' ? <CircleDot size={13} /> : <Circle size={13} />}
              <span>{e.content}</span>
            </div>
          ))}
        </div>
      )
    case 'permission':
      return (
        <div className="perm">
          <div className="perm-title"><AlertTriangle size={14} /> Allow: {item.title}</div>
          {item.chosen ? (
            <div className="perm-chosen">→ {item.chosen}</div>
          ) : (
            <div className="perm-opts">
              {item.options.map((o) => (
                <button key={o.optionId} className={`btn sm ${o.kind.startsWith('allow') ? 'primary' : 'ghost'}`} onClick={() => resolvePermission(item.id, o)}>
                  {o.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )
    case 'system':
      return <div className={`sys ${item.level ?? ''}`}>{item.text}</div>
  }
}

export function ChatPanel() {
  const chat = useStore((s) => s.chat)
  const busy = useStore((s) => s.busy)
  const activity = useStore((s) => s.activity)
  const agent = useStore((s) => s.agent)
  const queue = useStore((s) => s.queue)
  const selected = useStore((s) => s.selected)
  const doc = useStore((s) => s.doc)
  const [text, setText] = useState('')
  const [images, setImages] = useState<string[]>([])
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useLayoutEffect(() => {
    const el = list.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [chat, busy])

  const selNode = selected ? findNode(doc, selected) : null
  const connected = agent.state === 'connected'

  const submit = () => {
    if (!text.trim()) return
    sendPrompt({ text: text.trim(), images })
    setText('')
    setImages([])
    stick.current = true
  }

  const onPaste = (e: React.ClipboardEvent) => {
    if (!agent.images) return
    for (const it of e.clipboardData.items) {
      if (it.type.startsWith('image/')) {
        const f = it.getAsFile()
        if (!f) continue
        const r = new FileReader()
        r.onload = () => setImages((xs) => [...xs, String(r.result)])
        r.readAsDataURL(f)
        e.preventDefault()
      }
    }
  }

  return (
    <div className="chat">
      <div
        className="chat-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {!chat.length && <Intro />}
        {chat.map((c) => (
          <Item key={c.id} item={c} />
        ))}
        {agent.state === 'auth' && (
          <div className="perm">
            <div className="perm-title">{agent.message ?? 'Sign in required'}</div>
            <div className="perm-opts">
              {agent.authMethods?.map((m) => (
                <button key={m.id} className="btn primary sm" title={m.description} onClick={() => authenticate(m.id)}>{m.name}</button>
              ))}
            </div>
          </div>
        )}
      </div>
      {busy && (
        <div className="activity">
          <Loader2 size={13} className="spin" />
          <span className="activity-text">{activity || 'Working…'}</span>
          {queue.length > 0 && <span className="tag">{queue.length} queued</span>}
          <button className="btn ghost sm" onClick={cancelPrompt}><Square size={11} /> Stop</button>
        </div>
      )}
      <div className="composer">
        {selNode && (
          <div className="ctx-chip">
            <span>Context: {selected!.split('/')[0]} › {nodeLabel(selNode)}</span>
            <button onClick={() => store.set({ selected: null })}><X size={12} /></button>
          </div>
        )}
        {images.length > 0 && (
          <div className="atts">
            {images.map((src, i) => (
              <span key={i} className="att-wrap">
                <img src={src} className="att" />
                <button onClick={() => setImages(images.filter((_, j) => j !== i))}><X size={10} /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          value={text}
          rows={3}
          disabled={!connected}
          placeholder={connected ? (busy ? 'Queue another instruction…' : 'Describe a screen, flow or change…') : 'Connect an agent to start designing'}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="composer-bar">
          <button className="btn ghost sm" title="New conversation" onClick={newChat} disabled={!connected}><SquarePen size={13} /> New chat</button>
          <span style={{ flex: 1 }} />
          <span className="hint">{agent.images ? 'Paste screenshots · ' : ''}Enter to send</span>
          <button className="btn primary sm" disabled={!connected || !text.trim()} onClick={submit}>{busy ? 'Queue' : 'Send'}</button>
        </div>
      </div>
    </div>
  )
}

function Intro() {
  const connected = useStore((s) => s.agent.state === 'connected')
  const [examples] = useState([
    'Design a 4-screen habit tracker: onboarding, today, stats, profile. Soft purple theme.',
    'Create a food delivery home screen with search, categories chips and restaurant cards.',
    'Make a banking app dashboard in dark mode with a balance card and recent transactions.',
  ])
  useEffect(() => {}, [])
  return (
    <div className="intro">
      <h3>Design with your agent</h3>
      <p>Your agent writes compact <code>.ui</code> files and the canvas renders every save live. Use <b>C</b> to comment on any element; comments become tasks for the agent.</p>
      {connected &&
        examples.map((e) => (
          <button key={e} className="example" onClick={() => sendPrompt({ text: e })}>{e}</button>
        ))}
    </div>
  )
}
