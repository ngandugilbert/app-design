import * as Lucide from 'lucide-react'

const L = Lucide as unknown as Record<string, Lucide.LucideIcon>

const pascal = (s: string) =>
  s
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('')

/** Looks up a lucide icon by kebab-case name ("chevron-right"). */
export function findIcon(name: string): Lucide.LucideIcon | undefined {
  if (!name) return
  const p = pascal(name)
  const hit = L[p] ?? L[p + 'Icon']
  return typeof hit === 'object' || typeof hit === 'function' ? hit : undefined
}
