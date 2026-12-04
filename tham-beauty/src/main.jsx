import React from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import { AppProvider } from './lib/store.jsx'
import App from './App.jsx'
import ErrorBoundary, { reloadOnce } from './components/ErrorBoundary.jsx'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/500.css'
import '@fontsource/dm-sans/600.css'
import '@fontsource/dm-sans/700.css'
import '@fontsource/playfair-display/600.css'
import '@fontsource/playfair-display/700.css'
import './index.css'

// Mises à jour automatiques : la nouvelle version est cherchée à l'ouverture, toutes les 10 minutes, et à chaque retour dans l'app.
// Quand elle est prête, elle s'installe toute seule (pas besoin de désinstaller / réinstaller l'application).
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}) }
    setInterval(check, 10 * 60 * 1000)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
    window.addEventListener('online', check)
  }
})
// Fichier de mise à jour introuvable (nouvelle version publiée) : un seul rechargement automatique
window.addEventListener('vite:preloadError', (e) => { if (reloadOnce()) e.preventDefault() })
window.addEventListener('load', () => setTimeout(() => { try { sessionStorage.removeItem('tb-reloaded') } catch { /* rien */ } }, 8000))

// Demande au navigateur de ne pas effacer les données du site (session, copie hors ligne) quand le téléphone manque de place
try { navigator.storage?.persist?.() } catch { /* rien */ }

// Téléphone modeste (≤ 4 Go de mémoire ou ≤ 4 cœurs) : mode léger (moins d'animations et de flous) pour une saisie et un défilement fluides
try {
  const lite = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)
  if (lite) document.documentElement.classList.add('perf-lite')
  const root = document.documentElement
  document.addEventListener('focusin', (e) => { if (e.target?.matches?.('input,textarea,select')) root.classList.add('typing') })
  document.addEventListener('focusout', () => root.classList.remove('typing'))
} catch { /* rien */ }

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HashRouter>
      <ErrorBoundary>
        <AppProvider>
          <App />
        </AppProvider>
      </ErrorBoundary>
    </HashRouter>
  </React.StrictMode>
)
