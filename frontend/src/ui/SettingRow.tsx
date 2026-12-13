import { ReactNode } from 'react'

/** A setting: label and description on the left, its control on the right. */
export function SettingRow({ title, desc, children, onClick }: { title: ReactNode; desc?: ReactNode; children?: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={`set-row ${onClick ? 'click' : ''}`} onClick={onClick}>
      <span className="set-row-text">
        <span className="set-row-title">{title}</span>
        {desc && <span className="set-row-desc">{desc}</span>}
      </span>
      {children}
    </Tag>
  )
}

export function Switch({ on }: { on: boolean }) {
  return <span className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on}><span /></span>
}
