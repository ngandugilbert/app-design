import { AlertCircle, AlertTriangle, Cloud, CloudAlert, CloudOff, CloudUpload, Wand2, ChevronsUpDown, FileCode2, FolderOpen, House, PanelLeftClose, Plus, Settings, Smartphone, SwatchBook } from 'lucide-react'
import { SelectionLoader } from './Loaders'
import { UpdateButton } from './Update'
import { Switch } from './Skills'
import { useEffect, useMemo, useState } from 'react'
import * as Go from '../../bindings/app-design/app'
import { DS, sortFiles } from '../engine/doc'
import { fixAllIssues, goHome, openProject, saveFile, selectNode, setAutoFix, toggleLeft } from '../state/actions'
import { uploadProject } from '../state/cloud'
import { store, useStore } from '../state/store'

/** Files the agent is touching right now → short status. */
export function useLiveFiles() {
  const chat = useStore((s) => s.chat)
  const busy = useStore((s) => s.busy)
  const streaming = useStore((s) => s.streaming)
  return useMemo(() => {
    const m = new Map<string, string>()
    if (!busy) return m
    for (const c of chat.slice(-30)) {
      if (c.kind === 'tool' && (c.status === 'in_progress' || c.status === 'pending')) {
        c.paths?.forEach((p) => m.set(p.replace(/\\/g, '/').split('/').pop()!, 'editing'))
      }
    }
    for (const [f, n] of Object.entries(streaming)) m.set(f.split('/').pop()!, `writing · ${n} lines`)
    return m
  }, [chat, busy, streaming])
}

function ProjectMenu({ onClose }: { onClose: () => void }) {
  const [recent, setRecent] = useState<string[]>([])
  const current = useStore((s) => s.project?.dir)
  useEffect(() => {
    Go.RecentProjects().then((r) => setRecent((r ?? []).filter((x) => x !== current)))
  }, [current])
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div className="menu">
        <button className="menu-item" onClick={() => (onClose(), goHome())}>
          <House size={14} /> Home
        </button>
        <button className="menu-item" onClick={() => (onClose(), openProject())}>
          <FolderOpen size={14} /> Open folder…
        </button>
        {recent.length > 0 && <div className="menu-label">Recent</div>}
        {recent.slice(0, 6).map((r) => (
          <button key={r} className="menu-item" onClick={() => (onClose(), openProject(r))} title={r}>
            <span className="menu-dot" />
            <span className="menu-text">{r.split(/[\\/]/).pop()}</span>
          </button>
        ))}
      </div>
    </>
  )
}

function IssuesSection() {
  const errors = useStore((s) => s.doc.errors)
  const autoFix = useStore((s) => s.autoFix)
  const connected = useStore((s) => s.agent.state === 'connected')
  const busy = useStore((s) => s.busy)
  const [all, setAll] = useState(false)
  const nErr = errors.filter((e) => e.level !== 'warning').length
  const nWarn = errors.length - nErr
  const shown = all ? errors : errors.slice(0, 6)
  return (
    <div className="sb-section">
      <div className="sb-title">
        Issues
        {nErr > 0 && <span className="sb-count err">{nErr}</span>}
        {nWarn > 0 && <span className="sb-count warn">{nWarn}</span>}
        {!errors.length && <span className="sb-count ok">none</span>}
        <span style={{ flex: 1 }} />
        <span
          className="autofix"
          title={autoFix ? 'Auto-fix is on: issues the agent introduces are sent back to it to fix (up to 3 rounds)' : 'Auto-fix is off'}
        >
          Auto-fix
          <Switch small on={autoFix} onChange={setAutoFix} />
        </span>
      </div>
      {shown.map((e, i) => (
        <button
          key={i}
          className={`sb-item issue ${e.level ?? 'error'}`}
          title={`${e.msg}${e.src ? `\n${e.src}` : ''}`}
          onClick={() => store.set({ codeOpen: true, activeFile: e.file, jumpLine: { file: e.file, line: e.line, v: Date.now() } })}
        >
          {e.level === 'warning' ? <AlertTriangle size={13} /> : <AlertCircle size={13} />}
          <span className="sb-label">{e.msg}</span>
          <span className="sb-aside mono">{e.file.replace(/\.ui$/, '')}:{e.line}</span>
        </button>
      ))}
      {errors.length > 6 && (
        <button className="sb-more" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${errors.length}`}</button>
      )}
      {errors.length > 0 && (
        <button className="btn ghost xs sb-fix" disabled={!connected} onClick={fixAllIssues} title={connected ? '' : 'Connect an agent first'}>
          <Wand2 size={12} /> {busy ? 'Queue fix' : 'Fix with agent'}
        </button>
      )}
    </div>
  )
}

/** Where the open project is saved, and the way to change that. */
function CloudRow() {
  const dir = useStore((s) => s.project?.dir ?? '')
  const signedIn = useStore((s) => s.account.signedIn)
  const st = useStore((s) => s.cloud[dir])
  const state = st?.state ?? 'local'
  const [icon, label] = !signedIn
    ? [<Cloud size={14} />, 'Sign in to sync']
    : state === 'local'
      ? [<CloudUpload size={14} />, 'Save to cloud']
      : state === 'syncing'
        ? [<CloudUpload size={14} />, 'Uploading…']
        : state === 'offline'
          ? [<CloudOff size={14} />, 'Offline · saved here']
          : state === 'error'
            ? [<CloudAlert size={14} />, 'Sync problem']
            : [<Cloud size={14} />, 'Saved to cloud']
  const skipped = st?.skipped?.length ? `Too large to upload: ${st.skipped.join(', ')}` : ''
  const click = () => {
    if (!signedIn) store.set({ showAccount: true })
    else if (state === 'local') uploadProject(dir)
    else Go.SyncNow()
  }
  return (
    <button className="sb-item" onClick={click} title={[st?.message, skipped].filter(Boolean).join('\n')}>
      {icon} <span className="sb-label">{label}</span>
      {skipped && <span className="sb-count warn">{st!.skipped!.length}</span>}
    </button>
  )
}

export function Sidebar() {
  const project = useStore((s) => s.project)
  const doc = useStore((s) => s.doc)
  const files = useStore((s) => s.files)
  const selected = useStore((s) => s.selected)
  const codeOpen = useStore((s) => s.codeOpen)
  const activeFile = useStore((s) => s.activeFile)
  const live = useLiveFiles()
  const [menu, setMenu] = useState(false)
  const names = useMemo(() => sortFiles(Object.keys(files)), [files])
  const selScreen = selected?.split('/')[0]

  const focus = (name: string) => store.set({ focus: { screen: name, v: Date.now() } })
  const newFile = () => {
    const n = prompt('New screen file (e.g. profile.ui)')
    if (!n) return
    const name = n.endsWith('.ui') ? n : n + '.ui'
    const screen = name.replace(/\.ui$/, '').replace(/(^|[-_ ])(\w)/g, (_, __, c) => c.toUpperCase())
    saveFile(name, `screen ${screen}\n  bar "${screen}"\n  col p16 g12\n    text : New screen\n`, true, `Add screen ${screen}`)
    store.set({ activeFile: name })
  }

  return (
    <aside className="sidebar left">
      <div className="sb-head">
        <button className="proj-btn" onClick={() => setMenu(true)} title={project?.dir}>
          <span className="logo-mark" />
          <span className="proj-meta">
            <span className="proj-name">{project?.name}</span>
            <span className="proj-sub">{doc.appName}</span>
          </span>
          <ChevronsUpDown size={13} className="muted" />
        </button>
        <button className="icon-btn" title="Hide sidebar" onClick={() => toggleLeft(false)}><PanelLeftClose size={15} /></button>
        {menu && <ProjectMenu onClose={() => setMenu(false)} />}
      </div>

      <div className="sb-scroll">
        <div className="sb-section">
          <div className="sb-title">Pages <span className="sb-count">{doc.screens.length}</span></div>
          <button className={`sb-item ${selScreen === DS ? 'on' : ''}`} onClick={() => focus(DS)}>
            <SwatchBook size={14} /> <span className="sb-label">Design system</span>
          </button>
          {doc.screens.map((s) => {
            const status = live.get(s.file)
            return (
              <button
                key={s.name}
                className={`sb-item ${selScreen === s.name ? 'on' : ''}`}
                onClick={() => (focus(s.name), selectNode(s.name))}
              >
                <Smartphone size={14} />
                <span className="sb-label">{s.name}</span>
                {status ? <span title={status} style={{ display: 'flex' }}><SelectionLoader size={12} /></span> : <span className="sb-aside">{s.file.replace(/\.ui$/, '')}</span>}
              </button>
            )
          })}
          {!doc.screens.length && <div className="sb-empty">No screens yet. Ask your agent.</div>}
        </div>

        <div className="sb-section">
          <div className="sb-title">
            Files
            <span style={{ flex: 1 }} />
            <button className="icon-btn xs" title="New file" onClick={newFile}><Plus size={13} /></button>
          </div>
          {names.map((n) => {
            const errs = doc.errors.filter((e) => e.file === n).length
            return (
              <button
                key={n}
                className={`sb-item ${codeOpen && activeFile === n ? 'on' : ''}`}
                onClick={() => store.set({ codeOpen: true, activeFile: n })}
              >
                <FileCode2 size={14} />
                <span className="sb-label mono">{n}</span>
                {errs > 0 ? <span className="sb-err">{errs}</span> : live.has(n) ? <SelectionLoader size={12} /> : null}
              </button>
            )
          })}
        </div>

        <IssuesSection />
      </div>

      <div className="sb-foot">
        <CloudRow />
        <UpdateButton variant="sidebar" />
        <button className="sb-item" onClick={() => store.set({ showSettings: true })}><Settings size={14} /> <span className="sb-label">Settings</span></button>
      </div>
    </aside>
  )
}
