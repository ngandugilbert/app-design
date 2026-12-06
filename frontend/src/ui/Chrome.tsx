import { BookOpen, Code2, FolderOpen, Hexagon, MessageSquarePlus, MousePointer2, Play, Plug, PlugZap, Plus, Settings as Gear, Trash2, X } from 'lucide-react'
import { ReactNode, useEffect, useState } from 'react'
import * as Go from '../../wailsjs/go/main/App'
import { connectAgent, disconnectAgent, openProject, saveAgents, setAutoApprove } from '../state/actions'
import { AgentConfig, store, Tool, useStore } from '../state/store'

export function TopBar() {
  const project = useStore((s) => s.project)
  const tool = useStore((s) => s.tool)
  const codeOpen = useStore((s) => s.codeOpen)
  const agent = useStore((s) => s.agent)
  const settings = useStore((s) => s.settings)
  const screens = useStore((s) => s.doc.screens.length)
  const errors = useStore((s) => s.doc.errors.length)
  const [pick, setPick] = useState(settings?.lastAgent || settings?.agents[0]?.id || '')
  useEffect(() => {
    if (!pick && settings) setPick(settings.lastAgent || settings.agents[0]?.id || '')
  }, [settings, pick])

  const tools: { id: Tool; icon: ReactNode; label: string; key: string }[] = [
    { id: 'select', icon: <MousePointer2 size={15} />, label: 'Select', key: 'V' },
    { id: 'comment', icon: <MessageSquarePlus size={15} />, label: 'Comment', key: 'C' },
    { id: 'play', icon: <Play size={15} />, label: 'Prototype', key: 'P' },
  ]
  const busyConnecting = agent.state === 'connecting'
  const live = agent.state === 'connected' || agent.state === 'auth' || busyConnecting

  return (
    <div className="topbar">
      <div className="brand"><Hexagon size={18} /> </div>
      <button className="proj" onClick={() => openProject()} title="Open another project">
        <FolderOpen size={14} /> {project?.name}
      </button>
      <span className="muted small">{screens} screen{screens === 1 ? '' : 's'}{errors ? ` · ${errors} issue${errors === 1 ? '' : 's'}` : ''}</span>
      <div className="tools">
        {tools.map((t) => (
          <button key={t.id} className={tool === t.id ? 'on' : ''} onClick={() => store.set({ tool: t.id, draft: null })} title={`${t.label} (${t.key})`}>
            {t.icon}
          </button>
        ))}
      </div>
      <span style={{ flex: 1 }} />
      <button className={`icon-btn ${codeOpen ? 'on' : ''}`} title="Code (UIL source)" onClick={() => store.set({ codeOpen: !codeOpen })}><Code2 size={16} /></button>
      <button className="icon-btn" title="Language reference" onClick={() => store.set({ showHelp: true })}><BookOpen size={16} /></button>
      <div className="agent-box">
        <span className={`status-dot ${agent.state}`} title={agent.message ?? agent.state} />
        {live ? (
          <>
            <span className="agent-name">{agent.name}{busyConnecting ? ' · connecting…' : agent.state === 'auth' ? ' · sign in' : ''}</span>
            <button className="icon-btn" title="Disconnect" onClick={disconnectAgent}><PlugZap size={15} /></button>
          </>
        ) : (
          <>
            <select value={pick} onChange={(e) => setPick(e.target.value)}>
              {settings?.agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <button className="btn primary sm" disabled={!pick} onClick={() => connectAgent(pick)}><Plug size={13} /> Connect</button>
          </>
        )}
      </div>
      <button className="icon-btn" title="Settings" onClick={() => store.set({ showSettings: true })}><Gear size={16} /></button>
    </div>
  )
}

export function Welcome() {
  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => {
    Go.RecentProjects().then((r) => setRecent(r ?? []))
  }, [])
  return (
    <div className="welcome">
      <div className="welcome-card">
        <div className="welcome-logo"><Hexagon size={34} /></div>
        <h1>App Design</h1>
        <p>Design mobile apps with your own local AI agents. Agents write compact <code>.ui</code> files; you watch screens render live and steer with comments.</p>
        <button className="btn primary lg" onClick={() => openProject()}><FolderOpen size={16} /> Open or create a project folder</button>
        {recent.length > 0 && (
          <div className="recent">
            <div className="muted small">Recent</div>
            {recent.map((r) => (
              <button key={r} onClick={() => openProject(r)}>
                <b>{r.split(/[\\/]/).pop()}</b>
                <span>{r}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function SettingsModal() {
  const settings = useStore((s) => s.settings)
  const logs = useStore((s) => s.logs)
  const [agents, setAgents] = useState<AgentConfig[]>(settings?.agents ?? [])
  const update = (i: number, patch: Partial<AgentConfig>) => setAgents(agents.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  const close = () => store.set({ showSettings: false })
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Settings</h2>
          <button className="icon-btn" onClick={close}><X size={16} /></button>
        </div>
        <h3>Agents (ACP)</h3>
        <p className="muted small">Any agent that speaks the Agent Client Protocol over stdio works. The command runs in the project folder.</p>
        <div className="agents-table">
          {agents.map((a, i) => (
            <div key={i} className="agent-row">
              <input value={a.name} placeholder="Name" onChange={(e) => update(i, { name: e.target.value, id: a.id || e.target.value.toLowerCase().replace(/\W+/g, '-') })} />
              <input value={a.command} placeholder="command" onChange={(e) => update(i, { command: e.target.value })} />
              <input className="grow" value={a.args.join(' ')} placeholder="args" onChange={(e) => update(i, { args: e.target.value.split(' ').filter(Boolean) })} />
              <button className="icon-btn" onClick={() => setAgents(agents.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
        <div className="row-gap">
          <button className="btn ghost sm" onClick={() => setAgents([...agents, { id: `agent-${agents.length + 1}`, name: 'Custom agent', command: '', args: [] }])}><Plus size={13} /> Add agent</button>
          <span style={{ flex: 1 }} />
          <button className="btn primary sm" onClick={() => saveAgents(agents)}>Save agents</button>
        </div>
        <h3>Permissions</h3>
        <label className="chk">
          <input type="checkbox" checked={!!settings?.autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />
          Auto-approve reads and edits inside the project folder (other tool calls still ask)
        </label>
        <h3>Agent log</h3>
        <pre className="logs">{logs.slice(-120).join('\n') || 'No output yet.'}</pre>
      </div>
    </div>
  )
}

export function HelpModal() {
  const [spec, setSpec] = useState('')
  useEffect(() => {
    Go.LanguageSpec().then(setSpec)
  }, [])
  const close = () => store.set({ showHelp: false })
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>UIL language reference</h2>
          <button className="icon-btn" onClick={close}><X size={16} /></button>
        </div>
        <div className="help-body">
          <pre className="spec">{spec}</pre>
        </div>
      </div>
    </div>
  )
}
