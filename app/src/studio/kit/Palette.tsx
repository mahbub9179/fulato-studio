/** Ctrl+K: everything the editor can do or holds, in one list you type into. And the macros. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Captions, Clapperboard, Film, Flag, Layers, ListVideo, Music2, Play, Repeat2, Search, Settings2, Sparkles, SquareTerminal, Trash2, Wand2 } from 'lucide-react'
import { toast } from '../../api'
import { PRESETS, tc, TRANS, uid } from '../../Editor'
import { emptyGraph } from '../../gfx/graph'
import { CATS, KIND } from '../../gfx/nodes'
import { addNode, setG } from '../edit'
import { flat, type Menu } from '../menu/MenuBar'
import { tr } from '../menu/i18n'
import { all, change } from '../menu/ops'
import { SETS } from '../menu/prefs'
import { Btn, Pick, Row, Win } from '../menu/Win'
import { live } from './live'
import { REPEAT, replay, start, stop, useMacro, words, type Macro, type Step } from './macro'
import { useKept } from './store'
import './kit.css'

type Hit = { k: string; l: string; s: string; key?: string; off?: string; run: () => void }
const ICON: Record<string, any> = { cmd: SquareTerminal, clip: Film, text: Captions, sound: Music2, mark: Flag, tl: ListVideo, file: Clapperboard, fx: Sparkles, tr: Layers, look: Wand2, set: Settings2, macro: Repeat2 }
const NAME: Record<string, string> = { cmd: 'Command', clip: 'Clip', text: 'Text', sound: 'Sound', mark: 'Marker', tl: 'Timeline', file: 'Media', fx: 'Effect', tr: 'Transition', look: 'Filter', set: 'Setting', macro: 'Macro' }
/** How well a name fits what was typed: every letter in order; starts of words and letters side by side count more. 0 = no. */
export function fit(q: string, l: string): number {
  if (!q) return 1
  const s = l.toLowerCase(), at = s.indexOf(q); if (at >= 0) return 100 - Math.min(30, at) - Math.min(20, s.length / 6) + (at === 0 || /[\s›(-]/.test(s[at - 1]) ? 40 : 0) + (s === q ? 60 : 0)
  if (q.length < 2) return 0
  let v = 0, i = 0, run = 0
  for (const ch of q) { const n = s.indexOf(ch, i); if (n < 0) return 0; const word = n === 0 || /[\s›(-]/.test(s[n - 1]); run = n === i && i > 0 ? run + 1 : 0; if (!word && !run && n - i > 4) return 0; v += (word ? 7 : 0) + Math.min(4, run * 2) - Math.min(4, (n - i) * 0.4); i = n + 1 }
  return v > q.length * 1.2 ? Math.min(60, v) : 0
}
/** An effect onto a clip, after what it already has. */
function addFx(E: any, k: string) {
  const c = E.pickClip(); if (!c) return toast(tr('Select a video clip first, or put the playhead on one.'), false)
  const p = E.pRef.current, g = c.gfx || emptyGraph(), last = g.l.find((e: any) => e.b === 'out')?.a, [n] = addNode(g, k, last && last !== 'in' ? last : undefined)
  E.commit(setG(p, { s: 'clip', id: c.id }, n)); E.setSel({ kind: 'clip', id: c.id }); toast(`${tr(KIND[k].name)}: ${tr('added to the clip')}`)
}
const secs = (t: number) => tc(t).slice(0, 8)
function hits(E: any, macros: Macro[]): Hit[] {
  const p = E.p, l: Hit[] = [], cats = Object.fromEntries(CATS), go = (kind: string, i: any) => () => { E.setSel({ kind, id: i.x.id }); E.seek(i.start + 0.001) }
  for (const m of macros) l.push({ k: 'macro', l: m.name, s: `${m.steps.length} ${tr(m.steps.length === 1 ? 'step' : 'steps')}`, run: () => void run(m) })
  for (const { path, item } of flat(E.menus() as Menu[])) if (!item.raw && item.id !== 'palette') l.push({ k: 'cmd', l: tr(item.l), s: path.map(tr).join(' › '), key: item.id ? E.keyOf(item.id) : '', off: item.off ? tr(item.why || 'This needs something to be selected first.') : undefined, run: () => item.run?.() })
  for (const i of all(p)) { if (i.kind === 'clip' && i.x.gap) continue; const m = E.media[i.x.media]; l.push({ k: i.kind === 'text' ? 'text' : i.kind === 'audio' ? 'sound' : 'clip', l: i.kind === 'text' ? String(i.x.text).replace(/\s+/g, ' ').slice(0, 80) : i.kind === 'adjust' ? tr('Adjustment clip') : m?.name || tr('Clip'), s: secs(i.start), run: go(i.kind, i) }) }
  for (const m of p.marks || []) l.push({ k: 'mark', l: m.name || tr('Marker'), s: secs(m.t), run: () => E.seek(m.t) })
  for (const t of E.timelines()) if (t !== '-' && t.raw && !t.on) l.push({ k: 'tl', l: t.l, s: tr('Open this timeline'), run: t.run })
  for (const [id, m] of Object.entries(E.media as Record<string, any>)) l.push({ k: 'file', l: m.name, s: m.duration && m.kind !== 'image' ? secs(m.duration) : tr('Picture'), run: () => E.reveal(id) })
  for (const q of Object.values(KIND)) if (cats[q.cat] && q.cat !== 'build' && q.cat !== 'shape' && (q.ins ?? 1) < 2 && !['media', 'user', 'show'].includes(q.own || '')) l.push({ k: 'fx', l: tr(q.name), s: tr(cats[q.cat]), run: () => addFx(E, q.id) })
  for (const [k, n] of TRANS) if (k !== 'none') l.push({ k: 'tr', l: tr(n), s: tr('At the nearest cut'), off: p.clips.length < 2 ? tr('A transition needs two clips next to each other.') : undefined, run: () => E.trans('video', k) })
  for (const [k, n] of PRESETS) l.push({ k: 'look', l: tr(n), s: tr('On the selected clips'), run: () => { const c = E.chosen(true); if (!c.size) return toast(tr('Select a video clip first, or put the playhead on one.'), false); E.commit(change(E.pRef.current, c, (x, t) => (t === 'clip' || t === 'overlay' ? { ...x, look: { ...(x.look || {}), preset: k, intensity: x.look?.intensity ?? 0.8 } } : x))) } })
  for (const [w, pages] of [['pset', SETS.project], ['prefs', [...SETS.system, ...SETS.user]]] as const) for (const g of pages) for (const q of g.groups) for (const i of q.items) if (i.l) l.push({ k: 'set', l: tr(i.l), s: `${tr(w === 'pset' ? 'Project Settings' : 'Preferences')} › ${tr(g.name)}`, run: () => E.ask(w, g.id) })
  return l
}
export function PaletteWin({ E, close }: { E: any; close: () => void }) {
  const [macros] = useKept<Macro[]>('macros', []), [recent, setRecent] = useKept<string[]>('palrec', []), [q, setQ] = useState(''), [at, setAt] = useState(0), list = useMemo(() => hits(E, macros), []), box = useRef<HTMLDivElement>(null)  // eslint-disable-line react-hooks/exhaustive-deps
  const key = (h: Hit) => `${h.k}:${h.s}:${h.l}`, s = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = useMemo(() => {
    if (!s.length) { const by = new Map(list.map((h) => [key(h), h])), had = recent.map((r) => by.get(r)).filter(Boolean) as Hit[]; return [...had, ...list.filter((h) => (h.k === 'cmd' && h.key && !h.off || h.k === 'macro') && !had.includes(h))].slice(0, 40) }
    const n = s.join(' ')
    return list.map((h) => { const one = fit(n, h.l), each = s.map((w) => Math.max(fit(w, h.l), h.s.toLowerCase().includes(w) ? 34 : 0) * 0.6), v = Math.max(one, each.every(Boolean) ? each.reduce((a, b) => a + b, 0) / each.length : 0); return { h, v: v ? v + (h.k === 'cmd' ? 6 : h.k === 'macro' ? 9 : 0) - (h.off ? 14 : 0) - (h.k === 'set' ? 4 : 0) : 0 } }).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 60).map((x) => x.h)
  }, [q, list])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { box.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at, shown])
  const go = (h?: Hit) => { if (!h) return; if (h.off) return toast(h.off, false); close(); setRecent([key(h), ...recent.filter((x) => x !== key(h))].slice(0, 8) as any); setTimeout(() => { h.run() }, 30) }
  const down = (e: React.KeyboardEvent) => {
    e.stopPropagation(); if (e.nativeEvent.isComposing) return
    const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]
    if (d) { e.preventDefault(); setAt((x) => (Math.abs(d) === 1 ? (x + d + shown.length) % Math.max(1, shown.length) : Math.max(0, Math.min(shown.length - 1, x + d)))) }
    else if (e.key === 'Enter') { e.preventDefault(); go(shown[at]) } else if (e.key === 'Escape' || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); close() } else if (e.key === 'Tab') e.preventDefault()
  }
  return createPortal(<div className="nle fm-root kt-pal" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}><div role="dialog" aria-modal="true" aria-label={tr('Command Palette')} onKeyDown={down}>
    <label><Search size={17} /><input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="kt-pal-l" aria-activedescendant={shown[at] ? `kt-pal-${at}` : undefined} aria-label={tr('Search')} placeholder={tr('Search commands, effects, transitions, clips, files and settings')} spellCheck={false} value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} /></label>
    <div id="kt-pal-l" role="listbox" aria-label={tr('Results')} ref={box} className="scroll-thin">{shown.map((h, i) => { const I = ICON[h.k]; return <div key={i} id={`kt-pal-${i}`} role="option" aria-selected={i === at} aria-disabled={!!h.off || undefined} title={h.off} onPointerMove={() => { if (i !== at) setAt(i) }} onClick={() => go(h)}><I size={15} /><b>{h.l}</b><small>{h.s}</small>{h.key ? <kbd>{h.key}</kbd> : <em>{tr(NAME[h.k])}</em>}</div> })}</div>
    {!shown.length && <p>{tr('Nothing found.')}</p>}</div></div>, document.body)
}

// ── macros ──
let on = false
export async function run(m: Macro, every = false) {
  const E = live(); if (!E || on) return
  const ids = every ? E.p.clips.filter((c: any) => !c.gap).map((c: any) => c.id) : [...E.chosen(true)]; if (!ids.length) return toast(tr('Select the clips first.'), false)
  on = true; try { const bad = await replay(live, m, ids); toast(bad ? tr(bad) : `"${m.name}": ${ids.length} ${tr(ids.length === 1 ? 'item' : 'items')}. ${tr('Undo takes it back in one step.')}`, !bad) } catch (e: any) { toast(String(e?.message || e), false) } finally { on = false }
}
const Steps = ({ l, drop }: { l: Step[]; drop?: (i: number) => void }) => <ol className="kt-steps">{l.map((s, i) => { const [a, b] = words(s); return <li key={i}><span>{tr(a)}</span><small>{b}</small>{drop && <button type="button" className="nle-icon" title={tr('Remove this step')} aria-label={`${tr('Remove this step')}: ${tr(a)}`} onClick={() => drop(i)}><Trash2 size={13} /></button>}</li> })}</ol>
export function MacroWin({ E, arg, close }: { E: any; arg?: any; close: () => void }) {
  const [l, setL] = useKept<Macro[]>('macros', []), [sel, setSel] = useState<string>(l[0]?.id || ''), [neu, setNeu] = useState<Step[] | null>(Array.isArray(arg) ? arg : null), [name, setName] = useState(''), [who, setWho] = useState('sel'), n = E.chosen(true).size as number, m = l.find((x) => x.id === sel)
  const put = (id: string, c: Partial<Macro>) => setL(l.map((x) => (x.id === id ? { ...x, ...c } : x)) as any), rec = () => { close(); start(); toast(tr('Recording. Change one clip the way you want; then press Stop.')) }
  const save = () => { if (!neu?.length) return; const id = uid(); setL([...l, { id, name: name.trim() || `${tr('Macro')} ${l.length + 1}`, steps: neu }].slice(-60) as any); setSel(id); setNeu(null); toast(tr('Macro saved')) }
  if (neu) return <Win title="Save the Macro" close={close} size="is-s" onEnter={save} foot={<><Btn l="Record Again" on={rec} /><span className="flex-1" /><Btn l="Discard" on={() => setNeu(null)} /><Btn l="Save" main off={!neu.length} on={save} /></>}>
    {neu.length ? <><Row l="Name"><input type="text" autoFocus maxLength={60} aria-label={tr('Name')} placeholder={`${tr('Macro')} ${l.length + 1}`} value={name} onChange={(e) => setName(e.target.value)} /></Row><Steps l={neu} drop={(i) => setNeu(neu.filter((_, k) => k !== i))} /></> : <p className="fm-p">{tr('Nothing was recorded. Change the size, color, effects or sound of a clip, or cut it, while the macro is recording.')}</p>}
    {useMacro.getState().lost > 0 && <p className="kt-hint">{tr('Adding or deleting items is not part of a macro, so those steps were left out.')}</p>}</Win>
  return <Win title="Macros" sub="Do several steps on one clip, then on any number of clips with one click." close={close} foot={<><Btn l="Record a Macro" on={rec} /><span className="flex-1" /><Btn l="Close" on={close} />{m && <Btn l="Run" main off={who === 'sel' && !n} why="Select the clips first." on={() => { close(); void run(m, who === 'all') }} />}</>}>
    {!l.length ? <div className="kt-hear"><p>{tr('No macros yet. Press Record a Macro, make your changes on one clip, for example a size of 105%, a LUT, fades and a normalized sound, and press Stop.')}</p></div> : <div className="kt-two is-mac"><div className="kt-list" role="radiogroup" aria-label={tr('Macros')}>{l.map((x) => <div key={x.id} data-on={x.id === sel || undefined}><button type="button" role="radio" aria-checked={x.id === sel} onClick={() => setSel(x.id)}><b>{x.name}</b><small>{x.steps.length} {tr(x.steps.length === 1 ? 'step' : 'steps')}</small></button><button type="button" className="nle-icon" title={tr('Run')} aria-label={`${tr('Run')} ${x.name}`} disabled={!n} onClick={() => { close(); void run(x) }}><Play size={14} /></button></div>)}</div>
      {m && <div className="is-form"><Row l="Name"><input type="text" maxLength={60} aria-label={tr('Name')} value={m.name} onChange={(e) => put(m.id, { name: e.target.value })} /></Row><Row l="Run on"><Pick label="Run on" v={who} set={setWho} l={[['sel', `${tr('Selected')} (${n})`], ['all', 'Every clip']]} /></Row>
        <Steps l={m.steps} drop={m.steps.length > 1 ? (i) => put(m.id, { steps: m.steps.filter((_, k) => k !== i) }) : undefined} /><Btn l="Delete Macro" on={() => { const r = l.filter((x) => x.id !== m.id); setL(r as any); setSel(r[0]?.id || '') }} /></div>}</div>}</Win>
}
/** Shown while a macro is being recorded. */
export function MacroBar({ E }: { E: any }) {
  const { rec, steps } = useMacro(); if (!rec) return null; const [a, b] = steps.length ? words(steps[steps.length - 1]) : ['', '']
  return createPortal(<div className="nle fm-root kt-macbar" role="status"><i /><b>{tr('Recording a macro')}</b><span>{steps.length ? `${steps.length} · ${tr(a)} ${b}` : tr('Change a clip')}</span><button type="button" className="fm-btn is-main" onClick={() => E.ask('macros', stop())}>{tr('Stop')}</button><button type="button" className="fm-btn" onClick={() => { stop(); toast(tr('The recording was thrown away')) }}>{tr('Cancel')}</button></div>, document.body)
}
export { REPEAT }
