/** Editing together with an AI app: its changes come in live, are joined with what the person did meanwhile, and can be undone. */
import { AiMouse } from './AiMouse'
import { Bot, Loader2, Play, Undo2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Project } from '../Editor'

export type LiveMsg = { type: string; project?: string; by?: string; label?: string; ids?: string[]; at?: number; text?: string; tool?: string; on?: boolean; name?: string; note?: string; finished?: boolean }
export const onLive = (f: (m: LiveMsg) => void) => { const g = (e: Event) => f((e as CustomEvent).detail); window.addEventListener('fulato-live', g); return () => window.removeEventListener('fulato-live', g) }

/** Whether an AI app works on this film. Unknown on either side counts as yes. */
export const worksOn = (w: { on?: boolean; films?: string[] }, film: string) => !!w.on && (!film || !w.films?.length || w.films.includes('') || w.films.includes(film))
/** The film that is open in the editor, '' for none. */
let shown = ''
export const useShown = () => useSyncExternalStore((f) => { window.addEventListener('fulato-shown', f); return () => window.removeEventListener('fulato-shown', f) }, () => shown)

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const isRows = (v: any): v is { id: string }[] => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === 'object' && typeof x.id === 'string')
const THEIRS = new Set(['id', 'export', 'updated', 'ai_at', 'created', 'owner'])

/** What the person changed since `base`, put onto `theirs`. Gives `theirs` itself when there was nothing. */
export function join(base: Project | null, mine: Project, theirs: Project): Project {
  if (!base) return theirs
  const b: any = base, m: any = mine, t: any = theirs, out: any = { ...t }; let mineToo = false
  for (const k of new Set([...Object.keys(m), ...Object.keys(b)])) {
    if (THEIRS.has(k) || same(m[k], b[k])) continue
    mineToo = true
    if (!isRows(m[k] || []) && !isRows(b[k] || []) && !isRows(t[k] || [])) { out[k] = m[k]; continue }
    const B = new Map<string, any>((b[k] || []).map((x: any) => [x.id, x])), M = new Map<string, any>((m[k] || []).map((x: any) => [x.id, x])), T = new Map<string, any>((t[k] || []).map((x: any) => [x.id, x]))
    const pick = (id: string) => { const x = M.get(id), y = T.get(id), z = B.get(id); if (z) return !x || !y ? undefined : same(x, z) ? y : x; return x || y }  // gone on one side: gone
    const moved = [...M.keys()].filter((id) => B.has(id)).join() !== [...B.keys()].filter((id) => M.has(id)).join()
    const [lead, rest] = moved ? [M, T] : [T, M], order = [...lead.keys()], after = [...rest.keys()]
    after.forEach((id, i) => { if (!lead.has(id)) order.splice(i ? order.indexOf(after[i - 1]) + 1 : 0, 0, id) })
    out[k] = order.map(pick).filter(Boolean)
  }
  return mineToo ? out : theirs
}

/** The same edit, whatever its export or save time. */
export const sameCut = (a: any, b: any) => a === b || [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => THEIRS.has(k) || same(a[k], b[k]))

let down = false, touched = 0
for (const n of ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'wheel']) window.addEventListener(n, () => { touched = Date.now(); if (n === 'pointerdown') down = true; if (n === 'pointerup' || n === 'pointercancel') down = false }, { capture: true, passive: true })
/** Resolves when the person is not in the middle of a drag. */
export const handsOff = async () => { for (let i = 0; down && i < 200; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 30)) }
export const idleFor = (ms: number) => Date.now() - touched > ms

/** The changed items light up on the timeline for a moment. */
export function glow(ids: string[]) {
  const l = ids.filter((x) => /^[\w-]{1,24}$/.test(x)).slice(0, 80); if (!l.length) return
  const s = document.createElement('style'); s.textContent = `${l.map((x) => `[data-id="${x}"]`).join(',')}{animation:ai-glow 2.6s ease-out 1}`
  document.head.append(s); setTimeout(() => s.remove(), 2700)
  window.dispatchEvent(new CustomEvent('fulato-ai-at', { detail: l }))
}

/** One quiet line at the top: which AI app is at work, what it just did, and Undo. */
export function AiBar({ open, onOpen }: { open: string; onOpen: (id: string) => void }) {
  const [busy, setBusy] = useState<LiveMsg | null>(null), [did, setDid] = useState<LiveMsg | null>(null), [ask, setAsk] = useState<LiveMsg | null>(null), now = useRef(open); now.current = open
  useLayoutEffect(() => { shown = open; window.dispatchEvent(new Event('fulato-shown')); return () => { shown = '' } }, [open])
  useEffect(() => { let hide = 0
    const say = (m: LiveMsg) => { setDid(m); clearTimeout(hide); hide = window.setTimeout(() => setDid(null), 9000) }
    const off = onLive((m) => {
      if (m.type === 'studio_busy') setBusy(m.on ? m : null)
      else if (m.type === 'studio_edit') { if (m.by !== 'You') say(m) }  // “You”: put there by hand from the motion library
      else if (m.type === 'ai_hello') say({ ...m, label: 'Connected' })
      else if (m.type === 'studio_open' && m.project && !m.finished) { if (!now.current) onOpen(m.project); else if (now.current !== m.project) setAsk(m); if (m.note) say({ ...m, label: m.note }) }
      else if (m.type === 'studio_open' && m.project) setAsk(m)
    })
    return () => { off(); clearTimeout(hide) } }, [])
  const m = ask || busy || did, mouse = open ? <AiMouse pid={open} /> : null; if (!m) return mouse
  return <>{mouse}<div className="ai-bar" role="status">
    {ask ? <><Play size={15} /><span><b>{ask.by}</b> {ask.finished ? `finished “${ask.name}”` : `wants to show you “${ask.name}”`}</span>
      {ask.finished ? <a className="ai-do" href={`?watch=${ask.project}`} target="_blank" rel="noreferrer" onClick={() => setAsk(null)}>Watch</a> : <button className="ai-do" onClick={() => { onOpen(ask.project!); setAsk(null) }}>Open</button>}
      <button className="ai-x" aria-label="Not now" title="Not now" onClick={() => setAsk(null)}><X size={14} /></button></>
      : busy ? <><Loader2 size={15} className="animate-spin" /><span><b>{busy.by}</b> {busy.text}</span></>
        : <><Bot size={15} /><span><b>{did!.by}</b> {did!.label}</span>
          {did!.type === 'studio_edit' && did!.project === open && <button className="ai-do" onClick={() => { setDid(null); window.dispatchEvent(new Event('fulato-ai-undo')) }}><Undo2 size={13} />Undo</button>}</>}
  </div></>
}
