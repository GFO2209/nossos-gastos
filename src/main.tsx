import { createRoot } from 'react-dom/client'
import './index.css'
import './lib/theme.ts'
import { start } from './lib/store.ts'
import { App } from './ui/App.tsx'

start()
navigator.storage?.persist?.().catch(() => {})
createRoot(document.getElementById('root')!).render(<App />)
