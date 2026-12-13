import * as Go from '../../wailsjs/go/main/App'
import { EventsOff, EventsOn } from '../../wailsjs/runtime/runtime'
import { note, reloadPulled } from './actions'
import { Account, CloudStatus, store } from './store'

const setStatus = (st: CloudStatus) => store.set((s) => ({ cloud: { ...s.cloud, [st.dir]: st } }))
const setAccount = (account: Account) => store.set(account.signedIn ? { account } : { account, cloud: {} })
const message = (e: unknown) => String(e).replace(/^Error:\s*/, '')

let booted = false
export async function bootCloud() {
  if (booted) return
  booted = true
  EventsOff('cloud:status', 'cloud:pulled', 'cloud:account')
  EventsOn('cloud:status', (st: CloudStatus) => {
    setStatus(st)
    if (st.dir !== store.get().project?.dir) return
    if (st.conflicts?.length)
      note(`Changed on two devices: ${st.conflicts.join(', ')}. This device's version was kept; the other one is saved in .appdesign/conflicts.`, 'error')
  })
  EventsOn('cloud:pulled', (ev: { dir: string; files: string[] }) => {
    if (ev.dir === store.get().project?.dir) reloadPulled(ev.files)
  })
  EventsOn('cloud:account', setAccount)
  setAccount(await Go.Account())
}

export async function signIn(email: string, password: string): Promise<string | null> {
  try {
    setAccount(await Go.SignIn(email, password))
    return null
  } catch (e) {
    return message(e)
  }
}

/** Returns an error, or whether the user still has to confirm their email. */
export async function signUp(email: string, password: string): Promise<{ error?: string; confirm?: boolean }> {
  try {
    const account = await Go.SignUp(email, password)
    setAccount(account)
    return { confirm: !account.signedIn }
  } catch (e) {
    return { error: message(e) }
  }
}

export async function signOut() {
  await Go.SignOut()
  setAccount({ signedIn: false, email: '' })
}

export async function uploadProject(dir: string) {
  try {
    setStatus((await Go.UploadProject(dir)) as CloudStatus)
  } catch (e) {
    setStatus({ dir, state: 'error', message: message(e), syncedAt: 0 })
  }
}
