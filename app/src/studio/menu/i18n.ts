import { useSyncExternalStore } from 'react'
import { pref } from './prefs'
/** The words of the editor are their own keys: a language is a list "English text" -> "text". A text without a translation stays English.
    To add a language, add its file here; nothing else changes. */
type Dict = Record<string, string>
const FILES: Record<string, () => Promise<{ default: Dict }>> = {}
export const LANGS: [string, string][] = [['en', 'English']]
const got: Record<string, Dict> = {}, subs = new Set<() => void>(), asked = new Set<string>()
let n = 0
export function loadLang(k = pref<string>('ui') || 'en') {
  if (k === 'en' || got[k] || asked.has(k) || !FILES[k]) return
  asked.add(k); void FILES[k]().then((m) => { got[k] = m.default; n++; subs.forEach((f) => f()) }).catch(() => asked.delete(k))
}
/** Redraws when a language has arrived. */
export const useLang = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => n)
export const tr = (s: string): string => { const k = pref<string>('ui') || 'en'; if (k === 'en') return s; if (!got[k]) loadLang(k); const d = got[k]; return d?.[s] ?? (s.endsWith('...') && d?.[s.slice(0, -3)] ? d[s.slice(0, -3)] + '...' : s) }
