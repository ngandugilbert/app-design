// Thin layer over the Wails 3 runtime with the call shapes the app uses:
// listeners receive the event's data directly, not the event object.
import { Browser, Events } from '@wailsio/runtime'

export function EventsOn<T = any>(name: string, cb: (data: T) => void): () => void {
  return Events.On(name as any, (ev: any) => cb(ev.data as T))
}

export function EventsOff(name: string, ...more: string[]) {
  Events.Off(name as any, ...(more as any[]))
}

export function BrowserOpenURL(url: string) {
  void Browser.OpenURL(url)
}

/** The message of an error from a Go call (Wails 3 rejects with an Error, Wails 2 did with a string). */
export function errText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, '')
}
