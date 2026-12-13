import { ArrowDownToLine, ExternalLink, RotateCw } from 'lucide-react'
import { BrowserOpenURL } from '../../wailsjs/runtime/runtime'
import { cancelUpdateDownload, checkForUpdates, downloadUpdate, installUpdate, setUpdateCheck, skipUpdate } from '../state/actions'
import { store, updateWaiting, UpdateStatus, useStore } from '../state/store'
import { SelectionLoader } from './Loaders'
import { Markdown } from './Markdown'
import { SettingRow, Switch } from './SettingRow'

const ago = (t?: number) => {
  if (!t) return ''
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(t).toLocaleDateString()
}

const mb = (n?: number) => (n ? `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB` : '')

/** "Update available" entry for the sidebar foot and the Home header. */
export function UpdateButton({ variant }: { variant: 'sidebar' | 'header' }) {
  const u = useStore((s) => s.update)
  if (!updateWaiting(u)) return null
  const ready = u!.state === 'ready'
  const label = ready ? 'Restart to update' : u!.state === 'downloading' ? `Downloading ${Math.round(u!.progress * 100)}%` : `Update to ${u!.latest}`
  const onClick = () => (ready ? installUpdate() : store.set({ showSettings: 'updates' }))
  if (variant === 'header')
    return (
      <button className="btn sm upd-head" onClick={onClick}>
        <ArrowDownToLine size={13} /> {label}
      </button>
    )
  return (
    <button className="sb-item upd-side" onClick={onClick}>
      <ArrowDownToLine size={14} /> <span className="sb-label">{label}</span>
    </button>
  )
}

function statusText(u: UpdateStatus): string {
  switch (u.state) {
    case 'checking':
      return 'Checking for updates…'
    case 'current':
      return [u.message || 'You have the latest version.', u.checkedAt && `Checked ${ago(u.checkedAt)}.`].filter(Boolean).join(' ')
    case 'error':
      return u.error ?? 'The update check failed.'
    case 'idle':
      return u.checkedAt ? `Checked ${ago(u.checkedAt)}.` : 'Not checked yet.'
    default:
      return `Version ${u.latest} is available.`
  }
}

/** Settings > Updates. */
export function UpdateSettings() {
  const u = useStore((s) => s.update)
  if (!u) return null
  const newer = !!u.latest && ['available', 'downloading', 'ready', 'installing'].includes(u.state)
  const failedDownload = u.state === 'error' && !!u.latest && u.latest !== u.current
  return (
    <>
      <div className="set-group">
        <SettingRow title={`App Design ${u.current}`} desc={statusText(u) + (u.dev ? ' This is a development build, so updates are shown but not installed.' : '')}>
          <button className="btn ghost sm" disabled={u.state === 'checking' || u.state === 'downloading' || u.state === 'installing'} onClick={checkForUpdates}>
            {u.state === 'checking' ? <SelectionLoader size={12} /> : <RotateCw size={13} />} Check now
          </button>
        </SettingRow>
        <SettingRow title="Check automatically" desc="Look for a new version when App Design starts and every few hours." onClick={() => setUpdateCheck(!u.autoCheck)}>
          <Switch on={u.autoCheck} />
        </SettingRow>
        {u.installError && <p className="upd-note err">{u.installError}</p>}
      </div>

      {(newer || failedDownload) && (
        <>
          <div className="set-group-title">New version</div>
          <div className="set-group">
            <SettingRow
              title={u.name && u.name !== u.latest && u.name !== `v${u.latest}` ? u.name : `Version ${u.latest}`}
              desc={[u.date && new Date(u.date).toLocaleDateString(), mb(u.size), u.skipped && 'Skipped'].filter(Boolean).join(' · ')}
            >
              {u.state === 'available' && !u.message && (
                <>
                  {!u.skipped && <button className="btn ghost sm" onClick={() => skipUpdate(u.latest!)}>Skip this version</button>}
                  <button className="btn primary sm" onClick={downloadUpdate}><ArrowDownToLine size={13} /> Download</button>
                </>
              )}
              {u.state === 'error' && <button className="btn primary sm" onClick={downloadUpdate}>Try again</button>}
              {u.state === 'downloading' && (
                <>
                  <span className="upd-pct">{Math.round(u.progress * 100)}%</span>
                  <button className="btn ghost sm" onClick={cancelUpdateDownload}>Cancel</button>
                </>
              )}
              {u.state === 'ready' && <button className="btn primary sm" disabled={u.dev} onClick={installUpdate}>Restart and install</button>}
              {u.state === 'installing' && <span className="upd-pct"><SelectionLoader size={12} /> Installing…</span>}
            </SettingRow>
            {u.state === 'downloading' && (
              <div className="upd-bar"><i style={{ width: `${Math.max(2, u.progress * 100)}%` }} /></div>
            )}
            {u.state === 'ready' && <p className="upd-note">App Design closes, installs the update and opens again. Your work is saved first.</p>}
            {u.message && <p className="upd-note">{u.message}</p>}
            {u.notes?.trim() && (
              <div className="upd-notes">
                <Markdown text={u.notes} />
              </div>
            )}
            {u.url && (
              <button className="agent-add" onClick={() => BrowserOpenURL(u.url!)}>
                <ExternalLink size={14} /> View release on GitHub
              </button>
            )}
          </div>
        </>
      )}
    </>
  )
}
