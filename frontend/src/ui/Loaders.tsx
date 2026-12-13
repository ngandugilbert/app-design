import { ReactNode } from 'react'

/**
 * An artboard being laid out: the frame draws itself, then a header, text lines
 * and a button appear in sequence. Used for "agent is designing" states.
 */
export function ArtboardLoader({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`ld-artboard ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect className="ab-frame" x="4" y="1.8" width="16" height="20.4" rx="3.2" stroke="currentColor" strokeWidth="1.6" pathLength={100} />
      <rect className="ab-a" x="7" y="5" width="10" height="3" rx="1" fill="currentColor" />
      <rect className="ab-b" x="7" y="10.2" width="7" height="1.6" rx=".8" fill="currentColor" />
      <rect className="ab-c" x="7" y="13.2" width="10" height="1.6" rx=".8" fill="currentColor" />
      <rect className="ab-d" x="7" y="16.6" width="10" height="2.8" rx="1.4" fill="currentColor" />
    </svg>
  )
}

/**
 * A selection marquee with marching ants and corner handles — the canvas'
 * own vocabulary, for small inline "in progress" states.
 */
export function SelectionLoader({ size = 12, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`ld-select ${className}`} width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect className="sl-ants" x="2.5" y="2.5" width="11" height="11" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2.2 1.8" />
      <rect className="sl-h sl-h1" x="1" y="1" width="3" height="3" fill="currentColor" />
      <rect className="sl-h sl-h2" x="12" y="1" width="3" height="3" fill="currentColor" />
      <rect className="sl-h sl-h3" x="12" y="12" width="3" height="3" fill="currentColor" />
      <rect className="sl-h sl-h4" x="1" y="12" width="3" height="3" fill="currentColor" />
    </svg>
  )
}

/** Text with a slow sheen running across it. */
export function Shimmer({ children }: { children: ReactNode }) {
  return <span className="shimmer">{children}</span>
}
