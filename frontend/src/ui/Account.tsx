import { ArrowLeft, Cloud, Eye, EyeOff, HardDrive, LogOut, MonitorSmartphone } from 'lucide-react'
import { FormEvent, useEffect, useState } from 'react'
import { signIn, signOut, signUp } from '../state/cloud'
import { store, useStore } from '../state/store'

type Mode = 'in' | 'up'

/**
 * Full-screen account page. Left: the form. Right: a small live canvas that
 * builds two screens, selects an element and pins a comment, so the first
 * thing people see is what the app actually does.
 */
export function AccountScreen() {
  const account = useStore((s) => s.account)
  const [mode, setMode] = useState<Mode>('in')
  const close = () => store.set({ showAccount: false })

  return (
    <div className="auth">
      <section className="auth-side">
        <header className="auth-top">
          <span className="logo-mark" />
          <span className="home-brand">App Design</span>
          <span style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={close}>
            <ArrowLeft size={13} /> Back
          </button>
        </header>

        <div className="auth-body">
          {account.signedIn ? <SignedIn email={account.email} onDone={close} /> : <AuthForm mode={mode} setMode={setMode} onDone={close} />}
        </div>

        <footer className="auth-foot">
          {!account.signedIn && (
            <>
              <HardDrive size={13} />
              <span>Projects always stay on this computer. An account only adds sync.</span>
            </>
          )}
        </footer>
      </section>

      <Showcase mode={account.signedIn ? 'in' : mode} />
    </div>
  )
}

function AuthForm({ mode, setMode, onDone }: { mode: Mode; setMode: (m: Mode) => void; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const swap = (m: Mode) => {
    setMode(m)
    setError('')
    setInfo('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    setInfo('')
    if (mode === 'in') {
      const err = await signIn(email, password)
      if (err) setError(err)
      else onDone()
    } else {
      const r = await signUp(email, password)
      if (r.error) setError(r.error)
      else if (r.confirm) {
        setMode('in')
        setInfo('Check your email and click the confirmation link, then sign in here. The link may open a blank page; that is fine.')
      } else onDone()
    }
    setBusy(false)
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <div className="auth-head">
        <h1>{mode === 'in' ? 'Welcome back' : 'Create your account'}</h1>
        <p>{mode === 'in' ? 'Sign in to open your projects on any computer.' : 'Free and optional. Your canvas follows you between computers.'}</p>
      </div>

      <div className="seg-ctl auth-seg">
        <button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => swap('in')}>Sign in</button>
        <button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => swap('up')}>Create account</button>
      </div>

      <label className="auth-field">
        <span>Email</span>
        <input type="email" required autoFocus placeholder="you@studio.com" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>

      <label className="auth-field">
        <span>
          Password
          {mode === 'up' && <em>At least 8 characters</em>}
        </span>
        <div className="auth-pass">
          <input
            type={reveal ? 'text' : 'password'}
            required
            placeholder={mode === 'up' ? 'Choose a password' : 'Your password'}
            minLength={mode === 'up' ? 8 : undefined}
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="icon-btn" title={reveal ? 'Hide password' : 'Show password'} onClick={() => setReveal(!reveal)}>
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
      </label>

      {error && <div className="auth-msg err">{error}</div>}
      {info && <div className="auth-msg ok">{info}</div>}

      <button className="btn primary lg auth-submit" disabled={busy}>
        {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
      </button>
    </form>
  )
}

function SignedIn({ email, onDone }: { email: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="auth-form">
      <div className="auth-head">
        <h1>Your account</h1>
        <p>Signed in as <b>{email}</b></p>
      </div>
      <ul className="auth-perks">
        <li><Cloud size={15} /> Projects you save to the cloud sync automatically.</li>
        <li><MonitorSmartphone size={15} /> Open them from App Design on any computer.</li>
        <li><HardDrive size={15} /> Signing out keeps every project on this computer.</li>
      </ul>
      <div className="auth-actions">
        <button className="btn primary lg" onClick={onDone}>Back to designing</button>
        <button
          className="btn ghost lg"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            signOut().then(onDone)
          }}
        >
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </div>
  )
}

const STEPS = 22
const TICK = 520

/** Counts 0..STEPS on a loop; the showcase reveals pieces as it passes them. */
function useStep() {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setStep(16)
    const id = setInterval(() => setStep((n) => (n + 1) % STEPS), TICK)
    return () => clearInterval(id)
  }, [])
  return step
}

/** The right half: a tiny canvas with screens being designed on it. */
function Showcase({ mode }: { mode: Mode }) {
  const step = useStep()
  const at = (n: number) => (step >= n ? ' in' : '')
  return (
    <section className="auth-show" aria-hidden>
      <div className="auth-stage">
        <div className={'sc-board sc-a' + at(1)}>
          <div className="sc-label">Onboarding</div>
          <div className="sc-screen">
            <div className={'sc-art' + at(3)} />
            <div className={'sc-line w70 big' + at(4)} />
            <div className={'sc-line w90' + at(5)} />
            <div className={'sc-line w60' + at(5)} />
            <div className={'sc-dots' + at(6)}><i className="on" /><i /><i /></div>
            <div className={'sc-btn' + at(7) + (step >= 15 ? ' bold' : '')}>
              <span>Get started</span>
              <div className={'sc-sel' + at(10)}><b /><b /><b /><b /></div>
            </div>
            <div className={'sc-skip' + at(16)}>Skip for now</div>
          </div>
        </div>

        <div className={'sc-board sc-b' + at(2)}>
          <div className="sc-label">Home</div>
          <div className="sc-screen">
            <div className={'sc-row' + at(4)}>
              <div className="sc-av" />
              <div className="sc-col"><div className="sc-line w50 in" /><div className="sc-line w80 dim in" /></div>
            </div>
            <div className={'sc-card' + at(5)}><div className="sc-line w40 light in" /><div className="sc-line w60 big light in" /></div>
            <div className={'sc-tiles' + at(6)}><div className="sc-tile" /><div className="sc-tile" /><div className="sc-tile" /></div>
            <div className={'sc-list' + at(7)}><div className="sc-line w90 in" /><div className="sc-line w70 in" /><div className="sc-line w80 in" /></div>
            <div className={'sc-tab' + at(8)}><i /><i className="on" /><i /><i /></div>
          </div>
        </div>

        <div className={'sc-pin' + at(12)}>
          <span className="sc-pin-n">1</span>
          <div className={'sc-bubble' + at(13)}>
            <b>You</b>
            <span>Make the button bolder and add a skip link.</span>
          </div>
        </div>

        <div className={'sc-cursor' + at(3) + (step >= 9 && step < 14 ? ' to-btn' : step >= 14 ? ' to-skip' : '')}>
          <svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 1.5 14 8l-5.4 1.4L6 14.5z" fill="currentColor" /></svg>
          <span>Agent</span>
        </div>

      </div>

      <div className="sc-zoom">
        <span>−</span><b>100%</b><span>+</span>
      </div>

      <div className="auth-caption">
        <h2>{mode === 'in' ? 'Pick up right where you left off.' : 'Your canvas, on every computer.'}</h2>
        <p>Describe a screen, watch it build live, pin comments and send them all at once.</p>
      </div>
    </section>
  )
}
