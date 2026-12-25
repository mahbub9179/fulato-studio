import { version } from '../package.json'
import { api, post, toast } from './api'
import { ask } from './ConfirmDialog'

export const APP_VERSION: string = version
export type UpdateState = { version: string; auto: boolean; ready: string; new: string; notes: string; step: string; pct: number; error: string; back: string; skipped: { version: string; why: string } | null; done: { version: string; from: string; at: number; notes: string } | null }
export const updateState = () => api<UpdateState>('/api/update')
export const updateDo = (what: 'look' | 'install' | 'back' | 'auto', on?: boolean) => (post as (p: string, b: unknown) => Promise<any>)('/api/update', { do: what, on }) as Promise<UpdateState>
export type Users = { looks: number; downloads: number; stars: number; days: { from: string; days: number; studios: number }[] }
export const updateUsers = () => api<Users>('/api/update/users')
/** The studio stops, changes its files and starts again: wait until it answers as another version (or as the same one, when it went back by itself). */
export async function waitForStart(from: string): Promise<string> {
  const end = Date.now() + 20 * 60e3; let gone = false
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 1000))
    try { const v = String((await (await fetch('/api/ping', { signal: AbortSignal.timeout(2000) })).json()).version); if (v !== from || gone) return v } catch { gone = true }
  }
  throw new Error('The studio did not start again. Start it by hand.')
}
/** Ends the program itself, not only this page. */
export async function quitStudio(): Promise<boolean> {
  if (!await ask({ title: 'Quit Fulato Studio?', text: 'Everything is saved. The studio stops on this computer, also for other windows and for connected AI apps.', yes: 'Quit', no: 'Cancel' })) return false
  try { await post('/api/quit', {}) } catch (e: any) {
    const why = String(e?.message || e)
    if (!/still|being|made|exported|running/i.test(why)) { toast(why, false); return false }
    if (!await ask({ title: 'Quit anyway?', text: `${why} It will be stopped.`, yes: 'Quit anyway', no: 'Cancel', danger: true })) return false
    await post('/api/quit', { anyway: true })
  }
  const main = document.createElement('main'), h = document.createElement('h1'), t = document.createElement('p')
  h.textContent = 'Fulato Studio is closed'; t.textContent = 'You can close this window. Open Fulato Studio again whenever you want to go on.'
  main.append(h, t); main.setAttribute('role', 'status')
  main.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;gap:8px;text-align:center;padding:24px;background:#101014;color:#f2f2f5;font:16px/1.5 system-ui'
  h.style.cssText = 'margin:0;font-size:22px;font-weight:600'; t.style.cssText = 'margin:0;color:#b4b4c0'
  document.body.append(main); window.close()
  return true
}
