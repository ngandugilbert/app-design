import * as Go from '../../wailsjs/go/main/App'
import { EventsOn } from '../../wailsjs/runtime/runtime'
import { buildDoc, collectSigs, findNode, nodeLabel } from '../engine/doc'
import { AgentStatus, ChatItem, Comment, PermOption, Queued, store, uid } from './store'

const S = () => store.get()

// ---------- persistence ----------

let saveTimer: number | undefined
function persist() {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    const s = S()
    if (!s.project) return
    Go.SaveMeta('comments.json', JSON.stringify(s.comments, null, 1))
    Go.SaveMeta('chat.json', JSON.stringify(s.chat.slice(-400)))
  }, 500)
}

function setChat(fn: (c: ChatItem[]) => ChatItem[]) {
  store.set((s) => ({ chat: fn(s.chat) }))
  persist()
}

export function setComments(fn: (c: Comment[]) => Comment[]) {
  store.set((s) => ({ comments: fn(s.comments) }))
  persist()
}

function sys(text: string, level: 'error' | 'info' = 'info') {
  setChat((c) => [...c, { kind: 'system', id: uid('s'), text, level }])
}

// ---------- files / document ----------

let prevSigs: Map<string, string> | null = null

function applyFiles(files: Record<string, string>, flash: boolean) {
  const doc = buildDoc(files)
  const sigs = collectSigs(doc)
  const changed: string[] = []
  if (flash && prevSigs) {
    sigs.forEach((sig, k) => {
      if (prevSigs!.get(k) !== sig) changed.push(k)
    })
  }
  prevSigs = sigs
  const s = S()
  const activeFile = files[s.activeFile] !== undefined ? s.activeFile : Object.keys(files).sort()[0] ?? 'app.ui'
  store.set({ files, doc, activeFile, changedKeys: changed.length ? { keys: changed, v: s.changedKeys.v + 1 } : s.changedKeys })
}

export async function openProject(dir?: string) {
  try {
    const target = dir ?? (await Go.PickProjectDir())
    if (!target) return
    const info = await Go.OpenProject(target)
    prevSigs = null
    let comments: Comment[] = []
    let chat: ChatItem[] = []
    try {
      comments = JSON.parse((await Go.LoadMeta('comments.json')) || '[]')
    } catch {}
    try {
      chat = JSON.parse((await Go.LoadMeta('chat.json')) || '[]')
      chat = chat.map((c) => (c.kind === 'permission' && !c.chosen ? { ...c, chosen: '(expired)' } : c))
    } catch {}
    store.set({ project: { dir: info.dir, name: info.name }, comments, chat, selected: null, queue: [], busy: false, agent: { state: 'idle' }, activeFile: 'app.ui' })
    applyFiles(info.files, false)
    const last = S().settings?.lastAgent
    if (last) connectAgent(last)
  } catch (e) {
    alert(String(e))
  }
}

export async function saveFile(name: string, content: string) {
  const files = { ...S().files, [name]: content }
  applyFiles(files, false)
  try {
    await Go.WriteFile(name, content)
  } catch (e) {
    sys(`Could not save ${name}: ${e}`, 'error')
  }
}

export async function deleteFile(name: string) {
  await Go.DeleteFile(name)
  const files = { ...S().files }
  delete files[name]
  applyFiles(files, false)
}

// ---------- agent ----------

export async function connectAgent(id: string) {
  try {
    await Go.ConnectAgent(id)
  } catch {
    // reported through the agent:status event
  }
}

export async function authenticate(methodId: string) {
  try {
    await Go.Authenticate(methodId)
  } catch (e) {
    sys(`Sign-in failed: ${e}`, 'error')
  }
}

export function disconnectAgent() {
  Go.DisconnectAgent()
}

export async function newChat() {
  await Go.NewChat()
  setChat(() => [])
  store.set({ queue: [] })
}

interface Turn {
  startIndex: number
  commentId?: string
}
let turn: Turn | null = null

export function sendPrompt(q: Queued) {
  const s = S()
  if (s.agent.state !== 'connected') {
    sys('Connect an agent first (top right).', 'error')
    return
  }
  if (s.busy) {
    store.set({ queue: [...s.queue, q] })
    if (q.commentId) setCommentStatus(q.commentId, 'queued')
    return
  }
  startTurn(q)
}

function buildPromptText(q: Queued): string {
  const s = S()
  const parts: string[] = []
  if (q.ref) parts.push(q.ref)
  parts.push(q.text)
  const sel = s.selected && !q.commentId ? findNode(s.doc, s.selected) : null
  if (sel) parts.unshift(`[selected: ${s.selected!.split('/')[0]} › ${nodeLabel(sel)} (${sel.file}:${sel.line})]`)
  const errs = s.doc.errors.slice(0, 5)
  if (errs.length) parts.push(`\n(note: current parse errors: ${errs.map((e) => `${e.file}:${e.line} ${e.msg}`).join('; ')})`)
  return parts.join('\n')
}

async function startTurn(q: Queued) {
  const text = buildPromptText(q)
  const item: ChatItem = { kind: 'user', id: uid('u'), text: q.text, ref: q.ref, commentId: q.commentId, images: q.images }
  setChat((c) => [...c, item])
  turn = { startIndex: S().chat.length, commentId: q.commentId }
  if (q.commentId) setCommentStatus(q.commentId, 'working')
  store.set({ busy: true, activity: 'Thinking…' })
  try {
    await Go.SendPrompt({ text, images: q.images ?? [] } as any)
  } catch (e) {
    store.set({ busy: false, activity: '' })
    turn = null
    sys(String(e), 'error')
  }
}

export function cancelPrompt() {
  Go.CancelPrompt()
  store.set({ queue: [] })
}

function setCommentStatus(id: string, status: Comment['status']) {
  setComments((cs) => cs.map((c) => (c.id === id ? { ...c, status } : c)))
}

function endTurn(stopReason?: string, error?: string) {
  const t = turn
  turn = null
  store.set({ busy: false, activity: '' })
  if (error) sys(error, 'error')
  else if (stopReason && stopReason !== 'end_turn') sys(`Stopped: ${stopReason.replace(/_/g, ' ')}`)
  if (t?.commentId) {
    const agentText = S()
      .chat.slice(t.startIndex)
      .filter((c): c is Extract<ChatItem, { kind: 'agent' }> => c.kind === 'agent')
      .map((c) => c.text)
      .join('\n\n')
      .trim()
    setComments((cs) =>
      cs.map((c) =>
        c.id === t.commentId
          ? {
              ...c,
              status: 'done',
              replies: agentText ? [...c.replies, { author: 'agent', text: agentText.length > 700 ? agentText.slice(0, 700) + '…' : agentText, at: Date.now() }] : c.replies,
            }
          : c
      )
    )
  }
  const [next, ...rest] = S().queue
  if (next) {
    store.set({ queue: rest })
    startTurn(next)
  }
}

function appendStream(kind: 'agent' | 'thought', text: string) {
  setChat((c) => {
    const last = c[c.length - 1]
    if (last && last.kind === kind) return [...c.slice(0, -1), { ...last, text: last.text + text }]
    return [...c, { kind, id: uid(kind[0]), text }]
  })
}

function toolPaths(u: any): string[] | undefined {
  const locs = u.locations as { path: string }[] | undefined
  return locs?.map((l) => l.path)
}

function handleUpdate(u: any) {
  switch (u.sessionUpdate) {
    case 'agent_message_chunk':
      if (u.content?.type === 'text') appendStream('agent', u.content.text)
      store.set({ activity: 'Writing…' })
      break
    case 'agent_thought_chunk':
      if (u.content?.type === 'text') appendStream('thought', u.content.text)
      store.set({ activity: 'Thinking…' })
      break
    case 'tool_call': {
      const item: ChatItem = { kind: 'tool', id: u.toolCallId, title: u.title ?? 'Tool', status: u.status ?? 'pending', toolKind: u.kind, paths: toolPaths(u) }
      setChat((c) => (c.some((x) => x.kind === 'tool' && x.id === u.toolCallId) ? c.map((x) => (x.kind === 'tool' && x.id === u.toolCallId ? { ...x, ...item } : x)) : [...c, item]))
      store.set({ activity: u.title ?? 'Working…' })
      break
    }
    case 'tool_call_update':
      setChat((c) =>
        c.map((x) =>
          x.kind === 'tool' && x.id === u.toolCallId
            ? { ...x, status: u.status ?? x.status, title: u.title ?? x.title, toolKind: u.kind ?? x.toolKind, paths: toolPaths(u) ?? x.paths }
            : x
        )
      )
      if (u.title) store.set({ activity: u.title })
      break
    case 'plan':
      setChat((c) => {
        const idx = turn ? c.findIndex((x, i) => i >= turn!.startIndex - 1 && x.kind === 'plan') : -1
        const item: ChatItem = { kind: 'plan', id: idx >= 0 ? c[idx].id : uid('p'), entries: u.entries ?? [] }
        return idx >= 0 ? c.map((x, i) => (i === idx ? item : x)) : [...c, item]
      })
      break
  }
}

export function resolvePermission(id: string, option: PermOption | null) {
  Go.ResolvePermission(id, option?.optionId ?? '')
  setChat((c) => c.map((x) => (x.kind === 'permission' && x.id === id ? { ...x, chosen: option?.name ?? 'Cancelled' } : x)))
}

// ---------- comments ----------

export function addComment(text: string, send: boolean) {
  const s = S()
  const d = s.draft
  if (!d || !text.trim()) return
  const node = findNode(s.doc, d.key)
  const c: Comment = {
    id: uid('c'),
    screen: d.screen,
    key: d.key,
    label: node ? nodeLabel(node) : d.screen,
    file: node?.file ?? '',
    line: node?.line ?? 0,
    fx: d.fx,
    fy: d.fy,
    sx: d.sx,
    sy: d.sy,
    text: text.trim(),
    at: Date.now(),
    replies: [],
    resolved: false,
  }
  setComments((cs) => [...cs, c])
  store.set({ draft: null, openComment: c.id })
  if (send) sendComment(c, c.text)
}

export function commentRef(c: Comment): string {
  const node = findNode(S().doc, c.key)
  const label = node ? nodeLabel(node) : c.label
  const loc = node ? `${node.file}:${node.line}` : c.file ? `${c.file}:${c.line}` : 'screen'
  const src = node ? `\n> ${node.raw}` : ''
  return `[comment on ${c.screen} › ${label} (${loc})]${src}`
}

export function sendComment(c: Comment, text: string) {
  sendPrompt({ text, ref: commentRef(c), commentId: c.id })
}

export function replyComment(id: string, text: string, send: boolean) {
  const c = S().comments.find((x) => x.id === id)
  if (!c || !text.trim()) return
  setComments((cs) => cs.map((x) => (x.id === id ? { ...x, resolved: false, replies: [...x.replies, { author: 'you', text: text.trim(), at: Date.now() }] } : x)))
  if (send) sendComment(c, text.trim())
}

export function resolveComment(id: string, resolved = true) {
  setComments((cs) => cs.map((x) => (x.id === id ? { ...x, resolved } : x)))
  if (resolved && S().openComment === id) store.set({ openComment: null })
}

export function deleteComment(id: string) {
  setComments((cs) => cs.filter((x) => x.id !== id))
  if (S().openComment === id) store.set({ openComment: null })
}

// ---------- selection ----------

export function selectNode(key: string | null) {
  const s = S()
  store.set({ selected: key })
  if (!key) return
  const node = findNode(s.doc, key)
  const screen = s.doc.screens.find((x) => x.name === key.split('/')[0])
  const file = node?.file ?? screen?.file
  const line = node?.line ?? screen?.line
  if (file && line) store.set({ activeFile: file, jumpLine: { file, line, v: Date.now() } })
}

// ---------- boot ----------

let booted = false
export async function boot() {
  if (booted) return
  booted = true
  EventsOn('files:changed', (ev: { changed: Record<string, string>; removed: string[] | null; by: string }) => {
    const files = { ...S().files, ...ev.changed }
    for (const r of ev.removed ?? []) delete files[r]
    applyFiles(files, true)
  })
  EventsOn('agent:status', (st: AgentStatus) => {
    const prev = S().agent
    store.set({ agent: st })
    if (st.state === 'error' && st.message) {
      sys(`${st.name ?? 'Agent'}: ${st.message}`, 'error')
      if (S().busy) endTurn(undefined, undefined)
    }
    if (st.state === 'connected' && prev.state !== 'connected') sys(`Connected to ${st.name}.`)
  })
  EventsOn('agent:update', handleUpdate)
  EventsOn('agent:turn', (ev: { state: string; stopReason?: string; error?: string }) => {
    if (ev.state === 'end') endTurn(ev.stopReason, ev.error)
  })
  EventsOn('agent:permission', (req: { id: string; toolCall: any; options: PermOption[] }) => {
    setChat((c) => [...c, { kind: 'permission', id: req.id, title: req.toolCall?.title ?? 'Tool call', options: req.options }])
    store.set({ rightTab: 'chat' })
  })
  EventsOn('agent:permission:done', (id: string) => {
    setChat((c) => c.map((x) => (x.kind === 'permission' && x.id === id && !x.chosen ? { ...x, chosen: 'Cancelled' } : x)))
  })
  EventsOn('agent:log', (line: string) => {
    store.set((s) => ({ logs: [...s.logs.slice(-300), line] }))
  })
  const settings = (await Go.GetSettings()) as any
  store.set({ settings, agent: (await Go.AgentState()) as any })
}

export async function saveAgents(agents: any[]) {
  store.set({ settings: (await Go.SaveAgents(agents)) as any })
}

export async function setAutoApprove(v: boolean) {
  store.set({ settings: (await Go.SetAutoApprove(v)) as any })
}
