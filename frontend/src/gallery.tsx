// Dev-only renderer gallery: renders examples/*/ *.ui without the Wails backend.
// Run `npm run gallery` and open /gallery.html.
import '@fontsource-variable/inter'
import { createRoot } from 'react-dom/client'
import { buildDoc } from './engine/doc'
import { ScreenView } from './engine/Render'

const raw = import.meta.glob('../../examples/*/*.ui', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const projects: Record<string, Record<string, string>> = {}
for (const [path, text] of Object.entries(raw)) {
  const [, proj, file] = /examples\/([^/]+)\/(.+)$/.exec(path)!
  ;(projects[proj] ??= {})[file] = text
}

function Gallery() {
  return (
    <div style={{ padding: 32, display: 'flex', flexDirection: 'column', gap: 40, fontFamily: 'Inter Variable, sans-serif', color: '#ddd' }}>
      {Object.entries(projects).map(([name, files]) => {
        const doc = buildDoc(files)
        return (
          <div key={name}>
            <h2 style={{ margin: '0 0 6px' }}>{name}</h2>
            {doc.errors.map((e, i) => (
              <div key={i} style={{ color: '#f87171', fontFamily: 'monospace' }}>{e.file}:{e.line} {e.msg}</div>
            ))}
            <div style={{ display: 'flex', gap: 40, marginTop: 16 }}>
              {doc.screens.map((s) => (
                <div key={s.name} style={{ borderRadius: 48, overflow: 'hidden', boxShadow: '0 0 0 10px #050506, 0 0 0 11px #2b2c33', flexShrink: 0 }}>
                  <ScreenView doc={doc} screen={s} />
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Gallery />)
