import * as Lucide from 'lucide-react'
import { createContext, CSSProperties, ReactNode, useContext } from 'react'
import type { Doc, Screen, UNode } from './doc'
import { atomStyle, Dir, firstWord, has } from './style'
import { color, Theme } from './theme'
import './engine.css'

interface RCtx {
  theme: Theme
  device: 'ios' | 'android'
}
const Ctx = createContext<RCtx>(null!)

const pascal = (s: string) =>
  s
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('')

const L = Lucide as unknown as Record<string, Lucide.LucideIcon>

export function Icon({ name, size = 22, c, sw = 2 }: { name?: string; size?: number; c?: string; sw?: number }) {
  if (!name) return null
  const Cmp = L[pascal(name)] ?? L[pascal(name) + 'Icon'] ?? Lucide.Square
  return <Cmp size={size} color={c ?? 'currentColor'} strokeWidth={sw} style={{ flexShrink: 0 }} />
}

const num = (v: string | undefined, d: number) => {
  const n = parseFloat(v ?? '')
  return isNaN(n) ? d : n
}

function hashColor(s: string) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `hsl(${h % 360} 62% 58%)`
}

function imgSrc(src: string | undefined, w: number, h: number): string | undefined {
  if (!src) return
  if (src.startsWith('pic:')) return `https://picsum.photos/seed/${encodeURIComponent(src.slice(4))}/${Math.round(w * 2)}/${Math.round(h * 2)}`
  if (src.startsWith('face:')) return `https://i.pravatar.cc/${Math.round(w * 2)}?img=${encodeURIComponent(src.slice(5))}`
  return src
}

function Kids({ n, dir }: { n: UNode; dir: Dir }) {
  return (
    <>
      {n.c.map((c) => (
        <El key={c.k} n={c} parent={dir} />
      ))}
    </>
  )
}

function Box({ n, parent, base, dir, children }: { n: UNode; parent: Dir; base: CSSProperties; dir?: Dir; children?: ReactNode }) {
  const { theme } = useContext(Ctx)
  return (
    <div data-k={n.k} data-to={n.p.to} style={atomStyle(n, theme, parent, base)}>
      {children ?? <Kids n={n} dir={dir ?? 'none'} />}
    </div>
  )
}

const COL: CSSProperties = { display: 'flex', flexDirection: 'column', minWidth: 0 }
const ROW: CSSProperties = { display: 'flex', flexDirection: 'row', alignItems: 'center', minWidth: 0 }

const TEXT: Record<string, CSSProperties> = {
  h1: { fontSize: 30, fontWeight: 700, letterSpacing: -0.6, lineHeight: 1.15 },
  h2: { fontSize: 22, fontWeight: 700, letterSpacing: -0.3, lineHeight: 1.2 },
  h3: { fontSize: 18, fontWeight: 600, lineHeight: 1.25 },
  text: { fontSize: 15, lineHeight: 1.4 },
  cap: { fontSize: 12.5, lineHeight: 1.35 },
  link: { fontSize: 15, fontWeight: 600 },
}

export function El({ n, parent }: { n: UNode; parent: Dir }): ReactNode {
  const { theme: t, device } = useContext(Ctx)
  const C = t.colors
  const label = n.a[0] ?? ''
  const R = t.radius
  const sp = (base: CSSProperties, dir: Dir = 'none', children?: ReactNode) => (
    <Box n={n} parent={parent} base={base} dir={dir}>
      {children}
    </Box>
  )

  switch (n.t) {
    case 'col':
      return sp(COL, 'col')
    case 'row':
      return sp(ROW, 'row')
    case 'stack':
      return (
        <div data-k={n.k} data-to={n.p.to} style={atomStyle(n, t, parent, { display: 'grid', position: 'relative' })}>
          {n.c.map((c) => (
            <div key={c.k} style={{ gridArea: '1 / 1', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <El n={c} parent="col" />
            </div>
          ))}
        </div>
      )
    case 'grid':
      return sp({ display: 'grid', gridTemplateColumns: `repeat(${num(n.p.cols, 2)}, minmax(0, 1fr))`, gap: 12 }, 'none')
    case 'scroll':
      return has(n, 'x')
        ? sp({ ...ROW, alignItems: 'stretch', overflowX: 'auto', gap: 12, scrollbarWidth: 'none' }, 'row',
            n.c.map((c) => (
              <div key={c.k} style={{ flexShrink: 0, display: 'flex' }}>
                <El n={c} parent="none" />
              </div>
            )))
        : sp({ ...COL, overflowY: 'auto', scrollbarWidth: 'none' }, 'col')
    case 'card':
      return sp({ ...COL, background: C.surface, padding: 16, borderRadius: R + 2, gap: 8, boxShadow: '0 1px 2px rgba(16,24,40,.05), 0 2px 8px rgba(16,24,40,.05)' }, 'col')
    case 'spacer': {
      const size = firstWord(n)
      return sp(size && !isNaN(Number(size)) ? { width: Number(size), height: Number(size), flexShrink: 0 } : { flex: 1 }, 'none', null)
    }
    case 'div':
      return sp({ height: 1, background: C.border, alignSelf: 'stretch', flexShrink: 0 }, 'none', null)
    case 'section':
      return sp({ ...COL, gap: 12 }, 'col', (
        <>
          {(label || n.a[1]) && (
            <div style={{ ...ROW, justifyContent: 'space-between' }}>
              <span style={{ fontSize: 18, fontWeight: 650 }}>{label}</span>
              {n.a[1] && <span style={{ fontSize: 14, fontWeight: 600, color: C.primary }}>{n.a[1]}</span>}
            </div>
          )}
          <Kids n={n} dir="col" />
        </>
      ))
    case 'h1':
    case 'h2':
    case 'h3':
    case 'text':
    case 'cap':
    case 'link':
      return (
        <div
          data-k={n.k}
          data-to={n.p.to}
          style={atomStyle(n, t, parent, {
            ...TEXT[n.t],
            color: n.t === 'cap' ? C.muted : n.t === 'link' ? C.primary : undefined,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            minWidth: 0,
          })}
        >
          {n.a.join(' ')}
          {n.c.length > 0 && <Kids n={n} dir="none" />}
        </div>
      )
    case 'btn': {
      const h = has(n, 'sm') ? 36 : has(n, 'lg') ? 56 : 48
      const tone = has(n, 'danger') ? C.danger : C.primary
      let s: CSSProperties = {
        ...ROW, justifyContent: 'center', gap: 8, height: h, padding: `0 ${h / 2.4}px`, borderRadius: Math.min(R, h / 2),
        fontSize: has(n, 'sm') ? 14 : 16, fontWeight: 600, background: tone, color: C.onPrimary, flexShrink: 0, whiteSpace: 'nowrap',
      }
      if (has(n, 'outline')) s = { ...s, background: 'transparent', color: tone, boxShadow: `inset 0 0 0 1.5px ${tone}` }
      else if (has(n, 'ghost')) s = { ...s, background: 'transparent', color: tone }
      else if (has(n, 'tonal')) s = { ...s, background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }
      if (has(n, 'full')) s = { ...s, alignSelf: 'stretch', width: parent === 'row' ? undefined : '100%', flex: parent === 'row' ? 1 : undefined }
      return sp(s, 'row', (
        <>
          {n.p.icon && <Icon name={n.p.icon} size={h > 40 ? 20 : 17} />}
          {label}
          <Kids n={n} dir="row" />
        </>
      ))
    }
    case 'iconbtn': {
      const size = num(n.p.size, 40)
      return sp({ ...ROW, justifyContent: 'center', width: size, height: size, borderRadius: 999, flexShrink: 0, position: 'relative' }, 'none', (
        <>
          <Icon name={n.p.icon ?? firstWord(n)} size={Math.round(size * 0.55)} />
          <Kids n={n} dir="none" />
        </>
      ))
    }
    case 'fab':
      return sp({ ...ROW, justifyContent: 'center', gap: 8, minWidth: 56, height: 56, padding: label ? '0 20px' : 0, borderRadius: label ? 18 : 18, background: C.primary, color: C.onPrimary, boxShadow: '0 8px 20px rgba(16,24,40,.22)', fontWeight: 600 }, 'none', (
        <>
          <Icon name={n.p.icon ?? 'plus'} size={24} />
          {label}
        </>
      ))
    case 'input':
    case 'textarea': {
      const val = n.p.v
      const ph = n.p.ph ?? label
      const field = sp(
        { ...ROW, alignItems: n.t === 'textarea' ? 'flex-start' : 'center', gap: 10, height: n.t === 'textarea' ? 110 : 48, padding: n.t === 'textarea' ? 14 : '0 14px',
          borderRadius: R, background: C.surface, boxShadow: `inset 0 0 0 1px ${C.border}`, fontSize: 15, flexShrink: 0 },
        'row',
        <>
          {n.p.icon && <Icon name={n.p.icon} size={19} c={C.muted} />}
          <span style={{ flex: 1, color: val ? C.text : C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: n.t === 'textarea' ? 'normal' : 'nowrap' }}>{val || ph}</span>
          {n.p.trail && <Icon name={n.p.trail} size={19} c={C.muted} />}
          <Kids n={n} dir="row" />
        </>
      )
      if (!n.p.label) return field
      return (
        <div style={{ ...COL, gap: 6, alignSelf: 'stretch' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: C.muted }}>{n.p.label}</span>
          {field}
        </div>
      )
    }
    case 'toggle': {
      const on = has(n, 'on')
      const sw = (
        <span style={{ width: 51, height: 31, borderRadius: 99, background: on ? color(n.p.c, t) ?? C.success : C.border, position: 'relative', flexShrink: 0, transition: 'background .2s' }}>
          <span style={{ position: 'absolute', top: 2, left: on ? 22 : 2, width: 27, height: 27, borderRadius: 99, background: '#fff', boxShadow: '0 2px 4px rgba(0,0,0,.2)' }} />
        </span>
      )
      if (!label) return sp({ display: 'inline-flex', flexShrink: 0 }, 'none', sw)
      return sp({ ...ROW, justifyContent: 'space-between', gap: 12, fontSize: 15 }, 'row', <><span>{label}</span>{sw}</>)
    }
    case 'check':
    case 'radio': {
      const on = has(n, 'on')
      const round = n.t === 'radio'
      return sp({ ...ROW, gap: 10, fontSize: 15 }, 'row', (
        <>
          <span style={{ width: 22, height: 22, borderRadius: round ? 99 : 7, flexShrink: 0, display: 'grid', placeItems: 'center',
            background: on && !round ? C.primary : 'transparent', boxShadow: `inset 0 0 0 ${on && round ? 6 : 1.5}px ${on ? C.primary : C.muted}`, color: '#fff' }}>
            {on && !round && <Icon name="check" size={15} sw={3} />}
          </span>
          {label && <span>{label}</span>}
          <Kids n={n} dir="row" />
        </>
      ))
    }
    case 'slider':
    case 'progress': {
      const v = Math.max(0, Math.min(100, num(n.p.v, 50)))
      const fill = color(n.p.c, t) ?? C.primary
      const hgt = n.t === 'slider' ? 4 : 8
      return sp({ position: 'relative', height: n.t === 'slider' ? 28 : hgt, display: 'flex', alignItems: 'center', alignSelf: 'stretch', flexShrink: 0 }, 'none', (
        <>
          <span style={{ position: 'absolute', left: 0, right: 0, height: hgt, borderRadius: 99, background: `color-mix(in srgb, ${C.muted} 22%, transparent)` }} />
          <span style={{ position: 'absolute', left: 0, width: `${v}%`, height: hgt, borderRadius: 99, background: fill }} />
          {n.t === 'slider' && <span style={{ position: 'absolute', left: `calc(${v}% - 12px)`, width: 24, height: 24, borderRadius: 99, background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.25)' }} />}
        </>
      ))
    }
    case 'seg': {
      const sel = num(n.p.sel, 0)
      return sp({ ...ROW, padding: 3, borderRadius: R - 2, background: `color-mix(in srgb, ${C.muted} 14%, transparent)`, alignSelf: 'stretch', flexShrink: 0 }, 'row',
        n.a.map((o, i) => (
          <span key={i} style={{ flex: 1, textAlign: 'center', padding: '7px 6px', borderRadius: R - 5, fontSize: 14, fontWeight: 600,
            background: i === sel ? C.surface : 'transparent', color: i === sel ? C.text : C.muted, boxShadow: i === sel ? '0 1px 3px rgba(0,0,0,.12)' : 'none' }}>{o}</span>
        )))
    }
    case 'chip': {
      const on = has(n, 'on')
      return sp({ ...ROW, gap: 6, height: 34, padding: '0 14px', borderRadius: 99, fontSize: 14, fontWeight: 500, flexShrink: 0, whiteSpace: 'nowrap',
        background: on ? C.primary : C.surface, color: on ? C.onPrimary : C.text, boxShadow: on ? 'none' : `inset 0 0 0 1px ${C.border}` }, 'row', (
        <>
          {n.p.icon && <Icon name={n.p.icon} size={16} />}
          {label}
        </>
      ))
    }
    case 'badge':
      return sp({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 20, height: 20, padding: '0 6px', borderRadius: 99,
        background: C.danger, color: '#fff', fontSize: 11.5, fontWeight: 700, flexShrink: 0, alignSelf: parent === 'col' ? 'flex-start' : undefined }, 'none', label)
    case 'stepper':
      return sp({ ...ROW, gap: 14, fontSize: 16, fontWeight: 600, flexShrink: 0 }, 'row', (
        <>
          <span style={{ width: 32, height: 32, borderRadius: 99, display: 'grid', placeItems: 'center', boxShadow: `inset 0 0 0 1px ${C.border}` }}><Icon name="minus" size={16} /></span>
          {n.p.v ?? '1'}
          <span style={{ width: 32, height: 32, borderRadius: 99, display: 'grid', placeItems: 'center', background: C.primary, color: C.onPrimary }}><Icon name="plus" size={16} /></span>
        </>
      ))
    case 'rating': {
      const v = num(n.p.v, 4)
      const sz = num(n.p.size, 18)
      return sp({ ...ROW, gap: 2, flexShrink: 0 }, 'row',
        [0, 1, 2, 3, 4].map((i) => {
          const Star = Lucide.Star
          return <Star key={i} size={sz} color={C.warning} fill={i < Math.round(v) ? C.warning : 'transparent'} />
        }))
    }
    case 'icon': {
      const size = num(n.p.size, 22)
      return (
        <span data-k={n.k} data-to={n.p.to} style={atomStyle(n, t, parent, { display: 'inline-flex', flexShrink: 0, lineHeight: 0 })}>
          <Icon name={n.p.icon ?? firstWord(n)} size={size} sw={size > 32 ? 1.6 : 2} />
        </span>
      )
    }
    case 'img': {
      const st = atomStyle(n, t, parent, { height: 180, borderRadius: R, flexShrink: 0, alignSelf: 'stretch', overflow: 'hidden', position: 'relative' })
      const src = imgSrc(n.p.src, typeof st.width === 'number' ? st.width : 360, typeof st.height === 'number' ? st.height : 180)
      return (
        <div data-k={n.k} data-to={n.p.to} style={st}>
          {src ? (
            <img src={src} alt={label} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} draggable={false} />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: C.muted,
              background: `linear-gradient(135deg, color-mix(in srgb, ${C.primary} 14%, ${C.surface}), color-mix(in srgb, ${C.accent} 14%, ${C.surface}))` }}>
              <div style={{ ...COL, alignItems: 'center', gap: 6, fontSize: 12 }}>
                <Icon name="image" size={26} sw={1.5} />
                {label}
              </div>
            </div>
          )}
          {n.c.length > 0 && <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}><Kids n={n} dir="col" /></div>}
        </div>
      )
    }
    case 'avatar': {
      const size = num(n.p.size, 40)
      const src = imgSrc(n.p.src, size, size)
      const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
      return sp({ width: size, height: size, borderRadius: 999, flexShrink: 0, overflow: 'hidden', display: 'grid', placeItems: 'center',
        background: src ? C.border : hashColor(label || n.k), color: '#fff', fontSize: size * 0.38, fontWeight: 600 }, 'none',
        src ? <img src={src} style={{ width: '100%', height: '100%', objectFit: 'cover' }} draggable={false} /> : initials || <Icon name="user" size={size * 0.5} />)
    }
    case 'map':
      return sp({ height: 200, borderRadius: R, alignSelf: 'stretch', flexShrink: 0, position: 'relative', overflow: 'hidden',
        background: t.dark ? '#1d2430' : '#E8EEF3',
        backgroundImage: `linear-gradient(${t.dark ? '#2a3342' : '#fff'} 2px, transparent 2px), linear-gradient(90deg, ${t.dark ? '#2a3342' : '#fff'} 2px, transparent 2px), linear-gradient(35deg, transparent 46%, ${t.dark ? '#33405a' : '#D6E4D0'} 46%, ${t.dark ? '#33405a' : '#D6E4D0'} 58%, transparent 58%)`,
        backgroundSize: '46px 46px, 46px 46px, 100% 100%' }, 'none', (
        <>
          <div style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-100%)', color: C.primary }}>
            <Lucide.MapPin size={34} fill={C.primary} color="#fff" strokeWidth={1.5} />
          </div>
          <Kids n={n} dir="none" />
        </>
      ))
    case 'chart': {
      const series = (n.p.bars ?? n.p.line ?? '4,7,5,9,6,8,10').split(',').map(Number).filter((x) => !isNaN(x))
      const max = Math.max(1, ...series)
      const fill = color(n.p.c, t) ?? C.primary
      const st = atomStyle(n, t, parent, { height: 140, alignSelf: 'stretch', flexShrink: 0, position: 'relative' })
      if (n.p.line) {
        const pts = series.map((v, i) => `${(i / Math.max(1, series.length - 1)) * 100},${100 - (v / max) * 92}`).join(' ')
        return (
          <div data-k={n.k} style={st}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: '100%', height: '100%', overflow: 'visible' }}>
              <defs>
                <linearGradient id={`g${n.k}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={fill} stopOpacity=".25" />
                  <stop offset="1" stopColor={fill} stopOpacity="0" />
                </linearGradient>
              </defs>
              <polygon points={`0,100 ${pts} 100,100`} fill={`url(#g${n.k})`} />
              <polyline points={pts} fill="none" stroke={fill} strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
          </div>
        )
      }
      const labels = n.p.labels?.split(',')
      return (
        <div data-k={n.k} style={{ ...st, display: 'flex', alignItems: 'flex-end', gap: 8 }}>
          {series.map((v, i) => (
            <div key={i} style={{ flex: 1, ...COL, alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
              <div style={{ width: '100%', height: `${(v / max) * (labels ? 82 : 100)}%`, borderRadius: 6, background: i === num(n.p.sel, -1) || n.p.sel === undefined ? fill : `color-mix(in srgb, ${fill} 30%, transparent)` }} />
              {labels && <span style={{ fontSize: 11, color: C.muted }}>{labels[i]}</span>}
            </div>
          ))}
        </div>
      )
    }
    case 'dots': {
      const cnt = num(n.p.n, 3)
      const sel = num(n.p.sel, 0)
      return sp({ ...ROW, gap: 6, justifyContent: 'center', flexShrink: 0 }, 'row',
        Array.from({ length: cnt }, (_, i) => (
          <span key={i} style={{ width: i === sel ? 20 : 7, height: 7, borderRadius: 9, background: i === sel ? C.primary : `color-mix(in srgb, ${C.muted} 35%, transparent)` }} />
        )))
    }
    case 'list':
      return sp({ ...COL, background: C.surface, borderRadius: R + 2, overflow: 'hidden', flexShrink: 0 }, 'col',
        n.c.map((c, i) => (
          <div key={c.k} style={{ ...COL, position: 'relative' }}>
            {i > 0 && <span style={{ position: 'absolute', top: 0, right: 0, left: c.t === 'item' ? 16 : 0, height: 1, background: C.border }} />}
            <El n={c} parent="col" />
          </div>
        )))
    case 'item': {
      const lead = n.p.icon ? (
        <span style={{ width: 38, height: 38, borderRadius: 11, display: 'grid', placeItems: 'center', flexShrink: 0,
          background: `color-mix(in srgb, ${color(n.p.tint, t) ?? C.primary} 12%, transparent)`, color: color(n.p.tint, t) ?? C.primary }}>
          <Icon name={n.p.icon} size={20} />
        </span>
      ) : n.p.avatar !== undefined ? (
        <El n={{ ...n, t: 'avatar', a: [n.p.avatar.startsWith('face:') || n.p.avatar.startsWith('pic:') ? label : n.p.avatar], f: [], p: { size: '42', src: /^(face|pic):|^http/.test(n.p.avatar) ? n.p.avatar : '' }, c: [], k: n.k + '~a' }} parent="row" />
      ) : n.p.img !== undefined ? (
        <span style={{ width: 52, height: 52, borderRadius: 12, overflow: 'hidden', flexShrink: 0, background: C.border }}>
          {imgSrc(n.p.img, 52, 52) && <img src={imgSrc(n.p.img, 52, 52)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} draggable={false} />}
        </span>
      ) : null
      const trail = n.p.trail
      return sp({ ...ROW, gap: 12, padding: '12px 16px', minHeight: 56, fontSize: 15 }, 'row', (
        <>
          {lead}
          <div style={{ ...COL, flex: 1, gap: 2, minWidth: 0 }}>
            <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            {n.a[1] && <span style={{ fontSize: 13, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.a[1]}</span>}
          </div>
          <Kids n={n} dir="row" />
          {trail === 'chevron' ? (
            <span style={{ color: C.muted, display: 'flex' }}><Icon name="chevron-right" size={18} /></span>
          ) : trail === 'toggle' || trail === 'toggle:on' ? (
            <El n={{ ...n, t: 'toggle', a: [], f: trail === 'toggle:on' ? ['on'] : [], p: {}, c: [], k: n.k + '~t' }} parent="row" />
          ) : trail ? (
            <span style={{ fontSize: 14, color: C.muted, whiteSpace: 'nowrap' }}>{trail}</span>
          ) : null}
        </>
      ))
    }
    case 'bar': {
      const acts = (n.p.act ?? '').split(',').filter(Boolean)
      const large = has(n, 'large')
      const centered = device === 'ios' && !large
      const actions = (
        <div style={{ ...ROW, gap: 4, marginLeft: 'auto' }}>
          {acts.map((a) => (
            <span key={a} style={{ width: 38, height: 38, display: 'grid', placeItems: 'center' }}><Icon name={a} size={22} /></span>
          ))}
          <Kids n={n} dir="row" />
        </div>
      )
      return sp({ ...COL, padding: '0 12px', flexShrink: 0 }, 'col', (
        <>
          <div style={{ ...ROW, height: 48, position: 'relative', gap: 6 }}>
            {has(n, 'back') && (
              <span style={{ display: 'flex', alignItems: 'center', color: device === 'ios' ? C.primary : undefined, marginLeft: -4 }}>
                <Icon name={device === 'ios' ? 'chevron-left' : 'arrow-left'} size={device === 'ios' ? 28 : 24} />
              </span>
            )}
            {!large && (
              <span style={{ fontSize: 17, fontWeight: 600, ...(centered ? { position: 'absolute', left: 64, right: 64, textAlign: 'center' } : { marginLeft: 4, fontSize: 20 }),
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            )}
            {actions}
          </div>
          {large && <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: -0.6, padding: '0 4px 8px' }}>{label}</div>}
          {n.a[1] && large && <div style={{ fontSize: 14, color: C.muted, padding: '0 4px 8px', marginTop: -6 }}>{n.a[1]}</div>}
        </>
      ))
    }
    case 'tabs': {
      const sel = num(n.p.sel, 0)
      return sp({ ...ROW, alignItems: 'stretch', background: C.surface, borderTop: `1px solid ${C.border}`, padding: '6px 4px 2px', flexShrink: 0 }, 'row',
        n.c.map((c, i) => {
          const on = c.t === 'tab' ? (c.f.includes('on') || i === sel) : false
          if (c.t !== 'tab') return <El key={c.k} n={c} parent="row" />
          return (
            <div key={c.k} data-k={c.k} data-to={c.p.to} style={atomStyle(c, t, 'row', { ...COL, flex: 1, alignItems: 'center', gap: 3, padding: '4px 0', color: on ? C.primary : C.muted, fontSize: 11, fontWeight: 500, position: 'relative' })}>
              <span style={{ position: 'relative', display: 'flex' }}>
                <Icon name={c.p.icon ?? 'circle'} size={24} sw={on ? 2.3 : 1.8} />
                {c.p.badge && <span style={{ position: 'absolute', top: -4, right: -9, minWidth: 16, height: 16, borderRadius: 9, background: C.danger, color: '#fff', fontSize: 10, fontWeight: 700, display: 'grid', placeItems: 'center', padding: '0 4px' }}>{c.p.badge}</span>}
              </span>
              {c.a[0]}
            </div>
          )
        }))
    }
    case 'tab':
      return sp({ ...COL, alignItems: 'center', gap: 3, fontSize: 11 }, 'col', <><Icon name={n.p.icon} size={24} />{label}</>)
    case 'sheet':
      return sp({ ...COL, background: C.surface, borderRadius: '26px 26px 0 0', padding: '10px 20px 28px', gap: 12, boxShadow: '0 -8px 30px rgba(0,0,0,.15)' }, 'col', (
        <>
          <span style={{ width: 38, height: 5, borderRadius: 9, background: C.border, alignSelf: 'center', marginBottom: 6 }} />
          {label && <span style={{ fontSize: 20, fontWeight: 700 }}>{label}</span>}
          <Kids n={n} dir="col" />
        </>
      ))
    case 'dialog':
      return sp({ ...COL, background: C.surface, borderRadius: 22, padding: 22, gap: 12, width: '82%', boxShadow: '0 20px 50px rgba(0,0,0,.3)' }, 'col', (
        <>
          {label && <span style={{ fontSize: 19, fontWeight: 700 }}>{label}</span>}
          {n.a[1] && <span style={{ fontSize: 15, color: C.muted, lineHeight: 1.4 }}>{n.a[1]}</span>}
          <Kids n={n} dir="col" />
        </>
      ))
    case 'toast':
      return sp({ ...ROW, gap: 10, padding: '12px 16px', borderRadius: 14, background: t.dark ? '#F4F4F6' : '#1C1C22', color: t.dark ? '#111' : '#fff', fontSize: 14, fontWeight: 500, boxShadow: '0 8px 24px rgba(0,0,0,.25)' }, 'row', (
        <>
          {n.p.icon && <Icon name={n.p.icon} size={18} />}
          <span style={{ flex: 1 }}>{label}</span>
          <Kids n={n} dir="row" />
        </>
      ))
    default:
      return (
        <div data-k={n.k} style={{ border: '1.5px dashed #ef4444', color: '#ef4444', borderRadius: 8, padding: 8, fontSize: 12, fontFamily: 'monospace' }}>
          unknown "{n.t}"
          {n.c.length > 0 && <div style={{ ...COL, gap: 6, marginTop: 6 }}><Kids n={n} dir="col" /></div>}
        </div>
      )
  }
}

export const DEVICES = {
  ios: { w: 390, h: 844, status: 50, home: 30 },
  android: { w: 412, h: 892, status: 36, home: 22 },
}

const OVERLAY = new Set(['sheet', 'dialog', 'toast', 'fab'])

function StatusBar({ device, fg }: { device: 'ios' | 'android'; fg: string }) {
  if (device === 'android')
    return (
      <div style={{ ...ROW, height: DEVICES.android.status, padding: '0 18px', fontSize: 13, fontWeight: 500, color: fg, justifyContent: 'space-between', flexShrink: 0 }}>
        <span>9:41</span>
        <span style={{ width: 12, height: 12, borderRadius: 99, background: '#000', position: 'absolute', left: '50%', marginLeft: -6 }} />
        <span style={{ ...ROW, gap: 4 }}><Lucide.Wifi size={15} /><Lucide.Signal size={15} /><Lucide.BatteryFull size={17} /></span>
      </div>
    )
  return (
    <div style={{ ...ROW, height: DEVICES.ios.status, padding: '6px 30px 0 34px', fontSize: 16, fontWeight: 600, color: fg, justifyContent: 'space-between', flexShrink: 0, position: 'relative' }}>
      <span>9:41</span>
      <span style={{ position: 'absolute', left: '50%', top: 11, width: 122, height: 35, marginLeft: -61, borderRadius: 20, background: '#000' }} />
      <span style={{ ...ROW, gap: 5 }}><Lucide.Signal size={16} strokeWidth={2.5} /><Lucide.Wifi size={16} strokeWidth={2.5} /><Lucide.BatteryFull size={22} strokeWidth={1.8} /></span>
    </div>
  )
}

export function ScreenView({ doc, screen }: { doc: Doc; screen: Screen }) {
  const t = doc.theme
  const dev = DEVICES[doc.device]
  const sn = screen.node
  const kids = sn.c
  const bar = kids.find((k) => k.t === 'bar')
  const tabs = kids.find((k) => k.t === 'tabs')
  const overlays = kids.filter((k) => OVERLAY.has(k.t))
  const body = kids.filter((k) => k !== bar && k !== tabs && !OVERLAY.has(k.t))
  const bg = color(sn.p.bg, t) ?? t.colors.bg
  const topBg = bar && (bar.p.grad || bar.p.bg) ? undefined : sn.p.grad ? undefined : bg
  const hasDim = overlays.some((o) => o.t === 'sheet' || o.t === 'dialog')
  return (
    <Ctx.Provider value={{ theme: t, device: doc.device }}>
      <div
        className="uil-screen"
        data-k={screen.name}
        style={{
          width: dev.w, height: dev.h, background: sn.p.grad ? undefined : bg, backgroundImage: sn.p.grad ? `linear-gradient(${sn.p.grad.split(',').map((c) => color(c.trim(), t)).join(',')})` : undefined,
          color: t.colors.text, fontFamily: `'${t.font}', 'Inter Variable', -apple-system, 'Segoe UI', Roboto, sans-serif`,
          display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden', fontSize: 15,
          WebkitFontSmoothing: 'antialiased',
        }}
      >
        <div style={{ ...COL, background: bar ? atomStyle(bar, t, 'col').background ?? topBg : topBg, color: bar ? atomStyle(bar, t, 'col').color : undefined, flexShrink: 0 }}>
          <StatusBar device={doc.device} fg={(bar && atomStyle(bar, t, 'col').color as string) || t.colors.text} />
          {bar && <El n={{ ...bar, p: { ...bar.p, bg: '', grad: '' } }} parent="col" />}
        </div>
        <div className="uil-body" style={{ ...COL, flex: 1, overflowY: 'auto', overflowX: 'hidden', scrollbarWidth: 'none', paddingBottom: tabs ? 0 : dev.home }}>
          {body.map((c) => (
            <El key={c.k} n={c} parent="col" />
          ))}
        </div>
        {tabs && (
          <div style={{ background: atomStyle(tabs, t, 'col').background ?? t.colors.surface, paddingBottom: dev.home - 8, flexShrink: 0 }}>
            <El n={tabs} parent="col" />
          </div>
        )}
        {hasDim && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.35)' }} />}
        {overlays.map((o) => (
          <div
            key={o.k}
            style={{
              position: 'absolute', display: 'flex', flexDirection: 'column',
              ...(o.t === 'sheet' ? { left: 0, right: 0, bottom: 0 }
                : o.t === 'dialog' ? { inset: 0, alignItems: 'center', justifyContent: 'center' }
                : o.t === 'toast' ? { left: 16, right: 16, bottom: (tabs ? 96 : 0) + dev.home + 8 }
                : { right: 20, bottom: (tabs ? 88 : 0) + dev.home + 4 }),
            }}
          >
            <El n={o} parent="col" />
          </div>
        ))}
        <div style={{ position: 'absolute', bottom: 8, left: '50%', width: doc.device === 'ios' ? 136 : 110, height: 5, marginLeft: doc.device === 'ios' ? -68 : -55, borderRadius: 9, background: t.dark ? '#fff' : '#111', opacity: 0.85, pointerEvents: 'none' }} />
      </div>
    </Ctx.Provider>
  )
}
