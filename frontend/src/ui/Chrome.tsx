import { ArrowDownToLine, Bot, Copy, Plug, Plus, ScrollText, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { ReactNode, useEffect, useState } from 'react'
import * as Go from '../../bindings/app-design/app'
import { connectAgent, disconnectAgent, saveAgents, setAgentModel, setAutoApprove, setAutoFix, setDesignReview } from '../state/actions'
import { AgentConfig, store, useStore } from '../state/store'
import { ExternalMCPSettings } from './ExternalMCP'
import { SettingRow, Switch } from './SettingRow'
import { Select } from './Select'
import { UpdateSettings } from './Update'

type Section = 'general' | 'agents' | 'outside' | 'updates' | 'log'
const SECTIONS: { id: Section; label: string; icon: ReactNode; title: string; desc: string }[] = [
  { id: 'general', label: 'General', icon: <SlidersHorizontal size={15} />, title: 'General', desc: 'How the agent works on your designs.' },
  { id: 'agents', label: 'Agents', icon: <Bot size={15} />, title: 'Agents', desc: 'Agents that speak the Agent Client Protocol over stdio. Each command runs in the project folder.' },
  { id: 'outside', label: 'Outside agents', icon: <Plug size={15} />, title: 'Outside agents', desc: 'Let agents running elsewhere on this computer link to a design over MCP.' },
  { id: 'updates', label: 'Updates', icon: <ArrowDownToLine size={15} />, title: 'Updates', desc: 'New versions of App Design are published on GitHub.' },
  { id: 'log', label: 'Agent log', icon: <ScrollText size={15} />, title: 'Agent log', desc: 'Raw output from the connected agent, for troubleshooting.' },
]

export function SettingsModal() {
  const settings = useStore((s) => s.settings)
  const open = useStore((s) => s.showSettings)
  const [section, setSection] = useState<Section>(typeof open === 'string' ? open : 'general')
  const close = () => store.set({ showSettings: false })
  const sec = SECTIONS.find((x) => x.id === section)!
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal settings-modal" onClick={(e) => e.stopPropagation()}>
        <nav className="set-nav">
          <div className="set-nav-title">Settings</div>
          {SECTIONS.map((x) => (
            <button key={x.id} className={`set-nav-item ${section === x.id ? 'on' : ''}`} onClick={() => setSection(x.id)}>
              {x.icon} {x.label}
            </button>
          ))}
        </nav>
        <div className="set-main">
          <div className="set-head">
            <div>
              <h2>{sec.title}</h2>
              <p>{sec.desc}</p>
            </div>
            <button className="icon-btn" onClick={close} title="Close (Esc)"><X size={16} /></button>
          </div>
          <div className="set-body">
            {section === 'general' && <GeneralSettings autoApprove={!!settings?.autoApprove} />}
            {section === 'agents' && (
              <>
                <AgentConnection />
                <div className="set-group-title">Installed agents</div>
                <AgentSettings initial={settings?.agents ?? []} />
              </>
            )}
            {section === 'outside' && <ExternalMCPSettings />}
            {section === 'updates' && <UpdateSettings />}
            {section === 'log' && <LogSettings />}
          </div>
        </div>
      </div>
    </div>
  )
}

function GeneralSettings({ autoApprove }: { autoApprove: boolean }) {
  const autoFix = useStore((s) => s.autoFix)
  const designReview = useStore((s) => s.designReview)
  const skills = useStore((s) => s.skills)
  return (
    <>
      <div className="set-group-title">Agent</div>
      <div className="set-group">
        <SettingRow title="Auto-approve project edits" desc="Reads and edits inside the project folder run without asking. Anything else still asks." onClick={() => setAutoApprove(!autoApprove)}>
          <Switch on={autoApprove} />
        </SettingRow>
        <SettingRow title="Auto-fix issues" desc="When a turn leaves new errors or warnings, send them back to the agent to fix, up to 3 rounds." onClick={() => setAutoFix(!autoFix)}>
          <Switch on={autoFix} />
        </SettingRow>
      </div>
      <div className="set-group-title">Design</div>
      <div className="set-group">
        <SettingRow title="Design review" desc="After the agent changes screens, it looks at the renders, scores them on hierarchy, rhythm, type, color, character and platform fit, and fixes anything weak." onClick={() => setDesignReview(!designReview)}>
          <Switch on={designReview} />
        </SettingRow>
        <SettingRow title="Skills" desc={`Focused design guides. App Design sends the ones that fit each request to the agent. ${skills.filter((s) => s.enabled).length} of ${skills.length} enabled.`}>
          <button className="btn ghost sm" onClick={() => store.set({ showSettings: false, showSkills: '' })}>Manage</button>
        </SettingRow>
        <SettingRow title="Language reference" desc="The UIL syntax your agent designs with.">
          <button className="btn ghost sm" onClick={() => store.set({ showSettings: false, showHelp: true })}>Open</button>
        </SettingRow>
      </div>
    </>
  )
}

const STATE_TEXT: Record<string, string> = { connected: 'Connected', connecting: 'Connecting…', auth: 'Waiting for you to sign in', error: 'Disconnected', idle: 'Not connected' }

/** The agent this project talks to, and the model it uses. */
function AgentConnection() {
  const agent = useStore((s) => s.agent)
  const settings = useStore((s) => s.settings)
  const project = useStore((s) => s.project)
  const live = agent.state === 'connected' || agent.state === 'auth' || agent.state === 'connecting'
  const [pick, setPick] = useState(agent.agentId || settings?.lastAgent || settings?.agents[0]?.id || '')
  const id = live ? agent.agentId ?? pick : pick
  const cfg = settings?.agents.find((a) => a.id === id)
  const liveModels = live && agent.agentId === id && agent.models?.length ? agent.models : null
  const models = liveModels ?? cfg?.models ?? []
  const inUse = liveModels ? models.find((m) => m.id === agent.model)?.name : undefined
  const status = agent.state === 'error' && agent.message ? agent.message : !project && !live ? 'Open a project to connect.' : (STATE_TEXT[agent.state] ?? '')
  const modelDesc = !cfg
    ? ''
    : !models.length
      ? `Connect ${cfg.name} once to see the models it offers.`
      : inUse
        ? `Used for every new conversation. Now using ${inUse}.`
        : 'Used for every new conversation.'
  return (
    <>
      <div className="set-group-title">This project</div>
      <div className="set-group">
        <SettingRow title="Agent" desc={status}>
          {live ? (
            <span className="set-value">{agent.name}</span>
          ) : (
            <Select variant="ghost" value={pick} onChange={setPick} align="end" options={(settings?.agents ?? []).map((a) => ({ value: a.id, label: a.name, hint: [a.command, ...(a.args ?? [])].join(' ') }))} />
          )}
          {live ? (
            <button className="btn ghost sm" onClick={disconnectAgent}>Disconnect</button>
          ) : (
            <button className="btn primary sm" disabled={!pick || !project} onClick={() => connectAgent(pick)}>Connect</button>
          )}
        </SettingRow>
        <SettingRow title="Model" desc={modelDesc}>
          <Select
            variant="ghost"
            align="end"
            value={cfg?.model ?? ''}
            disabled={!cfg || !models.length}
            onChange={(v) => cfg && setAgentModel(cfg.id, v)}
            options={[{ value: '', label: 'Agent default' }, ...models.map((m) => ({ value: m.id, label: m.name, hint: m.description }))]}
          />
        </SettingRow>
      </div>
    </>
  )
}

function AgentSettings({ initial }: { initial: AgentConfig[] }) {
  const [agents, setAgents] = useState<AgentConfig[]>(initial)
  const dirty = JSON.stringify(agents) !== JSON.stringify(initial)
  const update = (i: number, patch: Partial<AgentConfig>) => setAgents(agents.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  return (
    <>
      <div className="set-group agent-list">
        <div className="agent-cols">
          <span>Name</span>
          <span>Command</span>
          <span>Arguments</span>
          <span />
        </div>
        {agents.map((a, i) => (
          <div key={i} className="agent-line">
            <input value={a.name} placeholder="Name" onChange={(e) => update(i, { name: e.target.value, id: a.id || e.target.value.toLowerCase().replace(/\W+/g, '-') })} />
            <input className="mono" value={a.command} placeholder="command" onChange={(e) => update(i, { command: e.target.value })} />
            <input className="mono" value={a.args.join(' ')} placeholder="arguments" onChange={(e) => update(i, { args: e.target.value.split(' ').filter(Boolean) })} />
            <button className="icon-btn" title={`Remove ${a.name || 'agent'}`} onClick={() => setAgents(agents.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <button className="agent-add" onClick={() => setAgents([...agents, { id: `agent-${agents.length + 1}`, name: 'Custom agent', command: '', args: [] }])}>
          <Plus size={14} /> Add agent
        </button>
      </div>
      <div className={`set-save ${dirty ? 'show' : ''}`}>
        <span>Unsaved changes</span>
        <span style={{ flex: 1 }} />
        <button className="btn ghost sm" onClick={() => setAgents(initial)}>Discard</button>
        <button className="btn primary sm" onClick={() => saveAgents(agents)}>Save</button>
      </div>
    </>
  )
}

function LogSettings() {
  const logs = useStore((s) => s.logs)
  const text = logs.slice(-300).join('\n')
  return (
    <div className="set-log">
      <div className="set-log-bar">
        <span>{logs.length ? `${logs.length} lines` : 'No output yet'}</span>
        <span style={{ flex: 1 }} />
        {logs.length > 0 && (
          <button className="btn ghost sm" onClick={() => navigator.clipboard.writeText(text)}><Copy size={13} /> Copy</button>
        )}
      </div>
      <pre className="logs">{text || 'Connect an agent and its output appears here.'}</pre>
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
