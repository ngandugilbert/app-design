import { X } from 'lucide-react'
import { FormEvent, useState } from 'react'
import { signIn, signOut, signUp } from '../state/cloud'
import { store, useStore } from '../state/store'

export function AccountModal() {
  const account = useStore((s) => s.account)
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const close = () => store.set({ showAccount: false })
  const swap = () => {
    setMode(mode === 'in' ? 'up' : 'in')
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
      else close()
    } else {
      const r = await signUp(email, password)
      if (r.error) setError(r.error)
      else if (r.confirm) {
        setMode('in')
        setInfo('Check your email and click the confirmation link, then sign in here. The link may open a blank page; that is fine.')
      } else close()
    }
    setBusy(false)
  }

  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal account-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{account.signedIn ? 'Account' : mode === 'in' ? 'Sign in' : 'Create account'}</h2>
          <button className="icon-btn" title="Close" onClick={close}><X size={16} /></button>
        </div>
        {account.signedIn ? (
          <>
            <p className="muted small">Signed in as <b>{account.email}</b>. Projects you save to the cloud sync automatically.</p>
            <p className="muted small">Signing out keeps every project on this computer.</p>
            <button className="btn ghost" onClick={() => signOut().then(close)}>Sign out</button>
          </>
        ) : (
          <form className="account-form" onSubmit={submit}>
            <p className="muted small">Optional. An account lets you open your projects on any computer.</p>
            <input type="email" required autoFocus placeholder="Email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input
              type="password"
              required
              placeholder="Password"
              minLength={mode === 'up' ? 8 : undefined}
              autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && <div className="account-err">{error}</div>}
            {info && <div className="account-info">{info}</div>}
            <button className="btn primary lg" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
            <button type="button" className="idea-link" onClick={swap}>
              {mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
