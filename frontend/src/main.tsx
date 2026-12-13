import '@fontsource-variable/inter'
import { createRoot } from 'react-dom/client'
import App from './App'
import './style.css'
import './ui/chat.css'
import './ui/style-picker.css'
import './ui/loaders.css'
import './ui/home.css'
import './ui/select.css'
import './ui/auth.css'

createRoot(document.getElementById('root')!).render(<App />)
