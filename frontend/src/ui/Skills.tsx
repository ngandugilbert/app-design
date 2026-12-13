import { Copy, Paperclip, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { attachSkill, deleteSkill, refreshSkills, saveSkill, setSkillEnabled } from '../state/actions'
import { SkillInfo, store, useStore } from '../state/store'
import { Markdown } from './Markdown'

const TEMPLATE = (name: string) => `---
name: ${name}
description: What this skill covers and when the agent should load it (one sentence).
---
# ${name.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}

## Rules
- …

## Example
\`\`\`
col p16 g12
  h2 : Example
\`\`\`
`

export function Switch({ on, onChange, title, small }: { on: boolean; onChange: (v: boolean) => void; title?: string; small?: boolean }) {
  return (
    <button
      className={`switch ${on ? 'on' : ''} ${small ? 'small' : ''}`}
      role="switch"
      aria-checked={on}
      title={title}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!on)
      }}
    >
      <span />
    </button>
  )
}

export function SkillsModal() {
  const skills = useStore((s) => s.skills)
  const initial = useStore((s) => s.showSkills)
  const connected = useStore((s) => s.agent.state === 'connected')
  const [sel, setSel] = useState<string>(initial || '')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<{ name: string; content: string; isNew: boolean } | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    refreshSkills()
  }, [])
  useEffect(() => {
    if (!sel && skills.length) setSel(skills[0].name)
  }, [skills, sel])

  const list = useMemo(
    () => skills.filter((s) => !q || s.name.includes(q.toLowerCase()) || s.description.toLowerCase().includes(q.toLowerCase())),
    [skills, q]
  )
  const cur = skills.find((s) => s.name === sel)
  const close = () => store.set({ showSkills: null })

  const startNew = () => {
    let n = 'my-skill'
    for (let i = 2; skills.some((s) => s.name === n); i++) n = `my-skill-${i}`
    setEdit({ name: n, content: TEMPLATE(n), isNew: true })
    setErr(null)
  }
  const save = async () => {
    if (!edit) return
    const name = /^name:\s*(.+)$/m.exec(edit.content)?.[1].trim() ?? edit.name
    const e = await saveSkill(name, edit.content)
    if (e) return setErr(e.replace(/^Error:\s*/, ''))
    setEdit(null)
    setErr(null)
    setSel(name)
  }

  const group = (src: SkillInfo['source']) => list.filter((s) => s.source === src)

  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal skills-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sk-left">
          <div className="sk-left-head">
            <h2>Skills</h2>
            <button className="btn ghost xs" onClick={startNew}><Plus size={12} /> New</button>
          </div>
          <p className="sk-intro">Focused design guides your agent loads when a task matches. Turn off any you don't want it to use.</p>
          <div className="sk-search">
            <Search size={13} />
            <input placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="sk-list">
            {(['project', 'builtin'] as const).map((src) =>
              group(src).length ? (
                <div key={src}>
                  <div className="sb-title">{src === 'builtin' ? 'Built-in' : 'This project'}</div>
                  {group(src).map((s) => (
                    <button key={s.name} className={`sk-row ${sel === s.name && !edit ? 'on' : ''} ${s.enabled ? '' : 'off'}`} onClick={() => (setSel(s.name), setEdit(null))}>
                      <span className="sk-row-main">
                        <span className="sk-name">{s.name}</span>
                        <span className="sk-desc">{s.description}</span>
                      </span>
                      <Switch on={s.enabled} onChange={(v) => setSkillEnabled(s.name, v)} title={s.enabled ? 'Enabled for the agent' : 'Disabled'} />
                    </button>
                  ))}
                </div>
              ) : null
            )}
          </div>
        </div>

        <div className="sk-right">
          <div className="sk-right-head">
            {edit ? (
              <>
                <span className="sk-title">{edit.isNew ? 'New skill' : `Edit ${edit.name}`}</span>
                <span style={{ flex: 1 }} />
                <button className="btn ghost sm" onClick={() => (setEdit(null), setErr(null))}>Cancel</button>
                <button className="btn primary sm" onClick={save}>Save skill</button>
              </>
            ) : cur ? (
              <>
                <span className="sk-title">{cur.name}</span>
                <span className={`ctag ${cur.source === 'project' ? 'answered' : ''}`}>{cur.source === 'project' ? (cur.overrides ? 'Custom · overrides built-in' : 'Custom') : 'Built-in'}</span>
                <span style={{ flex: 1 }} />
                <button className="btn ghost sm" disabled={!cur.enabled} title={connected ? 'Send this guide with your next message' : 'Attach to your next message'} onClick={() => (attachSkill(cur.name), close())}>
                  <Paperclip size={12} /> Attach to message
                </button>
                {cur.source === 'builtin' ? (
                  <button className="btn ghost sm" title="Copy into this project to customize" onClick={() => setEdit({ name: cur.name, content: cur.content, isNew: true })}>
                    <Copy size={12} /> Customize
                  </button>
                ) : (
                  <>
                    <button className="icon-btn" title="Edit" onClick={() => setEdit({ name: cur.name, content: cur.content, isNew: false })}><Pencil size={14} /></button>
                    <button
                      className="icon-btn"
                      title={cur.overrides ? 'Delete customization (restores the built-in)' : 'Delete'}
                      onClick={() => confirm(`Delete ${cur.name}?`) && deleteSkill(cur.name).then(() => setSel(''))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </>
            ) : null}
            <button className="icon-btn" onClick={close}><X size={15} /></button>
          </div>
          {edit ? (
            <div className="sk-editor">
              <textarea spellCheck={false} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
              <div className="sk-help">
                {err ? <span className="sk-err">{err}</span> : <>The <code>description</code> tells the agent <b>when</b> to load this skill. Keep skills focused; include UIL examples.</>}
              </div>
            </div>
          ) : cur ? (
            <div className="sk-body">
              <div className="sk-when"><b>When to use</b> {cur.description}</div>
              <Markdown text={cur.body} />
              <div className="sk-path">Agent reads it via <code>get_skill("{cur.name}")</code> or <code>{cur.path}</code></div>
            </div>
          ) : (
            <div className="empty">No skills.</div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Composer popover for attaching skills to the next message. */
export function SkillPicker({ filter, onPick, onClose }: { filter: string; onPick: (name: string) => void; onClose: () => void }) {
  const skills = useStore((s) => s.skills)
  const attached = useStore((s) => s.skillAttach)
  const list = skills.filter((s) => s.enabled && !attached.some((a) => a.name === s.name) && (!filter || s.name.includes(filter.toLowerCase())))
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div className="skill-picker">
        <div className="sp-head">
          <span>Attach a skill</span>
          <button className="link-btn" onClick={() => (onClose(), store.set({ showSkills: '' }))}>Manage</button>
        </div>
        {list.length === 0 && <div className="sp-empty">No matching skills</div>}
        {list.slice(0, 8).map((s) => (
          <button key={s.name} className="sp-row" onClick={() => onPick(s.name)}>
            <span className="sp-main">
              <span className="sp-name">{s.name}</span>
              <span className="sp-desc">{s.description}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  )
}
