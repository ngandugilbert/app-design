import { Palette } from 'lucide-react'
import { CSSProperties, useMemo } from 'react'
import { isPhone } from '../engine/device'
import { Doc, DS, UNode } from '../engine/doc'
import { El, Scope } from '../engine/Render'
import { color, fontStack, LIGHT, THEME_SETTINGS } from '../engine/theme'
import { store } from '../state/store'

export const BOARD_W = 720
export const boardWidth = (_doc: Doc) => BOARD_W

const TYPE: { key: string; label: string; spec: string; sample: string }[] = [
  { key: 'h1', label: 'Heading 1', spec: '30 / Bold', sample: 'Design faster' },
  { key: 'h2', label: 'Heading 2', spec: '22 / Bold', sample: 'Section title' },
  { key: 'h3', label: 'Heading 3', spec: '18 / Semibold', sample: 'Card title' },
  { key: 'text', label: 'Body', spec: '15 / Regular', sample: 'The quick brown fox jumps over the lazy dog.' },
  { key: 'cap', label: 'Caption', spec: '12.5 / Regular', sample: 'Updated 2 minutes ago' },
  { key: 'link', label: 'Link', spec: '15 / Semibold', sample: 'See all' },
]

export function DesignSystemBoard({ doc }: { doc: Doc }) {
  const t = doc.theme
  const C = t.colors
  const phone = isPhone(doc.device)
  const W = boardWidth(doc)
  const typeNodes = useMemo(
    () => TYPE.map((x, i): UNode => ({ t: x.key, a: [x.sample], f: [], p: {}, c: [], k: `${DS}/type/${x.key}`, file: '', line: 0, raw: '', id: String(i) })),
    []
  )
  const order = [...Object.keys(LIGHT).filter((k) => k !== 'onPrimary'), ...Object.keys(C).filter((k) => !(k in LIGHT) && !THEME_SETTINGS.has(k))]
  const section: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 14 }
  const h: CSSProperties = { fontSize: 12, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted }
  const card: CSSProperties = { background: C.surface, borderRadius: 16, padding: 18, boxShadow: `0 0 0 1px ${C.border}` }

  return (
    <Scope theme={t} device={doc.device} width={phone ? undefined : 1280}>
      <div
        className="uil-screen ds-board"
        data-k={DS}
        style={{ width: W, background: C.bg, color: C.text, fontFamily: fontStack(t.font), borderRadius: 28, padding: 32, display: 'flex', flexDirection: 'column', gap: 28 }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 13, color: C.muted, fontWeight: 500 }}>{doc.appName}</div>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.6, fontFamily: fontStack(t.heading) }}>Design system</div>
          </div>
          <button
            className="no-canvas ds-edit"
            style={{ background: C.primary, color: C.onPrimary, borderRadius: Math.min(t.radius, 18) }}
            onClick={() => store.set({ showStyle: 'edit' })}
          >
            <Palette size={15} /> Edit style
          </button>
        </div>

        <div style={section}>
          <div style={h}>Colors</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
            {order.map((name) => (
              <div key={name} data-k={`${DS}/color/${name}`} style={{ ...card, padding: 0, overflow: 'hidden' }}>
                <div style={{ height: 64, background: color(name, t), borderBottom: `1px solid ${C.border}` }} />
                <div style={{ padding: '8px 12px 10px' }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{name}</div>
                  <div style={{ fontSize: 11.5, color: C.muted, fontFamily: 'Consolas, monospace' }}>{C[name]}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={section}>
          <div style={h}>Typography</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div data-k={`${DS}/type/heading`} style={card}>
              <div style={{ fontSize: 40, fontWeight: 700, fontFamily: fontStack(t.heading), lineHeight: 1 }}>Aa</div>
              <div style={{ fontSize: 14, fontWeight: 600, marginTop: 10 }}>{t.heading}</div>
              <div style={{ fontSize: 12, color: C.muted }}>Headings</div>
            </div>
            <div data-k={`${DS}/type/body`} style={card}>
              <div style={{ fontSize: 40, fontFamily: fontStack(t.font), lineHeight: 1 }}>Aa</div>
              <div style={{ fontSize: 14, fontWeight: 600, marginTop: 10 }}>{t.font}</div>
              <div style={{ fontSize: 12, color: C.muted }}>Body & UI</div>
            </div>
          </div>
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {typeNodes.map((n, i) => (
              <div key={n.k} style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <div style={{ width: 110, flexShrink: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{TYPE[i].label}</div>
                  <div style={{ fontSize: 11, color: C.muted }}>{n.t} · {TYPE[i].spec}</div>
                </div>
                <El n={n} parent="none" />
              </div>
            ))}
          </div>
        </div>

        <div style={section}>
          <div style={h}>Corners & elevation</div>
          <div data-k={`${DS}/radius`} style={{ display: 'flex', gap: 14 }}>
            {[0, 1, 2, 3].map((lvl) => (
              <div
                key={lvl}
                style={{
                  flex: 1, height: 76, background: C.surface, borderRadius: t.radius,
                  boxShadow: [`0 0 0 1px ${C.border}`, '0 1px 3px rgba(16,24,40,.1)', '0 4px 12px rgba(16,24,40,.1)', '0 12px 32px rgba(16,24,40,.16)'][lvl],
                  display: 'grid', placeItems: 'center', fontSize: 12, color: C.muted,
                }}
              >
                {lvl === 0 ? `radius ${t.radius}` : `sh${lvl}`}
              </div>
            ))}
          </div>
        </div>

      </div>
    </Scope>
  )
}
