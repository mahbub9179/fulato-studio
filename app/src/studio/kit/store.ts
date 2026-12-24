/** What the creator windows remember for a person (one text in the preferences), and the small windows that stay open beside the editor. */
import { create } from 'zustand'
import { pref, prefs, setPrefs, usePrefs } from '../menu/prefs'

type All = Record<string, any>
export const kept = (): All => { try { const v = JSON.parse((prefs() as any).kit || '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
export const keep = (k: string, v: any): void => { const a = kept(); if (v === undefined) delete a[k]; else a[k] = v; void setPrefs({ kit: Object.keys(a).length ? JSON.stringify(a) : undefined }) }
/** One remembered value of the creator windows, with what it is before anyone changed it. */
export function useKept<T>(k: string, d: T): [T, (v: Partial<T> | T) => void] {
  usePrefs(); const has = kept()[k], v = (has === undefined ? d : d && typeof d === 'object' && !Array.isArray(d) ? { ...d, ...has } : has) as T
  return [v, (c) => keep(k, c && typeof c === 'object' && !Array.isArray(c) ? { ...v, ...c } : c)]
}
export { pref }

/** What a find of the stock library carries while it is dragged. */
export const STOCK_DND = 'application/x-fulato-stock'
export type Flt = { k: string; arg?: any }
export const useFloats = create<{ l: Flt[] }>(() => ({ l: [] }))
/** Opens a window that floats over the editor and stays while other windows come and go. */
export const float = (k: string, arg?: any) => useFloats.setState((s) => ({ l: [...s.l.filter((x) => x.k !== k), { k, arg }] }))
export const unfloat = (k: string) => useFloats.setState((s) => ({ l: s.l.filter((x) => x.k !== k) }))
