import { MessageSquare, MessagesSquare } from 'lucide-react'
import { useEffect } from 'react'
import { boot } from './state/actions'
import { store, useStore } from './state/store'
import { Canvas } from './ui/Canvas'
import { ChatPanel } from './ui/Chat'
import { HelpModal, SettingsModal, TopBar, Welcome } from './ui/Chrome'
import { CodeDrawer } from './ui/CodeDrawer'
import { CommentsPanel } from './ui/Comments'

export default function App() {
  const project = useStore((s) => s.project)
  const codeOpen = useStore((s) => s.codeOpen)
  const tab = useStore((s) => s.rightTab)
  const showSettings = useStore((s) => s.showSettings)
  const showHelp = useStore((s) => s.showHelp)
  const openCount = useStore((s) => s.comments.filter((c) => !c.resolved).length)

  useEffect(() => {
    boot()
  }, [])

  return (
    <div className="app">
      {!project ? (
        <Welcome />
      ) : (
        <>
          <TopBar />
          <div className="main">
            <div className="center">
              <Canvas />
              {codeOpen && <CodeDrawer />}
            </div>
            <aside className="side">
              <div className="side-tabs">
                <button className={tab === 'chat' ? 'on' : ''} onClick={() => store.set({ rightTab: 'chat' })}><MessagesSquare size={14} /> Chat</button>
                <button className={tab === 'comments' ? 'on' : ''} onClick={() => store.set({ rightTab: 'comments' })}>
                  <MessageSquare size={14} /> Comments {openCount > 0 && <span className="count">{openCount}</span>}
                </button>
              </div>
              {tab === 'chat' ? <ChatPanel /> : <CommentsPanel />}
            </aside>
          </div>
        </>
      )}
      {showSettings && <SettingsModal />}
      {showHelp && <HelpModal />}
    </div>
  )
}
