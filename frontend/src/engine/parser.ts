// UIL parser: indentation-based, one element per line.
//   type "str" flag key=value #id : rest-of-line text

export type Tok =
  | { k: 'str'; v: string }
  | { k: 'atom'; v: string }
  | { k: 'kv'; key: string; v: string }
  | { k: 'id'; v: string }

export interface RawNode {
  type: string
  args: string[]
  flags: string[]
  props: Record<string, string>
  id?: string
  children: RawNode[]
  file: string
  line: number // 1-based
  raw: string // trimmed source text
}

export interface ParseError {
  file: string
  line: number
  msg: string
  /** 'error' breaks rendering or meaning; 'warning' renders but is likely wrong. Default error. */
  level?: 'error' | 'warning'
  /** Source text of the offending line (filled in by buildDoc). */
  src?: string
}

const isSpace = (c: string) => c === ' ' || c === '\t'

/** Tokenizes one line. Problems (e.g. an unclosed string) are pushed to `problems`. */
export function tokenize(src: string, problems?: string[]): Tok[] {
  const out: Tok[] = []
  let i = 0
  const n = src.length
  const readQuoted = (): string => {
    // assumes src[i] === '"'
    i++
    let s = ''
    while (i < n && src[i] !== '"') {
      if (src[i] === '\\' && i + 1 < n) {
        const e = src[i + 1]
        s += e === 'n' ? '\n' : e === 't' ? '\t' : e
        i += 2
        continue
      }
      s += src[i++]
    }
    if (i >= n) problems?.push('unclosed string: missing closing "')
    i++ // closing quote
    return s
  }
  while (i < n) {
    while (i < n && isSpace(src[i])) i++
    if (i >= n) break
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') break // comment
    if (c === '"') {
      out.push({ k: 'str', v: readQuoted() })
      continue
    }
    if (c === ':' && (i + 1 >= n || isSpace(src[i + 1]))) {
      out.push({ k: 'str', v: src.slice(i + 1).trim() })
      break
    }
    // bare token
    let j = i
    while (j < n && !isSpace(src[j])) {
      if (src[j] === '=' && j > i) break
      j++
    }
    if (j < n && src[j] === '=') {
      const key = src.slice(i, j)
      i = j + 1
      let v: string
      if (src[i] === '"') v = readQuoted()
      else {
        let k = i
        while (k < n && !isSpace(src[k])) k++
        v = src.slice(i, k)
        i = k
      }
      out.push({ k: 'kv', key, v })
      continue
    }
    let word = src.slice(i, j)
    i = j
    // "h1: Hello" — trailing colon starts rest-of-line text
    if (word.length > 1 && word.endsWith(':') && (i >= n || isSpace(src[i]))) {
      word = word.slice(0, -1)
      pushWord(out, word)
      out.push({ k: 'str', v: src.slice(i).trim() })
      break
    }
    pushWord(out, word)
  }
  return out
}

function pushWord(out: Tok[], w: string) {
  if (w.length > 1 && w[0] === '#') out.push({ k: 'id', v: w.slice(1) })
  else out.push({ k: 'atom', v: w })
}

function indentOf(line: string): number {
  let w = 0
  for (const c of line) {
    if (c === ' ') w++
    else if (c === '\t') w += 2
    else break
  }
  return w
}

/** Parse a single file into top-level nodes. */
export function parseFile(file: string, text: string, errors: ParseError[]): RawNode[] {
  const roots: RawNode[] = []
  const stack: { indent: number; node: RawNode }[] = []
  const lines = text.split(/\r?\n/)
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('//')) return
    const indent = indentOf(line)
    const problems: string[] = []
    const toks = tokenize(trimmed, problems)
    for (const msg of problems) errors.push({ file, line: idx + 1, msg })
    if (!toks.length) return
    const node: RawNode = { type: '', args: [], flags: [], props: {}, children: [], file, line: idx + 1, raw: trimmed }
    const first = toks[0]
    if (first.k === 'atom') node.type = first.v
    else if (first.k === 'str') {
      node.type = 'text'
      node.args.push(first.v)
    } else {
      errors.push({ file, line: idx + 1, msg: 'line must start with an element type' })
      return
    }
    for (const t of toks.slice(1)) {
      if (t.k === 'str') node.args.push(t.v)
      else if (t.k === 'atom') {
        if (t.v.startsWith('$')) node.args.push(t.v)
        else node.flags.push(t.v)
      } else if (t.k === 'kv') node.props[t.key] = t.v
      else node.id = t.v
    }
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
    if (stack.length) stack[stack.length - 1].node.children.push(node)
    else {
      if (indent > 0 && roots.length) {
        errors.push({ file, line: idx + 1, msg: 'unexpected indentation' })
      }
      roots.push(node)
    }
    stack.push({ indent, node })
  })
  return roots
}
