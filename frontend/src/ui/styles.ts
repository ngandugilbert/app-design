import type { Device } from '../engine/device'
import type { Doc } from '../engine/doc'

export interface Palette {
  id: string
  name: string
  primary: string
  accent: string
}

export interface FontPair {
  id: string
  name: string
  font: string
  heading: string
  vibe: string
}

export interface StyleChoice {
  primary: string
  accent: string
  font: string
  heading: string
  radius: number
  dark: boolean
  device: Device
}

export const PALETTES: Palette[] = [
  { id: 'indigo', name: 'Indigo', primary: '#5B5BF0', accent: '#FF7A59' },
  { id: 'ocean', name: 'Ocean', primary: '#0284C7', accent: '#22D3EE' },
  { id: 'emerald', name: 'Emerald', primary: '#059669', accent: '#F59E0B' },
  { id: 'sunset', name: 'Sunset', primary: '#F97316', accent: '#EC4899' },
  { id: 'rose', name: 'Rose', primary: '#E11D48', accent: '#8B5CF6' },
  { id: 'violet', name: 'Violet', primary: '#7C3AED', accent: '#14B8A6' },
  { id: 'coral', name: 'Coral', primary: '#FF6B6B', accent: '#4ECDC4' },
  { id: 'forest', name: 'Forest', primary: '#166534', accent: '#CA8A04' },
  { id: 'berry', name: 'Berry', primary: '#BE185D', accent: '#F472B6' },
  { id: 'sky', name: 'Fintech blue', primary: '#2563EB', accent: '#10B981' },
  { id: 'mono', name: 'Mono', primary: '#18181B', accent: '#A1A1AA' },
  { id: 'gold', name: 'Luxe gold', primary: '#A16207', accent: '#1F2937' },
]

export const FONTS: FontPair[] = [
  { id: 'inter', name: 'Inter', font: 'Inter', heading: 'Inter', vibe: 'Neutral, product UI' },
  { id: 'roboto', name: 'Roboto', font: 'Roboto', heading: 'Roboto', vibe: 'Android / Material' },
  { id: 'poppins', name: 'Poppins', font: 'Poppins', heading: 'Poppins', vibe: 'Friendly, geometric' },
  { id: 'dmsans', name: 'DM Sans', font: 'DM Sans', heading: 'DM Sans', vibe: 'Clean startup' },
  { id: 'manrope', name: 'Manrope', font: 'Manrope', heading: 'Manrope', vibe: 'Modern fintech' },
  { id: 'jakarta', name: 'Plus Jakarta Sans', font: 'Plus Jakarta Sans', heading: 'Plus Jakarta Sans', vibe: 'Polished SaaS' },
  { id: 'nunito', name: 'Nunito', font: 'Nunito', heading: 'Nunito', vibe: 'Soft, playful' },
  { id: 'outfit', name: 'Outfit', font: 'Outfit', heading: 'Outfit', vibe: 'Bold, fitness' },
  { id: 'grotesk', name: 'Space Grotesk + Inter', font: 'Inter', heading: 'Space Grotesk', vibe: 'Techy, crypto' },
  { id: 'sora', name: 'Sora + Inter', font: 'Inter', heading: 'Sora', vibe: 'Futuristic' },
  { id: 'playfair', name: 'Playfair + Inter', font: 'Inter', heading: 'Playfair Display', vibe: 'Editorial, luxury' },
  { id: 'fraunces', name: 'Fraunces + DM Sans', font: 'DM Sans', heading: 'Fraunces', vibe: 'Warm, food & lifestyle' },
]

export const RADII = [
  { name: 'Sharp', value: 6 },
  { name: 'Soft', value: 12 },
  { name: 'Round', value: 18 },
  { name: 'Pill', value: 26 },
]

export function choiceFromDoc(doc: Doc): StyleChoice {
  const t = doc.theme
  return {
    primary: t.colors.primary,
    accent: t.colors.accent,
    font: t.font,
    heading: t.heading,
    radius: t.radius,
    dark: t.dark,
    device: doc.device,
  }
}

export function themeBlock(c: StyleChoice, keep: string[] = []): string {
  const lines = ['theme', `  primary ${c.primary}`, `  accent ${c.accent}`, `  font ${c.font}`]
  if (c.heading && c.heading !== c.font) lines.push(`  heading ${c.heading}`)
  lines.push(`  radius ${c.radius}`)
  if (c.dark) lines.push('  dark')
  return [...lines, ...keep].join('\n')
}

// Theme entries the picker owns; other custom tokens in the block are preserved.
const MANAGED = new Set(['primary', 'accent', 'font', 'heading', 'radius', 'dark', 'bg', 'surface', 'text', 'muted', 'border'])

/** Returns app.ui with its theme block (and app device) replaced by the choice. */
export function applyStyle(appUi: string, c: StyleChoice): string {
  const lines = appUi.replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => /^theme(\s|$)/.test(l))
  let keep: string[] = []
  if (start >= 0) {
    let end = start + 1
    while (end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end]))) end++
    // don't swallow trailing blank lines that separate blocks
    while (end > start + 1 && lines[end - 1].trim() === '') end--
    keep = lines.slice(start + 1, end).filter((l) => l.trim() && !MANAGED.has(l.trim().split(/\s+/)[0]))
    lines.splice(start, end - start, ...themeBlock(c, keep).split('\n'))
  } else {
    const appIdx = lines.findIndex((l) => /^app(\s|$)/.test(l))
    const gap = lines[appIdx + 1]?.trim() === '' ? [] : ['']
    lines.splice(appIdx + 1, 0, ...themeBlock(c).split('\n'), ...gap)
  }
  return withDevice(lines.join('\n'), c.device)
}

/** Returns app.ui with the app's platform set to `device`. */
export function withDevice(appUi: string, device: Device): string {
  const lines = appUi.replace(/\r\n/g, '\n').split('\n')
  const appIdx = lines.findIndex((l) => /^app(\s|$)/.test(l))
  if (appIdx >= 0) {
    const l = lines[appIdx].replace(/\s(ios|android|web|desktop)(?=\s|$)/, '')
    lines[appIdx] = /device=\w+/.test(l) ? l.replace(/device=\w+/, `device=${device}`) : `${l} device=${device}`
  } else {
    lines.unshift(`app "My App" device=${device}`)
  }
  return lines.join('\n')
}

/** Preview screen for the style picker, per platform. */
export const previewScreen = (d: Device) => (d === 'web' ? PREVIEW_WEB : d === 'desktop' ? PREVIEW_DESKTOP : PREVIEW_SCREEN)

export const PREVIEW_SCREEN = `screen Preview
  bar "Discover" large act=bell
  col p16 g14
    input "Search places" icon=search
    card grad=primary,accent c=white g6
      cap c=white/80 : Featured
      h2 c=white : Weekend in Lisbon
      row jb
        cap c=white/80 : 3 nights · from $420
        btn "Book" sm bg=white c=primary
    row g8
      chip "All" on
      chip "Hotels"
      chip "Food"
    section "Popular" "See all"
      list
        item "Ocean View Suite" "From $120 / night" icon=bed-double trail=chevron
        item "Rooftop Brunch" "4.8 · 1.2 km" icon=utensils trail=chevron
  tabs sel=0
    tab "Home" icon=home
    tab "Saved" icon=heart
    tab "Profile" icon=user
`

export const PREVIEW_WEB = `screen Preview
  nav "Lumen" logo=sparkles
    link "Product" on
    link "Pricing"
    link "Docs"
    btn "Sign in" ghost sm
    btn "Get started" sm
  page g32 py48
    col g16 ac tc maxw=720 mxa
      chip "New: team spaces" icon=sparkles
      h1 s44 : Plan, write and ship together
      text s17 c=muted : One calm workspace for your docs, tasks and roadmaps.
      row g12 jc
        btn "Start free" lg
        btn "Book a demo" lg outline
    grid cols=1 md:cols=3 g16
      each "Docs|file-text|Write and link everything." "Tasks|check-square|Plan sprints in minutes." "Roadmaps|map|Share where you're going."
        card g8 p20
          icon $2 c=primary
          h3 : $1
          text c=muted : $3
`

export const PREVIEW_DESKTOP = `screen Preview
  menubar "File" "Edit" "View" "Help"
  sidebar "Notes" logo=notebook-pen
    item "All notes" icon=file-text on trail="24"
    item "Favorites" icon=star
    item "Shared" icon=users
    section "Folders"
      item "Work" icon=folder
      item "Personal" icon=folder
  bar "All notes" act=search,settings
    btn "New note" sm icon=plus
  col p24 g16
    grid cols=auto:220 g16
      each "Weekly sync|Agenda and decisions" "Launch plan|Checklist for Friday" "Reading list|12 books"
        card g6
          h3 : $1
          cap : $2
    table "Name|Updated|Owner"
      tr "Q3 roadmap|2h ago|Ann"
      tr "Hiring plan|Yesterday|Raj"
  statusbar "Synced" "24 notes"
`
