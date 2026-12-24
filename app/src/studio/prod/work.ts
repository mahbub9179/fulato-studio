/** The clock of an editing session. It is kept on this device only, one number for each project and day. */
import { toast } from '../../api'
import { tr } from '../menu/i18n'
import { pref } from '../menu/prefs'

const KEY = 'fulato.work', STEP = 5
type All = Record<string, Record<string, number>>
const read = (): All => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { return {} } }
const now = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const workDays = (pid: string): [string, number][] => Object.entries(read()[pid] || {}).sort((a, b) => b[0].localeCompare(a[0]))
export const worked = (pid: string) => workDays(pid).reduce((s, [, n]) => s + n, 0)
/** Counts while the editor is used. Gives back what stops it. */
export function startWork(pid: string): () => void {
  let last = Date.now(), run = 0, idle = 0; const use = () => { last = Date.now() }, on = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const; on.forEach((k) => addEventListener(k, use, { passive: true, capture: true }))
  const id = setInterval(() => {
    const play = [...document.querySelectorAll('video')].some((v) => !v.paused); if (document.hidden || (Date.now() - last > 60000 && !play)) { idle += STEP; if (idle >= 300) run = 0; return }
    idle = 0; run += STEP; const all = read(), d = (all[pid] ||= {}); d[now()] = (d[now()] || 0) + STEP; const keys = Object.keys(all); if (keys.length > 200) delete all[keys[0]]; try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* the store is full: only the clock is lost */ }
    const every = (+pref<any>('rest') || 0) * 60; if (every && run >= every) { run = 0; toast(tr('Time for a short break: look at something far away and give your ears some quiet.')) }
  }, STEP * 1000)
  return () => { clearInterval(id); on.forEach((k) => removeEventListener(k, use, { capture: true } as any)) }
}
