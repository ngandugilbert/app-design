import { AlertTriangle, ArrowUp, Brain, Check, Eye, ChevronRight, Circle, CircleDot, FileCode2, ImagePlus, File as FileIcon, FileText, MessageSquare, Paperclip, ShieldAlert, Square, SquarePen, Wrench, X } from "lucide-react"
import { ArtboardLoader, SelectionLoader, Shimmer } from './Loaders'
import { Fragment, ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { addAttachments, attachSkill, authenticate, detachSkill, cancelPrompt, discardPending, newChat, reconnect, removeAttachment, resolvePermission, selectNode, sendPrompt } from '../state/actions'
import { Attachment, ChatItem, store, useStore } from '../state/store'
import { Markdown } from './Markdown'
import { SkillPicker } from './Skills'
import { attachmentTag, filesFrom, fmtSize, readFiles } from './files'

/** Renders user text with [Image N] references as pills. */
function withImageRefs(text: string): ReactNode[] {
  return text.split(/(\[(?:Image|File) \d+\])/g).map((part, i) =>
    /^\[(?:Image|File) \d+\]$/.test(part) ? <span key={i} className="img-ref">{part.slice(1, -1)}</span> : <Fragment key={i}>{part}</Fragment>
  )
}

export function Tile({ a, n, onRemove }: { a: Attachment; n: number; onRemove?: () => void }) {
  const f = a.file
  const isDoc = f && f.kind !== 'image'
  const ext = f?.name.includes('.') ? f.name.split('.').pop()!.toUpperCase().slice(0, 4) : 'FILE'
  return (
    <div
      className={`tile ${isDoc ? 'doc' : ''}`}
      title={f?.path ?? a.label}
      onClick={() => a.key && (selectNode(a.key), store.set({ focus: { screen: a.key.split('/')[0], v: Date.now() } }))}
    >
      <div className="tile-img">
        {a.pending ? (
          <SelectionLoader size={16} />
        ) : isDoc ? (
          <span className="tile-ext">{f.kind === 'text' ? <FileText size={15} /> : <FileIcon size={15} />}<b>{ext}</b></span>
        ) : a.src ? (
          <img src={a.src} draggable={false} />
        ) : (
          <ImagePlus size={16} />
        )}
      </div>
      <div className="tile-meta">
        <span className="tile-n">{attachmentTag(a, n - 1)}</span>
        <span className="tile-label">{f ? `${f.name} · ${fmtSize(f.size)}` : a.label}</span>
      </div>
      {onRemove && (
        <button className="tile-x" onClick={(e) => { e.stopPropagation(); onRemove() }} title="Remove">
          <X size={11} />
        </button>
      )}
    </div>
  )
}

/** Human label for the app-design vision tools (titles arrive as e.g. "mcp__app-design__view_screen"). */
function visionLabel(item: Extract<ChatItem, { kind: 'tool' }>): string | undefined {
  const t = item.title
  const screen = typeof item.input?.screen === 'string' ? item.input.screen : undefined
  if (/view_screen/.test(t)) return screen ? `Looked at ${screen}` : 'Looked at a screen'
  if (/view_all_screens/.test(t)) return 'Looked at all screens'
  if (/view_design_system/.test(t)) return 'Looked at the design system'
  if (/list_screens/.test(t)) return 'Listed screens'
}

function ToolRow({ item }: { item: Extract<ChatItem, { kind: 'tool' }> }) {
  const icon =
    item.status === 'completed' ? <Check size={12} className="ok" /> :
    item.status === 'failed' ? <X size={12} className="err" /> :
    <SelectionLoader size={12} />
  const files = item.paths?.map((p) => p.replace(/\\/g, '/').split('/').pop()).filter(Boolean)
  const vision = visionLabel(item)
  return (
    <div className={`step ${item.status} ${vision ? 'vision' : ''}`}>
      <span className="step-icon">{icon}</span>
      {vision ? <Eye size={12} className="step-kind" /> : item.toolKind === 'edit' ? <FileCode2 size={12} className="step-kind" /> : <Wrench size={12} className="step-kind" />}
      <span className="step-title">{vision ?? item.title}</span>
      {files && files.length > 0 && <span className="step-files">{files.join(', ')}</span>}
    </div>
  )
}

function Thought({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="thought">
      <button onClick={() => setOpen(!open)}>
        <Brain size={12} /> Thinking <ChevronRight size={12} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }} />
      </button>
      {open && <div className="pre">{text}</div>}
    </div>
  )
}

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case 'user':
      if (item.auto && item.issues?.length)
        return (
          <div className="fix-card">
            <div className="fix-head">
              <ShieldAlert size={14} />
              <span>{item.text}</span>
            </div>
            {item.issues.slice(0, 6).map((e, i) => (
              <button
                key={i}
                className="fix-row"
                onClick={() => store.set({ codeOpen: true, activeFile: e.file, jumpLine: { file: e.file, line: e.line, v: Date.now() } })}
              >
                <span className={`lvl ${e.level}`} />
                <span className="fix-msg">{e.msg}</span>
                <span className="fix-loc">{e.file}:{e.line}</span>
              </button>
            ))}
            {item.issues.length > 6 && <div className="fix-more">+{item.issues.length - 6} more</div>}
          </div>
        )
      if (item.comments?.length)
        return (
          <div className="user-msg">
            <div className="batch-card">
              <div className="batch-head">
                <MessageSquare size={13} /> {item.text}
              </div>
              {item.comments.map((c) => {
                const shot = item.attachments?.find((a) => a.label.startsWith(`C${c.n} `))
                return (
                  <button
                    key={c.id}
                    className="batch-row"
                    onClick={() => store.set({ openComment: c.id, focus: { screen: c.label.split(' › ')[0], v: Date.now() } })}
                  >
                    {shot?.src ? <img src={shot.src} className="batch-thumb" /> : <span className="batch-thumb" />}
                    <span className="batch-meta">
                      <span className="batch-label"><b>C{c.n}</b> {c.label}</span>
                      <span className="batch-text">{c.text}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      return (
        <div className="user-msg">
          {item.commentId && (
            <button className="ref-chip" onClick={() => store.set({ openComment: item.commentId!, rightTab: 'comments' })}>
              <MessageSquare size={11} /> {item.ref?.split('\n')[0].replace(/^\[comment on |\]$/g, '').replace(/ \(.*\)$/, '')}
            </button>
          )}
          {!!item.attachments?.length && (
            <div className="tiles end">
              {item.attachments.map((a, i) => <Tile key={a.id} a={a} n={i + 1} />)}
            </div>
          )}
          {item.images?.map((src, i) => <img key={i} src={src} className="legacy-img" />)}
          {!!item.skills?.length && (
            <div className="skill-chips end">
              {item.skills.map((n) => (
                <button key={n} className="skill-chip" onClick={() => store.set({ showSkills: n })}>{n}</button>
              ))}
            </div>
          )}
          <div className="bubble user pre">{withImageRefs(item.text)}</div>
        </div>
      )
    case 'agent':
      return <div className="agent-msg"><Markdown text={item.text} /></div>
    case 'thought':
      return <Thought text={item.text} />
    case 'tool':
      return <ToolRow item={item} />
    case 'plan':
      return (
        <div className="plan">
          <div className="plan-head">Plan · {item.entries.filter((e) => e.status === 'completed').length}/{item.entries.length}</div>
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
          <div className="perm-title"><AlertTriangle size={14} /> {item.title}</div>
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
  const attachments = useStore((s) => s.attachments)
  const skillAttach = useStore((s) => s.skillAttach)
  const skills = useStore((s) => s.skills)
  const [text, setText] = useState('')
  const slash = /^\/([\w-]*)$/.exec(text)
  const list = useRef<HTMLDivElement>(null)
  const ta = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)

  useLayoutEffect(() => {
    const el = list.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [chat, busy])

  // auto-grow the input
  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(200, el.scrollHeight) + 'px'
  }, [text])

  const connected = agent.state === 'connected'
  const canSend = connected && (text.trim() || attachments.length > 0 || skillAttach.length > 0) && !slash && !attachments.some((a) => a.pending)

  const submit = () => {
    if (!canSend) return
    sendPrompt({
      text: text.trim() || (attachments.length ? 'See the attached element(s).' : 'Apply the attached skill to the current design.'),
      attachments,
      skills: skillAttach,
    })
    setText('')
    store.set({ attachments: [], selected: null, skillAttach: [] })
    stick.current = true
  }

  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const attachFiles = async (files: File[]) => {
    if (!files.length) return
    const [atts, errors] = await readFiles(files)
    addAttachments(atts)
    errors.forEach((m) => store.set((s) => ({ chat: [...s.chat, { kind: 'system', id: `s-${Date.now()}`, text: m, level: 'error' }] })))
  }
  const onPaste = (e: React.ClipboardEvent) => {
    const files = filesFrom(e.clipboardData)
    if (files.length) {
      e.preventDefault()
      attachFiles(files)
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
        {busy && (
          <div className="working">
            <ArtboardLoader size={18} />
            <span className="working-text"><Shimmer>{activity || 'Designing…'}</Shimmer></span>
            {queue.length > 0 && <span className="tag">{queue.length} queued</span>}
          </div>
        )}
      </div>
      <div className="composer">
        <PendingPrompt />
        {slash && (
          <SkillPicker
            filter={slash?.[1] ?? ''}
            onClose={() => setText('')}
            onPick={(n) => {
              attachSkill(n)
              setText('')
              ta.current?.focus()
            }}
          />
        )}
        <div
          className={`composer-box ${connected ? '' : 'disabled'} ${dragging ? 'dragging' : ''}`}
          onClick={() => ta.current?.focus()}
          onDragOver={(e) => {
            if (!connected || !e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            if (connected) attachFiles(filesFrom(e.dataTransfer))
          }}
        >
          {dragging && <div className="drop-hint"><Paperclip size={15} /> Drop files to attach</div>}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              attachFiles([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          {skillAttach.length > 0 && (
            <div className="skill-chips">
              {skillAttach.map((s) => (
                <span key={s.name} className="skill-chip" title="This guide is sent with your message">
                  {s.name}
                  <button onClick={(e) => (e.stopPropagation(), detachSkill(s.name))}><X size={10} /></button>
                </span>
              ))}
            </div>
          )}
          {attachments.length > 0 && (
            <div className="tiles">
              {attachments.map((a, i) => <Tile key={a.id} a={a} n={i + 1} onRemove={() => removeAttachment(a.id)} />)}
            </div>
          )}
          <textarea
            ref={ta}
            value={text}
            rows={1}
            disabled={!connected}
            placeholder={
              connected
                ? attachments.length ? 'Say what to do with them. Refer to them as [Image 1] / [File 2]…' : busy ? 'Queue another instruction…' : 'Describe a screen, flow or change…'
                : agent.state === 'connecting' ? `Connecting to ${agent.name ?? 'your agent'}…`
                : agent.state === 'error' ? `${agent.name ?? 'The agent'} disconnected. Reconnect to keep designing.`
                : agent.state === 'auth' ? `Sign in to ${agent.name ?? 'the agent'} to start designing`
                : 'Connect an agent to start designing'
            }
            onChange={(e) => setText(e.target.value)}
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (slash && (e.key === 'Enter' || e.key === 'Tab')) {
                // "/forms" + Enter attaches the first matching skill
                e.preventDefault()
                const hit = skills.find((s) => s.enabled && s.name.includes(slash[1]) && !skillAttach.some((a) => a.name === s.name))
                if (hit) {
                  attachSkill(hit.name)
                  setText('')
                }
                return
              }
              if (e.key === 'Escape' && slash) {
                setText('')
                return
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-bar">
            <button className="icon-btn" title="New conversation" onClick={(e) => { e.stopPropagation(); newChat() }} disabled={!connected}><SquarePen size={15} /></button>
            <button className="icon-btn" title="Attach files (or drop / paste them)" disabled={!connected} onClick={(e) => { e.stopPropagation(); fileInput.current?.click() }}><Paperclip size={15} /></button>
            {connected && <span className="hint">Drop files · click elements · / for skills</span>}
            <span style={{ flex: 1 }} />
            {!connected ? (
              agent.state === 'connecting' ? (
                <span className="composer-wait"><SelectionLoader size={14} /></span>
              ) : agent.state !== 'auth' ? (
                <button className="btn primary xs composer-connect" title={agent.message} onClick={(e) => { e.stopPropagation(); store.get().settings?.agents?.length ? reconnect() : store.set({ showSettings: 'agents' }) }}>
                  {agent.state === 'error' ? 'Reconnect' : 'Connect'}
                </button>
              ) : null
            ) : busy && !canSend ? (
              <button className="send stop" title="Stop" onClick={(e) => { e.stopPropagation(); cancelPrompt() }}><Square size={12} fill="currentColor" /></button>
            ) : (
              <button className="send" title={busy ? 'Queue' : 'Send'} disabled={!canSend} onClick={(e) => { e.stopPropagation(); submit() }}><ArrowUp size={16} /></button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Intro() {
  const connected = useStore((s) => s.agent.state === 'connected')
  const examples = [
    'Design a 4-screen habit tracker: onboarding, today, stats, profile. Soft purple theme.',
    'Create a food delivery home screen with search, category chips and restaurant cards.',
    'Make a banking app dashboard in dark mode with a balance card and recent transactions.',
  ]
  return (
    <div className="intro">
      <h3>Design with your agent</h3>
      <p>Screens build live on the canvas as your agent writes them. Click any element to attach it to your message, or press <b>C</b> to pin a comment.</p>
      {connected &&
        examples.map((e) => (
          <button key={e} className="example" onClick={() => sendPrompt({ text: e })}>{e}</button>
        ))}
    </div>
  )
}

/** The prompt that hasn't reached an agent yet, and how to send it. */
function PendingPrompt() {
  const pending = useStore((s) => s.pending)
  const agent = useStore((s) => s.agent)
  const picking = useStore((s) => !!s.showStyle)
  if (!pending) return null
  const n = pending.attachments.length
  const status =
    agent.state === 'connected'
      ? picking ? 'Choose a style to send it.' : 'Sending…'
      : agent.state === 'connecting' ? 'Will send once connected…'
      : agent.state === 'auth' ? 'Sign in to the agent and it will be sent.'
      : agent.message || 'Connect an agent and it will be sent.'
  return (
    <div className={`pending-prompt ${agent.state === 'error' ? 'failed' : ''}`}>
      <div className="pp-title">Waiting to send{n > 0 && ` · ${n} attachment${n === 1 ? '' : 's'}`}</div>
      <div className="pp-text">{pending.text}</div>
      <div className="pp-status">{status}</div>
      <div className="pp-actions">
        {(agent.state === 'idle' || agent.state === 'error') && <button className="btn primary xs" onClick={reconnect}>Reconnect</button>}
        <button className="btn ghost xs" onClick={discardPending}>Discard</button>
      </div>
    </div>
  )
}
