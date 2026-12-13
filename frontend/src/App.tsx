import { MessageSquare, MessagesSquare, PanelRightClose } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { boot, goHome, pendingComments, redo, toggleRight, undo } from './state/actions'
import { bootCloud } from './state/cloud'
import { store, useStore } from './state/store'
import { AccountScreen } from './ui/Account'
import { Canvas } from './ui/Canvas'
import { ChatPanel } from './ui/Chat'
import { HelpModal, SettingsModal } from './ui/Chrome'
import { Home } from './ui/Home'
import { CodeDrawer } from './ui/CodeDrawer'
import { CommentsPanel } from './ui/Comments'
import { Sidebar } from './ui/Sidebar'
import { SkillsModal } from './ui/Skills'
import { StylePicker } from './ui/StylePicker'

export default function App() {
  const project = useStore((s) => s.project)
  const codeOpen = useStore((s) => s.codeOpen)
  const tab = useStore((s) => s.rightTab)
  const showSettings = useStore((s) => s.showSettings)
  const showHelp = useStore((s) => s.showHelp)
  const showStyle = useStore((s) => s.showStyle)
  const showSkills = useStore((s) => s.showSkills)
  const showAccount = useStore((s) => s.showAccount)
  const leftOpen = useStore((s) => s.leftOpen)
  const rightOpen = useStore((s) => s.rightOpen)
  const comments = useStore((s) => s.comments)
  const openCount = comments.filter((c) => !c.resolved).length
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const drafts = useMemo(() => pendingComments().length, [comments])

  useEffect(() => {
    boot()
    bootCloud()
  }, [])

  // Back: Alt+Left or the mouse back button. Escape closes the open dialog.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable
      const mod = e.ctrlKey || e.metaKey
      // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y. Text fields keep their own undo.
      if (mod && !e.altKey && !typing && store.get().project && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        e.preventDefault()
        if (e.key.toLowerCase() === 'y' || e.shiftKey) redo()
        else undo()
        return
      }
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        goHome()
      } else if (e.key === 'Escape') {
        const s = store.get()
        store.set({ showSettings: false, showHelp: false, showAccount: false, showSkills: null, showStyle: s.showStyle === 'edit' ? null : s.showStyle })
      }
    }
    const mouse = (e: MouseEvent) => {
      if (e.button !== 3) return
      e.preventDefault()
      goHome()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('mouseup', mouse)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('mouseup', mouse)
    }
  }, [])

  return (
    <div className="app">
      {!project ? (
        <Home />
      ) : (
        <div className="main">
          {leftOpen && <Sidebar />}
          <div className="center">
            <Canvas />
            {codeOpen && <CodeDrawer />}
          </div>
          {rightOpen && (
            <aside className="sidebar right">
              <div className="side-tabs">
                <button className={tab === 'chat' ? 'on' : ''} onClick={() => store.set({ rightTab: 'chat' })}>
                  <MessagesSquare size={14} /> Chat
                </button>
                <button className={tab === 'comments' ? 'on' : ''} onClick={() => store.set({ rightTab: 'comments' })}>
                  <MessageSquare size={14} /> Comments
                  {drafts > 0 ? <span className="count draft">{drafts}</span> : openCount > 0 ? <span className="count">{openCount}</span> : null}
                </button>
                <span style={{ flex: 1 }} />
                <button className="icon-btn" title="Hide panel" onClick={() => toggleRight(false)}>
                  <PanelRightClose size={15} />
                </button>
              </div>
              {tab === 'chat' ? <ChatPanel /> : <CommentsPanel />}
            </aside>
          )}
        </div>
      )}
      {showSettings && <SettingsModal />}
      {showHelp && <HelpModal />}
      {showAccount && <AccountScreen />}
      {showStyle && project && <StylePicker key={showStyle} />}
      {showSkills !== null && project && <SkillsModal />}
    </div>
  )
}
