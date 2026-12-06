import { parseFile, ParseError, RawNode } from './parser'
import { buildTheme, Theme } from './theme'

/** An expanded, render-ready node. */
export interface UNode {
  t: string
  a: string[]
  f: string[]
  p: Record<string, string>
  id?: string
  c: UNode[]
  k: string // stable path key: Screen/0.1.2
  file: string
  line: number
  raw: string
}

export interface Screen {
  name: string
  title: string
  node: UNode // the `screen` node itself; children are content
  file: string
  line: number
}

export interface Doc {
  appName: string
  device: 'ios' | 'android'
  theme: Theme
  screens: Screen[]
  errors: ParseError[]
}

export const BUILTINS = new Set(
  (
    'col row stack grid scroll card spacer div section h1 h2 h3 text cap link btn iconbtn fab input textarea ' +
    'toggle check radio slider progress seg chip badge stepper rating icon img avatar map chart dots list item ' +
    'bar tabs tab sheet dialog toast each rep slot'
  ).split(' ')
)

export function sortFiles(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ra = a === 'app.ui' ? 0 : 1
    const rb = b === 'app.ui' ? 0 : 1
    return ra - rb || a.localeCompare(b)
  })
}

export function buildDoc(files: Record<string, string>): Doc {
  const errors: ParseError[] = []
  const defs: Record<string, RawNode> = {}
  const screenRaws: RawNode[] = []
  const themeLines: { key: string; value: string }[] = []
  let appName = 'Untitled'
  let device: 'ios' | 'android' = 'ios'

  for (const name of sortFiles(Object.keys(files))) {
    for (const top of parseFile(name, files[name], errors)) {
      switch (top.type) {
        case 'app':
          if (top.args[0]) appName = top.args[0]
          if (top.props.device === 'android' || top.flags.includes('android')) device = 'android'
          else if (top.props.device === 'ios' || top.flags.includes('ios')) device = 'ios'
          break
        case 'theme':
          if (top.flags.includes('dark')) themeLines.push({ key: 'dark', value: '' })
          for (const c of top.children) {
            const [key, ...rest] = c.raw.split(/\s+/)
            themeLines.push({ key, value: rest.join(' ').replace(/^"|"$/g, '') })
          }
          break
        case 'def': {
          const [defName] = top.flags
          if (!defName) errors.push({ file: name, line: top.line, msg: 'def needs a name' })
          else defs[defName] = top
          break
        }
        case 'screen':
          screenRaws.push(top)
          break
        default:
          errors.push({ file: name, line: top.line, msg: `top level must be app, theme, def or screen (got "${top.type}")` })
      }
    }
  }

  const ctx: Ctx = { defs, errors }
  const seen = new Set<string>()
  const screens: Screen[] = []
  for (const raw of screenRaws) {
    let sname = raw.flags[0] || raw.args[0] || 'Screen'
    if (seen.has(sname)) {
      errors.push({ file: raw.file, line: raw.line, msg: `duplicate screen "${sname}"` })
      sname = `${sname} (${raw.file})`
    }
    seen.add(sname)
    const node: UNode = {
      t: 'screen',
      a: raw.args,
      f: raw.flags.slice(1),
      p: raw.props,
      c: expandList(raw.children, {}, [], ctx, 0, new Set()),
      k: sname,
      file: raw.file,
      line: raw.line,
      raw: raw.raw,
    }
    assignKeys(node.c, sname + '/')
    screens.push({ name: sname, title: raw.flags[0] ? raw.args[0] || '' : '', node, file: raw.file, line: raw.line })
  }

  return { appName, device, theme: buildTheme(themeLines), screens, errors }
}

interface Ctx {
  defs: Record<string, RawNode>
  errors: ParseError[]
}

type Vars = Record<string, string>

const interp = (s: string, vars: Vars) =>
  s.indexOf('$') < 0 ? s : s.replace(/\$(\w+)/g, (m, n) => (n in vars ? vars[n] : m))

function expandList(raws: RawNode[], vars: Vars, slot: UNode[], ctx: Ctx, depth: number, inDefs: Set<string>): UNode[] {
  const out: UNode[] = []
  if (depth > 30) {
    ctx.errors.push({ file: raws[0]?.file ?? '', line: raws[0]?.line ?? 0, msg: 'nesting too deep (recursive def?)' })
    return out
  }
  for (const raw of raws) {
    if (raw.flags.includes('hide')) continue
    const I = (s: string) => interp(s, vars)
    if (raw.type === 'each') {
      const items = (raw.args.length ? raw.args : raw.flags).map(I)
      items.forEach((item, idx) => {
        const v2: Vars = { ...vars, it: item, i: String(idx + 1) }
        item.split('|').forEach((part, j) => (v2[String(j + 1)] = part.trim()))
        out.push(...expandList(raw.children, v2, slot, ctx, depth + 1, inDefs))
      })
      continue
    }
    if (raw.type === 'rep') {
      const n = Math.min(60, parseInt(raw.flags[0] ?? raw.args[0] ?? raw.props.n ?? '1', 10) || 1)
      for (let idx = 0; idx < n; idx++) {
        out.push(...expandList(raw.children, { ...vars, i: String(idx + 1) }, slot, ctx, depth + 1, inDefs))
      }
      continue
    }
    if (raw.type === 'slot') {
      out.push(...slot)
      continue
    }
    const def = ctx.defs[raw.type]
    if (def && !inDefs.has(raw.type)) {
      const params = def.flags.slice(1)
      const callArgs = raw.args.map(I)
      const dv: Vars = {}
      const passProps: Record<string, string> = {}
      params.forEach((pn, ix) => (dv[pn] = callArgs[ix] ?? ''))
      for (const [k, v] of Object.entries(raw.props)) {
        if (params.includes(k)) dv[k] = I(v)
        else passProps[k] = I(v)
      }
      const slotNodes = expandList(raw.children, vars, slot, ctx, depth + 1, inDefs)
      const inner = new Set(inDefs)
      inner.add(raw.type)
      const body = expandList(def.children, dv, slotNodes, ctx, depth + 1, inner)
      if (body.length) {
        const root = body[0]
        root.f = [...root.f, ...raw.flags.map(I)]
        root.p = { ...root.p, ...passProps }
        if (raw.id) root.id = raw.id
        root.file = raw.file
        root.line = raw.line
        root.raw = raw.raw
      }
      out.push(...body)
      continue
    }
    if (!BUILTINS.has(raw.type) && !def) {
      ctx.errors.push({ file: raw.file, line: raw.line, msg: `unknown element "${raw.type}"` })
    }
    const p: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw.props)) p[k] = I(v)
    out.push({
      t: raw.type,
      a: raw.args.map(I),
      f: raw.flags.map(I),
      p,
      id: raw.id,
      c: expandList(raw.children, vars, slot, ctx, depth + 1, inDefs),
      k: '',
      file: raw.file,
      line: raw.line,
      raw: raw.raw,
    })
  }
  return out
}

function assignKeys(nodes: UNode[], prefix: string) {
  nodes.forEach((n, i) => {
    n.k = prefix + i
    assignKeys(n.c, n.k + '.')
  })
}

/** Signature of a node's own content (not children) for change detection. */
export function nodeSig(n: UNode): string {
  return n.t + '\u0001' + n.a.join('\u0002') + '\u0001' + n.f.join(' ') + '\u0001' + JSON.stringify(n.p)
}

export function collectSigs(doc: Doc): Map<string, string> {
  const m = new Map<string, string>()
  const walk = (n: UNode) => {
    m.set(n.k, nodeSig(n))
    n.c.forEach(walk)
  }
  doc.screens.forEach((s) => {
    m.set(s.name, nodeSig(s.node))
    s.node.c.forEach(walk)
  })
  return m
}

export function findNode(doc: Doc, key: string): UNode | undefined {
  const screenName = key.split('/')[0]
  const s = doc.screens.find((x) => x.name === screenName)
  if (!s) return
  if (key === screenName) return s.node
  let found: UNode | undefined
  const walk = (n: UNode) => {
    if (found) return
    if (n.k === key) found = n
    else n.c.forEach(walk)
  }
  s.node.c.forEach(walk)
  return found
}

/** Short human label for a node: btn "Start workout" #cta */
export function nodeLabel(n: UNode): string {
  let s = n.t
  if (n.a[0]) s += ` "${n.a[0].length > 28 ? n.a[0].slice(0, 27) + '…' : n.a[0]}"`
  if (n.id) s += ` #${n.id}`
  return s
}
