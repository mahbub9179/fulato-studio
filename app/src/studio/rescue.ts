import { useEffect, useRef } from 'react'
import { api, post } from '../api'
import { ask } from '../ConfirmDialog'
import { phoneOnly } from '../edit/files'
import type { Project } from '../edit/model'
import { sameCut } from './together'

const EVERY = 30_000, key = (pid: string) => `fulato.rescue.${pid}`
type Kept = { at: number; project: Project }
const local = (pid: string): Kept | null => { try { const x = JSON.parse(localStorage.getItem(key(pid)) || 'null'); return Array.isArray(x?.project?.clips) ? x : null } catch { return null } }

/** The project that was open when the page, the browser or the PC stopped, if its last changes were not saved and the person wants them. */
export async function rescued(pid: string, now: Project, tidy: (x: any) => Project): Promise<Project | null> {
  const path = `/api/video/studio/projects/${pid}/autosave`, here = local(pid)
  const there: Kept | null = phoneOnly() ? null : await api(path).then((r) => (r.project ? r : null)).catch(() => null)
  const x = here && (!there || here.at > there.at) ? here : there
  if (!x) return null
  const found = tidy({ ...now, ...x.project, id: now.id, export: now.export }), end = (b: object) => { localStorage.removeItem(key(pid)); if (!phoneOnly()) void post(path, { done: true, ...b }).catch(() => {}) }
  if (sameCut(now, found)) { end({}); return null }
  const n: any = now
  if (n.updated > x.at && Math.abs(n.updated - (n.ai_at || 0)) > 1) { end({ version: true, project: x.project }); return null }  // saved again later: only kept among the versions
  const when = new Date(x.at * 1000), day = when.toDateString() === new Date().toDateString() ? '' : ` on ${when.toLocaleDateString()}`
  const yes = await ask({ title: 'Recover your unsaved work?', yes: 'Recover', no: 'Keep the saved one',
    text: `The studio stopped before the last changes were saved. They are from ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${day}.${phoneOnly() ? '' : ' If you keep the saved project, they stay in the list of versions.'}` })
  if (!yes) { end({ version: true, project: x.project }); return null }
  return found  // it stays here until the project has been saved
}

/** Every 30 seconds, and when the page or the project closes, what is not saved yet is put aside. Gives what to call when it was saved. */
export function useRescue(pid: string, saved: string, now: () => Project | null, again: () => void) {
  const r = useRef({ saved, now, again, put: false, last: null as Project | null }); Object.assign(r.current, { saved, now, again })
  useEffect(() => {
    const here = (p: Project) => { try { localStorage.setItem(key(pid), JSON.stringify({ at: Date.now() / 1000, project: { ...p, export: undefined } })); r.current.put = true } catch { /* the browser has no room for it */ } }
    const tick = async () => {
      const c = r.current, p = c.saved === 'unsaved' ? c.now() : null
      if (!p) return
      if (phoneOnly()) return here(p)
      if (c.last && sameCut(c.last, p)) return c.again()
      c.put = true
      try { await post(`/api/video/studio/projects/${pid}/autosave`, { ...p, export: undefined }); c.last = p; localStorage.removeItem(key(pid)); c.again() }
      catch { here(p) }  // the studio does not answer: this browser keeps it
    }
    const leave = () => { const c = r.current, p = c.saved !== 'saved' ? c.now() : null; if (p) here(p) }
    const id = setInterval(() => void tick(), EVERY)
    addEventListener('pagehide', leave)
    return () => { clearInterval(id); removeEventListener('pagehide', leave); leave() }
  }, [pid])
  return useRef(() => {
    if (!r.current.put && !localStorage.getItem(key(pid))) return
    r.current.put = false; r.current.last = null; localStorage.removeItem(key(pid))
    if (!phoneOnly()) void post(`/api/video/studio/projects/${pid}/autosave`, { done: true }).catch(() => {})
  }).current
}
