import { AppWindow, Check, Globe, Moon, Smartphone, Wand2, Sun, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { buildDoc } from '../engine/doc'
import { ScreenView } from '../engine/Render'
import { ensureFont, fontStack } from '../engine/theme'
import { applyStyleChoice, letAgentChooseStyle } from '../state/actions'
import { store, useStore } from '../state/store'
import { isPhone } from '../engine/device'
import { applyStyle, choiceFromDoc, FONTS, PALETTES, previewScreen, RADII, StyleChoice } from './styles'

export function StylePicker() {
  const mode = useStore((s) => s.showStyle)
  const doc = useStore((s) => s.doc)
  const appUi = useStore((s) => s.files['app.ui'] ?? '')
  const isNew = mode === 'new'
  const [c, setC] = useState<StyleChoice>(() =>
    isNew ? { ...PALETTES[0], font: 'Inter', heading: 'Inter', radius: 14, dark: false, device: doc.device } : choiceFromDoc(doc)
  )
  const set = (p: Partial<StyleChoice>) => setC((x) => ({ ...x, ...p }))
  FONTS.forEach((f) => (ensureFont(f.font), ensureFont(f.heading)))

  const previewDoc = useMemo(() => buildDoc({ 'app.ui': applyStyle(appUi || 'app "Preview"', c), 'preview.ui': previewScreen(c.device) }), [appUi, c])
  const phone = isPhone(c.device)
  const close = () => store.set({ showStyle: null })
  const palette = PALETTES.find((p) => p.primary.toLowerCase() === c.primary.toLowerCase() && p.accent.toLowerCase() === c.accent.toLowerCase())
  const fontPair = FONTS.find((f) => f.font === c.font && f.heading === c.heading)

  return (
    <div className="modal-bg" onClick={isNew ? undefined : close}>
      <div className="modal style-modal" onClick={(e) => e.stopPropagation()}>
        <div className="style-left">
          <div className="modal-head">
            <div>
              <h2>{isNew ? 'Pick a starting style' : 'Edit style'}</h2>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                {isNew ? 'Choose colors and typography for your app, or let your agent pick them from your first prompt.' : 'Updates the theme block in app.ui. Every screen restyles instantly.'}
              </p>
            </div>
            {!isNew && <button className="icon-btn" onClick={close}><X size={16} /></button>}
          </div>

          <div className="opt-row">
            <div className="seg-ctl">
              <button className={!c.dark ? 'on' : ''} onClick={() => set({ dark: false })}><Sun size={13} /> Light</button>
              <button className={c.dark ? 'on' : ''} onClick={() => set({ dark: true })}><Moon size={13} /> Dark</button>
            </div>
            <div className="seg-ctl">
              <button className={c.device === 'ios' ? 'on' : ''} onClick={() => set({ device: 'ios' })}><Smartphone size={13} /> iOS</button>
              <button className={c.device === 'android' ? 'on' : ''} onClick={() => set({ device: 'android' })}><Smartphone size={13} /> Android</button>
              <button className={c.device === 'web' ? 'on' : ''} onClick={() => set({ device: 'web' })}><Globe size={13} /> Website</button>
              <button className={c.device === 'desktop' ? 'on' : ''} onClick={() => set({ device: 'desktop' })}><AppWindow size={13} /> Desktop</button>
            </div>
          </div>

          <h3>Color palette</h3>
          <div className="pal-grid">
            {PALETTES.map((p) => (
              <button key={p.id} className={`pal ${palette?.id === p.id ? 'on' : ''}`} onClick={() => set({ primary: p.primary, accent: p.accent })}>
                <span className="pal-sw">
                  <i style={{ background: p.primary }} />
                  <i style={{ background: p.accent }} />
                </span>
                <span>{p.name}</span>
                {palette?.id === p.id && <Check size={12} className="pal-check" />}
              </button>
            ))}
          </div>
          <div className="opt-row">
            <label className="color-in">
              <input type="color" value={c.primary} onChange={(e) => set({ primary: e.target.value.toUpperCase() })} />
              Primary <code>{c.primary}</code>
            </label>
            <label className="color-in">
              <input type="color" value={c.accent} onChange={(e) => set({ accent: e.target.value.toUpperCase() })} />
              Accent <code>{c.accent}</code>
            </label>
          </div>

          <h3>Typography</h3>
          <div className="font-grid">
            {FONTS.map((f) => (
              <button key={f.id} className={`font-card ${fontPair?.id === f.id ? 'on' : ''}`} onClick={() => set({ font: f.font, heading: f.heading })}>
                <span className="font-aa" style={{ fontFamily: fontStack(f.heading) }}>Aa</span>
                <span className="font-meta">
                  <span className="font-name">{f.name}</span>
                  <span className="font-vibe">{f.vibe}</span>
                </span>
              </button>
            ))}
          </div>

          <h3>Corners</h3>
          <div className="seg-ctl">
            {RADII.map((r) => (
              <button key={r.value} className={c.radius === r.value ? 'on' : ''} onClick={() => set({ radius: r.value })}>
                <span className="rad-demo" style={{ borderRadius: Math.min(r.value, 9) }} /> {r.name}
              </button>
            ))}
          </div>

          <div className="style-actions">
            {isNew && (
              <button className="btn ghost" onClick={() => letAgentChooseStyle()} title="Your agent will choose a palette and fonts that match your first request">
                <Wand2 size={14} /> Let the agent choose
              </button>
            )}
            <span style={{ flex: 1 }} />
            {!isNew && <button className="btn ghost" onClick={close}>Cancel</button>}
            <button className="btn primary" onClick={() => applyStyleChoice(c)}>{isNew ? 'Use this style' : 'Apply'}</button>
          </div>
        </div>
        <div className="style-right">
          {phone ? (
            <div className="style-phone">
              {previewDoc.screens[0] && <ScreenView doc={previewDoc} screen={previewDoc.screens[0]} />}
            </div>
          ) : (
            <div className="style-window">
              {previewDoc.screens[0] && <ScreenView doc={previewDoc} screen={previewDoc.screens[0]} width={1100} height={1400} />}
            </div>
          )}
          <div className="muted small" style={{ textAlign: 'center' }}>
            {c.heading === c.font ? c.font : `${c.heading} / ${c.font}`} · radius {c.radius}
          </div>
        </div>
      </div>
    </div>
  )
}
