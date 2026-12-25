import { version } from '../package.json'
import { api, post } from './api'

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
