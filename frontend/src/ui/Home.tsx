import { AppWindow, ArrowRight, ArrowUp, Bot, Globe, Smartphone, Sparkles, Cloud, CloudDownload, CloudOff, CloudUpload, Trash2, UserRound, Eye, FolderOpen, MessageSquarePlus, Palette, Paperclip, Plus, Wand2, BookMarked, Folder, X } from 'lucide-react'
import { errText } from '../wails'
import { memo, ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as Go from '../../bindings/app-design/app'
import { UpdateButton } from './Update'
import { defaultSize, Device, DEVICE_NAMES, guessDevice, isPhone } from '../engine/device'
import { buildDoc } from '../engine/doc'
import { DEVICES, ScreenView } from '../engine/Render'
import { openProject, startFromIdea } from '../state/actions'
import { uploadProject } from '../state/cloud'
import { Attachment, CloudStatus, setStatus, store, useStore } from '../state/store'
import { Tile } from './Chat'
import { filesFrom, readFiles } from './files'
import { ArtboardLoader } from './Loaders'
import { Select } from './Select'

interface Preview {
  dir: string
  name: string
  files: Record<string, string>
  modified: number
}

const ago = (ms: number) => {
  if (!ms) return 'empty'
  const s = (Date.now() - ms) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d ago`
  return new Date(ms).toLocaleDateString()
}

/** Live mini renders of a project's first screens, fanned like cards. */
// Thumbnails render whole screens: only redraw when the files change.
const Thumb = memo(function Thumb({ files }: { files: Record<string, string> }) {
  const doc = useMemo(() => buildDoc(files), [files])
  if (!isPhone(doc.device) && doc.screens.length) return <WideThumb doc={doc} />
  const screens = doc.screens.slice(0, 3)
  const dev = DEVICES[isPhone(doc.device) ? (doc.device as 'ios') : 'ios']
  const scale = 0.27
  const w = dev.w * scale
  const h = dev.h * scale
  const pose = screens.length === 1 ? [0] : screens.length === 2 ? [-1, 1] : [-1, 0, 1]
  return (
    <div className="thumb" style={{ background: doc.theme.colors.primary + '14' }}>
      {!screens.length && (
        <div className="thumb-empty">
          <ArtboardLoader size={34} className="static" />
          <span>No screens yet</span>
        </div>
      )}
      {screens.map((s, i) => {
        const p = pose[i]
        const center = p === 0 || screens.length === 1
        return (
          <div
            key={s.name}
            className="thumb-phone"
            style={{
              width: w,
              height: h,
              zIndex: center ? 3 : 1,
              transform: `translateX(${p * (w * 0.78)}px) translateY(${center ? 6 : 22}px) rotate(${p * 6}deg) scale(${center ? 1 : 0.9})`,
            }}
          >
            <div style={{ width: dev.w, height: dev.h, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none' }}>
              <ScreenView doc={doc} screen={s} />
            </div>
          </div>
        )
      })}
    </div>
  )
})

/** Website / desktop projects: their first screens as small windows. */
function WideThumb({ doc }: { doc: ReturnType<typeof buildDoc> }) {
  const screens = doc.screens.slice(0, 2)
  const { w, h } = defaultSize(doc.device)
  const scale = 250 / w
  return (
    <div className="thumb" style={{ background: doc.theme.colors.primary + '14' }}>
      {screens.map((s, i) => (
        <div
          key={s.name}
          className="thumb-window"
          style={{ width: w * scale, height: h * scale, zIndex: 2 - i, transform: screens.length > 1 ? `translate(${i ? 34 : -34}px, ${i ? 40 : 4}px) scale(${i ? 0.9 : 1})` : 'translateY(18px)' }}
        >
          <div className="thumb-window-bar" />
          <div style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none' }}>
            <ScreenView doc={doc} screen={s} width={w} height={h} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Upload button, or how a saved project is doing. */
function CloudBadge({ dir }: { dir: string }) {
  const signedIn = useStore((s) => s.account.signedIn)
  const st = useStore((s) => s.cloud[dir])
  if (!signedIn || !st) return null
  if (st.state === 'local')
    return (
      <button className="pcard-cloud action" onClick={(e) => (e.stopPropagation(), uploadProject(dir))} onKeyDown={(e) => e.stopPropagation()}>
        <CloudUpload size={12} /> Save to cloud
      </button>
    )
  return (
    <span className={`pcard-cloud ${st.state}`} title={st.message || 'Saved to cloud'}>
      {st.state === 'synced' ? <Cloud size={12} /> : st.state === 'syncing' ? <CloudUpload size={12} /> : <CloudOff size={12} />}
      {st.state === 'synced' ? '' : st.state === 'syncing' ? 'Uploading…' : st.state === 'offline' ? 'Waiting to upload' : 'Sync problem'}
    </span>
  )
}

interface Remote extends Preview {
  id: string
}

/** A project in the account that isn't among this device's recents. */
function CloudCard({ p, onDeleted, onError }: { p: Remote; onDeleted: () => void; onError: (e: string) => void }) {
  const doc = useMemo(() => buildDoc(p.files), [p.files])
  const [busy, setBusy] = useState(false)
  const open = async () => {
    if (busy) return
    setBusy(true)
    try {
      await openProject(p.dir || (await Go.DownloadProject(p.id)))
    } catch (e) {
      onError(errText(e))
    }
    setBusy(false)
  }
  const remove = async () => {
    if (!confirm(`Delete "${p.name}" from your account? Copies on your computers are kept.`)) return
    try {
      await Go.DeleteCloudProject(p.id)
      onDeleted()
    } catch (e) {
      onError(errText(e))
    }
  }
  return (
    <div className="pcard" role="button" tabIndex={0} onClick={open} onKeyDown={(e) => e.key === 'Enter' && open()}>
      <Thumb files={p.files} />
      <div className="pcard-meta">
        <div className="pcard-row">
          <span className="pcard-name">{p.name}</span>
          {p.dir ? <ArrowRight size={14} className="pcard-go" /> : <CloudDownload size={14} className="pcard-go" />}
        </div>
        <div className="pcard-sub">
          {busy ? 'Downloading…' : `${doc.screens.length} screen${doc.screens.length === 1 ? '' : 's'} · ${p.dir ? 'on this computer' : 'in the cloud'} · ${ago(p.modified)}`}
        </div>
      </div>
      <button className="pcard-x" title="Delete from your account" onClick={(e) => (e.stopPropagation(), remove())} onKeyDown={(e) => e.stopPropagation()}>
        <Trash2 size={12} />
      </button>
    </div>
  )
}

function ProjectCard({ p, onRemove }: { p: Preview; onRemove: () => void }) {
  const doc = useMemo(() => buildDoc(p.files), [p.files])
  return (
    <div className="pcard" role="button" tabIndex={0} onClick={() => openProject(p.dir)} onKeyDown={(e) => e.key === 'Enter' && openProject(p.dir)}>
      <Thumb files={p.files} />
      <CloudBadge dir={p.dir} />
      <div className="pcard-meta">
        <div className="pcard-row">
          <span className="pcard-name">{p.name}</span>
          <ArrowRight size={14} className="pcard-go" />
        </div>
        <div className="pcard-sub">
          <span className="pcard-dots">
            {['primary', 'accent', 'bg'].map((k) => (
              <i key={k} style={{ background: doc.theme.colors[k] }} />
            ))}
          </span>
          {doc.screens.length} screen{doc.screens.length === 1 ? '' : 's'} · {ago(p.modified)}
        </div>
      </div>
      <button className="pcard-x" title="Remove from recents (files are kept)" onClick={(e) => (e.stopPropagation(), onRemove())}>
        <X size={12} />
      </button>
    </div>
  )
}

/** Platform choices for a new project ('' = guess from the description). */
const PLATFORMS: { value: '' | Device; label: string; icon: ReactNode }[] = [
  { value: '', label: 'Auto', icon: <Sparkles size={13} /> },
  { value: 'ios', label: DEVICE_NAMES.ios, icon: <Smartphone size={13} /> },
  { value: 'android', label: DEVICE_NAMES.android, icon: <Smartphone size={13} /> },
  { value: 'web', label: DEVICE_NAMES.web, icon: <Globe size={13} /> },
  { value: 'desktop', label: DEVICE_NAMES.desktop, icon: <AppWindow size={13} /> },
]

const IDEAS = [
  'A plant-care companion that knows when your monstera is thirsty',
  'A habit tracker that feels like levelling up in a game',
  'A dark, cozy reading app for night owls',
  'A run club app where every route becomes a postcard',
  'A budget app for roommates who split everything',
  'A recipe swap for grandmas’ secret dishes',
  'A museum guide that whispers a story at every painting',
  'A dog-walking marketplace with live walk maps',
  'A landing page for a calm, AI-free notes app',
  'A desktop app for editing podcast episodes',
]

const CHIPS: { label: string; idea: string }[] = [
  { label: 'Plant care', idea: IDEAS[0] },
  { label: 'Habit game', idea: IDEAS[1] },
  { label: 'Night reading', idea: IDEAS[2] },
  { label: 'Roommate budget', idea: IDEAS[4] },
  { label: 'Landing page', idea: IDEAS[8] },
  { label: 'Desktop editor', idea: IDEAS[9] },
]

/** Types an idea out, holds it, erases it, moves on. */
function useTypewriter(lines: string[], active: boolean) {
  const [state, setState] = useState({ i: 0, n: 0, del: false })
  useEffect(() => {
    if (!active) return
    const line = lines[state.i % lines.length]
    let delay = state.del ? 18 : 38 + Math.random() * 40
    let next = state
    if (!state.del && state.n < line.length) next = { ...state, n: state.n + 1 }
    else if (!state.del) {
      next = { ...state, del: true }
      delay = 2200
    } else if (state.n > 0) next = { ...state, n: state.n - 1 }
    else {
      next = { i: state.i + 1, n: 0, del: false }
      delay = 350
    }
    const t = setTimeout(() => setState(next), delay)
    return () => clearTimeout(t)
  }, [state, active, lines])
  return lines[state.i % lines.length].slice(0, state.n)
}

/** Dropdown entry that opens the system folder picker. */
const BROWSE = ':browse'

function IdeaComposer({ onBlank }: { onBlank: () => void }) {
  const settings = useStore((s) => s.settings)
  const [text, setText] = useState('')
  const [agent, setAgent] = useState('')
  const [pickStyle, setPickStyle] = useState(false)
  const [platform, setPlatform] = useState<'' | Device>('')
  const [busy, setBusy] = useState(false)
  const [focused, setFocused] = useState(false)
  const [err, setErr] = useState('')
  const ta = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [atts, setAtts] = useState<Attachment[]>([])
  const [dragging, setDragging] = useState(false)
  const typed = useTypewriter(IDEAS, !text && !busy)
  const [folder, setFolder] = useState('') // '' = a new project
  const [folders, setFolders] = useState<string[]>([])
  useEffect(() => {
    Go.RecentProjects().then((r) => setFolders(r ?? []))
  }, [])
  const chooseFolder = async (v: string) => {
    if (v !== BROWSE) return setFolder(v)
    const dir = await Go.PickProjectDir()
    if (!dir) return
    setFolders((f) => (f.includes(dir) ? f : [dir, ...f]))
    setFolder(dir)
  }
  // With a folder chosen there's nothing to type: it can just be opened.
  const ready = !!text.trim() || (!!folder && !atts.length)

  const attach = async (files: File[]) => {
    if (!files.length) return
    const [read, errors] = await readFiles(files)
    setAtts((a) => [...a, ...read])
    setErr(errors.join(' · '))
  }

  useEffect(() => {
    if (!agent && settings) setAgent(settings.lastAgent || settings.agents[0]?.id || '')
  }, [settings, agent])
  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(220, Math.max(72, el.scrollHeight)) + 'px'
  }, [text])

  const go = async () => {
    if (!ready || busy) return
    setBusy(true)
    setErr('')
    try {
      if (folder) {
        await openProject(folder, { agentId: agent, firstPrompt: text.trim(), firstAttachments: atts })
        setBusy(false)
      } else await startFromIdea(text.trim(), agent, pickStyle, atts, platform || undefined)
    } catch (e) {
      setErr(errText(e))
      setBusy(false)
    }
  }

  return (
    <div className="idea">
      <div
        className={`idea-box ${focused ? 'focus' : ''} ${busy ? 'busy' : ''} ${dragging ? 'dragging' : ''}`}
        onClick={() => ta.current?.focus()}
        onDragOver={(e) => {
          if (busy || !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          if (!busy) attach(filesFrom(e.dataTransfer))
        }}
      >
        {dragging && <div className="drop-hint"><Paperclip size={16} /> Drop mockups, sketches or briefs</div>}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            attach([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        {atts.length > 0 && (
          <div className="tiles idea-tiles">
            {atts.map((a, i) => (
              <Tile key={a.id} a={a} n={i + 1} onRemove={busy ? undefined : () => setAtts((x) => x.filter((y) => y.id !== a.id))} />
            ))}
          </div>
        )}
        <div className="idea-input">
          <textarea
            ref={ta}
            value={text}
            disabled={busy}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const files = filesFrom(e.clipboardData)
              if (files.length) {
                e.preventDefault()
                attach(files)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                go()
              }
              if (e.key === 'Tab' && !text && typed) {
                e.preventDefault()
                setText(IDEAS.find((i) => i.startsWith(typed)) ?? typed)
              }
            }}
            aria-label="Describe your app"
          />
          {!text && (
            <div className="idea-ghost" aria-hidden>
              <span className="idea-ghost-text">{typed}</span>
              <span className="idea-caret" />
            </div>
          )}
        </div>
        <div className="idea-bar" onClick={(e) => e.stopPropagation()}>
          <button
            className="idea-icon"
            disabled={busy}
            title="Attach mockups, sketches, screenshots or a brief (or drop / paste them)"
            onClick={() => fileInput.current?.click()}
          >
            <Paperclip size={16} />
          </button>
          <span className="idea-sep" />
          <Select
            variant="ghost"
            value={folder}
            disabled={busy}
            title={folder || 'Where to design: a new project or an existing folder'}
            onChange={chooseFolder}
            options={[
              { value: '', label: 'New project', icon: <Plus size={14} /> },
              ...folders.map((d) => ({ value: d, label: d.split(/[\\/]/).pop() ?? d, hint: d, icon: <Folder size={14} /> })),
              { value: BROWSE, label: 'Open folder…', icon: <FolderOpen size={14} /> },
            ]}
          />
          <Select
            variant="ghost"
            value={agent}
            disabled={busy}
            title="Agent that will design it"
            onChange={setAgent}
            options={(settings?.agents ?? []).map((a) => ({ value: a.id, label: a.name, hint: [a.command, ...(a.args ?? [])].join(' '), icon: <Bot size={14} /> }))}
          />
          {!folder && (
            <Select
              variant="ghost"
              value={platform}
              disabled={busy}
              title={platform ? `Design for: ${DEVICE_NAMES[platform]}` : `Guessed from your description: ${DEVICE_NAMES[guessDevice(text) ?? 'ios']}`}
              onChange={(v) => setPlatform(v as '' | Device)}
              options={PLATFORMS.map((p) => ({
                value: p.value,
                label: p.value ? p.label : `Auto (${DEVICE_NAMES[guessDevice(text) ?? 'ios']})`,
                trigger: p.value ? p.label : DEVICE_NAMES[guessDevice(text) ?? 'ios'],
                icon: p.value ? p.icon : PLATFORMS.find((x) => x.value === (guessDevice(text) ?? 'ios'))!.icon,
              }))}
            />
          )}
          {!folder && (
            <Select
              variant="ghost"
              value={pickStyle ? 'me' : 'agent'}
              disabled={busy}
              title={pickStyle ? 'You choose colors and fonts first' : 'The agent chooses colors and fonts that fit your idea'}
              onChange={(v) => setPickStyle(v === 'me')}
              options={[
                { value: 'agent', label: 'Agent picks the style', trigger: 'Auto style', icon: <Wand2 size={14} /> },
                { value: 'me', label: "I'll pick colors and fonts", trigger: 'My style', icon: <Palette size={14} /> },
              ]}
            />
          )}
          <span style={{ flex: 1 }} />
          <button
            className={`idea-send ${ready && !busy ? 'ready' : ''}`}
            disabled={!ready || busy}
            onClick={go}
            title={busy ? 'Setting up…' : folder && !text.trim() ? 'Open project' : 'Start designing (Enter)'}
            aria-label={folder && !text.trim() ? 'Open project' : 'Start designing'}
          >
            {busy ? <ArtboardLoader size={16} /> : <ArrowUp size={18} strokeWidth={2.4} />}
          </button>
        </div>
      </div>
      {err && <div className="idea-err">{err}</div>}
      <div className="idea-chips">
        {CHIPS.map((c) => (
          <button key={c.label} className="idea-pill" disabled={busy} onClick={() => (setText(c.idea), ta.current?.focus())}>{c.label}</button>
        ))}
        <span style={{ flex: 1 }} />
        <button className="idea-link" onClick={onBlank}>Blank project</button>
      </div>
    </div>
  )
}

export function Home() {
  const [recents, setRecents] = useState<Preview[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('Untitled app')
  const [home, setHome] = useState('')
  const [err, setErr] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const account = useStore((s) => s.account)
  // Primitive selectors: routine status updates don't redraw the page.
  const synced = useStore((s) => Object.values(s.cloud).filter((c) => c.state === 'synced').length)
  const localDirs = useStore((s) => Object.values(s.cloud).filter((c) => c.state === 'local').map((c) => c.dir).join('\n'))
  const [remote, setRemote] = useState<Remote[]>([])
  const [cloudErr, setCloudErr] = useState('')

  const load = async () => {
    const dirs = (await Go.RecentProjects()) ?? []
    const previews = await Promise.all(dirs.map((d) => Go.ProjectPreview(d).catch(() => null)))
    setRecents(previews.filter(Boolean) as Preview[])
  }
  const loadRemote = async () => {
    if (!account.signedIn) return setRemote([])
    try {
      setRemote(((await Go.CloudProjects()) ?? []) as Remote[])
      setCloudErr('')
    } catch (e) {
      setCloudErr(errText(e))
    }
  }
  // Refetch the account's list when projects finish syncing. Right after
  // signing in many finish one after another: wait for them to settle.
  useEffect(() => {
    if (!account.signedIn) return setRemote([])
    const t = window.setTimeout(loadRemote, synced ? 1500 : 0)
    return () => window.clearTimeout(t)
  }, [account.signedIn, account.email, synced])
  useEffect(() => {
    if (!account.signedIn) return
    for (const p of recents ?? []) Go.CloudStatus(p.dir).then((st) => setStatus(st as CloudStatus))
  }, [recents, account.signedIn])
  const elsewhere = remote.filter((p) => !recents?.some((r) => r.dir === p.dir))
  const local = new Set(localDirs.split('\n'))
  const unsaved = account.signedIn ? (recents ?? []).filter((p) => local.has(p.dir)) : []
  const uploadAll = async () => {
    for (const p of unsaved) await uploadProject(p.dir)
  }
  useEffect(() => {
    load()
    Go.ProjectsHome().then(setHome)
  }, [])
  useEffect(() => {
    if (creating) input.current?.select()
  }, [creating])

  const create = async () => {
    try {
      const dir = await Go.CreateProject(name)
      await openProject(dir)
    } catch (e) {
      setErr(errText(e))
    }
  }

  return (
    <div className="home">
      <header className="home-top">
        <span className="logo-mark" />
        <span className="home-brand">App Design</span>
        <span style={{ flex: 1 }} />
        <UpdateButton variant="header" />
        <button className="btn ghost sm" onClick={() => store.set({ showAccount: true })}>
          <UserRound size={13} /> {account.signedIn ? account.email : 'Sign in'}
        </button>
      </header>

      <div className="home-body">
        <section className="home-hero">
          <h1>From a sentence<br />to a screen.</h1>
          <p>Describe it. Watch screens build live on the canvas. Pin comments and send them all at once.</p>
          <IdeaComposer onBlank={() => setCreating(true)} />
          {creating && (
            <div className="create">
              <input
                ref={input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') create()
                  if (e.key === 'Escape') setCreating(false)
                }}
                placeholder="Project name"
              />
              <button className="btn primary" onClick={create}>Create blank project</button>
              <button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button>
              <div className="create-hint">{err || `Saved in ${home}`}</div>
            </div>
          )}
        </section>

        <section className="home-recent">
          <div className="home-section-title">
            <span>{recents && !recents.length ? 'What you can do' : 'Recent projects'}</span>
            {recents && recents.length > 0 && <span className="muted">{recents.length}</span>}
            <span style={{ flex: 1 }} />
            {unsaved.length > 1 && (
              <button className="btn ghost xs" onClick={uploadAll}><CloudUpload size={12} /> Save all to cloud</button>
            )}
          </div>
          {recents === null ? (
            <div className="pgrid">
              {[0, 1, 2].map((i) => <div key={i} className="pcard skeleton" />)}
            </div>
          ) : recents.length ? (
            <div className="pgrid">
              {recents.map((p) => (
                <ProjectCard key={p.dir} p={p} onRemove={() => Go.RemoveRecent(p.dir).then(load)} />
              ))}
              <button className="pcard new" onClick={() => setCreating(true)}>
                <Plus size={20} />
                <span>New project</span>
              </button>
            </div>
          ) : (
            <div className="features">
              {[
                { icon: <ArtboardLoader size={20} />, t: 'Live canvas', d: 'Screens render line by line while your agent writes them.' },
                { icon: <MessageSquarePlus size={18} />, t: 'Batch comments', d: 'Pin feedback anywhere, then send it all in one go.' },
                { icon: <Eye size={18} />, t: 'Agents that see', d: 'Your agent checks real renders, not just code.' },
                { icon: <BookMarked size={18} />, t: 'Design skills', d: 'Built-in guides for layout, type, forms, checkout and more.' },
              ].map((f) => (
                <div key={f.t} className="feature">
                  <span className="feature-icon">{f.icon}</span>
                  <b>{f.t}</b>
                  <span>{f.d}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {account.signedIn && (elsewhere.length > 0 || cloudErr) && (
          <section className="home-recent">
            <div className="home-section-title">
              <span>In your account</span>
              {elsewhere.length > 0 && <span className="muted">{elsewhere.length}</span>}
            </div>
            {cloudErr && <div className="idea-err">{cloudErr}</div>}
            <div className="pgrid">
              {elsewhere.map((p) => (
                <CloudCard key={p.id} p={p} onDeleted={loadRemote} onError={setCloudErr} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
