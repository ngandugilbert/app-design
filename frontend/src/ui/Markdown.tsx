import { Check, FileCode2 } from 'lucide-react'
import { ArtboardLoader, Shimmer } from './Loaders'
import { Fragment, ReactNode } from 'react'
import { store } from '../state/store'

function FileCard({ file, lines, done }: { file: string; lines: number; done: boolean }) {
  const name = file.replace(/\\/g, '/').split('/').pop()!
  return (
    <button
      className={`file-card ${done ? 'done' : 'live'}`}
      onClick={() => store.set({ codeOpen: true, activeFile: name })}
      title="Open in code view"
    >
      <span className="fc-icon">{done ? <FileCode2 size={15} /> : <ArtboardLoader size={17} />}</span>
      <span className="fc-main">
        <span className="fc-name">{name}</span>
        <span className="fc-sub">{done ? `${lines} lines · saved` : <Shimmer>{`Designing · ${lines} lines`}</Shimmer>}</span>
      </span>
      {done ? <Check size={14} className="fc-ok" /> : null}
      {!done && <span className="fc-bar" />}
    </button>
  )
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const tok = m[0]
    if (tok[0] === '`') out.push(<code key={i++}>{tok.slice(1, -1)}</code>)
    else if (tok[0] === '*') out.push(<strong key={i++}>{tok.slice(2, -2)}</strong>)
    else {
      const [, label] = /\[([^\]]+)\]/.exec(tok)!
      out.push(<u key={i++}>{label}</u>)
    }
    last = m.index + tok.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Minimal markdown: fences, headings, bullet/numbered lists, inline code/bold. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  const lines = text.split('\n')
  let i = 0
  let k = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trimStart().startsWith('```')) {
      const info = line.trim().slice(3).trim()
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) body.push(lines[i++])
      const closed = i < lines.length
      i++
      const file = /^(?:ui\s+)?([\w./\\-]+\.ui)$/.exec(info)?.[1]
      if (file) blocks.push(<FileCard key={k++} file={file} lines={body.length} done={closed} />)
      else blocks.push(<pre key={k++}>{body.join('\n')}</pre>)
      continue
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = []
      const ordered = /^\s*\d+\./.test(line)
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''))
      const L = ordered ? 'ol' : 'ul'
      blocks.push(
        <L key={k++}>
          {items.map((it, j) => (
            <li key={j}>{inline(it)}</li>
          ))}
        </L>
      )
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const cells = lines[i].trim().slice(1, -1).split('|').map((c) => c.trim())
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells)
        i++
      }
      const [head, ...rest] = rows
      blocks.push(
        <div key={k++} className="md-table-wrap">
          <table className="md-table">
            <thead>
              <tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {rest.map((r, ri) => (
                <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }
    const h = /^(#{1,4})\s+(.*)/.exec(line)
    if (h) {
      blocks.push(<div key={k++} className="md-h">{inline(h[2])}</div>)
      i++
      continue
    }
    if (!line.trim()) {
      i++
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(\s*([-*]|\d+\.)\s+|#{1,4}\s|\s*```|\s*\|)/.test(lines[i])) para.push(lines[i++])
    blocks.push(
      <p key={k++}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(p)}
          </Fragment>
        ))}
      </p>
    )
  }
  return <div className="md">{blocks}</div>
}
