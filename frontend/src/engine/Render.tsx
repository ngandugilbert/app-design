import * as Lucide from 'lucide-react'
import { createContext, CSSProperties, ReactNode, useContext } from 'react'
import { defaultSize, Device, isPhone, PHONES } from './device'
import type { Doc, Screen, UNode } from './doc'
import { atomStyle, Dir, firstWord, has, responsive } from './style'
import { color, fontStack, Theme } from './theme'
import './engine.css'
import { findIcon } from './icons'

interface RCtx {
  theme: Theme
  device: Device
  /** Width of the frame (viewport) in px: picks breakpoints and wide/narrow layouts. */
  width: number
}
const Ctx = createContext<RCtx>(null!)

/** Provides a theme to `El` outside a screen (e.g. the design-system board). */
export function Scope({ theme, device = 'ios', width, children }: { theme: Theme; device?: Device; width?: number; children: ReactNode }) {
  return <Ctx.Provider value={{ theme, device, width: width ?? defaultSize(device).w }}>{children}</Ctx.Provider>
}

export function Icon({ name, size = 22, c, sw = 2 }: { name?: string; size?: number; c?: string; sw?: number }) {
  if (!name) return null
  const Cmp = findIcon(name) ?? Lucide.Square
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
  return sized(src, w, h)
}

/**
 * Asks image CDNs that resize on request for the size we draw (2x for sharp
 * screens). A bare Unsplash link serves the camera original, often 6000px:
 * about 100 MB decoded per photo, copied again by every screenshot, enough
 * to run the app out of memory.
 */
function sized(src: string, w: number, h: number): string {
  let u: URL
  try {
    u = new URL(src)
  } catch {
    return src
  }
  const W = String(Math.min(2000, Math.max(16, Math.round(w * 2))))
  const H = String(Math.min(2000, Math.max(16, Math.round(h * 2))))
  const q = u.searchParams
  if (u.hostname === 'images.unsplash.com' || u.hostname === 'plus.unsplash.com') {
    q.set('w', W)
    q.set('h', H)
    if (!q.has('fit')) q.set('fit', 'crop')
    q.set('auto', 'format')
    if (!q.has('q')) q.set('q', '75')
    return u.toString()
  }
  if (u.hostname === 'images.pexels.com') {
    q.set('auto', 'compress')
    q.set('cs', 'tinysrgb')
    q.set('w', W)
    q.set('h', H)
    if (!q.has('fit')) q.set('fit', 'crop')
    return u.toString()
  }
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

export function El({ n: raw, parent }: { n: UNode; parent: Dir }): ReactNode {
  const { theme: t, device, width } = useContext(Ctx)
  const n = responsive(raw, width)
  if (!n) return null
  const phone = isPhone(device)
  const wide = width >= 768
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
    case 'grid': {
      const auto = /^auto(?::(\d+))?$/.exec(n.p.cols ?? '')
      const tmpl = auto ? `repeat(auto-fill, minmax(min(${auto[1] ?? 220}px, 100%), 1fr))` : `repeat(${num(n.p.cols, 2)}, minmax(0, 1fr))`
      return sp({ display: 'grid', gridTemplateColumns: tmpl, gap: 12 }, 'none')
    }
    case 'page':
      return sp({ ...COL, width: '100%', maxWidth: 1200, marginLeft: 'auto', marginRight: 'auto', alignSelf: 'center',
        paddingLeft: width < 768 ? 16 : width < 1024 ? 24 : 32, paddingRight: width < 768 ? 16 : width < 1024 ? 24 : 32 }, 'col')
    case 'nav':
      return <Nav n={n} />
    case 'sidebar':
      return <Sidebar n={n} />
    case 'footer':
      return sp({ ...COL, background: C.surface, borderTop: `1px solid ${C.border}`, padding: wide ? '48px 32px 32px' : '32px 16px 24px', gap: 28, flexShrink: 0, alignSelf: 'stretch' }, 'col', (
        <>
          {n.c.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: wide ? 'repeat(auto-fit, minmax(160px, 1fr))' : 'repeat(2, minmax(0, 1fr))', gap: wide ? 32 : 24, width: '100%', maxWidth: n.p.maxw ? num(n.p.maxw, 1200) : undefined, margin: '0 auto' }}>
              <Kids n={n} dir="col" />
            </div>
          )}
          {label && <div style={{ fontSize: 13, color: C.muted, borderTop: n.c.length ? `1px solid ${C.border}` : undefined, paddingTop: n.c.length ? 20 : 0, width: '100%', maxWidth: n.p.maxw ? num(n.p.maxw, 1200) : undefined, margin: '0 auto' }}>{label}</div>}
        </>
      ))
    case 'table':
      return <Table n={n} />
    case 'tr':
      return sp({ ...ROW, gap: 16, fontSize: 14 }, 'row', (
        <>
          {(n.a[0] ?? '').split('|').map((c, i) => <span key={i} style={{ flex: 1 }}>{c.trim()}</span>)}
          <Kids n={n} dir="row" />
        </>
      ))
    case 'menubar': {
      const sel = num(n.p.sel, -1)
      return sp({ ...ROW, height: 30, padding: '0 6px', gap: 2, fontSize: 13, background: C.surface, borderBottom: `1px solid ${C.border}`, flexShrink: 0 }, 'row', (
        <>
          {n.a.map((m, i) => (
            <span key={i} style={{ padding: '4px 10px', borderRadius: 6, background: i === sel ? `color-mix(in srgb, ${C.muted} 16%, transparent)` : undefined }}>{m}</span>
          ))}
          <Kids n={n} dir="row" />
        </>
      ))
    }
    case 'statusbar':
      return sp({ ...ROW, height: 26, padding: '0 12px', gap: 16, fontSize: 12, color: C.muted, background: C.surface, borderTop: `1px solid ${C.border}`, flexShrink: 0 }, 'row', (
        <>
          {n.a[0] && <span>{n.a[0]}</span>}
          {n.a.length > 1 && <span style={{ ...ROW, gap: 16, marginLeft: 'auto' }}>{n.a.slice(1).map((x, i) => <span key={i}>{x}</span>)}</span>}
          <Kids n={n} dir="row" />
        </>
      ))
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
              <span style={{ fontSize: 18, fontWeight: 650, fontFamily: fontStack(t.heading) }}>{label}</span>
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
            ...(n.t === 'h1' || n.t === 'h2' || n.t === 'h3' ? { fontFamily: fontStack(t.heading) } : {}),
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
      if (!phone)
        return sp({ ...ROW, gap: 12, minHeight: large ? 76 : 60, padding: wide ? '0 24px' : '0 16px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }, 'row', (
          <>
            {has(n, 'back') && <span style={{ width: 34, height: 34, display: 'grid', placeItems: 'center', borderRadius: 8, marginLeft: -6 }}><Icon name="arrow-left" size={20} /></span>}
            <div style={{ ...COL, minWidth: 0, gap: 2 }}>
              <span style={{ fontSize: large ? 28 : 20, fontWeight: 700, letterSpacing: large ? -0.5 : -0.2, fontFamily: fontStack(t.heading), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
              {n.a[1] && <span style={{ fontSize: 14, color: C.muted }}>{n.a[1]}</span>}
            </div>
            <div style={{ ...ROW, gap: 8, marginLeft: 'auto' }}>
              <Kids n={n} dir="row" />
              {acts.map((a) => (
                <span key={a} style={{ width: 36, height: 36, display: 'grid', placeItems: 'center', borderRadius: 8 }}><Icon name={a} size={19} /></span>
              ))}
            </div>
          </>
        ))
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
          {large && <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: -0.6, padding: '0 4px 8px', fontFamily: fontStack(t.heading) }}>{label}</div>}
          {n.a[1] && large && <div style={{ fontSize: 14, color: C.muted, padding: '0 4px 8px', marginTop: -6 }}>{n.a[1]}</div>}
        </>
      ))
    }
    case 'tabs': {
      const sel = num(n.p.sel, 0)
      if (!phone)
        return sp({ ...ROW, gap: 24, padding: wide ? '0 24px' : '0 16px', borderBottom: `1px solid ${C.border}`, flexShrink: 0, overflowX: 'auto', scrollbarWidth: 'none' }, 'row',
          n.c.map((c, i) => {
            if (c.t !== 'tab') return <El key={c.k} n={c} parent="row" />
            const on = c.f.includes('on') || i === sel
            return (
              <div key={c.k} data-k={c.k} data-to={c.p.to} style={atomStyle(c, t, 'row', { ...ROW, gap: 8, height: 44, fontSize: 14, fontWeight: on ? 600 : 500, whiteSpace: 'nowrap', color: on ? C.text : C.muted, boxShadow: on ? `inset 0 -2px 0 ${C.primary}` : undefined })}>
                {c.p.icon && <Icon name={c.p.icon} size={17} />}
                {c.a[0]}
                {c.p.badge && <span style={{ minWidth: 18, height: 18, borderRadius: 9, background: C.danger, color: '#fff', fontSize: 10.5, fontWeight: 700, display: 'grid', placeItems: 'center', padding: '0 5px' }}>{c.p.badge}</span>}
              </div>
            )
          }))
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
      if (wide)
        return sp({ ...COL, background: C.surface, width: Math.min(440, width * 0.9), height: '100%', padding: 24, gap: 14, boxShadow: '-12px 0 40px rgba(0,0,0,.18)', overflowY: 'auto', borderLeft: `1px solid ${C.border}` }, 'col', (
          <>
            {label && (
              <div style={{ ...ROW, justifyContent: 'space-between' }}>
                <span style={{ fontSize: 20, fontWeight: 700 }}>{label}</span>
                <span style={{ color: C.muted, display: 'flex' }}><Icon name="x" size={20} /></span>
              </div>
            )}
            <Kids n={n} dir="col" />
          </>
        ))
      return sp({ ...COL, background: C.surface, borderRadius: '26px 26px 0 0', padding: '10px 20px 28px', gap: 12, boxShadow: '0 -8px 30px rgba(0,0,0,.15)' }, 'col', (
        <>
          <span style={{ width: 38, height: 5, borderRadius: 9, background: C.border, alignSelf: 'center', marginBottom: 6 }} />
          {label && <span style={{ fontSize: 20, fontWeight: 700 }}>{label}</span>}
          <Kids n={n} dir="col" />
        </>
      ))
    case 'dialog':
      return sp({ ...COL, background: C.surface, borderRadius: phone ? 22 : Math.min(18, R + 4), padding: phone ? 22 : 24, gap: 12, width: phone ? '82%' : Math.min(width * 0.9, num(n.p.w, 480)), boxShadow: '0 20px 50px rgba(0,0,0,.3)' }, 'col', (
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

/** Phone viewports (kept for callers that only deal with phones). */
export const DEVICES = PHONES

const OVERLAY = new Set(['sheet', 'dialog', 'toast', 'fab'])
/** Pinned around the scrolling body instead of flowing in it. */
const PINNED = new Set(['bar', 'tabs', 'nav', 'sidebar', 'menubar', 'statusbar'])

function Brand({ n, compact }: { n: UNode; compact?: boolean }) {
  const { theme: t } = useContext(Ctx)
  const C = t.colors
  const label = n.a[0]
  if (!label && !n.p.logo) return null
  return (
    <div style={{ ...ROW, gap: 10, fontWeight: 700, fontSize: 18, letterSpacing: -0.3, fontFamily: fontStack(t.heading), flexShrink: 0, whiteSpace: 'nowrap' }}>
      {n.p.logo && (
        <span style={{ width: 32, height: 32, borderRadius: Math.max(8, Math.min(12, t.radius - 2)), background: C.primary, color: C.onPrimary, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name={n.p.logo} size={18} />
        </span>
      )}
      {!compact && label}
    </div>
  )
}

/** Top navigation for websites: brand, links, actions. Collapses to a menu button below 768px. */
function Nav({ n }: { n: UNode }) {
  const { theme: t, width } = useContext(Ctx)
  const C = t.colors
  const narrow = width < 768
  const links = n.c.filter((c) => c.t === 'link')
  const rest = n.c.filter((c) => c.t !== 'link')
  const open = has(n, 'open')
  const link = (c: UNode, vertical: boolean) => {
    const r = responsive(c, width)
    if (!r) return null
    const on = has(r, 'on')
    return (
      <div key={c.k} data-k={c.k} data-to={r.p.to}
        style={atomStyle(r, t, vertical ? 'col' : 'row', { fontSize: 15, fontWeight: on ? 600 : 500, color: on ? C.text : C.muted, whiteSpace: 'nowrap', padding: vertical ? '10px 0' : undefined })}>
        {r.a.join(' ')}
      </div>
    )
  }
  const inner: CSSProperties = { ...ROW, gap: narrow ? 12 : 32, height: narrow ? 60 : 68, width: '100%', maxWidth: n.p.maxw ? num(n.p.maxw, 1200) : undefined, margin: '0 auto' }
  const outer = atomStyle({ ...n, p: { ...n.p, maxw: '' } }, t, 'col', {
    ...COL, padding: narrow ? '0 16px' : width < 1024 ? '0 24px' : '0 32px', background: C.bg, borderBottom: `1px solid ${C.border}`, flexShrink: 0, position: 'relative', zIndex: 5,
  })
  delete outer.maxWidth
  return (
    <div data-k={n.k} style={outer}>
      <div style={inner}>
        <Brand n={n} />
        {!narrow && links.length > 0 && <div style={{ ...ROW, gap: 28 }}>{links.map((c) => link(c, false))}</div>}
        <div style={{ ...ROW, gap: 10, marginLeft: 'auto' }}>
          {!narrow && rest.map((c) => <El key={c.k} n={c} parent="row" />)}
          {narrow && (n.c.length > 0) && (
            <span style={{ width: 40, height: 40, display: 'grid', placeItems: 'center', borderRadius: 10, boxShadow: `inset 0 0 0 1px ${C.border}` }}>
              <Icon name={open ? 'x' : 'menu'} size={20} />
            </span>
          )}
        </div>
      </div>
      {narrow && open && (
        <div style={{ ...COL, position: 'absolute', top: '100%', left: 0, right: 0, background: C.bg, borderBottom: `1px solid ${C.border}`, padding: '8px 16px 16px', gap: 4, boxShadow: '0 12px 24px rgba(0,0,0,.08)' }}>
          {links.map((c) => link(c, true))}
          {rest.length > 0 && <div style={{ ...COL, gap: 10, marginTop: 8 }}>{rest.map((c) => <El key={c.k} n={{ ...c, f: [...c.f, 'full'] }} parent="col" />)}</div>}
        </div>
      )}
    </div>
  )
}

/** Side navigation: full at 1024px+, an icon rail from 768px, hidden below (unless `open`). */
function Sidebar({ n }: { n: UNode }) {
  const { theme: t, width } = useContext(Ctx)
  const C = t.colors
  const open = has(n, 'open')
  if (width < 768 && !open) return null
  const rail = width >= 768 && width < 1024 && !has(n, 'full')
  const w = rail ? 68 : num(n.p.w, 248)
  const st = atomStyle({ ...n, p: { ...n.p, w: '' } }, t, 'row', {
    ...COL, width: w, flexShrink: 0, alignSelf: 'stretch', background: C.surface, borderRight: `1px solid ${C.border}`,
    padding: rail ? '16px 10px' : '18px 12px', gap: 2, overflowY: 'auto', scrollbarWidth: 'none',
    ...(width < 768 ? { position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 20, boxShadow: '12px 0 40px rgba(0,0,0,.2)' } : {}),
  })
  const row = (c: UNode) => {
    const r = responsive(c, width)
    if (!r) return null
    if (r.t === 'section') {
      return (
        <div key={c.k} data-k={c.k} style={{ ...COL, gap: 2, marginTop: 14 }}>
          {!rail && r.a[0] && <span style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.06em', padding: '0 12px 6px' }}>{r.a[0]}</span>}
          {rail && <span style={{ height: 1, background: C.border, margin: '0 8px 8px' }} />}
          {r.c.map(row)}
        </div>
      )
    }
    if (r.t === 'cap' && rail) return null
    if (r.t !== 'item') return <El key={c.k} n={r} parent="col" />
    const on = has(r, 'on')
    const trail = r.p.trail
    return (
      <div key={c.k} data-k={c.k} data-to={r.p.to} title={rail ? r.a[0] : undefined}
        style={atomStyle(r, t, 'col', {
          ...ROW, gap: 12, height: 40, padding: rail ? 0 : '0 12px', justifyContent: rail ? 'center' : undefined, borderRadius: Math.max(6, Math.min(12, t.radius - 4)),
          fontSize: 14, fontWeight: on ? 600 : 500, color: on ? C.primary : C.text, flexShrink: 0,
          background: on ? `color-mix(in srgb, ${C.primary} 12%, transparent)` : undefined,
        })}>
        {r.p.icon && <Icon name={r.p.icon} size={19} />}
        {!rail && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.a[0]}</span>}
        {!rail && trail && trail !== 'chevron' && (
          <span style={{ fontSize: 12, fontWeight: 600, padding: '1px 7px', borderRadius: 99, background: `color-mix(in srgb, ${C.muted} 16%, transparent)`, color: C.muted }}>{trail}</span>
        )}
        {!rail && trail === 'chevron' && <Icon name="chevron-right" size={16} c={C.muted} />}
      </div>
    )
  }
  return (
    <div data-k={n.k} style={st}>
      {(n.a[0] || n.p.logo) && (
        <div style={{ padding: rail ? '0 0 14px' : '0 8px 14px', display: 'flex', justifyContent: rail ? 'center' : undefined }}>
          <Brand n={n} compact={rail} />
        </div>
      )}
      {n.c.map(row)}
    </div>
  )
}

/** Data table: `table "Name|Status|Amount"` with `tr "A|B|C"` rows. Scrolls sideways when narrow. */
function Table({ n }: { n: UNode }) {
  const { theme: t, width } = useContext(Ctx)
  const C = t.colors
  const head = (n.p.cols ?? n.a[0] ?? '').split('|').map((x) => x.trim()).filter(Boolean)
  const rows = n.c.map((c) => responsive(c, width)).filter((c): c is UNode => !!c)
  const cellsOf = (r: UNode) => (r.t === 'tr' && !r.c.length ? (r.a[0] ?? '').split('|').map((x) => x.trim()) : null)
  const ncols = Math.max(head.length, ...rows.map((r) => cellsOf(r)?.length ?? r.c.length))
  const align = (i: number) => (n.p.numeric?.split(',').map(Number).includes(i + 1) ? 'right' : 'left') as 'left' | 'right'
  const pad = width < 768 ? '10px 12px' : '12px 16px'
  return (
    <div data-k={n.k} style={atomStyle(n, t, 'col', { alignSelf: 'stretch', overflowX: 'auto', borderRadius: t.radius, background: C.surface, boxShadow: `inset 0 0 0 1px ${C.border}`, flexShrink: 0, scrollbarWidth: 'thin' })}>
      <table style={{ width: '100%', minWidth: ncols * num(n.p.colw, 130), borderCollapse: 'collapse', fontSize: 14 }}>
        {head.length > 0 && (
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i} style={{ textAlign: align(i), padding: pad, fontSize: 12.5, fontWeight: 600, color: C.muted, borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, ri) => {
            const cells = cellsOf(r)
            const on = has(r, 'on')
            return (
              <tr key={r.k} data-k={r.k} data-to={r.p.to} style={{ background: on ? `color-mix(in srgb, ${C.primary} 7%, transparent)` : undefined, color: color(r.p.c, t) }}>
                {cells
                  ? cells.map((c, i) => (
                      <td key={i} style={{ padding: pad, textAlign: align(i), borderTop: ri ? `1px solid ${C.border}` : undefined, whiteSpace: 'nowrap', fontWeight: i === 0 ? 500 : undefined }}>{c}</td>
                    ))
                  : r.t === 'tr'
                    ? r.c.map((c, i) => (
                        <td key={c.k} style={{ padding: pad, textAlign: align(i), borderTop: ri ? `1px solid ${C.border}` : undefined }}>
                          <El n={c} parent="row" />
                        </td>
                      ))
                    : (
                        <td colSpan={ncols} style={{ padding: pad, borderTop: ri ? `1px solid ${C.border}` : undefined }}>
                          <El n={r} parent="col" />
                        </td>
                      )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function StatusBar({ device, fg }: { device: 'ios' | 'android'; fg: string }) {
  if (device === 'android')
    return (
      <div style={{ ...ROW, height: PHONES.android.status, padding: '0 18px', fontSize: 13, fontWeight: 500, color: fg, justifyContent: 'space-between', flexShrink: 0 }}>
        <span>9:41</span>
        <span style={{ width: 12, height: 12, borderRadius: 99, background: '#000', position: 'absolute', left: '50%', marginLeft: -6 }} />
        <span style={{ ...ROW, gap: 4 }}><Lucide.Wifi size={15} /><Lucide.Signal size={15} /><Lucide.BatteryFull size={17} /></span>
      </div>
    )
  return (
    <div style={{ ...ROW, height: PHONES.ios.status, padding: '6px 30px 0 34px', fontSize: 16, fontWeight: 600, color: fg, justifyContent: 'space-between', flexShrink: 0, position: 'relative' }}>
      <span>9:41</span>
      <span style={{ position: 'absolute', left: '50%', top: 11, width: 122, height: 35, marginLeft: -61, borderRadius: 20, background: '#000' }} />
      <span style={{ ...ROW, gap: 5 }}><Lucide.Signal size={16} strokeWidth={2.5} /><Lucide.Wifi size={16} strokeWidth={2.5} /><Lucide.BatteryFull size={22} strokeWidth={1.8} /></span>
    </div>
  )
}

export interface ViewProps {
  doc: Doc
  screen: Screen
  /** Viewport for websites and desktop apps (phones are fixed). */
  width?: number
  height?: number
  /** Grow to the page's full height instead of scrolling inside the viewport. */
  full?: boolean
}

/** The viewport a screen renders at. */
export function viewport(screen: Screen, width?: number, height?: number): { w: number; h: number } {
  if (isPhone(screen.device)) return PHONES[screen.device as 'ios']
  const d = defaultSize(screen.device)
  return { w: width ?? d.w, h: height ?? d.h }
}

export function ScreenView({ doc, screen, width, height, full }: ViewProps) {
  const t = doc.theme
  const device = screen.device
  const { w: W, h: H } = viewport(screen, width, height)
  const sn = screen.node
  const kids = sn.c.map((k) => responsive(k, W)).filter((k): k is UNode => !!k)
  const pick = (type: string) => kids.find((k) => k.t === type)
  const bg = color(sn.p.bg, t) ?? t.colors.bg
  const overlays = kids.filter((k) => OVERLAY.has(k.t))
  const hasDim = overlays.some((o) => o.t === 'sheet' || o.t === 'dialog')
  const base: CSSProperties = {
    width: W, background: sn.p.grad ? undefined : bg,
    backgroundImage: sn.p.grad ? `linear-gradient(${sn.p.grad.split(',').map((c) => color(c.trim(), t)).join(',')})` : undefined,
    color: t.colors.text, fontFamily: fontStack(t.font),
    display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden', fontSize: 15,
    WebkitFontSmoothing: 'antialiased',
  }

  if (isPhone(device)) {
    const dev = PHONES[device as 'ios']
    const bar = pick('bar') ?? pick('nav')
    const tabs = pick('tabs')
    const body = kids.filter((k) => k !== bar && k !== tabs && !OVERLAY.has(k.t))
    const topBg = bar && (bar.p.grad || bar.p.bg) ? undefined : sn.p.grad ? undefined : bg
    return (
      <Ctx.Provider value={{ theme: t, device, width: W }}>
        <div className="uil-screen" data-k={screen.name} data-device={device} style={{ ...base, height: dev.h }}>
          <div style={{ ...COL, background: bar ? atomStyle(bar, t, 'col').background ?? topBg : topBg, color: bar ? atomStyle(bar, t, 'col').color : undefined, flexShrink: 0 }}>
            <StatusBar device={device as 'ios'} fg={(bar && atomStyle(bar, t, 'col').color as string) || t.colors.text} />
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
          <div style={{ position: 'absolute', bottom: 8, left: '50%', width: device === 'ios' ? 136 : 110, height: 5, marginLeft: device === 'ios' ? -68 : -55, borderRadius: 9, background: t.dark ? '#fff' : '#111', opacity: 0.85, pointerEvents: 'none' }} />
        </div>
      </Ctx.Provider>
    )
  }

  // websites and desktop apps: [menubar] / [sidebar | nav, bar, tabs, body] / [statusbar]
  const menubar = pick('menubar')
  const sidebar = pick('sidebar')
  const nav = pick('nav')
  const bar = pick('bar')
  const tabs = pick('tabs')
  const statusbar = pick('statusbar')
  const body = kids.filter((k) => !PINNED.has(k.t) && !OVERLAY.has(k.t))
  const wide = W >= 768
  const bottomInset = statusbar ? 26 : 0
  return (
    <Ctx.Provider value={{ theme: t, device, width: W }}>
      <div className="uil-screen" data-k={screen.name} data-device={device}
        style={{ ...base, height: full ? undefined : H, minHeight: full ? H : undefined, overflow: full ? 'visible' : 'hidden' }}>
        {menubar && <El n={menubar} parent="col" />}
        <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
          {sidebar && <El n={sidebar} parent="row" />}
          <div style={{ ...COL, flex: 1, minWidth: 0, minHeight: 0 }}>
            {nav && <El n={nav} parent="col" />}
            {bar && <El n={bar} parent="col" />}
            {tabs && <El n={tabs} parent="col" />}
            <div className="uil-body" style={{ ...COL, flex: 1, overflowY: full ? 'visible' : 'auto', overflowX: 'hidden', scrollbarWidth: 'thin' }}>
              {body.map((c) => (
                <El key={c.k} n={c} parent="col" />
              ))}
            </div>
          </div>
        </div>
        {statusbar && <El n={statusbar} parent="col" />}
        {hasDim && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.4)' }} />}
        {overlays.map((o) => (
          <div
            key={o.k}
            style={{
              position: 'absolute', display: 'flex', flexDirection: 'column',
              ...(o.t === 'sheet' ? (wide ? { top: 0, right: 0, bottom: 0 } : { left: 0, right: 0, bottom: 0 })
                : o.t === 'dialog' ? { inset: 0, alignItems: 'center', justifyContent: 'center', padding: 16 }
                : o.t === 'toast' ? (wide ? { right: 24, bottom: 24 + bottomInset, width: 360 } : { left: 16, right: 16, bottom: 16 + bottomInset })
                : { right: 24, bottom: 24 + bottomInset }),
            }}
          >
            <El n={o} parent="col" />
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
