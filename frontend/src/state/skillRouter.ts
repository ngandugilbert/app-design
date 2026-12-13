// Picks the design skills that fit a request, so the agent gets them with the
// prompt instead of having to remember to load them from an index.
import { Device, isPhone } from '../engine/device'
import type { SkillInfo } from './store'

/** Words in a request that call for each built-in skill. */
const KEYWORDS: Record<string, RegExp> = {
  'forms-input': /\b(form|input|field|sign ?up|register|checkout|booking|book|profile|settings|survey|search)\b/i,
  'commerce-checkout': /\b(shop|store|cart|checkout|product|order|payment|pay|delivery|buy|ecommerce|e-commerce|subscription|pricing)\b/i,
  'lists-dashboards': /\b(dashboard|home|feed|list|stats?|charts?|analytics|catalog|overview|table|report|metrics)\b/i,
  'onboarding-auth': /\b(onboard\w*|welcome|sign ?in|log ?in|sign ?up|register|auth\w*|verif\w*|password|first[- ]run|splash)\b/i,
  'states-feedback': /\b(empty|loading|error|offline|success|edge cases?|toast|confirm\w*|skeleton|states?)\b/i,
  'typography-color': /\b(theme|colou?rs?|palette|fonts?|typograph\w*|dark mode|brand\w*|style|look|feel|vibe)\b/i,
  accessibility: /\b(accessib\w*|a11y|contrast|readab\w*|polish|review|audit)\b/i,
  'composition-effects': /\b(bold\w*|editorial|playful|tilt\w*|overlap\w*|mockup|reference|glass|effects?|creative|unique|stand out|landing)\b/i,
  'platform-patterns': /\b(ios|iphone|android|material|navigation|tab ?bar|back button|sheet|fab)\b/i,
  'responsive-design': /\b(responsive|mobile|tablet|breakpoint|resiz\w*|width|narrow)\b/i,
}

/** Skills every request on a platform benefits from. */
const PLATFORM: Record<string, string[]> = {
  phone: ['mobile-layout'],
  web: ['web-layout', 'responsive-design'],
  desktop: ['desktop-app', 'responsive-design'],
}

const BUILD = /\b(build|create|make|design|new|redesign|start|improve|polish|refine|better|fix the (look|design)|screen|page|app|website|site)\b/i

/** At most this many skill bodies go out with one prompt. */
const MAX_BODIES = 4

export interface Pick {
  send: SkillInfo[] // full text goes with this prompt
  remind: string[] // already sent this session, still relevant
}

/**
 * Picks skills for a request. `sent` holds the names whose text this agent
 * session already has; it is updated with what goes out now.
 */
export function pickSkills(text: string, skills: SkillInfo[], device: Device, screens: number, sent: Set<string>, skip: string[] = []): Pick {
  const enabled = new Map(skills.filter((s) => s.enabled && !skip.includes(s.name)).map((s) => [s.name, s]))
  const want: string[] = []
  const add = (n: string) => enabled.has(n) && !want.includes(n) && want.push(n)

  const designing = BUILD.test(text) || screens <= 1
  // Most specific first: the cap drops the generic ones to a later turn.
  if (designing) add('design-quality')
  for (const [n, re] of Object.entries(KEYWORDS)) if (re.test(text)) add(n)
  if (screens <= 1) add('app-design-workflow')
  for (const n of PLATFORM[isPhone(device) ? 'phone' : device] ?? []) if (designing) add(n)

  // Project skills: named in the request, or sharing several words with it.
  const words = new Set(text.toLowerCase().match(/[a-z]{5,}/g) ?? [])
  for (const s of enabled.values()) {
    if (s.source !== 'project' || want.includes(s.name)) continue
    if (text.toLowerCase().includes(s.name.replace(/-/g, ' ')) || text.toLowerCase().includes(s.name)) {
      want.unshift(s.name)
      continue
    }
    const hits = new Set((s.description.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => words.has(w))).size
    if (hits >= 2) want.push(s.name)
  }

  const send: SkillInfo[] = []
  const remind: string[] = []
  for (const n of want) {
    if (sent.has(n)) remind.push(n)
    else if (send.length < MAX_BODIES) send.push(enabled.get(n)!)
  }
  for (const s of send) sent.add(s.name)
  return { send, remind }
}

export function formatPick(p: Pick): string {
  const parts: string[] = []
  if (p.send.length)
    parts.push(
      '[skills: App Design picked these design guides for this request. Read them now and follow them while you work.]\n' +
        p.send.map((s) => `[skill: ${s.name}]\n${s.body.trim()}\n[/skill]`).join('\n')
    )
  if (p.remind.length) parts.push(`[skills you already have in this session that apply here, follow them: ${p.remind.join(', ')}]`)
  return parts.join('\n')
}
