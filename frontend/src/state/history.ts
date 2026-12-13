import type { Size } from '../engine/device'
import { Comment, store } from './store'

// Undo/redo for the project: design files, comments and frame layout.
//
// An entry holds only the values it touched, as they were before the change
// (null = didn't exist). Undoing swaps those values with the current ones and
// pushes the swap onto the other stack, so undoing one change never clobbers
// unrelated changes made since (e.g. an agent reply on another comment).

export type Pos = { x: number; y: number }

export interface Parts {
  files?: Record<string, string | null>
  comments?: Record<string, { c: Comment | null; i: number }>
  positions?: Record<string, Pos | null>
  sizes?: Record<string, Size | null>
}

interface Entry extends Parts {
  label: string
  key?: string // consecutive entries with the same key merge (typing, dragging)
  at: number
}

/** How the app reads and writes each part (provided by actions.ts). */
export interface Adapter {
  readFiles(names: string[]): Record<string, string | null>
  writeFiles(v: Record<string, string | null>): Promise<void>
  readPositions(names: string[]): Record<string, Pos | null>
  writePositions(v: Record<string, Pos | null>): void
  readSizes(names: string[]): Record<string, Size | null>
  writeSizes(v: Record<string, Size | null>): void
  readComments(ids: string[]): Record<string, { c: Comment | null; i: number }>
  writeComments(v: Record<string, { c: Comment | null; i: number }>): void
}

const flushers = new Set<() => void>()
/** Editors register a function that writes their pending (debounced) edit, run before undo/redo. */
export function onFlush(fn: () => void) {
  flushers.add(fn)
  return () => {
    flushers.delete(fn)
  }
}

/** Writes every editor's pending edit now (before something reads the files). */
export function flushEditors() {
  flushers.forEach((f) => f())
}

const LIMIT = 200
const MERGE_MS = 1500

let past: Entry[] = []
let future: Entry[] = []
let adapter: Adapter | null = null
let paused = 0

export function setAdapter(a: Adapter) {
  adapter = a
}

function publish() {
  store.set({
    history: {
      undo: past.length ? past[past.length - 1].label : null,
      redo: future.length ? future[future.length - 1].label : null,
    },
  })
}

const empty = (p: Parts) =>
  !Object.keys(p.files ?? {}).length && !Object.keys(p.comments ?? {}).length && !Object.keys(p.positions ?? {}).length && !Object.keys(p.sizes ?? {}).length

/** Merges `b` into `a`, keeping `a`'s values (the older "before" wins). */
function merge(a: Parts, b: Parts) {
  for (const k of ['files', 'comments', 'positions', 'sizes'] as const) {
    const src = b[k] as Record<string, unknown> | undefined
    if (!src) continue
    const dst = ((a as any)[k] ??= {}) as Record<string, unknown>
    for (const [n, v] of Object.entries(src)) if (!(n in dst)) dst[n] = v
  }
}

/**
 * Records a change about to happen: `before` holds the touched values as they
 * are now. Changes with the same `key` within a short time merge into one step.
 */
export function record(label: string, before: Parts, key?: string) {
  if (paused || empty(before)) return
  const now = Date.now()
  const top = past[past.length - 1]
  if (key && top?.key === key && now - top.at < MERGE_MS) {
    merge(top, before)
    top.at = now
  } else {
    past.push({ label, key, at: now, ...before })
    if (past.length > LIMIT) past.shift()
  }
  future = []
  publish()
}

/** Runs `fn` without recording (restores, loads, settling an agent turn). */
export async function quietly<T>(fn: () => T | Promise<T>): Promise<T> {
  paused++
  try {
    return await fn()
  } finally {
    paused--
  }
}

export const isPaused = () => paused > 0

// ---------- agent turns ----------
//
// Everything an agent turn changes in the design files is one step. The file
// watcher can report the agent's last write a tick after the turn ends, so the
// step is committed a moment later.

let turnBase: Record<string, string> | null = null
let turnLabel = ''
let commitTimer: number | undefined
let currentFiles: () => Record<string, string> = () => ({})

export function setFileSource(f: () => Record<string, string>) {
  currentFiles = f
}

export const inTurn = () => turnBase !== null

export function beginTurn(label: string) {
  commitTurn()
  turnBase = { ...currentFiles() }
  turnLabel = label
}

export function endTurn() {
  if (!turnBase) return
  window.clearTimeout(commitTimer)
  commitTimer = window.setTimeout(commitTurn, 700)
}

function commitTurn() {
  window.clearTimeout(commitTimer)
  commitTimer = undefined
  const base = turnBase
  turnBase = null
  if (!base) return
  const now = currentFiles()
  const files: Record<string, string | null> = {}
  for (const n of new Set([...Object.keys(base), ...Object.keys(now)])) {
    if (base[n] !== now[n]) files[n] = base[n] ?? null
  }
  if (!Object.keys(files).length) return
  past.push({ label: turnLabel, at: Date.now(), files })
  if (past.length > LIMIT) past.shift()
  future = []
  publish()
}

// ---------- undo / redo ----------

let running = false

async function step(from: Entry[], to: Entry[]) {
  if (!adapter || running) return null
  flushers.forEach((f) => f())
  commitTurn()
  const e = from.pop()
  if (!e) return null
  running = true
  try {
    const a = adapter
    const inverse: Entry = { label: e.label, at: 0 }
    await quietly(async () => {
      if (e.positions) {
        inverse.positions = a.readPositions(Object.keys(e.positions))
        a.writePositions(e.positions)
      }
      if (e.sizes) {
        inverse.sizes = a.readSizes(Object.keys(e.sizes))
        a.writeSizes(e.sizes)
      }
      if (e.comments) {
        inverse.comments = a.readComments(Object.keys(e.comments))
        a.writeComments(e.comments)
      }
      if (e.files) {
        inverse.files = a.readFiles(Object.keys(e.files))
        await a.writeFiles(e.files)
      }
    })
    to.push(inverse)
    return e.label
  } finally {
    running = false
    publish()
  }
}

const toast = (text: string) => store.set((s) => ({ toast: { text, v: (s.toast?.v ?? 0) + 1 } }))
const BUSY = 'Undo is available once the agent finishes'

export async function undo() {
  if (store.get().busy) return toast(BUSY)
  const label = await step(past, future)
  toast(label ? `Undid: ${label}` : 'Nothing to undo')
}

export async function redo() {
  if (store.get().busy) return toast(BUSY)
  const label = await step(future, past)
  toast(label ? `Redid: ${label}` : 'Nothing to redo')
}

/** Forgets all history (switching projects). */
export function clearHistory() {
  window.clearTimeout(commitTimer)
  turnBase = null
  past = []
  future = []
  publish()
}
