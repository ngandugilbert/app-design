import * as Go from '../../bindings/app-design/app'
import { EventsOff, EventsOn, errText } from '../wails'
import { Device, guessDevice, isDevice, isPhone, Size } from '../engine/device'
import { buildDoc, collectSigs, describeKey, DS } from '../engine/doc'
import { applyStyle, StyleChoice, withDevice } from '../ui/styles'
import * as History from './history'
import { formatPick, pickSkills } from './skillRouter'
import { render as renderShot, renderAt, snapshot } from './snapshot'
import { AgentStatus, Attachment, ChatItem, CloudStatus, Comment, IssueRef, PermOption, Queued, savePref, setStatus, store, uid, unsent, UpdateStatus } from './store'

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

/** Comments, chat and canvas layout saved in the project's .appdesign folder. */
async function loadComments(): Promise<Comment[]> {
  try {
    const comments: Comment[] = JSON.parse((await Go.LoadMeta('comments.json')) || '[]')
    // migrate comments saved before batching existed
    return comments.map((c, i) => ({
      ...c,
      n: c.n ?? i + 1,
      sent: c.sent ?? true,
      status: c.status === 'working' || c.status === 'queued' ? undefined : c.status,
    }))
  } catch {
    return []
  }
}

async function loadChat(): Promise<ChatItem[]> {
  try {
    const chat: ChatItem[] = JSON.parse((await Go.LoadMeta('chat.json')) || '[]')
    return chat.map((c) => (c.kind === 'permission' && !c.chosen ? { ...c, chosen: '(expired)' } : c))
  } catch {
    return []
  }
}

async function loadSizes(): Promise<Record<string, Size>> {
  try {
    return JSON.parse((await Go.LoadMeta('sizes.json')) || '{}')
  } catch {
    return {}
  }
}

async function loadPositions(): Promise<Record<string, { x: number; y: number }>> {
  try {
    return JSON.parse((await Go.LoadMeta('layout.json')) || '{}')
  } catch {
    return {}
  }
}

/**
 * Reloads what a cloud sync just changed on disk (.ui files are picked up by
 * the file watcher). Pending saves are dropped so they don't undo the pull.
 */
export async function reloadPulled(files: string[]) {
  const has = (name: string) => files.includes('.appdesign/' + name)
  if ((has('comments.json') || has('chat.json')) && !S().busy) {
    window.clearTimeout(saveTimer)
    const [comments, chat] = await Promise.all([loadComments(), loadChat()])
    store.set({ comments, chat })
  }
  if (has('layout.json')) {
    window.clearTimeout(layoutTimer)
    store.set({ positions: await loadPositions() })
  }
  if (has('sizes.json')) {
    window.clearTimeout(sizesTimer)
    store.set({ sizes: await loadSizes() })
  }
  if (files.some((f) => f.startsWith('.appdesign/skills'))) refreshSkills()
}

export function note(text: string, level: 'error' | 'info' = 'info') {
  sys(text, level)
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
//
// `disk` is what's saved. `previews` overlay live agent work that isn't saved
// yet: a ```ui file.ui block being streamed in the agent's reply, or an edit
// tool call whose diff we already know. The canvas renders disk + previews.

let prevSigs: Map<string, string> | null = null
let disk: Record<string, string> = {}
const previews = new Map<string, { content: string; src: string }>()

// ---------- undo / redo ----------

History.setFileSource(() => disk)
History.setAdapter({
  readFiles: (names) => Object.fromEntries(names.map((n) => [n, disk[n] ?? null])),
  async writeFiles(v) {
    const next = { ...disk }
    for (const [n, c] of Object.entries(v)) {
      if (c === null) delete next[n]
      else next[n] = c
      previews.delete(n)
    }
    disk = next
    render(true)
    for (const [n, c] of Object.entries(v)) {
      try {
        if (c !== null) await Go.WriteFile(n, c)
        else await Go.DeleteFile(n).catch(() => {}) // already gone is fine
      } catch (e) {
        sys(`Could not restore ${n}: ${errText(e)}`, 'error')
      }
    }
  },
  readPositions: (names) => Object.fromEntries(names.map((n) => [n, S().positions[n] ?? null])),
  writePositions(v) {
    const next = { ...S().positions }
    for (const [n, p] of Object.entries(v)) {
      if (p === null) delete next[n]
      else next[n] = p
    }
    store.set({ positions: next })
    saveLayoutSoon()
  },
  readSizes: (names) => Object.fromEntries(names.map((n) => [n, S().sizes[n] ?? null])),
  writeSizes(v) {
    const next = { ...S().sizes }
    for (const [n, z] of Object.entries(v)) {
      if (z === null) delete next[n]
      else next[n] = z
    }
    store.set({ sizes: next })
    saveSizesSoon()
  },
  readComments: (ids) => {
    const cs = S().comments
    return Object.fromEntries(ids.map((id) => {
      const i = cs.findIndex((c) => c.id === id)
      return [id, { c: i >= 0 ? cs[i] : null, i: i >= 0 ? i : cs.length }]
    }))
  },
  writeComments(v) {
    setComments((cs) => {
      let out = [...cs]
      // inserts in original order so indices line up
      for (const [id, { c, i }] of Object.entries(v).sort((a, b) => a[1].i - b[1].i)) {
        const at = out.findIndex((x) => x.id === id)
        if (c === null) {
          if (at >= 0) out.splice(at, 1)
        } else if (at >= 0) out[at] = c
        else out.splice(Math.min(i, out.length), 0, c)
      }
      return out
    })
    const open = S().openComment
    if (open && !S().comments.some((c) => c.id === open && !c.resolved)) store.set({ openComment: null })
  },
})

/** Records a design file change for undo (an agent turn is recorded as a whole). */
function recordFiles(label: string, names: string[], key?: string) {
  if (History.inTurn() || History.isPaused()) return
  History.record(label, { files: Object.fromEntries(names.map((n) => [n, disk[n] ?? null])) }, key)
}

/** Records comments about to change for undo. */
function recordComments(label: string, ids: string[]) {
  const cs = S().comments
  History.record(label, {
    comments: Object.fromEntries(ids.map((id) => {
      const i = cs.findIndex((c) => c.id === id)
      return [id, { c: i >= 0 ? cs[i] : null, i: i >= 0 ? i : cs.length }]
    })),
  })
}

export const undo = History.undo
export const redo = History.redo

function render(flash: boolean) {
  const files = { ...disk }
  previews.forEach((p, name) => (files[name] = p.content))
  applyFiles(files, flash)
}

let renderTimer: number | undefined
function renderSoon() {
  if (renderTimer !== undefined) return
  renderTimer = window.setTimeout(() => {
    renderTimer = undefined
    render(true)
  }, 60)
}

/** Maps an absolute or relative path from the agent to a project file name. */
function relName(path: string): string {
  let p = path.replace(/\\/g, '/')
  const dir = S().project?.dir.replace(/\\/g, '/')
  if (dir && p.toLowerCase().startsWith(dir.toLowerCase() + '/')) p = p.slice(dir.length + 1)
  return p.replace(/^\.\//, '')
}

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
  writeIssuesFile()
}

export interface OpenOptions {
  agentId?: string // connect this agent instead of the last used one
  firstPrompt?: string // send once the agent is connected (and the style is settled)
  firstAttachments?: Attachment[]
  pickStyle?: boolean // new projects: show the style picker (default: agent chooses from the prompt)
  device?: Device // new projects: the platform to design for
  external?: boolean // opened by an agent outside the app: no prompts, no in-app agent, errors are thrown
}

// A project's first message waits until an agent is connected and no style
// picker is open. It is saved in the project, so a failed connection, a restart
// or going home doesn't lose it.

function setPending(pending: { text: string; attachments: Attachment[] } | null) {
  store.set({ pending })
  return Go.SaveMeta('pending.json', pending ? JSON.stringify(pending) : '')
}

async function loadPending(): Promise<{ text: string; attachments: Attachment[] } | null> {
  try {
    const p = JSON.parse((await Go.LoadMeta('pending.json')) || 'null')
    return p?.text ? { text: p.text, attachments: p.attachments ?? [] } : null
  } catch {
    return null
  }
}

function flushFirstPrompt() {
  const s = S()
  if (!s.pending || s.agent.state !== 'connected' || s.showStyle || s.busy) return
  const q = s.pending
  setPending(null)
  sendPrompt(q)
}

export function discardPending() {
  setPending(null)
}

/** Tries the agent again, e.g. after installing what it needs. */
export function reconnect() {
  const id = S().agent.agentId || S().settings?.lastAgent || S().settings?.agents[0]?.id
  if (id) connectAgent(id)
}

/** Writes anything still waiting on a save timer to the project it belongs to. */
async function flushSaves() {
  window.clearTimeout(saveTimer)
  window.clearTimeout(layoutTimer)
  window.clearTimeout(sizesTimer)
  const s = S()
  if (!s.project) return
  await Promise.all([
    Go.SaveMeta('sizes.json', JSON.stringify(s.sizes)),
    Go.SaveMeta('comments.json', JSON.stringify(s.comments, null, 1)),
    Go.SaveMeta('chat.json', JSON.stringify(s.chat.slice(-400))),
    Go.SaveMeta('layout.json', JSON.stringify(s.positions)),
  ]).catch(() => {})
}

/** Asks before abandoning an agent turn. */
const canLeave = () => !S().busy || confirm('The agent is still working. Leave and stop it?')

/** Drops everything that belongs to the project being left. */
function resetSession() {
  window.clearTimeout(saveTimer)
  window.clearTimeout(layoutTimer)
  window.clearTimeout(sizesTimer)
  window.clearTimeout(issuesTimer)
  window.clearTimeout(renderTimer)
  renderTimer = undefined
  turn = null
  platformNoted = null
  prevSigs = null
  disk = {}
  previews.clear()
  savedFences.clear()
  focusedFences.clear()
  lastIssuesText = ''
  History.clearHistory()
  store.set({
    pending: null, toast: null,
    chat: [], comments: [], queue: [], busy: false, activity: '', agent: { state: 'idle' }, tool: 'select',
    selected: null, openComment: null, draft: null, codeOpen: false, jumpLine: null, focus: null, peek: null,
    attachments: [], skillAttach: [], streaming: {}, positions: {}, sizes: {}, showStyle: null, showSkills: null,
    showSettings: false, showHelp: false, stylePending: null,
  })
}

/** Closes the project and returns to the start page. */
export async function goHome() {
  if (!S().project || !canLeave()) return
  await flushSaves()
  await Go.CloseProject()
  resetSession()
  store.set({ project: null, files: {}, doc: buildDoc({}), skills: [] })
  Go.SyncNow()
}

export async function openProject(dir?: string, opts: OpenOptions = {}) {
  try {
    const target = dir ?? (await Go.PickProjectDir())
    if (!target || (!opts.external && !canLeave())) return
    await flushSaves()
    const info = await Go.OpenProject(target)
    if (!info) return // OpenProject returns an error rather than nothing; this satisfies the types
    resetSession()
    const [comments, chat, positions, sizes] = await Promise.all([loadComments(), loadChat(), loadPositions(), loadSizes()])
    let style: { mode?: string; pending?: boolean } = {}
    try {
      style = JSON.parse((await Go.LoadMeta('style.json')) || '{}')
    } catch {}
    store.set({
      project: { dir: info.dir, name: info.name }, comments, chat, selected: null, queue: [], busy: false, agent: { state: 'idle' },
      activeFile: 'app.ui', attachments: [], streaming: {}, positions, sizes,
      showStyle: info.created ? 'new' : null,
      stylePending: style.pending ? (style.mode === 'agent' ? 'agent' : 'user') : null,
    })
    disk = { ...info.files } as Record<string, string>
    previews.clear()
    if (info.created && opts.device && disk['app.ui'] !== undefined) {
      const appUi = withDevice(disk['app.ui'], opts.device)
      disk = { ...disk, 'app.ui': appUi }
      await Go.WriteFile('app.ui', appUi)
    }
    render(false)
    refreshSkills()
    // Pull anything newer from the account now that the project is on screen.
    Go.CloudStatus(info.dir).then((st) => setStatus(st as CloudStatus))
    Go.SyncNow()
    const text = opts.firstPrompt?.trim()
    if (text) {
      const attachments = opts.firstAttachments ?? []
      await saveFiles(attachments)
      await setPending({ text, attachments })
    } else store.set({ pending: await loadPending() })
    if (info.created && opts.firstPrompt && !opts.pickStyle) {
      // the agent picks a palette and fonts that fit the description
      store.set({ showStyle: null, stylePending: 'agent' })
      Go.SaveMeta('style.json', JSON.stringify({ mode: 'agent', pending: true }))
    }
    if (opts.external) {
      // the outside agent designs it, so no style picker and no in-app agent
      store.set({ showStyle: null })
      return
    }
    const agentId = opts.agentId || S().settings?.lastAgent
    if (agentId) connectAgent(agentId)
  } catch (e) {
    if (opts.external) throw e
    alert(errText(e))
  }
}

/** Saves a design file. `label` names the undo step (edits to one file in a row merge into one). */
export async function saveFile(name: string, content: string, flash = false, label?: string) {
  if (disk[name] !== content) recordFiles(label ?? `Edit ${name}`, [name], label ? undefined : 'edit:' + name)
  disk = { ...disk, [name]: content }
  previews.delete(name)
  render(flash)
  try {
    await Go.WriteFile(name, content)
  } catch (e) {
    sys(`Could not save ${name}: ${errText(e)}`, 'error')
  }
}

export async function deleteFile(name: string) {
  recordFiles(`Delete ${name}`, [name])
  await Go.DeleteFile(name)
  disk = { ...disk }
  delete disk[name]
  previews.delete(name)
  render(false)
}

// ---------- live agent writes ----------

// A file block in the agent's reply: ```ui home.ui  (or ```home.ui)
const FENCE = /(^|\n)[ \t]*```(?:ui[ \t]+)?([\w./\\-]+\.ui)[ \t]*\r?\n/g
const savedFences = new Set<string>()
const focusedFences = new Set<string>()

function processFences(itemId: string, text: string) {
  const live: Record<string, number> = {}
  FENCE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = FENCE.exec(text))) {
    const name = relName(m[2])
    const start = m.index + m[0].length
    const fid = `${itemId}:${m.index}`
    const close = text.indexOf('\n```', start - 1)
    if (close >= 0) {
      if (!savedFences.has(fid)) {
        savedFences.add(fid)
        const body = text.slice(start, Math.max(start, close + 1))
        saveFile(name, body, true)
      }
      FENCE.lastIndex = close + 4
      continue
    }
    // still streaming: render every complete line
    const body = text.slice(start)
    const partial = body.slice(0, body.lastIndexOf('\n') + 1)
    previews.set(name, { content: partial, src: fid })
    live[name] = partial.split('\n').length - 1
    if (!focusedFences.has(fid)) {
      const screen = S().doc.screens.find((s) => s.file === name)
      if (screen) {
        focusedFences.add(fid)
        store.set({ focus: { screen: screen.name, v: Date.now() } })
      }
    }
    renderSoon()
    break
  }
  const prev = S().streaming
  if (Object.keys(prev).length || Object.keys(live).length) store.set({ streaming: live })
}

/** Unsaved previews when a turn ends: keep a completed reply's last block, drop the rest. */
function settlePreviews(keepFences: boolean) {
  for (const [name, p] of [...previews]) {
    if (keepFences && !p.src.startsWith('tool:') && p.content.trim()) saveFile(name, p.content, true)
    else previews.delete(name)
  }
  store.set({ streaming: {} })
  render(true)
}

/** Shows an edit tool call's diff on the canvas before the write lands. */
function previewToolDiff(u: any) {
  const content = u.content as any[] | undefined
  if (!Array.isArray(content)) return
  for (const c of content) {
    if (c?.type !== 'diff' || typeof c.path !== 'string' || !c.path.endsWith('.ui') || typeof c.newText !== 'string') continue
    const name = relName(c.path)
    const base = disk[name] ?? ''
    let next: string | undefined
    if (!c.oldText) next = c.newText
    else if (base.includes(c.oldText)) next = base.replace(c.oldText, c.newText)
    if (next === undefined) continue
    previews.set(name, { content: next, src: 'tool:' + u.toolCallId })
    renderSoon()
  }
}

function dropToolPreviews(toolCallId: string) {
  let changed = false
  for (const [name, p] of [...previews]) {
    if (p.src === 'tool:' + toolCallId) {
      previews.delete(name)
      changed = true
    }
  }
  if (changed) renderSoon()
}

// ---------- attachments ----------

export async function attachElement(key: string, add: boolean) {
  const s = S()
  if (s.attachments.some((a) => a.key === key)) return
  const { label, ref } = describeKey(s.doc, key)
  const att: Attachment = { id: uid('a'), key, label, ref, pending: true }
  const keep = add ? s.attachments : s.attachments.filter((a) => !a.key)
  store.set({ attachments: [...keep, att] })
  const src = await snapshot(key)
  store.set((st) => ({ attachments: st.attachments.map((a) => (a.id === att.id ? { ...a, src, pending: false } : a)) }))
}

export function addAttachments(atts: Attachment[]) {
  if (atts.length) store.set((s) => ({ attachments: [...s.attachments, ...atts] }))
}

export function removeAttachment(id: string) {
  store.set((s) => {
    const gone = s.attachments.find((a) => a.id === id)
    return { attachments: s.attachments.filter((a) => a.id !== id), selected: gone?.key && gone.key === s.selected ? null : s.selected }
  })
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
    sys(`Sign-in failed: ${errText(e)}`, 'error')
  }
}

export function disconnectAgent() {
  Go.DisconnectAgent()
}

export async function newChat() {
  await Go.NewChat()
  skillsSent = new Set()
  setChat(() => [])
  store.set({ queue: [] })
}

interface Turn {
  startIndex: number
  commentIds: string[]
  baseline: Set<string> // issue keys present before the agent started working
  fixRound: number
  auto: boolean
  before: Record<string, string> // design files as they were when the turn began
  reviewOf?: string[]
  pendingReview?: string[]
}
let turn: Turn | null = null
/** Platform the agent was last told about (its instructions are written for it at connect time). */
let platformNoted: Device | null = null
/** Skills whose full text the agent's current session has already received. */
let skillsSent = new Set<string>()

// ---------- design issues ----------

/** Max automatic fix turns after a change before handing back to the user. */
const MAX_FIX_ROUNDS = 3

// Line numbers shift as files change, so identify an issue by file + message + source text.
const issueKey = (e: IssueRef) => `${e.file}|${e.msg}|${e.src ?? ''}`
const currentIssues = (): IssueRef[] => S().doc.errors.map((e) => ({ file: e.file, line: e.line, msg: e.msg, level: e.level ?? 'error', src: e.src }))

function formatIssues(list: IssueRef[]): string {
  return list.map((e) => `- ${e.level.toUpperCase()} ${e.file}:${e.line} ${e.msg}${e.src ? `\n  > ${e.src}` : ''}`).join('\n')
}

function fixPrompt(list: IssueRef[], introduced: boolean): string {
  const errs = list.filter((e) => e.level === 'error').length
  const head = introduced
    ? `Your last change introduced ${list.length} problem${list.length === 1 ? '' : 's'} in the design (${errs} error${errs === 1 ? '' : 's'}). Fix every one now.`
    : `The design has ${list.length} problem${list.length === 1 ? '' : 's'} (${errs} error${errs === 1 ? '' : 's'}). Fix every one now.`
  return [
    head,
    'Errors break rendering; warnings render but are wrong (unknown icon/color/flag, broken link). Use valid UIL from the language reference.',
    '',
    formatIssues(list),
    '',
    "Only fix these, don't redesign anything else. The live list is in .appdesign/issues.txt; re-read it after editing to confirm it says \"No issues\".",
  ].join('\n')
}

/** Asks the agent to fix every current issue (Issues panel button). */
export function fixAllIssues() {
  const list = currentIssues()
  if (!list.length) return
  sendPrompt({
    text: fixPrompt(list, false),
    display: `Fix ${list.length} issue${list.length === 1 ? '' : 's'}`,
    auto: true,
    issues: list,
  })
}

export function setAutoFix(v: boolean) {
  store.set({ autoFix: v })
  savePref('autofix', v)
}

export function setDesignReview(v: boolean) {
  store.set({ designReview: v })
  savePref('review', v)
}

/** Screens defined in files that differ from `before`. */
function changedScreens(before: Record<string, string>): string[] {
  const files = new Set([...Object.keys(before), ...Object.keys(disk)].filter((f) => before[f] !== disk[f]))
  return [...new Set(S().doc.screens.filter((sc) => files.has(sc.file)).map((sc) => sc.name))]
}

const MAX_REVIEWED = 6

function reviewPrompt(screens: string[]): string {
  const d = S().doc.device
  const wide = !isPhone(d)
  return [
    `Design review. Act as a demanding design director and judge the screens you just made or changed: ${screens.join(', ')}.`,
    'Use the quality bar and scoring table from the design-quality skill.',
    '',
    `1. view_screen each one${wide ? ' (also at width=390 to check the small layout)' : ''}. Judge the render, not the source.`,
    '2. Score each 1-5 on hierarchy, rhythm, typography, color, character and platform fit. Be honest: generic, template-looking work is a 2 on character.',
    '3. Fix everything below 4 with targeted edits. Keep the content, the flow and the theme the user picked; improve how it is composed, set and colored.',
    '4. View the fixed screens again.',
    '',
    'End your reply with one line per screen: `Score Home 4.5 (hierarchy 5, rhythm 4, type 5, color 4, character 5, platform 4)`. If every screen already scores 4 or more everywhere, change nothing and just report the scores.',
  ].join('\n')
}

// Keep .appdesign/issues.txt current so the agent can check its own work mid-turn.
let issuesTimer: number | undefined
let lastIssuesText = ''
function writeIssuesFile() {
  window.clearTimeout(issuesTimer)
  issuesTimer = window.setTimeout(() => {
    if (!S().project) return
    // judge saved files only; previews can be half-written
    const errs = previews.size ? buildDoc(disk).errors : S().doc.errors
    const list = errs.map((e) => ({ file: e.file, line: e.line, msg: e.msg, level: e.level ?? 'error', src: e.src }) as IssueRef)
    const text = list.length
      ? `${list.length} issue${list.length === 1 ? '' : 's'} (updated ${new Date().toLocaleTimeString()}):\n${formatIssues(list)}\n`
      : 'No issues.\n'
    const body = text.replace(/\(updated [^)]*\)/, '')
    if (body === lastIssuesText) return
    lastIssuesText = body
    Go.SaveMeta('issues.txt', text)
  }, 200)
}

export function sendPrompt(q: Queued): boolean {
  const s = S()
  if (s.agent.state !== 'connected') {
    sys('Connect an agent first (left sidebar).', 'error')
    return false
  }
  if (s.busy) {
    store.set({ queue: [...s.queue, q] })
    q.comments?.forEach((c) => setCommentStatus(c.id, 'queued'))
    return true
  }
  startTurn(q)
  return true
}

function buildPromptText(q: Queued): string {
  const s = S()
  const parts: string[] = []
  q.attachments?.forEach((a, i) => {
    const f = a.file
    if (f) {
      const where = f.path ? `saved at ${f.path}` : 'could not be saved'
      if (f.kind === 'image') parts.push(`[Image ${i + 1}: ${f.name}, ${where}]`)
      else if (f.kind === 'text' && f.text !== undefined) {
        const body = f.text.length > 60000 ? f.text.slice(0, 60000) + '\n…(truncated, read the file for the rest)' : f.text
        parts.push(`[File ${i + 1}: ${f.name}, ${where}]\n\`\`\`\n${body}\n\`\`\``)
      } else parts.push(`[File ${i + 1}: ${f.name} (${f.mime || 'file'}, ${Math.max(1, Math.round(f.size / 1024))} KB), ${where}; open it with your file tools]`)
      return
    }
    const [loc, ...src] = (a.ref ?? '').split('\n')
    parts.push(`[Image ${i + 1}: ${a.label}${loc ? ` (${loc})` : ''}]${src.length ? '\n' + src.join('\n') : ''}`)
  })
  for (const sk of q.skills ?? []) parts.push(`[skill: ${sk.name}: the user attached this guide; follow it for this request]
${sk.body.trim()}
[/skill]`)
  if (!q.auto || q.reviewOf) {
    const pick = q.reviewOf
      ? pickSkills('review', s.skills.filter((x) => x.name === 'design-quality'), s.doc.device, s.doc.screens.length, skillsSent)
      : pickSkills(q.text, s.skills, s.doc.device, s.doc.screens.length, skillsSent, q.skills?.map((x) => x.name))
    const t = formatPick(pick)
    if (t) parts.push(t)
  }
  if (q.ref) parts.push(q.ref)
  if (platformNoted !== null && platformNoted !== s.doc.device) {
    const d = s.doc.device
    parts.push(`[platform: the project is now ${d === 'web' ? 'a website' : d === 'desktop' ? 'a desktop app' : `an ${d === 'ios' ? 'iPhone' : 'Android'} app`} (app device=${d}). Follow the ${isPhone(d) ? 'phone' : d} rules in .appdesign/LANGUAGE.md${isPhone(d) ? '' : ', and make every screen responsive'}.]`)
  }
  platformNoted = s.doc.device
  if (s.stylePending === 'agent')
    parts.push('[style: the user wants YOU to choose the visual style. Before designing screens, pick a color palette (primary, accent) and Google Fonts (font, heading) that fit this request and write them to the `theme` block in app.ui (add `dark` if it suits). The canvas shows a design-system board built from it.]')
  else if (s.stylePending === 'user')
    parts.push('[style: the user picked the theme in app.ui (colors, font, heading, radius). Use its tokens and fonts; do not change the theme unless asked.]')
  parts.push(q.text)
  const issues = currentIssues()
  if (issues.length && !q.auto)
    parts.push(`\n[design issues currently open. Fix any you touch:\n${formatIssues(issues.slice(0, 8))}${issues.length > 8 ? `\n…and ${issues.length - 8} more in .appdesign/issues.txt` : ''}]`)
  return parts.join('\n')
}

/** Saves attached user files into references/ so the agent can reopen them. */
async function saveFiles(atts: Attachment[] | undefined) {
  for (const a of atts ?? []) {
    const f = a.file
    if (!f || f.path || !f.data) continue
    try {
      f.path = await Go.SaveReference(f.name, f.data)
    } catch (e) {
      sys(`Couldn't save ${f.name}: ${errText(e)}`, 'error')
    }
  }
}

/** Chat history keeps names/paths/thumbnails, not file contents. */
const lightAttachment = (a: Attachment): Attachment => {
  const out: Attachment = { ...a, pending: false }
  if (a.file) {
    out.file = { ...a.file, data: undefined, text: undefined }
    if (a.src && a.src.length > 1_500_000) out.src = undefined
  }
  return out
}

async function startTurn(q: Queued) {
  if (q.attachments?.some((a) => a.file && !a.file.path)) {
    store.set({ busy: true, activity: 'Attaching files…' })
    await saveFiles(q.attachments)
  }
  const text = buildPromptText(q)
  const item: ChatItem = {
    kind: 'user', id: uid('u'), text: q.display ?? q.text, ref: q.ref, comments: q.comments,
    attachments: q.attachments?.map(lightAttachment), auto: q.auto, issues: q.issues,
    skills: q.skills?.map((x) => x.name),
  }
  setChat((c) => [...c, item])
  const commentIds = q.comments?.map((c) => c.id) ?? []
  turn = {
    startIndex: S().chat.length,
    commentIds,
    baseline: new Set(q.baseline ?? currentIssues().map(issueKey)),
    fixRound: q.fixRound ?? 0,
    auto: !!q.auto,
    before: { ...disk },
    reviewOf: q.reviewOf,
    pendingReview: q.pendingReview,
  }
  commentIds.forEach((id) => setCommentStatus(id, 'working'))
  const said = (q.display ?? q.text).replace(/\s+/g, ' ').trim()
  History.beginTurn(`Agent: ${said.length > 48 ? said.slice(0, 47) + '…' : said}`)
  store.set({ busy: true, activity: 'Thinking…' })
  if (S().stylePending) {
    store.set({ stylePending: null })
    Go.SaveMeta('style.json', JSON.stringify({ mode: 'done' }))
  }
  const images = (q.attachments ?? [])
    .filter((a) => !a.file || a.file.kind === 'image')
    .map((a) => a.src)
    .filter((x): x is string => !!x)
  try {
    await Go.SendPrompt({ text, images } as any)
  } catch (e) {
    store.set({ busy: false, activity: '' })
    turn = null
    History.endTurn()
    sys(errText(e), 'error')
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
  settlePreviews(stopReason === 'end_turn' && !error)
  History.endTurn()
  if (error) sys(error, 'error')
  else if (stopReason && stopReason !== 'end_turn') sys(`Stopped: ${stopReason.replace(/_/g, ' ')}`)
  if (t?.commentIds.length) {
    const agentText = S()
      .chat.slice(t.startIndex)
      .filter((c): c is Extract<ChatItem, { kind: 'agent' }> => c.kind === 'agent')
      .map((c) => c.text.replace(/```(?:ui[ \t]+)?([\w./\\-]+\.ui)[\s\S]*?(```|$)/g, '_(updated $1)_'))
      .join('\n\n')
      .trim()
    // The agent is asked to end with one "[C<n>] what changed" line per comment.
    const perComment = new Map<number, string>()
    for (const m of agentText.matchAll(/^\s*[-*]?\s*\*{0,2}\[C(\d+)\]\*{0,2}:?\s*(.+)$/gm)) perComment.set(Number(m[1]), m[2].trim())
    const fallback = agentText.length > 700 ? agentText.slice(0, 700) + '…' : agentText
    const ok = !error && stopReason === 'end_turn'
    setComments((cs) =>
      cs.map((c) => {
        if (!t.commentIds.includes(c.id)) return c
        if (!ok) {
          // not delivered successfully: make it pending again so it can be re-sent
          const lastAgent = c.replies.map((r) => r.author).lastIndexOf('agent')
          return {
            ...c,
            status: undefined,
            sent: lastAgent >= 0,
            replies: c.replies.map((r, i) => (r.author === 'you' && i > lastAgent ? { ...r, sent: false } : r)),
          }
        }
        const reply = perComment.get(c.n) ?? (perComment.size ? '' : fallback)
        return {
          ...c,
          status: ok ? 'done' : undefined,
          replies: reply ? [...c.replies, { author: 'agent', text: reply, at: Date.now() }] : c.replies,
        }
      })
    )
  }
  // Did this turn leave the design with new problems? Make the agent fix them
  // before anything else in the queue.
  if (t && !error && stopReason === 'end_turn') {
    const introduced = currentIssues().filter((e) => !t.baseline.has(issueKey(e)))
    // A user's turn that changed screens earns a design review; a fix turn
    // carries the review it is owed; a review never triggers another.
    const review = t.reviewOf ? [] : t.auto ? (t.pendingReview ?? []) : changedScreens(t.before)
    if (introduced.length && S().autoFix) {
      if (t.fixRound < MAX_FIX_ROUNDS) {
        store.set((s) => ({
          queue: [
            {
              text: fixPrompt(introduced, true),
              display: `Found ${introduced.length} issue${introduced.length === 1 ? '' : 's'} in the last change, asking the agent to fix ${introduced.length === 1 ? 'it' : 'them'}`,
              auto: true,
              issues: introduced,
              baseline: [...t.baseline],
              fixRound: t.fixRound + 1,
              pendingReview: review,
            },
            ...s.queue,
          ],
        }))
      } else {
        sys(`${introduced.length} issue${introduced.length === 1 ? '' : 's'} still remain after ${MAX_FIX_ROUNDS} automatic fix attempts. Review them in Issues (left sidebar).`, 'error')
      }
    } else {
      if (t.fixRound > 0) sys('All issues fixed.')
      const screens = review.filter((n) => S().doc.screens.some((sc) => sc.name === n)).slice(0, MAX_REVIEWED)
      if (screens.length && S().designReview && S().agent.state === 'connected')
        store.set((s) => ({
          queue: [
            {
              text: reviewPrompt(screens),
              display: `Reviewing ${screens.join(', ')} against the design quality bar`,
              auto: true,
              reviewOf: screens,
            },
            ...s.queue,
          ],
        }))
    }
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
  if (kind === 'agent') {
    const last = S().chat[S().chat.length - 1]
    if (last.kind === 'agent' && last.text.includes('```')) processFences(last.id, last.text)
  }
}

function toolPaths(u: any): string[] | undefined {
  const locs = u.locations as { path: string }[] | undefined
  return locs?.map((l) => l.path)
}

function handleUpdate(u: any) {
  switch (u.sessionUpdate) {
    case 'agent_message_chunk':
      if (u.content?.type === 'text') appendStream('agent', u.content.text)
      {
        const live = Object.entries(S().streaming)[0]
        store.set({ activity: live ? `Writing ${live[0]} · ${live[1]} lines` : 'Writing…' })
      }
      break
    case 'agent_thought_chunk':
      if (u.content?.type === 'text') appendStream('thought', u.content.text)
      store.set({ activity: 'Thinking…' })
      break
    case 'tool_call': {
      const item: ChatItem = { kind: 'tool', id: u.toolCallId, title: u.title ?? 'Tool', status: u.status ?? 'pending', toolKind: u.kind, paths: toolPaths(u), input: u.rawInput }
      setChat((c) => (c.some((x) => x.kind === 'tool' && x.id === u.toolCallId) ? c.map((x) => (x.kind === 'tool' && x.id === u.toolCallId ? { ...x, ...item } : x)) : [...c, item]))
      store.set({ activity: u.title ?? 'Working…' })
      previewToolDiff(u)
      break
    }
    case 'tool_call_update':
      if (u.status === 'failed') dropToolPreviews(u.toolCallId)
      else if (u.status === 'completed') window.setTimeout(() => dropToolPreviews(u.toolCallId), 2500)
      else previewToolDiff(u)
      setChat((c) =>
        c.map((x) =>
          x.kind === 'tool' && x.id === u.toolCallId
            ? { ...x, status: u.status ?? x.status, title: u.title ?? x.title, toolKind: u.kind ?? x.toolKind, paths: toolPaths(u) ?? x.paths, input: u.rawInput ?? x.input }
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

/** Adds a draft comment at the current draft pin. Drafts go to the agent in one batch. */
export function addComment(text: string) {
  const s = S()
  const d = s.draft
  if (!d || !text.trim()) return
  const info = describeKey(s.doc, d.key)
  const c: Comment = {
    id: uid('c'),
    n: Math.max(0, ...s.comments.map((x) => x.n ?? 0)) + 1,
    sent: false,
    screen: d.screen,
    key: d.key,
    label: info.label,
    file: info.file ?? '',
    line: info.line ?? 0,
    fx: d.fx,
    fy: d.fy,
    sx: d.sx,
    sy: d.sy,
    text: text.trim(),
    at: Date.now(),
    replies: [],
    resolved: false,
  }
  recordComments('Add comment', [c.id])
  setComments((cs) => [...cs, c])
  store.set({ draft: null, openComment: null })
}

/** Adds a follow-up to a thread; it's sent with the next batch. */
export function replyComment(id: string, text: string) {
  if (!text.trim()) return
  recordComments('Reply to comment', [id])
  setComments((cs) =>
    cs.map((x) => (x.id === id ? { ...x, resolved: false, status: undefined, replies: [...x.replies, { author: 'you', text: text.trim(), at: Date.now(), sent: false }] } : x))
  )
}

export function editComment(id: string, text: string) {
  if (!text.trim()) return
  recordComments('Edit comment', [id])
  setComments((cs) => cs.map((x) => (x.id === id && !x.sent ? { ...x, text: text.trim() } : x)))
}

/** Comments with unsent messages, in pin order. */
export function pendingComments(): Comment[] {
  return S()
    .comments.filter((c) => !c.resolved && unsent(c).length > 0 && c.status !== 'queued' && c.status !== 'working')
    .sort((a, b) => a.n - b.n)
}

/**
 * Sends every pending comment (or the given ids) to the agent as ONE prompt:
 * each comment gets its element snapshot as [Image k], its source location and
 * line, and its thread context. The agent replies per comment with [C<n>].
 */
export async function sendPendingComments(ids?: string[]) {
  const s = S()
  if (s.agent.state !== 'connected') {
    sys('Connect an agent to send comments.', 'error')
    return
  }
  const list = pendingComments().filter((c) => !ids || ids.includes(c.id))
  if (!list.length) return
  const shots = await Promise.all(list.map((c) => snapshot(c.key)))
  const attachments: Attachment[] = []
  const blocks: string[] = []
  list.forEach((c, i) => {
    const info = describeKey(S().doc, c.key)
    const [loc, ...src] = (info.ref ?? (c.file ? `${c.file}:${c.line}` : '')).split('\n')
    let img = ''
    if (shots[i]) {
      attachments.push({ id: uid('a'), src: shots[i], key: c.key, label: `C${c.n} · ${info.label}` })
      img = ` [Image ${attachments.length}]`
    }
    const history = c.sent
      ? [`  earlier: "${c.text}"`, ...c.replies.filter((r) => r.sent !== false).slice(-4).map((r) => `  ${r.author === 'agent' ? 'you replied' : 'user'}: "${r.text}"`)]
      : []
    const msgs = unsent(c)
    blocks.push(
      [
        `[C${c.n}] ${info.label}${loc ? ` (${loc})` : ''}${img}`,
        ...src.map((l) => `  ${l}`),
        ...history,
        ...msgs.map((m) => `  comment: ${m}`),
      ].join('\n')
    )
  })
  const text = [
    `Please address these ${list.length} design comment${list.length === 1 ? '' : 's'}. Each points at an element (screenshot attached where available).`,
    '',
    ...blocks,
    '',
    'Make all the changes, then end your reply with exactly one line per comment in the form "[C<number>] <what you changed>".',
  ].join('\n')
  const comments = list.map((c) => ({ id: c.id, n: c.n, label: c.label, text: unsent(c).join(' / ') }))
  // mark delivered before the turn starts so new drafts aren't swept into this batch
  setComments((cs) =>
    cs.map((c) =>
      list.some((x) => x.id === c.id) ? { ...c, sent: true, replies: c.replies.map((r) => (r.sent === false ? { ...r, sent: true } : r)) } : c
    )
  )
  sendPrompt({ text, display: `Sent ${list.length} comment${list.length === 1 ? '' : 's'}`, comments, attachments })
}

export function resolveComment(id: string, resolved = true) {
  recordComments(resolved ? 'Resolve comment' : 'Reopen comment', [id])
  setComments((cs) => cs.map((x) => (x.id === id ? { ...x, resolved } : x)))
  if (resolved && S().openComment === id) store.set({ openComment: null })
}

export function deleteComment(id: string) {
  recordComments('Delete comment', [id])
  setComments((cs) => cs.filter((x) => x.id !== id))
  if (S().openComment === id) store.set({ openComment: null })
}

// ---------- selection ----------

export function selectNode(key: string | null) {
  const s = S()
  store.set({ selected: key })
  if (!key) return
  const { file, line } = describeKey(s.doc, key)
  if (file && line) store.set({ activeFile: file, jumpLine: { file, line, v: Date.now() } })
}

// ---------- boot ----------

// ---------- agent vision (MCP view tools) ----------

/** Answers the app-design MCP server: lists screens or renders one to PNG. */
async function handleViewRequest(req: { id: string; kind: string; arg: string }) {
  const reply = (data: unknown, err = '') => Go.ViewResult(req.id, data === undefined ? '' : JSON.stringify(data), err)
  const s = S()
  try {
    if (req.kind === 'list') {
      const issues = s.doc.errors
      reply({
        app: s.doc.appName,
        device: s.doc.device,
        screens: s.doc.screens.map((x) => ({ name: x.name, file: x.file, title: x.title, device: x.device })),
        issues: issues.length ? `${issues.length} (see .appdesign/issues.txt)\n${formatIssues(currentIssues().slice(0, 10))}` : 'No issues.',
        busy: s.busy,
      })
      return
    }
    if (await handleExternalRequest(req.kind, req.arg, reply)) return
    if (req.kind === 'render') {
      // "Home" or "Home@390": a website / desktop screen at a given width
      const at = /^(.*)@(\d+)$/.exec(req.arg.trim())
      const want = (at ? at[1] : req.arg).trim()
      const width = at ? Number(at[2]) : undefined
      const target =
        want === DS || /^design[\s_-]?system$/i.test(want)
          ? DS
          : s.doc.screens.find((x) => x.name === want)?.name ?? s.doc.screens.find((x) => x.name.toLowerCase() === want.toLowerCase())?.name
      if (!target) {
        reply(undefined, `No screen named "${want}". Screens: ${s.doc.screens.map((x) => x.name).join(', ') || '(none)'}`)
        return
      }
      store.set({ peek: { target, v: Date.now() } })
      const sc = s.doc.screens.find((x) => x.name === target)
      const size = sc && !isPhone(sc.device) ? { ...(s.sizes[target] ?? {}), ...(width ? { w: width } : {}) } : null
      const shot =
        sc && size && width
          ? await renderAt(s.doc, sc, size.w ?? width, size.h, size.full)
          : await renderShot(target, { maxSide: target === DS ? 2400 : 1600 })
      if (!shot) {
        reply(undefined, `Could not render "${target}".`)
        return
      }
      reply({ ...shot, label: target === DS ? 'Design system board' : `Screen "${target}" (${viewportLabel(sc!, size)})` })
      return
    }
    reply(undefined, `unknown request ${req.kind}`)
  } catch (e) {
    reply(undefined, errText(e))
  }
}

const externalToast = (text: string) => store.set((s) => ({ toast: { text, v: (s.toast?.v ?? 0) + 1 } }))

function issueSummary(): string {
  const list = currentIssues()
  if (!list.length) return ''
  return `${list.length}\n${formatIssues(list.slice(0, 15))}${list.length > 15 ? `\n(${list.length - 15} more in .appdesign/issues.txt)` : ''}`
}

/**
 * Requests from agents outside the app (the external MCP server). Edits go
 * through the same paths as the user's own, so they show live and can be undone.
 */
async function handleExternalRequest(kind: string, arg: string, reply: (data: unknown, err?: string) => void): Promise<boolean> {
  const s = S()
  switch (kind) {
    case 'open': {
      const { dir, device } = JSON.parse(arg) as { dir: string; device?: string }
      if (s.busy) throw new Error("App Design's own agent is working on the open design. Ask the user to stop it first.")
      const same = s.project && s.project.dir.toLowerCase() === dir.toLowerCase()
      if (!same) {
        await openProject(dir, { external: true, device: device && isDevice(device) ? device : undefined })
        externalToast(`An outside agent opened ${S().project?.name ?? dir}`)
      }
      reply({ ok: true })
      return true
    }
    case 'files': {
      History.flushEditors()
      const files = arg ? (arg in disk ? { [arg]: disk[arg] } : {}) : { ...disk }
      reply(files)
      return true
    }
    case 'write': {
      const { file, content } = JSON.parse(arg) as { file: string; content: string }
      const name = file.replace(/\\/g, '/').replace(/^\.\//, '')
      if (name.split('/').some((p) => p === '..' || p.startsWith('.'))) throw new Error('file must be inside the design folder')
      History.flushEditors()
      const isNew = !(name in disk)
      await saveFile(name, content, true, `${isNew ? 'Add' : 'Edit'} ${name} (outside agent)`)
      if (isNew) store.set({ activeFile: name })
      externalToast(`Outside agent ${isNew ? 'added' : 'edited'} ${name}`)
      reply({ issues: issueSummary(), busy: S().busy })
      return true
    }
    case 'delete': {
      if (!(arg in disk)) throw new Error(`no file named ${arg}`)
      if (arg === 'app.ui') throw new Error('app.ui holds the theme and app settings and cannot be deleted')
      await deleteFile(arg)
      externalToast(`Outside agent deleted ${arg}`)
      reply({ issues: issueSummary() })
      return true
    }
    case 'theme': {
      const d = s.doc
      reply({ app: d.appName, platform: d.device, ...d.theme })
      return true
    }
    case 'comments': {
      reply(s.comments.map((c) => ({ n: c.n, screen: c.screen, label: c.label, file: c.file, line: c.line, text: c.text, resolved: c.resolved, replies: c.replies.map((r) => ({ author: r.author, text: r.text })) })))
      return true
    }
    case 'comment': {
      const { n, text, resolve } = JSON.parse(arg) as { n: number; text: string; resolve?: boolean }
      const c = s.comments.find((x) => x.n === n)
      if (!c) throw new Error(`no comment C${n}; list_comments shows them`)
      recordComments(resolve ? 'Outside agent resolved a comment' : 'Outside agent replied', [c.id])
      setComments((cs) => cs.map((x) => (x.id === c.id ? { ...x, resolved: resolve ? true : x.resolved, status: 'done', replies: [...x.replies, { author: 'agent', text, at: Date.now() }] } : x)))
      externalToast(`Outside agent replied to comment ${n}`)
      reply({ ok: true })
      return true
    }
  }
  return false
}

function viewportLabel(sc: { device: Device }, size: { w?: number; h?: number; full?: boolean } | null): string {
  if (isPhone(sc.device)) return `${sc.device === 'ios' ? 'iPhone' : 'Android'} viewport`
  const w = size?.w ?? (sc.device === 'web' ? 1440 : 1280)
  const bp = w >= 1280 ? 'xl' : w >= 1024 ? 'lg' : w >= 768 ? 'md' : w >= 640 ? 'sm' : 'base'
  return `${sc.device === 'web' ? 'website' : 'desktop app'}, ${w}px wide, breakpoint ${bp}${size?.full ? ', full page' : ''}`
}

const EVENTS = ['update:status', 'view:request', 'files:changed', 'agent:status', 'agent:update', 'agent:turn', 'agent:permission', 'agent:permission:done', 'agent:log']

let booted = false
export async function boot() {
  if (booted) return
  booted = true
  // Listeners live on window.runtime, which outlives this module. When Vite
  // hot-reloads this file (wails dev) the module re-runs, so drop any
  // listeners from a previous copy first, otherwise every streamed chunk is
  // handled once per reload and text appears duplicated ("I I I moved…").
  EventsOff(EVENTS[0], ...EVENTS.slice(1))
  EventsOn('view:request', handleViewRequest)
  EventsOn('files:changed', (ev: { changed: Record<string, string>; removed: string[] | null; by: string }) => {
    // outside an agent turn: an edit in another editor, or a cloud pull
    const touched = [...Object.entries(ev.changed).filter(([n, c]) => disk[n] !== c).map(([n]) => n), ...(ev.removed ?? []).filter((n) => n in disk)]
    if (touched.length) recordFiles('Change made outside the app', touched, 'disk')
    disk = { ...disk, ...ev.changed }
    for (const r of ev.removed ?? []) delete disk[r]
    // a real write supersedes any tool-diff preview of the same file
    for (const name of [...Object.keys(ev.changed), ...(ev.removed ?? [])]) {
      if (previews.get(name)?.src.startsWith('tool:')) previews.delete(name)
    }
    render(true)
  })
  EventsOn('agent:status', (st: AgentStatus) => {
    const prev = S().agent
    store.set({ agent: st })
    if (st.state === 'error' && st.message) {
      sys(`${st.name ?? 'Agent'}: ${st.message}`, 'error')
      if (S().busy) endTurn(undefined, undefined)
    }
    if (st.state === 'connected' && prev.state !== 'connected') {
      platformNoted = S().doc.device
      skillsSent = new Set()
      sys(`Connected to ${st.name}.`)
      flushFirstPrompt()
    }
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
  EventsOn('update:status', (u: UpdateStatus) => store.set({ update: u }))
  Go.UpdateState().then((u) => store.set({ update: u as UpdateStatus }))
  EventsOn('agent:log', (line: string) => {
    store.set((s) => ({ logs: [...s.logs.slice(-300), line] }))
  })
  const settings = (await Go.GetSettings()) as any
  store.set({ settings, agent: (await Go.AgentState()) as any })
}

/** Saves an agent's preferred model ('' = its default); switches the live session if it's that agent. */
export async function setAgentModel(agentId: string, model: string) {
  try {
    store.set({ settings: (await Go.SetAgentModel(agentId, model)) as any })
  } catch (e) {
    sys(`Could not switch model: ${errText(e)}`, 'error')
  }
}

// ---------- updates ----------

export async function checkForUpdates() {
  store.set({ update: (await Go.CheckForUpdates()) as UpdateStatus })
}

export async function downloadUpdate() {
  try {
    await Go.DownloadUpdate()
  } catch (e) {
    alert(errText(e))
  }
}

/** Saves everything, then quits so the update can install; the new version opens when it's done. */
export async function installUpdate() {
  if (S().busy && !confirm('The agent is still working. Stop it and restart to update?')) return
  await flushSaves()
  try {
    await Go.InstallUpdate()
  } catch (e) {
    alert(errText(e))
  }
}

export function cancelUpdateDownload() {
  Go.CancelUpdateDownload()
}

export async function skipUpdate(version: string) {
  store.set({ update: (await Go.SkipUpdate(version)) as UpdateStatus })
}

export async function setUpdateCheck(on: boolean) {
  store.set({ update: (await Go.SetUpdateCheck(on)) as UpdateStatus })
}

export async function saveAgents(agents: any[]) {
  store.set({ settings: (await Go.SaveAgents(agents)) as any })
}

export async function setAutoApprove(v: boolean) {
  store.set({ settings: (await Go.SetAutoApprove(v)) as any })
}

// ---------- style ----------

export async function applyStyleChoice(c: StyleChoice) {
  const wasNew = S().showStyle === 'new'
  const next = applyStyle(disk['app.ui'] ?? 'app "My App"\n', c)
  store.set({ showStyle: null })
  await saveFile('app.ui', next, true, 'Change style')
  if (wasNew) {
    store.set({ stylePending: 'user' })
    Go.SaveMeta('style.json', JSON.stringify({ mode: 'user', pending: true }))
  }
  flushFirstPrompt()
}

export function letAgentChooseStyle() {
  store.set({ showStyle: null, stylePending: 'agent' })
  Go.SaveMeta('style.json', JSON.stringify({ mode: 'agent', pending: true }))
  flushFirstPrompt()
}

/** A short project name from an app description ("A habit tracker that…" → "Habit Tracker"). */
export function nameFromIdea(text: string): string {
  const t = text.trim()
  const called = /\b(?:called|named)\s+["'“]?([\w][\w '&-]{1,30}?)["'”]?(?:[.,;!]|\s+(?:that|which|for|to|with)\b|$)/i.exec(t)
  if (called) return called[1].trim()
  const stop = new Set('a an the app application mobile ios android web website site landing page desktop design make build create me i want need for with that which and of to my our new simple'.split(' '))
  // keep the noun phrase: stop at the first clause word once we have something
  const clause = new Set('that which who where so to for with where helps lets feels'.split(' '))
  const words: string[] = []
  for (const w of t.replace(/[^\w\s'-]/g, ' ').split(/\s+/)) {
    const lw = w.toLowerCase()
    if (!w) continue
    if (words.length && clause.has(lw)) break
    if (stop.has(lw)) continue
    words.push(w)
    if (words.length === 3) break
  }
  const name = words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ')
  return name.slice(0, 32) || 'Untitled app'
}

/** Home composer: create a project from an idea and start designing. */
export async function startFromIdea(idea: string, agentId: string, pickStyle: boolean, attachments: Attachment[] = [], device?: Device) {
  const dir = await Go.CreateProject(nameFromIdea(idea))
  await openProject(dir, { agentId, firstPrompt: idea, pickStyle, firstAttachments: attachments, device: device ?? guessDevice(idea) ?? 'ios' })
}

// ---------- canvas layout ----------

let layoutTimer: number | undefined
function saveLayoutSoon() {
  window.clearTimeout(layoutTimer)
  layoutTimer = window.setTimeout(() => Go.SaveMeta('layout.json', JSON.stringify(S().positions)), 400)
}

export function setPosition(name: string, pos: { x: number; y: number }) {
  const cur = S().positions[name]
  if (cur && cur.x === pos.x && cur.y === pos.y) return
  History.record(`Move ${name === DS ? 'design system' : name}`, { positions: { [name]: cur ?? null } })
  store.set((s) => ({ positions: { ...s.positions, [name]: pos } }))
  saveLayoutSoon()
}

let sizesTimer: number | undefined
function saveSizesSoon() {
  window.clearTimeout(sizesTimer)
  sizesTimer = window.setTimeout(() => Go.SaveMeta('sizes.json', JSON.stringify(S().sizes)), 400)
}

/** Sets a website / desktop frame's viewport (undoable). */
export function setSize(name: string, size: Size, label = 'Resize') {
  const cur = S().sizes[name]
  if (cur && cur.w === size.w && cur.h === size.h && !!cur.full === !!size.full) return
  History.record(`${label} ${name}`, { sizes: { [name]: cur ?? null } })
  store.set((s) => ({ sizes: { ...s.sizes, [name]: size } }))
  saveSizesSoon()
}

export function setAllSizes(v: boolean) {
  store.set({ allSizes: v })
  savePref('allsizes', v)
}

export function resetLayout() {
  History.record('Tidy up layout', { positions: { ...S().positions } })
  window.clearTimeout(layoutTimer)
  store.set({ positions: {} })
  Go.SaveMeta('layout.json', '{}')
}

// ---------- panels ----------

export function toggleLeft(v = !S().leftOpen) {
  store.set({ leftOpen: v })
  savePref('left', v)
}

export function toggleRight(v = !S().rightOpen) {
  store.set({ rightOpen: v })
  savePref('right', v)
}

export function openComments() {
  toggleRight(true)
  store.set({ rightTab: 'comments' })
}

// ---------- skills ----------

export async function refreshSkills() {
  try {
    store.set({ skills: ((await Go.ListSkills()) ?? []) as any })
  } catch {
    store.set({ skills: [] })
  }
}

export async function saveSkill(name: string, content: string): Promise<string | null> {
  try {
    await Go.SaveSkill(name, content)
    await refreshSkills()
    return null
  } catch (e) {
    return errText(e)
  }
}

export async function deleteSkill(name: string) {
  await Go.DeleteSkill(name)
  await refreshSkills()
}

export async function setSkillEnabled(name: string, on: boolean) {
  await Go.SetSkillEnabled(name, on)
  await refreshSkills()
}

/** Attaches a skill to the next message: its full text is sent with the prompt. */
export function attachSkill(name: string) {
  const sk = S().skills.find((x) => x.name === name)
  if (!sk || S().skillAttach.some((x) => x.name === name)) return
  store.set((s) => ({ skillAttach: [...s.skillAttach, { name, body: sk.body }] }))
}

export function detachSkill(name: string) {
  store.set((s) => ({ skillAttach: s.skillAttach.filter((x) => x.name !== name) }))
}
