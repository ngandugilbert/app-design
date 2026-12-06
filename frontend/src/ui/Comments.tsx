import { Bot, Check, Loader2, RotateCcw, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { deleteComment, replyComment, resolveComment, sendComment } from '../state/actions'
import { Comment, store, useStore } from '../state/store'

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  return new Date(t).toLocaleDateString()
}

function StatusTag({ c }: { c: Comment }) {
  if (c.status === 'working') return <span className="tag working"><Loader2 size={11} className="spin" /> agent working</span>
  if (c.status === 'queued') return <span className="tag">queued</span>
  if (c.resolved) return <span className="tag ok">resolved</span>
  return null
}

export function CommentThread({ id }: { id: string }) {
  const c = useStore((s) => s.comments.find((x) => x.id === id))
  const connected = useStore((s) => s.agent.state === 'connected')
  const [text, setText] = useState('')
  if (!c) return null
  const reply = (send: boolean) => {
    replyComment(c.id, text, send)
    setText('')
  }
  return (
    <div className="thread">
      <div className="thread-head">
        <span className="thread-target">{c.screen} › {c.label}</span>
        <StatusTag c={c} />
        <span style={{ flex: 1 }} />
        {c.resolved ? (
          <button className="icon-btn" title="Reopen" onClick={() => resolveComment(c.id, false)}><RotateCcw size={14} /></button>
        ) : (
          <button className="icon-btn" title="Resolve" onClick={() => resolveComment(c.id)}><Check size={15} /></button>
        )}
        <button className="icon-btn" title="Delete" onClick={() => deleteComment(c.id)}><Trash2 size={14} /></button>
      </div>
      <div className="msg">
        <div className="msg-meta"><b>You</b> · {ago(c.at)}</div>
        <div>{c.text}</div>
      </div>
      {c.replies.map((r, i) => (
        <div key={i} className={`msg ${r.author}`}>
          <div className="msg-meta">{r.author === 'agent' ? <><Bot size={12} /> <b>Agent</b></> : <b>You</b>} · {ago(r.at)}</div>
          <div className="pre">{r.text}</div>
        </div>
      ))}
      <textarea
        rows={2}
        placeholder="Reply…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            reply(connected)
          }
        }}
      />
      <div className="thread-actions">
        {!c.replies.length && c.status === undefined && connected && (
          <button className="btn ghost sm" onClick={() => sendComment(c, c.text)}><Send size={12} /> Send to agent</button>
        )}
        <span style={{ flex: 1 }} />
        <button className="btn ghost sm" disabled={!text.trim()} onClick={() => reply(false)}>Note only</button>
        <button className="btn primary sm" disabled={!text.trim() || !connected} onClick={() => reply(true)}>Reply to agent</button>
      </div>
    </div>
  )
}

export function CommentsPanel() {
  const comments = useStore((s) => s.comments)
  const [showResolved, setShowResolved] = useState(false)
  const list = comments.filter((c) => showResolved || !c.resolved)
  const open = comments.filter((c) => !c.resolved).length
  return (
    <div className="comments-panel">
      <div className="panel-sub">
        <span>{open} open</span>
        <span style={{ flex: 1 }} />
        <label className="chk"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved</label>
      </div>
      {!list.length && <div className="empty">Pick the comment tool (C) and click any element on a screen to leave feedback. Comments go to your agent as tasks.</div>}
      {list.map((c) => (
        <button
          key={c.id}
          className={`comment-card ${c.resolved ? 'resolved' : ''}`}
          onClick={() => store.set({ openComment: c.id, focus: { screen: c.screen, v: Date.now() }, draft: null })}
        >
          <div className="cc-head">
            <span className="pin-dot">{comments.indexOf(c) + 1}</span>
            <span className="thread-target">{c.screen} › {c.label}</span>
            <StatusTag c={c} />
          </div>
          <div className="cc-text">{c.text}</div>
          {c.replies.length > 0 && <div className="cc-meta">{c.replies.length} repl{c.replies.length === 1 ? 'y' : 'ies'} · {ago(c.replies[c.replies.length - 1].at)}</div>}
        </button>
      ))}
    </div>
  )
}
