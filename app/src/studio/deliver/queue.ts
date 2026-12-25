import type { Use } from '../Load'
import { useEffect, useSyncExternalStore } from 'react'
import { api, post, toast } from '../../api'
import { tr } from '../menu/i18n'
import type { Job } from './jobs'

import type { Health } from './Health'
export type RJob = { id: string; s: Job; raw: Job; st: 'ready' | 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'; pct?: number; step?: string; health?: Health; frame?: number; frames?: number; fps?: number; rate?: number; t0?: number; t1?: number; out?: string; files?: string[]; err?: string; note?: string; by?: string; size?: number; loud?: { i?: number; tp?: number }; use?: Use }
/** The render queue as the engine keeps it. `skew` is the difference between the two clocks; `old` = this engine has no queue yet. */
type Q = { pid: string; l: RJob[]; busy: boolean; skew: number; old: boolean; got: boolean }
const none: Q = { pid: '', l: [], busy: false, skew: 0, old: false, got: false }
let q: Q = none, timer: any, users = 0
const subs = new Set<() => void>(), put = (n: Q) => { q = n; subs.forEach((f) => f()) }
export const nameOf = (j: RJob) => (j.out ? j.out.split(/[\\/]/).pop()! : j.s.name)
function take(pid: string, r: any) {
  if (pid !== q.pid) return
  const was = new Map(q.l.map((x) => [x.id, x.st])), l = r.queue as RJob[]
  if (q.got) for (const j of l) if (was.get(j.id) === 'running' && j.st !== 'running') toast(j.st === 'done' ? `${nameOf(j)}: ${tr('Export completed')}${j.health?.problems?.length ? `. ${j.health.problems.length + (j.health.more || 0)} ${tr(j.health.problems.length === 1 ? 'place to look at' : 'places to look at')}` : ''}` : j.st === 'failed' ? `${j.s.name}: ${j.err || tr('Export failed')}` : `${j.s.name}: ${tr('Export stopped')}`, j.st !== 'failed')
  put({ ...q, l, busy: !!r.busy, skew: r.now ? r.now - Date.now() / 1000 : q.skew, got: true, old: false })
}
async function look() {
  clearTimeout(timer); const pid = q.pid; if (!pid) return
  try { take(pid, await api<any>(`/api/video/studio/projects/${pid}/rq`)) } catch (e: any) { if (pid === q.pid && /not found/i.test(String(e?.message || e)) && !/project/i.test(String(e?.message || e))) put({ ...q, old: true, got: true }) }
  clearTimeout(timer); if (users && !q.old) timer = setTimeout(() => void look(), q.busy ? 700 : 6000)
}
export function useQueue(pid: string): Q {
  useEffect(() => { users++; if (q.pid !== pid) { put({ ...none, pid }); void look() } else if (users === 1) void look(); return () => { users-- } }, [pid])
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => (q.pid === pid ? q : none))
}
export const queueNow = () => q
/** One change of the queue: add, edit, remove, order, start, stop, reveal. */
export async function doQueue(pid: string, what: string, body: any = {}): Promise<boolean> {
  try { const r = await post(`/api/video/studio/projects/${pid}/rq/${what}`, body); if (q.pid !== pid) q = { ...none, pid }; take(pid, r); clearTimeout(timer); timer = setTimeout(() => void look(), 500); return true }
  catch (e: any) { const m = String(e?.message || e); toast(/not found/i.test(m) && !/project/i.test(m) ? tr('This needs the newest Fulato Studio engine. Close Fulato Studio and open it again.') : m, false); return false }
}
