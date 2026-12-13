import { ArrowUp, Bot, Check, CornerDownLeft, RotateCcw, Trash2, X } from 'lucide-react'
import { ArtboardLoader, SelectionLoader, Shimmer } from './Loaders'
import { useEffect, useMemo, useRef, useState } from 'react'
import { addComment, deleteComment, pendingComments, replyComment, resolveComment, sendPendingComments } from '../state/actions'
import { Comment, store, unsent, useStore } from '../state/store'

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.round(s / 60)}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  return new Date(t).toLocaleDateString()
}

export type CState = 'draft' | 'queued' | 'working' | 'answered' | 'sent' | 'resolved'

export function commentState(c: Comment): CState {
  if (c.resolved) return 'resolved'
  if (c.status === 'working') return 'working'
  if (c.status === 'queued') return 'queued'
  if (unsent(c).length) return 'draft'
  if (c.replies.some((r) => r.author === 'agent')) return 'answered'
  return 'sent'
}

const STATE_LABEL: Record<CState, string> = {
  draft: 'Draft',
  queued: 'Queued',
  working: 'Agent working',
  answered: 'Answered',
  sent: 'Sent',
  resolved: 'Resolved',
}

export function PinBadge({ c }: { c: Comment }) {
  return <span className={`pin-badge ${commentState(c)}`}>{c.n}</span>
}

function usePending() {
  const comments = useStore((s) => s.comments)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => pendingComments(), [comments])
}

/** "Send N comments" button used in several places. */
export function SendAllButton({ compact }: { compact?: boolean }) {
  const pending = usePending()
  const connected = useStore((s) => s.agent.state === 'connected')
  const [sending, setSending] = useState(false)
  if (!pending.length) return null
  return (
    <button
      className="btn primary sm"
      disabled={!connected || sending}
      title={connected ? 'Send all draft comments to the agent in one message' : 'Connect an agent first'}
      onClick={async () => {
        setSending(true)
        await sendPendingComments()
        setSending(false)
      }}
    >
      {sending ? <SelectionLoader size={12} /> : <ArrowUp size={13} />}
      {compact ? `Send ${pending.length}` : `Send ${pending.length} to agent`}
    </button>
  )
}

/** Floating bar on the canvas while drafts exist. */
export function PendingBar() {
  const pending = usePending()
  if (!pending.length) return null
  return (
    <div className="pending-bar no-canvas" onPointerDown={(e) => e.stopPropagation()}>
      <span className="pending-dots">
        {pending.slice(0, 5).map((c) => <PinBadge key={c.id} c={c} />)}
      </span>
      <span className="pending-text">
        {pending.length} comment{pending.length === 1 ? '' : 's'} ready
      </span>
      <button className="btn ghost sm" onClick={() => store.set({ rightTab: 'comments', rightOpen: true })}>Review</button>
      <SendAllButton />
    </div>
  )
}

export function DraftComposer() {
  const [text, setText] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const submit = () => addComment(text)
  return (
    <div className="thread">
      <textarea
        ref={ref}
        rows={3}
        placeholder="Add a comment…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          } else if (e.key === 'Escape') store.set({ draft: null })
        }}
      />
      <div className="thread-foot">
        <span className="hint">Collected as a draft · send all together</span>
        <span style={{ flex: 1 }} />
        <button className="btn ghost sm" onClick={() => store.set({ draft: null })}>Cancel</button>
        <button className="btn primary sm" disabled={!text.trim()} onClick={submit}>
          Comment <CornerDownLeft size={11} />
        </button>
      </div>
    </div>
  )
}

export function CommentThread({ id }: { id: string }) {
  const c = useStore((s) => s.comments.find((x) => x.id === id))
  const [text, setText] = useState('')
  if (!c) return null
  const st = commentState(c)
  return (
    <div className="thread">
      <div className="thread-head">
        <PinBadge c={c} />
        <span className="thread-target" title={c.label}>{c.label}</span>
        <span style={{ flex: 1 }} />
        {c.resolved ? (
          <button className="icon-btn" title="Reopen" onClick={() => resolveComment(c.id, false)}><RotateCcw size={13} /></button>
        ) : (
          <button className="icon-btn" title="Resolve" onClick={() => resolveComment(c.id)}><Check size={14} /></button>
        )}
        <button className="icon-btn" title="Delete" onClick={() => deleteComment(c.id)}><Trash2 size={13} /></button>
        <button className="icon-btn" title="Close" onClick={() => store.set({ openComment: null })}><X size={14} /></button>
      </div>
      <div className="thread-msgs">
        <div className="tmsg">
          <div className="tmsg-meta">
            <b>You</b> <span>{ago(c.at)}</span>
            {!c.sent && <span className="ctag draft">Draft</span>}
          </div>
          <div className="pre">{c.text}</div>
        </div>
        {c.replies.map((r, i) => (
          <div key={i} className={`tmsg ${r.author}`}>
            <div className="tmsg-meta">
              {r.author === 'agent' ? <><Bot size={12} /> <b>Agent</b></> : <b>You</b>} <span>{ago(r.at)}</span>
              {r.sent === false && <span className="ctag draft">Draft</span>}
            </div>
            <div className="pre">{r.text}</div>
          </div>
        ))}
        {st === 'working' && (
          <div className="tmsg agent working-row"><ArtboardLoader size={16} /> <Shimmer>Agent is working on this…</Shimmer></div>
        )}
      </div>
      <div className="thread-reply">
        <textarea
          rows={1}
          placeholder={c.resolved ? 'Reply to reopen…' : 'Add a follow-up…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              replyComment(c.id, text)
              setText('')
            }
          }}
        />
        <button className="icon-btn" disabled={!text.trim()} title="Add follow-up (Enter)" onClick={() => (replyComment(c.id, text), setText(''))}>
          <CornerDownLeft size={13} />
        </button>
      </div>
      <div className="thread-foot">
        <span className="hint">{st === 'draft' ? 'Draft · will be sent with the batch' : STATE_LABEL[st]}</span>
        <span style={{ flex: 1 }} />
        <SendAllButton compact />
      </div>
    </div>
  )
}

export function CommentsPanel() {
  const comments = useStore((s) => s.comments)
  const connected = useStore((s) => s.agent.state === 'connected')
  const pending = usePending()
  const [tab, setTab] = useState<'open' | 'resolved'>('open')
  const list = comments.filter((c) => (tab === 'open' ? !c.resolved : c.resolved)).sort((a, b) => a.n - b.n)
  const groups = useMemo(() => {
    const m = new Map<string, Comment[]>()
    for (const c of list) m.set(c.screen, [...(m.get(c.screen) ?? []), c])
    return [...m]
  }, [list])
  const openCount = comments.filter((c) => !c.resolved).length

  return (
    <div className="comments-panel">
      <div className="cp-head">
        <div className="seg-ctl small">
          <button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Open {openCount > 0 && <span className="num">{openCount}</span>}</button>
          <button className={tab === 'resolved' ? 'on' : ''} onClick={() => setTab('resolved')}>Resolved</button>
        </div>
        <span style={{ flex: 1 }} />
        <button className="btn ghost sm" onClick={() => store.set({ tool: 'comment' })} title="Comment tool (C)">+ Comment</button>
      </div>

      {pending.length > 0 && tab === 'open' && (
        <div className="send-card" title="Drafts go out together in one message, each with a screenshot of its element. The agent answers each one in its thread.">
          <span className="pending-dots">
            {pending.slice(0, 3).map((c) => <PinBadge key={c.id} c={c} />)}
          </span>
          <span className="send-card-text">
            <b>{pending.length} draft{pending.length === 1 ? '' : 's'} to send</b>
            <span>{connected ? 'Sent together in one message' : 'Connect an agent to send them'}</span>
          </span>
          {connected && <SendAllButton compact />}
        </div>
      )}

      <div className="cp-list">
        {!list.length && (
          <div className="empty">
            {tab === 'open' ? (
              <>
                <div className="empty-title">No open comments</div>
                Press <kbd>C</kbd> and click anything on a screen to pin feedback. Add as many as you like, then send them to your agent in one go.
              </>
            ) : (
              'Resolved comments show up here.'
            )}
          </div>
        )}
        {groups.map(([screen, cs]) => (
          <div key={screen} className="cp-group">
            <div className="cp-group-title">{screen === '@ds' ? 'Design system' : screen}</div>
            {cs.map((c) => {
              const lastAgent = [...c.replies].reverse().find((r) => r.author === 'agent')
              return (
                <button
                  key={c.id}
                  className="ccard"
                  onClick={() => store.set({ openComment: c.id, focus: { screen: c.screen, v: Date.now() }, draft: null })}
                >
                  <div className="ccard-head">
                    <PinBadge c={c} />
                    <span className="thread-target">{c.label.split(' › ').slice(1).join(' › ') || c.label}</span>
                    <span style={{ flex: 1 }} />
                    {commentState(c) === 'working' && <SelectionLoader size={12} />}
                  </div>
                  <div className="ccard-text">{c.text}</div>
                  {c.replies.filter((r) => r.author === 'you').length > 0 && (
                    <div className="ccard-meta">+{c.replies.filter((r) => r.author === 'you').length} follow-up</div>
                  )}
                  {lastAgent && (
                    <div className="ccard-reply">
                      <Bot size={11} /> <span>{lastAgent.text}</span>
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
