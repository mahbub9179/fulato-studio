import { AnimatePresence, motion } from 'framer-motion'
import { LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'

/** In-app yes/no dialog. Native confirm() is blocked or unstyled in some web views. */
type Ask = { title: string; text?: string; yes: string; no?: string; danger?: boolean; icon?: 'logout' }
type Pending = Ask & { done: (ok: boolean) => void }

let show: ((p: Pending | null) => void) | null = null

export function ask(opts: Ask): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm(opts.title))
  return new Promise((done) => show!({ ...opts, done }))
}

export function ConfirmHost() {
  const [p, setP] = useState<Pending | null>(null)
  useEffect(() => { show = setP; return () => { show = null } }, [])
  const answer = (ok: boolean) => { p?.done(ok); setP(null) }
  useEffect(() => {
    if (!p) return
    const key = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); answer(false) } }  // the shortcuts of the editor rest meanwhile
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  return (
    <AnimatePresence>
      {p && (
        <motion.div key="confirm" className="ca-ask fixed inset-0 z-[1900] grid place-items-center bg-black/55 p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          onClick={() => answer(false)}>
          <motion.div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title"
            aria-describedby={p.text ? 'confirm-text' : undefined} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--border-1)] bg-[var(--surface-solid)] p-5 grid gap-4 shadow-2xl"
            initial={{ scale: 0.96, y: 8 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, y: 8 }} transition={{ duration: 0.15 }}>
            <div className="flex items-start gap-3">
              {p.icon === 'logout' && (
                <div className="w-10 h-10 shrink-0 rounded-full grid place-items-center bg-[var(--surface-2)] text-[var(--text-2)]">
                  <LogOut size={18} strokeWidth={1.75} />
                </div>
              )}
              <div className="grid gap-1 min-w-0">
                <div id="confirm-title" className="text-[15px] font-semibold text-[var(--text-1)]">{p.title}</div>
                {p.text && <div id="confirm-text" className="text-[13px] leading-relaxed text-[var(--text-3)]">{p.text}</div>}
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn !h-10 px-4" onClick={() => answer(false)} autoFocus>{p.no || 'Cancel'}</button>
              <button type="button" onClick={() => answer(true)}
                className={`btn !h-10 px-4 ${p.danger ? '!bg-[var(--danger)] !border-[var(--danger)] !text-white' : 'btn-primary'}`}>{p.yes}</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export const askSignOut = () => ask({
  title: 'Sign out of Fulato Studio?', text: 'You can sign in again at any time.',
  yes: 'Sign out', danger: true, icon: 'logout',
})
