import { Check, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import * as Go from '../../wailsjs/go/main/App'
import { EventsOn } from '../../wailsjs/runtime/runtime'
import { SettingRow, Switch } from './SettingRow'

interface Status {
  enabled: boolean
  running: boolean
  url: string
  token: string
  bridge: string
  error: string
  note: string
  client: string
  tool: string
  lastUsed: number
}

type Client = 'claude' | 'json' | 'stdio'
const CLIENTS: { id: Client; label: string; hint: string }[] = [
  { id: 'claude', label: 'Claude Code', hint: 'Run this in a terminal, in the folder you work in.' },
  { id: 'json', label: 'Cursor, Windsurf, others', hint: 'Add this to the app’s MCP config (for Cursor: ~/.cursor/mcp.json).' },
  { id: 'stdio', label: 'Claude Desktop', hint: 'For apps that only start MCP servers as commands. Add this to claude_desktop_config.json.' },
]

function snippet(c: Client, st: Status, token: string): string {
  if (c === 'claude') return `claude mcp add --transport http app-design ${st.url} --header "Authorization: Bearer ${token}"`
  const server =
    c === 'json'
      ? { type: 'http', url: st.url, headers: { Authorization: `Bearer ${token}` } }
      : { command: st.bridge, args: ['--mcp-bridge', st.url], env: { APP_DESIGN_MCP_TOKEN: token } }
  return JSON.stringify({ mcpServers: { 'app-design': server } }, null, 2)
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s} s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString()
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="btn ghost sm mcp-copy"
      onClick={() => {
        navigator.clipboard.writeText(text)
        setDone(true)
        window.setTimeout(() => setDone(false), 1400)
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : label}
    </button>
  )
}

/** Settings section: the MCP server that agents outside the app connect to. */
export function ExternalMCPSettings() {
  const [st, setSt] = useState<Status | null>(null)
  const [client, setClient] = useState<Client>('claude')
  const [reveal, setReveal] = useState(false)
  const [, tick] = useState(0)

  useEffect(() => {
    Go.ExternalMCPStatus().then((s) => setSt(s as Status))
    const off = EventsOn('mcp:activity', (s: Status) => setSt(s))
    const t = window.setInterval(() => tick((n) => n + 1), 30000) // keeps "x min ago" fresh
    return () => {
      off()
      window.clearInterval(t)
    }
  }, [])

  if (!st) return null
  const toggle = async () => setSt((await Go.SetExternalMCP(!st.enabled)) as Status)
  const newKey = async () => {
    if (confirm('Make a new key? Agents using the current key lose access.')) setSt((await Go.ResetExternalMCPToken()) as Status)
  }
  const shown = reveal ? st.token : st.token.slice(0, 6) + '•'.repeat(18)
  const info = CLIENTS.find((c) => c.id === client)!

  return (
    <>
      <div className="set-group">
        <SettingRow title="Allow outside agents" desc="Claude Code, Cursor or any MCP client can open a design, read and edit its screens, see renders and answer comments. Edits show live on the canvas and can be undone." onClick={toggle}>
          <Switch on={st.enabled} />
        </SettingRow>
        {st.enabled && (
          <div className="mcp-status-row">
            <span className={`mcp-dot ${st.running && !st.error ? '' : 'err'}`} />
            {st.error ? <span className="mcp-err">Could not start: {st.error}</span> : <code>{st.url}</code>}
            <span style={{ flex: 1 }} />
            <span className="mcp-last">{st.lastUsed ? <>{st.client || 'An agent'} used {st.tool} {ago(st.lastUsed)}</> : 'Waiting for an agent'}</span>
          </div>
        )}
      </div>
      {st.note && <div className="mcp-note">{st.note}</div>}

      {st.enabled && (
        <>
          <div className="set-group-title">Connect an agent</div>
          <div className="set-group mcp-setup">
            <div className="seg-ctl small" role="tablist">
              {CLIENTS.map((c) => (
                <button key={c.id} role="tab" aria-selected={client === c.id} className={client === c.id ? 'on' : ''} onClick={() => setClient(c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
            <p className="mcp-hint">{info.hint}</p>
            <div className="mcp-snippet">
              <pre>{snippet(client, st, shown)}</pre>
              <CopyButton text={snippet(client, st, st.token)} />
            </div>
          </div>

          <div className="set-group-title">Access key</div>
          <div className="set-group">
            <div className="mcp-key">
              <code className="mcp-key-value">{shown}</code>
              <button className="icon-btn" title={reveal ? 'Hide key' : 'Show key'} onClick={() => setReveal(!reveal)}>
                {reveal ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <CopyButton text={st.token} label="Copy" />
            </div>
            <SettingRow title="Make a new key" desc="Agents set up with the current key lose access until you update their config.">
              <button className="btn ghost sm" onClick={newKey}><RefreshCw size={13} /> New key</button>
            </SettingRow>
          </div>
          <p className="set-foot">Only programs on this computer that have the key can connect. The address and key stay the same across restarts.</p>
        </>
      )}
    </>
  )
}
