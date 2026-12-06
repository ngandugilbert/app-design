import { useSyncExternalStore } from 'react'
import { buildDoc, Doc } from '../engine/doc'

export interface AgentConfig {
  id: string
  name: string
  command: string
  args: string[]
  env?: Record<string, string>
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
}

export interface PermOption {
  optionId: string
  name: string
  kind: string
}

export type ChatItem =
  | { kind: 'user'; id: string; text: string; ref?: string; commentId?: string; images?: string[] }
  | { kind: 'agent'; id: string; text: string }
  | { kind: 'thought'; id: string; text: string }
  | { kind: 'tool'; id: string; title: string; status: string; toolKind?: string; paths?: string[] }
  | { kind: 'plan'; id: string; entries: { content: string; status: string }[] }
  | { kind: 'permission'; id: string; title: string; options: PermOption[]; chosen?: string }
  | { kind: 'system'; id: string; text: string; level?: 'error' | 'info' }

export interface CommentReply {
  author: 'you' | 'agent'
  text: string
  at: number
}

export interface Comment {
  id: string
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

export interface Queued {
  text: string
  ref?: string
  commentId?: string
  images?: string[]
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
  showSettings: boolean
  showHelp: boolean
  changedKeys: { keys: string[]; v: number }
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
  showHelp: false,
  changedKeys: { keys: [], v: 0 },
})

export function useStore<U>(sel: (s: State) => U): U {
  return useSyncExternalStore(store.sub, () => sel(store.get()))
}

let seq = 0
export const uid = (p = 'id') => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`
