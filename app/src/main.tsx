import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'framer-motion'
import { useEffect } from 'react'
import '@fontsource-variable/inter'
import '@fontsource/noto-sans-bengali/400.css'
import '@fontsource/noto-sans-bengali/600.css'
import './styles.css'
import './studio/connect.css'
import { connectLive, useStore } from './api'
import Pair from './Pair'
import Studio from './Studio'
import Watch from './Watch'
import AiLock from './studio/AiLock'
import { ConfirmHost } from './ConfirmDialog'

const watch = new URLSearchParams(location.search).get('watch') || ''

function App() {
  const pair = useStore((s) => s.needPair), user = useStore((s) => s.user), toast = useStore((s) => s.toast)
  useEffect(() => connectLive(), [])
  useEffect(() => { if (!toast) return; const id = setTimeout(() => useStore.getState().set({ toast: null }), 5000); return () => clearTimeout(id) }, [toast])
  return <>
    {pair ? <Pair /> : watch ? <Watch id={watch} /> : user ? <AiLock><Studio onClose={() => {}} /></AiLock> : <div className="ca-wait" role="status">Opening Fulato Studio…</div>}
    <ConfirmHost />
    {toast && <div className={`ca-toast ${toast.ok ? '' : 'is-bad'}`} role="status">{toast.text}</div>}
  </>
}
// After an update an open page still asks for the old parts: load the new page, once.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('fulato.fresh') || 0)
  if (Date.now() - last < 60000) return
  e.preventDefault(); sessionStorage.setItem('fulato.fresh', String(Date.now())); location.reload()
})
createRoot(document.getElementById('root')!).render(<MotionConfig reducedMotion="user"><App /></MotionConfig>)
