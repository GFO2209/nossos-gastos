import { createRoot } from 'react-dom/client'
import './index.css'
import './lib/theme.ts'
import { start } from './lib/store.ts'
import { App } from './ui/App.tsx'

start()

// Aplicativo instalado fica dias aberto em segundo plano: procura versão nova ao voltar
// para a tela e troca sozinho, menos quando há um formulário aberto.
if (navigator.serviceWorker?.controller) {
  let stale = false
  const swap = () => { if (stale && !document.querySelector('dialog[open]')) location.reload() }
  navigator.serviceWorker.addEventListener('controllerchange', () => { stale = true; swap() })
  document.addEventListener('visibilitychange', () => {
    swap()
    if (!document.hidden) navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
  })
}
navigator.storage?.persist?.().catch(() => {})
createRoot(document.getElementById('root')!).render(<App />)
