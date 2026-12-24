import { useSyncExternalStore } from 'react'
import SCHEMA from '../../../../fulato_studio/studioset.json'
import { api, isStandaloneConn, post, toast, useStore } from '../../api'


export type SetItem = { k: string; l: string; t: string; d?: any; o?: [any, string][]; min?: number; max?: number; step?: number; u?: string; note?: string; ph?: string; if?: [string, any[]]; n?: boolean }
export type SetGroup = { name: string; items: SetItem[] }
export type SetPage = { id: string; name: string; groups: SetGroup[] }
export const SETS = SCHEMA as unknown as { project: SetPage[]; system: SetPage[]; user: SetPage[] }
const defs = (l: SetPage[]) => Object.fromEntries(l.flatMap((p) => p.groups.flatMap((g) => g.items)).filter((i) => i.d !== undefined).map((i) => [i.k, i.d]))
export const PDEF: Record<string, any> = defs(SETS.project), UDEF: Record<string, any> = defs([...SETS.system, ...SETS.user])
/** Settings of a project with every default filled in. */
export const setOf = (p: { set?: Record<string, any>; w: number; h: number }): Record<string, any> => ({ ...PDEF, res: `${p.w}x${p.h}`, ...(p.set || {}) })

const KEY = 'fulato.prefs'
let v: Record<string, any> = {}, got = false, old = false
/** True when the PC still runs an engine from before these settings: it would leave out what it does not know when a video is saved. */
export const useOldEngine = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => old)
try { v = JSON.parse(localStorage.getItem(KEY) || '{}') } catch { /* starts empty */ }
const subs = new Set<() => void>()
const put = (n: Record<string, any>) => { v = n; try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* full */ } subs.forEach((f) => f()) }
export const prefs = () => v
export const pref = <T = any>(k: string): T => (v[k] === undefined ? UDEF[k] : v[k]) as T
export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, prefs)
/** The PC keeps the preferences; the browser holds a copy so the editor opens at once. */
export async function loadPrefs() {
  if (got) return
  got = true
  try { const r = await api<any>('/api/video/studio/prefs'); if (r?.prefs && (Object.keys(r.prefs).length || !Object.keys(v).length)) put(r.prefs); else if (Object.keys(v).length) await post('/api/video/studio/prefs', { prefs: v }) } catch (e: any) { got = false; if (/not found/i.test(String(e?.message || e)) && !isStandaloneConn(useStore.getState().conn)) { old = true; subs.forEach((f) => f()) } }  // the copy is used
}
/** The microphone of Preferences > Video and Audio I/O, with the wanted extras. */
export const micOf = (x: MediaTrackConstraints = {}): MediaTrackConstraints => (pref('mic') ? { ...x, deviceId: { ideal: pref('mic') } } : x)
/** Saved window layouts: one text in the preferences. */
export type Layout = { name: string; v: any }
export const layouts = (): Layout[] => { try { const l = JSON.parse(pref('layouts') || '[]'); return Array.isArray(l) ? l : [] } catch { return [] } }
export const saveLayouts = (l: Layout[]) => setPrefs({ layouts: l.length ? JSON.stringify(l.slice(-12)) : undefined })
let timer: any
/** Changes some preferences now and saves them. */
export function setPrefs(c: Record<string, any>, quiet = true): Promise<boolean> {
  const n = { ...v, ...c }; for (const k of Object.keys(n)) if (n[k] === undefined || JSON.stringify(n[k]) === JSON.stringify(UDEF[k])) delete n[k]
  put(n); clearTimeout(timer)
  const go = async () => { try { const r = await post('/api/video/studio/prefs', { prefs: n }); if (r?.prefs && !quiet) put(r.prefs); return true } catch (e: any) { const m = String(e?.message || e); if (!quiet) toast(/not found/i.test(m) ? 'Saved in this browser. Close Fulato Studio and open it again to keep it on the PC too.' : m, false); return false } }
  if (!quiet) return go()
  return new Promise((ok) => { timer = setTimeout(() => void go().then(ok), 500) })
}
