import { useSyncExternalStore } from 'react'
import type { Size } from '../engine/device'
import { buildDoc, Doc } from '../engine/doc'

export interface AgentConfig {
  id: string
  name: string
  command: string
  args: string[]
  env?: Record<string, string>
  model?: string // preferred model id ('' = the agent's default)
  models?: ModelInfo[] // what the agent offered last time
}

export interface ModelInfo {
  id: string
  name: string
  description?: string
}

export interface Settings {
  agents: AgentConfig[]
  recent: string[]
  autoApprove: boolean
  lastAgent: string
}

export interface AgentStatus {
  state: 'idle' | 'connecting' | 'auth' | 'connected' | 'error'
  agentId?: string
  name?: string
  message?: string
  authMethods?: { id: string; name: string; description?: string }[]
  images?: boolean
  model?: string
  models?: ModelInfo[]
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  current: string
  latest?: string
  name?: string
  notes?: string
  url?: string
  date?: string
  size?: number
  progress: number
  error?: string
  message?: string
  checkedAt?: number
  skipped: boolean
  autoCheck: boolean
  dev: boolean
  installError?: string
}

/** An update worth telling the user about (not skipped, not a dev build). */
export const updateWaiting = (u: UpdateStatus | null) => !!u && !u.skipped && (u.state === 'available' || u.state === 'downloading' || u.state === 'ready')

export interface Account {
  signedIn: boolean
  email: string
}

export interface CloudStatus {
  dir: string
  state: 'local' | 'syncing' | 'synced' | 'offline' | 'error'
  message: string
  syncedAt: number
  conflicts?: string[] | null
  skipped?: string[] | null
}

export interface PermOption {
  optionId: string
  name: string
  kind: string
}

/** A user file attached to a prompt (saved to the project's references/ folder on send). */
export interface FileInfo {
  name: string
  mime: string
  size: number
  kind: 'image' | 'text' | 'doc'
  data?: string // data URL, dropped after saving
  text?: string // text files: contents to inline in the prompt
  path?: string // project-relative path once saved
}

/** An attachment: a snapshot of a canvas element, or a user file. */
export interface Attachment {
  id: string
  file?: FileInfo
  src?: string // image data URL (undefined while capturing / if capture failed)
  label: string // e.g. `Home › item "Riverside loop"`
  ref?: string // text context for the agent (file:line + source)
  key?: string // canvas node key, for element snapshots
  pending?: boolean
}

export type ChatItem =
  | {
      kind: 'user'
      id: string
      text: string
      ref?: string
      commentId?: string // legacy single-comment prompts
      comments?: { id: string; n: number; label: string; text: string }[] // batch of comments sent together
      attachments?: Attachment[]
      images?: string[]
      skills?: string[] // skills attached to this message
      auto?: boolean // sent automatically by the app (issue auto-fix)
      issues?: IssueRef[]
    }
  | { kind: 'agent'; id: string; text: string }
  | { kind: 'thought'; id: string; text: string }
  | { kind: 'tool'; id: string; title: string; status: string; toolKind?: string; paths?: string[]; input?: Record<string, unknown> }
  | { kind: 'plan'; id: string; entries: { content: string; status: string }[] }
  | { kind: 'permission'; id: string; title: string; options: PermOption[]; chosen?: string }
  | { kind: 'system'; id: string; text: string; level?: 'error' | 'info' }

export interface CommentReply {
  author: 'you' | 'agent'
  text: string
  at: number
  sent?: boolean // your follow-ups: false until delivered in a batch
}

/**
 * A pinned comment. New comments and follow-up replies are drafts until the
 * user sends all pending comments to the agent in one batch.
 */
export interface Comment {
  id: string
  n: number // stable number shown on the pin and used as [C<n>] with the agent
  sent: boolean // whether `text` has been delivered
  screen: string
  key: string // node key at creation
  label: string // node label at creation
  file: string
  line: number
  fx: number // position relative to the element (0..1)
  fy: number
  sx: number // fallback position relative to the screen (px)
  sy: number
  text: string
  at: number
  replies: CommentReply[]
  resolved: boolean
  status?: 'queued' | 'working' | 'done'
}

/** Unsent messages of a comment (the comment itself and/or follow-ups). */
export function unsent(c: Comment): string[] {
  const out = c.sent ? [] : [c.text]
  for (const r of c.replies) if (r.author === 'you' && r.sent === false) out.push(r.text)
  return out
}

export interface IssueRef {
  file: string
  line: number
  msg: string
  level: 'error' | 'warning'
  src?: string
}

export interface Queued {
  text: string // what the agent receives after attachments/refs
  display?: string // what the chat shows (defaults to text)
  ref?: string
  comments?: { id: string; n: number; label: string; text: string }[]
  attachments?: Attachment[]
  auto?: boolean
  issues?: IssueRef[]
  skills?: { name: string; body: string }[]
  /** Issue keys that existed before the agent's work began (so only new ones count as introduced). */
  baseline?: string[]
  fixRound?: number
  /** This turn is a design review of these screens. */
  reviewOf?: string[]
  /** Screens to review once this (fix) turn ends cleanly. */
  pendingReview?: string[]
}

export type Tool = 'select' | 'comment' | 'play'

export interface State {
  project: { dir: string; name: string } | null
  files: Record<string, string>
  doc: Doc
  tool: Tool
  selected: string | null
  agent: AgentStatus
  settings: Settings | null
  chat: ChatItem[]
  busy: boolean
  activity: string
  queue: Queued[]
  comments: Comment[]
  openComment: string | null
  draft: { screen: string; key: string; fx: number; fy: number; sx: number; sy: number } | null
  codeOpen: boolean
  activeFile: string
  jumpLine: { file: string; line: number; v: number } | null
  rightTab: 'chat' | 'comments'
  logs: string[]
  focus: { screen: string; v: number } | null
  /** Settings window: closed, or open (on a section). */
  showSettings: boolean | 'general' | 'agents' | 'outside' | 'updates' | 'log'
  update: UpdateStatus | null
  showHelp: boolean
  changedKeys: { keys: string[]; v: number }
  attachments: Attachment[] // composer attachments
  streaming: Record<string, number> // file → lines written so far (live agent writes)
  showStyle: null | 'new' | 'edit'
  /** One-shot style note for the next prompt: the agent should pick a style, or keep the user's. */
  stylePending: null | 'agent' | 'user'
  /** Canvas positions of frames (screen name or '@ds'), in world px. */
  positions: Record<string, { x: number; y: number }>
  /** Viewport of each website / desktop screen frame (phones are fixed). */
  sizes: Record<string, Size>
  /** Show every website / desktop screen at several widths side by side. */
  allSizes: boolean
  leftOpen: boolean
  rightOpen: boolean
  /** Automatically ask the agent to fix issues its turn introduced. */
  autoFix: boolean
  /** After a turn changes screens, have the agent judge them against the quality bar and fix weak spots. */
  designReview: boolean
  /** Frame the agent just looked at via the view tools (for a canvas indicator). */
  peek: { target: string; v: number } | null
  skills: SkillInfo[]
  /** Skills attached to the next message in the composer. */
  skillAttach: { name: string; body: string }[]
  showSkills: string | null // open library at this skill ('' = list)
  account: Account
  showAccount: boolean
  /** A prompt typed before an agent was ready; saved in the project until sent. */
  pending: { text: string; attachments: Attachment[] } | null
  /** Sync state by project folder. */
  cloud: Record<string, CloudStatus>
  /** Labels of the next undo and redo steps (null when there is none). */
  history: { undo: string | null; redo: string | null }
  /** Short-lived notice on the canvas, e.g. "Undid: Move Home". */
  toast: { text: string; v: number } | null
}

export interface SkillInfo {
  name: string
  description: string
  body: string
  content: string
  source: 'builtin' | 'project'
  overrides: boolean
  enabled: boolean
  path: string
}

const pref = (k: string, d: boolean) => {
  try {
    const v = localStorage.getItem('appdesign.' + k)
    return v === null ? d : v === '1'
  } catch {
    return d
  }
}
export const savePref = (k: string, v: boolean) => {
  try {
    localStorage.setItem('appdesign.' + k, v ? '1' : '0')
  } catch {}
}

type Listener = () => void

function createStore<T>(init: T) {
  let s = init
  const ls = new Set<Listener>()
  return {
    get: () => s,
    set(p: Partial<T> | ((s: T) => Partial<T>)) {
      const patch = typeof p === 'function' ? (p as (s: T) => Partial<T>)(s) : p
      s = { ...s, ...patch }
      ls.forEach((l) => l())
    },
    sub(l: Listener) {
      ls.add(l)
      return () => {
        ls.delete(l)
      }
    },
  }
}

export const store = createStore<State>({
  project: null,
  files: {},
  doc: buildDoc({}),
  tool: 'select',
  selected: null,
  agent: { state: 'idle' },
  settings: null,
  chat: [],
  busy: false,
  activity: '',
  queue: [],
  comments: [],
  openComment: null,
  draft: null,
  codeOpen: false,
  activeFile: 'app.ui',
  jumpLine: null,
  rightTab: 'chat',
  logs: [],
  focus: null,
  showSettings: false,
  update: null,
  showHelp: false,
  changedKeys: { keys: [], v: 0 },
  attachments: [],
  streaming: {},
  showStyle: null,
  stylePending: null,
  positions: {},
  sizes: {},
  allSizes: pref('allsizes', false),
  leftOpen: pref('left', true),
  rightOpen: pref('right', true),
  autoFix: pref('autofix', true),
  designReview: pref('review', true),
  peek: null,
  skills: [],
  skillAttach: [],
  showSkills: null,
  account: { signedIn: false, email: '' },
  showAccount: false,
  pending: null,
  cloud: {},
  history: { undo: null, redo: null },
  toast: null,
})

const sameList = (a?: string[] | null, b?: string[] | null) => (a ?? []).join('\n') === (b ?? []).join('\n')

/** Records a project's sync status, leaving the store alone if nothing changed. */
export function setStatus(st: CloudStatus) {
  const prev = store.get().cloud[st.dir]
  if (prev && prev.state === st.state && prev.message === st.message && prev.syncedAt === st.syncedAt && sameList(prev.skipped, st.skipped) && sameList(prev.conflicts, st.conflicts)) return
  store.set((s) => ({ cloud: { ...s.cloud, [st.dir]: st } }))
}

export function useStore<U>(sel: (s: State) => U): U {
  return useSyncExternalStore(store.sub, () => sel(store.get()))
}

let seq = 0
export const uid = (p = 'id') => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`
