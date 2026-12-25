/** Everything behind the menus: the open editor hands over its state as `c`; this adds the windows, the shortcuts and the commands. */
import './menu.css'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, desktop, isNative, post, toast } from '../../api'
import { TF0, TRANS, aspectOf, clipLen, cutAt, newFit, rowFlags, sendFile, setRowFlags, starts, tc, total, uid } from '../../Editor'
import type { Clip, Media, Mode, Project, Sel } from '../host'
import { save } from '../saveFile'
import { newBin, getLib, setLib, loadLib } from '../lib'
import { getView, setView } from '../view'
import { emit, on, useBus } from './bus'
import { copied, isMine } from '../kit/mark'
import { useFloats } from '../kit/store'
import type { Ask } from './Dialogs'
import { later } from '../../later'
import { quitStudio } from '../../updater'
import { DRAW, cacheInfo, clearFrames } from './frames'
import { startMidi, startPads } from './midi'
import { tr, useLang } from './i18n'
import { actionsFor, comboOf, KEY_ACTIONS, keyLabel, loadKeys, presetKeys, saveKeys } from './keys'
import { flat, MenuBar, MenuSheet, subOf, type Item, type Menu } from './MenuBar'
import { buildMenus, PAGE_ID, PAGE_NAMES } from './menus'
import { all, change, copy, cutNear, duplicate, find, ioOf, join, kept, nudge, paste, pickSel, ripple, secsOf, setLen, setSpeed, span, transition, without } from './ops'
import Chips, { Others } from '../prod/Chips'
import { useHere } from '../prod/here'
import { readScc } from '../prod/subs'
import { startWork } from '../prod/work'
import { loadPrefs, useOldEngine, pref, setOf, setPrefs, usePrefs, layouts, saveLayouts } from './prefs'
import { BrandColors, useMissing } from '../kit/fontuse'
import { setLive, useShare } from '../kit/live'
import { own, start as recStart, stop as recStop, useMacro, type Macro } from '../kit/macro'
import { float, unfloat, useKept } from '../kit/store'
import { touchZoom } from '../kit/touch'
import Trainer, { ColorVision } from '../kit/Trainer'
const Dialogs = later<{ d: Ask; E: any; close: () => void }>(() => import('./Dialogs')), transitionNames = () => TRANS.filter(([k]) => k !== 'none')
const kitPal = () => import('../kit/Palette'), MacroBar = lazy(async () => ({ default: (await kitPal()).MacroBar })), PhonePush = lazy(async () => ({ default: (await import('../kit/Phone')).PhonePush }))
const Floats = lazy(() => import('../kit/Floats')), EvenNote = lazy(async () => ({ default: (await import('../kit/Fix')).EvenNote })), AutoEar = lazy(async () => ({ default: (await import('../kit/Auto')).AutoEar }))

const P = '/api/video/studio/projects', err = (e: any) => toast(String(e?.message || e), false)
const old = (e: any) => { const m = String(e?.message || e); toast(/not found|404/i.test(m) ? 'This needs the newest Fulato Studio engine. Close Fulato Studio and open it again.' : m, false) }
const REPO = 'https://github.com/mahbub9179/fulato-studio'
const LOG: [string, string][] = []
export const pickFile = (accept: string, many = false) => new Promise<File[]>((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = many; i.onchange = () => ok([...(i.files || [])]); i.oncancel = () => ok([]); i.click() })
const fileName = (s: string) => s.replace(/[<>:"/\\|?*]+/g, '').trim() || 'timeline'
const ATTR: Record<string, [string, string[]][]> = {
  text: [['Text style', ['size', 'color', 'bg', 'font', 'stroke', 'tfx', 'arc', 'hl', 'hbg', 'said']], ['Position', ['x', 'y', 'al']], ['Animation', ['anim', 'out', 'loop', 'wm']]],
  overlay: [['Color & filter', ['look', 'gfx']], ['Size and position', ['x', 'y', 'w', 'opacity', 'round']], ['Animation', ['anim']], ['Audio', ['volume', 'sfx']]],
  audio: [['Volume', ['volume', 'duck']], ['Fades', ['fadeIn', 'fadeOut']], ['Sound effects', ['voice', 'denoise', 'sfx']]], adjust: [['Color & filter', ['b', 'c', 's', 'h', 'w', 'g', 'bl', 'gfx']]],
}
/** Subtitle files: SRT and VTT. */
export function readSubs(text: string): { start: number; dur: number; text: string }[] {
  const t = (s: string) => { const q = s.trim().replace(',', '.').split(':').map(Number); return q.reduce((a, b) => a * 60 + b, 0) }, out: { start: number; dur: number; text: string }[] = []
  for (const b of text.replace(/\r/g, '').split(/\n\s*\n/)) { const l = b.split('\n'), i = l.findIndex((x) => x.includes('-->')); if (i < 0) continue; const [a, z] = l[i].split('-->').map((x) => t(x.trim().split(/\s+/)[0])), s = l.slice(i + 1).join('\n').replace(/<[^>]+>|\{\\[^}]*\}/g, '').trim(); if (s && z > a && Number.isFinite(z - a)) out.push({ start: +a.toFixed(3), dur: +(z - a).toFixed(3), text: s }) }
  return out
}
/** The look of new subtitles, from Project Settings > Subtitles. */
export const subStyle = (st: Record<string, any>) => ({ x: 0.5, y: { top: 0.12, middle: 0.5, bottom: 0.86 }[st.subpos as 'top'] ?? 0.86, size: st.subsize, color: st.subcol, bg: st.subbox ? '#000000b3' : '', font: st.subfont, anim: 'none', stroke: !st.subbox, cap: true })

export default function MenuHost({ c }: { c: any }) {
  const p = c.p as Project, pid = c.pid as string, st = setOf(p), fps = (p as any).fps || 30, mode = c.mode as Mode, ids = c.ids as Set<string>, sel = c.sel as Sel, now = () => c.tRef.current as number, cur = () => c.pRef.current as Project
  usePrefs(); useLang()
  const [ask, setAsk] = useState<Ask | null>(null), [sheet, setSheet] = useState(false), [list, setList] = useState<any[]>([]), [feed, setFeed] = useState<'' | 'dual' | 'clean'>(''), [box, setBox] = useState<HTMLElement | null>(null), win = useRef<Window | null>(null), [fullWin, setFullWin] = useState(!!document.fullscreenElement), [, bump] = useState(0), opened = useRef<Project | null>(null)
  if (!opened.current) opened.current = p
  const macros = useKept<Macro[]>('macros', [])[0], rec = useMacro((s) => s.rec), [watched, setWatched] = useState(0), [hover, setHover] = useKept('hover', true), [trainer, setTrainer] = useKept('trainer', false), floating = useFloats((s) => s.l).map((x) => x.k), links = useShare((s) => s.links)
  const floats = useFloats((s) => s.l.length > 0); useEffect(() => { void loadPrefs() }, []); const oldEngine = useOldEngine(), [seen, setSeen] = useState(false)
  const fam = (p as any).fam || p.id, loadList = () => api<any>(P).then((r) => setList(r.projects)).catch(() => {})
  useEffect(() => { void loadList() }, [pid])
  useEffect(() => { const f = () => setFullWin(document.fullscreenElement === document.documentElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  useEffect(() => on('ask', (a) => setAsk(a)), [])

  // ── the chosen items ──
  const pickClip = (): Clip | null => c.pickClip()
  const chosen = (orClip = false): Set<string> => { if (ids.size) return ids; const x = orClip ? pickClip() : null; return new Set(x ? [x.id] : []) }
  const pickAny = () => { const f = sel && sel.kind !== 'trans' ? find(p, sel.id) : ids.size ? find(p, [...ids][0]) : undefined; if (f) return f; const x = pickClip(); return x ? find(p, x.id) : undefined }
  const choose = (l: string[]) => { const n = cur(), f = l.length ? find(n, l[0]) : undefined; c.setSel(pickSel(f)); c.setMulti(l.length > 1 ? l : []) }
  const none = (s = 'Select a clip or another item on the timeline first.') => toast(tr(s), false)
  const put = (n: Project, l?: string[]) => { c.commit(n); if (l) { c.pRef.current = n; choose(l) } }
  const go = (m: Mode, arg: any = {}) => { if (mode !== m) c.pickMode(m); if (arg.do) emit(m, arg) }
  const step = (d: number) => { if (c.posLock) return none('Position Lock is on, so nothing moves. Switch it off in the Timeline menu.'); const n = nudge(p, chosen(), d / fps); if (!n) return none('Select a text, overlay or sound to move it. Clips on the main track stay together.'); c.commit(n) }
  const setPs = (v: Record<string, any>, label = '') => { const s = { ...((cur() as any).set || {}), ...v }, n: any = { ...cur(), set: s }; if (v.res) { const [w, h] = String(v.res).split('x').map(Number), k = 1080 / Math.min(w, h); n.w = Math.round(w * k / 2) * 2; n.h = Math.round(h * k / 2) * 2 } if (v.fps) n.fps = v.fps
    if (v.fit || v.res) n.clips = n.clips.map((x: Clip) => { const m = c.media[x.media], a = newFit(cur(), m), b = newFit(n, m), z = x.tf?.s ?? 1; return x.fit === a.fit && Math.abs(z - (a.tf?.s ?? 1)) < 0.002 ? { ...x, fit: b.fit, tf: b.tf || z !== 1 ? { ...TF0, ...x.tf, s: b.tf?.s ?? 1 } : x.tf } : x })  // clips that still follow the setting
    c.commit(n); if (label) toast(`${label}`) }
  const setVw = (v: any) => c.setVw({ ...c.vw, ...v })

  // ── projects and timelines ──
  const open = async (id: string) => { try { await c.saveNow() } catch (e) { return err(e) } c.onOpen(id) }
  const copyTo = async (from: any, body: any, name: string) => { const r = await post(P, { name, aspect: aspectOf(from) }); await post(`${P}/${r.project.id}`, { ...from, ...body, id: r.project.id, name: r.project.name, export: {}, rq: undefined }); return r.project.id as string }
  const make = async ({ kind, name, aspect, empty }: any) => {
    await c.saveNow(); const q = c.whole(cur())
    if (kind === 'project') return c.onOpen((await post(P, { name, aspect })).project.id)
    if (kind === 'as') return c.onOpen(await copyTo(q, { fam: undefined }, name))
    if (!empty) return c.onOpen(await copyTo(q, { fam }, name))
    const r = await post(P, { name, aspect }), s = { ...(q.set || {}) }; if (aspect !== aspectOf(q)) delete s.res
    await post(`${P}/${r.project.id}`, { ...r.project, set: s, fps: q.fps, fam }); c.onOpen(r.project.id)
  }
  /** A new timeline of this project with its own content. `stay` leaves this one open. */
  const makeTl = async (name: string, body: any, stay = false) => { await c.saveNow(); const q = c.whole(cur()), id = await copyTo({ ...q, prod: { ...q.prod, lock: null, snaps: [], ab: null, script: undefined } }, { fam, ...body }, name.slice(0, 40)); if (!stay) c.onOpen(id); return id }
  const mates = list.filter((x) => x.id === fam || x.fam === fam || x.id === pid).sort((a, b) => (a.created || 0) - (b.created || 0))

  // ── files ──
  const bringFiles = async (files: File[]) => {
    for (const [i, f] of files.entries()) { c.setBusy(files.length > 1 ? `Importing ${i + 1} of ${files.length}: ${f.name}` : `Importing ${f.name}`); try { const { id, ...m } = (await sendFile(f, f.name)).media; c.setMedia((x: any) => ({ ...x, [id]: m })) } catch (e) { err(e) } }
    c.setBusy(''); if (files.length) toast(files.length > 1 ? `${files.length} files are in the Media Pool` : `"${files[0].name}" is in the Media Pool`)
  }
  const importCut = async (accept: string) => { const [f] = await pickFile(accept); if (!f) return; try { const { applyCut, readCut } = await import('../interchange'), r = readCut(await f.text(), f.name, fps, c.media, c.p); if (!r.found.size) return toast(`None of the ${r.evs.length} clips were found. Add their files to the media first: ${r.missing.slice(0, 3).join(', ')}`, false); c.commit(applyCut(cur(), r, c.media)); toast(r.missing.length ? `Timeline opened. Not found: ${r.missing.slice(0, 4).join(', ')}` : `Timeline opened: ${r.evs.length} clips. Undo brings the old one back.`) } catch (e) { err(e) } }
  const importSubs = async () => { const [f] = await pickFile('.srt,.vtt,.scc'); if (!f) return; const raw = await f.text(), l = /^\ufeff?Scenarist_SCC/i.test(raw) || /\.scc$/i.test(f.name) ? readScc(raw) : readSubs(raw); if (!l.length) return toast('No subtitles were found in this file.', false); const q = cur(); c.commit({ ...q, texts: [...q.texts.filter((x) => !x.cap), ...l.map((x) => ({ id: uid(), ...x, ...subStyle(st) }) as any)] }); toast(`${l.length} subtitles added`) }
  const importProject = async () => {
    const [f] = await pickFile('.fulato,.json'); if (!f) return
    try {
      const j = JSON.parse(await f.text()), q = j?.project; if (!q?.clips) return toast('This is not a Fulato project file.', false)
      const id = await copyTo(q, { fam: undefined }, String(q.name || 'Imported').slice(0, 40)), r = await api<any>(`${P}/${id}`), lost = q.clips.length - r.project.clips.length
      toast(lost > 0 ? `Project opened. ${lost} clips use files that are not on this PC.` : 'Project opened', !lost); await open(id)
    } catch (e) { err(e instanceof SyntaxError ? 'This is not a Fulato project file.' : e) }
  }
  const exportCut = (k: string) => {
    const n = fileName(p.name)
    if (k === 'edl' || k === 'fcpxml' || k === 'otio') void import('../interchange').then((x) => x.saveCut(k === 'fcpxml' ? 'xml' : k, p, c.media))
    else if (k === 'project') { const q = c.whole(cur()); save(JSON.stringify({ fulato: 1, project: { ...q, export: {}, rq: undefined, owner: undefined } }), n + '.fulato') }
    else { const f = (t: number) => { const z = Math.round(t * 1000), q = (v: number, d = 2) => String(v).padStart(d, '0'); return `${q(Math.floor(z / 3600000))}:${q(Math.floor(z / 60000) % 60)}:${q(Math.floor(z / 1000) % 60)},${q(z % 1000, 3)}` }; save(p.texts.filter((x) => x.cap).sort((a, b) => a.start - b.start).map((x, i) => `${i + 1}\n${f(x.start)} --> ${f(x.start + x.dur)}\n${x.text}\n`).join('\n'), n + '.srt') }
    toast('Saved in your Downloads folder')
  }
  /** The exact frame, drawn by the export engine. */
  const snapshotFile = async () => {
    const t = Math.min(now(), Math.max(0, total(p) - 1 / fps))
    try { await c.saveNow(); const r = await post(`${P}/${pid}/rq/add`, { jobs: [{ fmt: 'seq', codec: 'png', aon: false, name: `${fileName(p.name)} ${tc(t).replace(/:/g, '-')}`, part: [+t.toFixed(4), +(t + 1 / fps).toFixed(4)] }] }), id = r.added?.[0] || r.rq?.[r.rq.length - 1]?.id; await post(`${P}/${pid}/rq/start`, id ? { ids: [id] } : {}); toast('The frame is being drawn. It appears in the Render Queue on the Deliver page.') } catch (e) { old(e) }
  }

  // ── clips ──
  const sceneCuts = async (x: Clip) => {
    c.setBusy('Looking for scene cuts…')
    try {
      const r = await post('/api/video/studio/library/cuts', { media: x.media, level: 0.5 }), l = (r.cuts as number[]).filter((v) => v > x.in + 0.1 && v < x.out - 0.1).sort((a, b) => a - b); if (!l.length) return toast('No scene cuts were found in this clip.')
      const q = cur(), k = q.clips.findIndex((y) => y.id === x.id); if (k < 0) return
      const out: Clip[] = []; let rest = q.clips[k]
      for (const v of l) { const at = (v - rest.in) / rest.speed; out.push({ ...rest, out: +v.toFixed(3), ...cutAt(rest, at, true) }); rest = { ...rest, id: uid(), in: +v.toFixed(3), trans: undefined, ...cutAt(rest, at, false) } }
      put({ ...q, clips: [...q.clips.slice(0, k), ...out, rest, ...q.clips.slice(k + 1)] }, [out[0].id]); toast(`Split at ${l.length} scene ${l.length === 1 ? 'cut' : 'cuts'}`)
    } catch (e) { err(e) } finally { c.setBusy('') }
  }
  /** Lines sounds and overlays up with a clip of the main track, by their sound or by their timecode. */
  const align = async (how: 'wave' | 'tc', mute = false) => {
    const l = all(p).filter((i) => ids.has(i.x.id) && i.x.media), ref = l.find((i) => i.kind === 'clip') || all(p).filter((i) => i.kind === 'clip').find((i) => l.some((y) => y.start < i.end && y.end > i.start)), free = l.filter((i) => i.kind !== 'clip' && i.x.media !== ref?.x.media)
    if (!ref || !free.length) return none('Choose a sound or overlay, and a clip on the main track to line it up with (hold Ctrl and click).')
    c.setBusy(how === 'wave' ? 'Lining up by sound…' : 'Lining up by timecode…')
    try {
      const off = new Map<string, number>()
      if (how === 'wave') { const r = await post('/api/video/studio/multicam', { media: [...new Set([ref.x.media, ...free.map((i) => i.x.media)])], sound: true }); for (const a of r.angles) if (a.sure >= 0.05) off.set(a.media, a.off) }
      else { const at = async (m: string) => { const d = (await post('/api/video/studio/library/details', { media: m })).details, code = String(d?.camera?.Timecode || ''), rate = parseFloat(d?.video?.['Frame rate']) || fps, q = code.split(/[:;]/).map(Number); return q.length === 4 && q.every(Number.isFinite) ? q[0] * 3600 + q[1] * 60 + q[2] + q[3] / rate : null }, z = await at(ref.x.media); if (z !== null) for (const i of free) { const v = await at(i.x.media); if (v !== null) off.set(i.x.media, v - z) } }
      const ok = free.filter((i) => off.has(i.x.media)); if (!ok.length) return toast(how === 'wave' ? 'The sounds are too different to line up.' : 'These files have no timecode to line up with.', false)
      const q = cur(), mine = new Map(ok.map((i) => [i.x.id, i]))
      let n = change(q, new Set(mine.keys()), (x) => { let s = ref.start + (x.in + off.get(x.media)! - ref.x.in) / (ref.x.speed || 1), cut = 0; if (s < 0) { cut = -s; s = 0 } return { ...x, start: +s.toFixed(4), ...(cut ? (x.dur === undefined ? { in: x.in + cut } : { in: x.in + cut, dur: Math.max(0.2, x.dur - cut) }) : {}) } })
      if (mute) n = change(n, new Set([ref.x.id]), (x) => ({ ...x, volume: 0 }))
      c.commit(n); toast(ok.length < free.length ? `${ok.length} of ${free.length} lined up; the others do not match.` : 'Lined up', ok.length === free.length)
    } catch (e) { err(e) } finally { c.setBusy('') }
  }
  const cleanTracks = () => {
    const q = cur(), lanes: [string, string[]][] = [['T', ['texts']], ['O', ['overlays', 'adjust']], ['A', ['audio']]]; let n: any = { ...q }, f = c.flags, gone = 0
    for (const [k, keys] of lanes) {
      const used = [...new Set(keys.flatMap((x) => ((q as any)[x] || []).map((y: any) => y.row || 0)))].sort((a: any, b: any) => a - b) as number[], to = new Map(used.map((r, i) => [r, i])); if (used.every((r, i) => r === i)) continue
      gone += used[used.length - 1] + 1 - used.length; for (const x of keys) n[x] = ((q as any)[x] || []).map((y: any) => ({ ...y, row: to.get(y.row || 0) || 0 }))
      const was = used.map((r) => rowFlags(c.flags, k as any, r)); used.forEach((_, i) => { f = setRowFlags(f, k as any, i, was[i]) })
      if (k === 'A' && q.mix?.s) { const s: any = Object.fromEntries(Object.entries(q.mix.s).filter(([x]) => !/^A\d/.test(x))); used.forEach((r, i) => { const x = (q.mix!.s as any)['A' + r]; if (x) s['A' + i] = x }); n = { ...n, mix: { ...q.mix, s } } }
    }
    if (!gone) return toast('There are no empty tracks.'); c.commit({ ...n, tracks: f }); toast(`${gone} empty ${gone === 1 ? 'track' : 'tracks'} removed`)
  }
  const newCompound = () => { const l = p.clips.map((x, i) => (ids.has(x.id) ? i : -1)).filter((i) => i >= 0), x = pickClip(), a = l.length ? l[0] : x ? p.clips.indexOf(x) : -1; if (a < 0) return none(); if (l.length && l.length !== l[l.length - 1] - a + 1) return none('A compound clip is made from clips next to each other.'); c.compound(l.length ? [...ids] : [p.clips[a].id]) }
  const mark = (v: any, clipOnly = false) => { const l = chosen(true), n = change(cur(), l, (x, k) => (clipOnly && k !== 'clip' ? x : { ...x, ...v })); if (!l.size) return none(); c.commit(n) }
  const heard = () => all(p).some((i) => ids.has(i.x.id) && i.x.media && c.media[i.x.media]?.has_audio !== false && (i.kind === 'audio' || c.media[i.x.media]?.has_audio))
  const normalize = async (who: string | Set<string>, to: number, peak: number) => {
    const l = all(cur()).filter((i) => i.x.media && (i.kind === 'audio' || (c.media[i.x.media]?.has_audio && i.kind !== 'adjust')) && (who === 'all' || (typeof who === 'string' ? ids : who).has(i.x.id))); if (!l.length) return none('Choose a clip or sound with audio.')
    const { loudOf } = await import('../../sound/measure'), vol = new Map<string, number>(); let quiet = 0
    for (const [k, i] of l.entries()) { c.setBusy(`Measuring loudness ${k + 1} of ${l.length}`); try { const m = await loudOf(i.x.media, i.x.in || 0, i.x.out ?? i.x.in + i.x.dur); if (m.i < -70) quiet++; else vol.set(i.x.id, +Math.max(0, Math.min(2, 10 ** (Math.min(to - m.i, peak - m.tp) / 20))).toFixed(3)) } catch { quiet++ } }
    c.setBusy(''); if (!vol.size) return toast('These parts are silent.', false); const top = [...vol.values()].filter((v) => v >= 2).length
    if (typeof who === 'string') own({ k: 'norm', to, peak }); c.commit(change(cur(), new Set(vol.keys()), (x) => ({ ...x, volume: vol.get(x.id) }))); toast(`${vol.size} levelled to ${to} LUFS${top ? `; ${top} needed more than +6 dB and stay quieter` : ''}${quiet ? `; ${quiet} silent` : ''}`)
  }
  const fades = (who: string | Set<string>, a: number, b: number) => { const has = (id: string) => (typeof who === 'string' ? ids : who).has(id), l = new Set(all(cur()).filter((i) => (i.kind === 'clip' || i.kind === 'audio') && (who === 'all' || (who === 'clips' ? i.kind === 'clip' : who === 'audio' ? i.kind === 'audio' : has(i.x.id)))).map((i) => i.x.id)); if (!l.size) { none('There is nothing with sound here.'); return false } if (typeof who === 'string') own({ k: 'fade', a, b }); c.commit(change(cur(), l, (x, k) => { const len = k === 'clip' ? clipLen(x) : x.out - x.in; return { ...x, fadeIn: +Math.min(a, len / 2).toFixed(2), fadeOut: +Math.min(b, len / 2).toFixed(2) } })); toast(a || b ? `Fades set on ${l.size} ${l.size === 1 ? 'item' : 'items'}` : 'Fades removed'); return true }
  const soundTracks = (): [string, string][] => { const s = (p.mix?.s || {}) as any, n = (k: string, l: string): [string, string] => [k, s[k]?.name || l], rows = Math.max(1, ...p.audio.map((a) => (a.row || 0) + 1)); return [n('V', 'V1 Video'), ...(p.overlays.some((o) => c.media[o.media]?.has_audio) ? [n('O', 'Overlays')] : []), ...Array.from({ length: rows }, (_, i) => n('A' + i, `A${i + 1} Audio`))] }
  const bounce = async (k: string, range: [number, number] | null, mute: boolean) => {
    c.setBusy('Mixing the sound…')
    try {
      await c.saveNow(); const r = await post(`${P}/${pid}/bounce`, { trk: k, range }), { id, ...m } = r.media; c.setMedia((x: any) => ({ ...x, [id]: m }))
      const q = cur(), row = Math.max(-1, ...q.audio.map((a) => a.row || 0)) + 1, a: any = { id: uid(), media: id, start: range?.[0] || 0, in: 0, out: m.duration, volume: 1, row }, was = soundTracks().filter(([x]) => (k === 'main' ? true : x === k)).map(([x]) => x)
      const s: any = { ...(q.mix?.s || {}) }; if (mute) for (const x of was) s[x] = { ...s[x], mute: true }; delete s['A' + row]
      put({ ...q, audio: [...q.audio, a], mix: { ...q.mix, s } }, [a.id]); toast(`Mix added on track A${row + 1}`)
    } catch (e) { old(e) } finally { c.setBusy('') }
  }

  // ── looks of the kept item, for Paste Attributes ──
  const from = kept()?.items.find((i) => i.kind === 'clip') || kept()?.items[0], groups: [string, string[]][] = !from ? [] : from.kind === 'clip' ? [...c.ATTR_GROUPS.map(([g, k]: any) => (g === 'Effects' ? [g, [...k, 'gfx']] : g === 'Audio' ? [g, [...k, 'sfx']] : [g, k]))] : ATTR[from.kind]
  const pasteLook = (names: string[], every: boolean) => {
    if (!from) return; const keys = groups.filter(([g]) => names.includes(g)).flatMap(([, k]) => k), l = new Set(all(p).filter((i) => i.kind === from.kind && i.x.id !== from.x.id && (every || chosen(true).has(i.x.id))).map((i) => i.x.id)); if (!l.size) return none('Select items of the same kind as the copied one.')
    c.commit(change(cur(), l, (x) => { const o = { ...x }; for (const k of keys) { if (k === 'speed' && (x.ramp || c.media[x.media]?.kind === 'image')) continue; o[k] = from.x[k] === undefined ? undefined : JSON.parse(JSON.stringify(from.x[k])) } return o })); toast(`Attributes pasted to ${l.size} ${l.size === 1 ? 'item' : 'items'}`)
  }

  // ── marks ──
  const near = () => (p.marks || []).find((m) => Math.abs(m.t - now()) < 0.6 / fps || (m.dur && now() >= m.t - 0.01 && now() <= m.t + m.dur))
  const setIo = (a: number | null, b: number | null) => { const n: any = { ...cur(), io: a === null && b === null ? null : [a === null ? null : +a.toFixed(4), b === null ? null : +b.toFixed(4)] }; c.setP(n); c.pRef.current = n; c.persist(n) }
  const io = ((p as any).io || [null, null]) as [number | null, number | null]
  const markIn = () => setIo(now(), io[1] !== null && io[1] <= now() + 0.02 ? null : io[1]), markOut = () => setIo(io[0] !== null && io[0] >= now() - 0.02 ? null : io[0], now())
  const addMark = () => { const t = now(), q = cur(), was = (q.marks || []).find((m) => Math.abs(m.t - t) < 0.6 / fps); if (was) return was.id; const m = { id: uid(), t: +t.toFixed(4), name: `Marker ${(q.marks || []).length + 1}`, color: '#3b82f6' }, n = { ...q, marks: [...(q.marks || []), m].sort((a, b) => a.t - b.t) }; c.commit(n); c.pRef.current = n; return m.id }
  const subclip = async () => { const x = pickClip(); if (!x) return none(); await loadLib(); const m = getLib().meta[x.media] || {}, l = m.subs || []; setLib({ meta: { [x.media]: { subs: [...l, { id: uid(), name: `${c.media[x.media]?.name?.replace(/\.\w+$/, '') || 'Clip'} ${l.length + 1}`.slice(0, 60), in: x.in, out: x.out }] } } }); toast('SubClip saved: open the clip on the Media page to use it') }
  const linkClips = () => { const l = chosen(), has = all(p).some((i) => l.has(i.x.id) && i.x.lk); if (!has && l.size < 2) return none('Choose two or more items: hold Ctrl and click them.'); const k = has ? undefined : uid(); c.commit(change(p, l, (x) => ({ ...x, lk: k }))); toast(has ? 'Unlinked' : `${l.size} items linked: they are chosen and moved together`) }
  const enable = () => { const l = chosen(true); if (!l.size) return none(); const x = all(p).filter((i) => l.has(i.x.id)), to = !x.every((i) => i.x.off); c.commit(change(p, l, (y) => ({ ...y, off: to || undefined }))); toast(to ? 'Disabled: not shown and not heard' : 'Enabled') }
  const trans = (what: 'both' | 'video' | 'audio', want?: string) => { const i = cutNear(p, now(), sel); if (i < 1) return none('A transition needs two clips next to each other.'); const k: string = want || (transitionNames().some(([x]) => x === pref('tkind')) ? pref('tkind') : 'fade'); c.commit(transition(p, i, what, k, pref('tdur'))); if (what !== 'audio') c.setSel({ kind: 'trans', id: p.clips[i].id }); toast(what === 'audio' ? 'The sound fades across the cut' : `Transition added: ${transitionNames().find(([x]) => x === k)?.[1]}`) }
  const place = (how: string) => { if (!emit('source', how)) { emit('source-gone'); toast(tr('Open a file in the source viewer first: double-click it in the Media Pool, then mark the part you want.'), false) } }
  const selJoin = () => { const l = all(p).filter((i) => ids.has(i.x.id)).sort((a, b) => a.start - b.start), n = l[0] ? join(p, l[0].x.id, c.media) : 'Select the first of the two clips.'; if (typeof n === 'string') toast(n, false); else { c.commit(n); toast('Joined') } }

  // ── the second window ──
  const openFeed = (k: '' | 'dual' | 'clean') => {
    win.current?.close(); win.current = null; setBox(null); setFeed(''); if (!k) return
    const at = String(pref('mon') || '').split(',').map(Number), w = window.open('', 'fulato-feed', at.length === 4 && at.every(Number.isFinite) ? `popup,left=${at[0]},top=${at[1]},width=${at[2]},height=${at[3]}` : 'popup,width=1280,height=760'); if (!w) return toast('The browser blocked the second window. Allow pop-ups for Fulato Studio and try again.', false)
    w.document.body.innerHTML = ''; w.document.head.innerHTML = ''; w.document.title = `${p.name} - ${k === 'clean' ? 'Clean Feed' : 'Dual Screen'}`
    for (const s of document.querySelectorAll('style,link[rel=stylesheet]')) w.document.head.appendChild(s.cloneNode(true)); for (const a of ['class', 'data-theme', 'style']) { const v = document.documentElement.getAttribute(a); if (v) w.document.documentElement.setAttribute(a, v) }
    const d = w.document.createElement('div'); d.className = 'nle fm-feed'; w.document.body.style.margin = '0'; w.document.body.appendChild(d); w.addEventListener('pagehide', () => { if (win.current === w) { win.current = null; setBox(null); setFeed('') } })
    w.addEventListener('dblclick', () => { if (w.document.fullscreenElement) void w.document.exitFullscreen(); else void w.document.documentElement.requestFullscreen().catch(() => {}) }); win.current = w; setBox(d); setFeed(k)
  }
  useEffect(() => () => win.current?.close(), [])

  // ── layout ──
  const PANELS: Record<Mode, [string, string][]> = { media: [['L', 'Bins'], ['R', 'Inspector'], ['B', 'Media Pool']], photo: [], cut: [['L', 'Media Pool'], ['R', 'Inspector'], ['MX', 'Mixer'], ['T', 'Timeline'], ['V', 'Level Meters']], edit: [['L', 'Media Pool'], ['R', 'Inspector'], ['DV', 'Source Viewer'], ['MX', 'Mixer'], ['T', 'Timeline'], ['K', 'Timeline Toolbar'], ['V', 'Level Meters']], effects: [['L', 'Bins'], ['R', 'Inspector'], ['DV', 'Viewer 1'], ['B', 'Node Editor'], ['V', 'Level Meters']], color: [['L', 'Gallery'], ['R', 'Node Editor'], ['B', 'Color Palettes'], ['V', 'Level Meters']], audio: [['L', 'Media Pool'], ['R', 'Mixer'], ['T', 'Timeline']], deliver: [['L', 'Render Settings'], ['R', 'Render Queue'], ['T', 'Timeline'], ['V', 'Level Meters']] }
  const panel = (k: string) => { if (k === 'S') return c.setScopes(!c.scopes); if (k === 'MX') return c.setMixer(!c.mixer); if (k === 'DV') return c.setDual(!c.dual); if (k === 'P') return c.setHides({ ...c.hides, bar: c.hides.bar ? undefined : { on: true } }); c.setHides({ ...c.hides, [mode]: { ...c.hide, [k]: !c.hide[k] } }) }
  const useLayout = (v: any, reset = false) => { c.setBig(''); if (reset) { c.setHides({}); c.setTlH(300); c.setPageH({}); c.setScopes(false); c.setPz('fit'); return toast('The layout is back to the standard one') } if (!v) { c.setHides({ ...c.hides, [mode]: {} }); c.setTlH(300); return } if (v.hides) { c.setHides(v.hides); if (v.pageH) c.setPageH(v.pageH); c.setScopes(!!v.scopes) } else c.setHides({ ...c.hides, [mode]: v.hide || {} }); if (v.tlH) c.setTlH(v.tlH) }

  const keyOf = (id: string) => (c.keyMap[id] || []).slice(0, 1).map(keyLabel).join('')
  const E: any = {
    p, pid, ids, sel, media: c.media, pickClip, pickAny, chosen, set: st, setPs, vw: c.vw, setVw, go, dirty: opened.current !== p && JSON.stringify(opened.current) !== JSON.stringify({ ...p, export: opened.current!.export }), aspect: aspectOf(p), flags: c.flags, setFlags: c.setFlags, commit: c.commit, pRef: c.pRef, tRef: c.tRef, seek: c.seek, runAi: c.runAi,
    ask: (k: string, arg?: any) => setAsk({ k, arg }), run: (id: string) => run[id]?.(),
    setKeyset: (k: string) => { saveKeys(presetKeys(k), k); c.setKeyMap(loadKeys()); toast('Keyboard shortcuts changed') },
    hideApp: () => (desktop ? desktop.minimize() : toast(tr('A web page cannot hide its window. Use the minimise button of the browser.'), false)), close: () => c.onClose(),
    importCut, importSubs, importProject, exportCut, snapshotFile, importLut: async () => { const [f] = await pickFile('.cube'); if (!f) return; try { const r = await (await import('../Gallery')).addLutFile(f); toast(`LUT "${r.name}" added`); emit('luts') } catch (e) { err(e) } },
    saveNow: c.saveNow, past: c.past.current, future: c.future.current, tool: c.tool, dyn: c.dyn, snap: c.snap, posLock: c.posLock, togglePosLock: c.togglePosLock, busy: c.busy, inside: c.insideOn, loop: c.loop, playing: c.playing, mode, setMode: c.pickMode, hide: c.hide, big: c.big, grid: c.grid, setGrid: c.setGrid, pz: c.pz, setPz: c.setPz, bypass: c.bypass, compare: c.compare,
    backTo: (k: number) => { const l = [...c.past.current, cur(), ...[...c.future.current].reverse()] as Project[]; if (!l[k] || k === c.past.current.length) return; c.past.current = l.slice(0, k); c.future.current = l.slice(k + 1).reverse(); const x = { ...l[k], dlv: cur().dlv }; c.setP(x); c.persist(x) },
    revert: () => { c.commit({ ...opened.current!, export: p.export }); c.setSel(null); toast('Back to how it was when you opened it') },
    openSource: c.openSource, pickCut: () => { const i = cutNear(p, now(), null); if (i < 1) return none('There is no cut between two clips yet.'); c.setSel({ kind: 'trans', id: p.clips[i].id }); c.seek(starts(p)[i]) },
    setMedia: c.setMedia, watching: () => setWatched((x) => x + 1),
    addMedia: ({ id, ...m }: any) => c.setMedia((x: any) => ({ ...x, [id]: m })), pickOvl: (id: string) => c.setSel({ kind: 'overlay', id }), pickAdj: (id: string) => c.setSel({ kind: 'adjust', id }), makeTl, setSel: c.setSel, wait: c.setBusy, dropAt: c.dropMedia, reload: loadList, beat: (name: string, color: string) => { const q = cur(), t = +now().toFixed(4), l = (q.marks || []).filter((m) => Math.abs(m.t - t) >= 0.6 / fps); c.commit({ ...q, marks: [...l, { id: uid(), t, name: tr(name), color }].sort((a, b) => a.t - b.t) }); toast(tr(name)) },
    dupTimeline: () => make({ kind: 'timeline', name: `${p.name} copy`.slice(0, 40), empty: false }).then(() => toast('Timeline copied: this is the copy')).catch(err), make, open, clone: async (id: string) => { const r = await api<any>(`${P}/${id}`); await copyTo(r.project, { fam: undefined }, `${r.project.name} copy`.slice(0, 40)); toast('Project duplicated'); void loadList() }, nextTimeline: () => `Timeline ${mates.length + 1}`,
    timelines: (): Item[] => { const l: Item[] = mates.map((x) => ({ l: x.id === pid ? p.name : x.name, raw: true, on: x.id === pid, run: () => { if (x.id !== pid) void open(x.id) } })); return [...(l.length ? l : [{ l: p.name, raw: true, on: true }] as Item[]), '-', { l: 'Create New Timeline...', id: 'newTl', run: () => run.newTl() }] },
    sceneCuts, align, cleanTracks, script: () => { setView({ want: 'script' }); c.pickMode('cut') }, newCompound, compound: c.compound, newFusion: (x?: Clip) => { if (x) { c.setSel({ kind: 'clip', id: x.id }); return go('effects') } const j = { id: uid(), start: +now().toFixed(3), dur: st.fudur, b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0, gfx: { n: [], l: [{ a: 'in', b: 'out', i: 0 }] } } as any; c.commit({ ...cur(), adjust: [...(cur().adjust || []), j] }); c.setSel({ kind: 'adjust', id: j.id }); go('effects'); toast(`A composition of ${st.fudur} seconds was added at the playhead`) }, breakApart: c.breakApart, openCompound: c.openCompound, attributes: (x: Clip) => { go('media', { do: 'attr', id: x.media }) },
    addAdjust: () => { const j = { id: uid(), start: +now().toFixed(3), dur: Math.max(0.5, pref('still')), b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0 } as any; c.commit({ ...cur(), adjust: [...(cur().adjust || []), j] }); c.setSel({ kind: 'adjust', id: j.id }); toast('Adjustment clip added: its settings change everything below it') },
    mark, reverse: c.reverse, heard, normalize, fades, soundTracks, bounce, clearCache: (id?: string) => { clearFrames(id); toast('Cache cleared'); bump((x) => x + 1) }, dropCache: async () => { clearFrames(); try { await post('/api/video/studio/storage/clear', { project: pid, proxies: true }); toast('Render cache deleted') } catch (e) { err(e) } },
    reveal: (mid: string) => { if (mode !== 'edit' && mode !== 'cut') c.pickMode('edit'); c.setLtab('media'); c.setSheet('left'); c.setHides({ ...c.hides, edit: { ...(c.hides.edit || {}), L: false } }); setTimeout(() => { const el = document.querySelector<HTMLElement>(`[data-mid="${mid}"]`); if (!el) return toast('This file is not in the Media Pool list.', false); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('fm-flash'); setTimeout(() => el.classList.remove('fm-flash'), 1800) }, 260) },
    markNear: near, ioMarker: () => { const s = ioOf(p); if (!s) return; const m = { id: uid(), t: +s[0].toFixed(3), dur: +(s[1] - s[0]).toFixed(3), name: `Marker ${(p.marks || []).length + 1}`, color: '#3b82f6' }; c.commit({ ...p, marks: [...(p.marks || []), m].sort((a, b) => a.t - b.t) }); toast('Duration marker added') }, openMarks: () => { if (mode !== 'edit' && mode !== 'cut' && mode !== 'audio' && mode !== 'deliver') c.pickMode('edit'); setTimeout(() => c.openMarks(), 60) },
    wipe: getView().wipe, refWipe: () => { if (getView().wipe) { setView({ wipe: null }); bump((x) => x + 1) } else go('color', { do: 'wipe' }) },
    magic: () => { c.pickMode('edit'); c.openCut() }, splitItems: (): Item[] => { const w = getView().wipe; return [{ l: 'Off', on: !c.compare && !w, run: () => { c.setCompare(false); setView({ wipe: null }) } }, { l: 'Original and Grade', on: c.compare, run: () => { setView({ wipe: null }); c.setCompare(true) } }, { l: 'Gallery Still and Grade', on: !!w, run: () => { c.setCompare(false); if (!w) go('color', { do: 'wipe' }) } }, '-', ...([['v', 'Side by Side'], ['h', 'Up and Down'], ['d', 'Corner'], ['mix', 'Mix']] as const).map(([m, l]) => ({ l, on: w?.m === m, off: !w, why: 'Choose Gallery Still and Grade first.', run: () => setView({ wipe: { ...w!, m } }) }) as Item)] },
    playSpan: (a: number, b: number) => c.playSpan(Math.max(0, a), Math.min(total(p), b)), proxyOn: c.proxyOn, setProxy: c.setProxy, allProxies: async () => { const l = Object.entries(c.media as Record<string, Media>).filter(([, m]) => m.kind === 'video' && m.proxy !== 'ready' && m.proxy !== 'making'); if (!l.length) return toast('Every video already has a proxy.'); for (const [id] of l) await post(`/api/video/studio/media/${id}/proxy?again=1&fmt=${st.opt}`, {}).then((r) => c.setMedia((x: any) => ({ ...x, [id]: { ...x[id], proxy: r.proxy } }))).catch(err); toast(`Making ${l.length} ${l.length === 1 ? 'proxy' : 'proxies'} in the background`) },
    cacheInfo, setMem: (m: number) => { void setPrefs({ fmem: m }) }, panel, panels: () => [...PANELS[mode].map(([k, l]) => [k, l, k === 'MX' ? c.mixer : k === 'DV' ? c.dual : !c.hide[k]]), ['S', 'Scopes', c.scopes], ['P', 'Page Bar', !c.hides.bar]],
    runScript: async () => { const [f] = await pickFile('.txt'); if (!f) return; const l = (await f.text()).split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#')); if (!l.length) return toast('This script is empty.', false); setAsk({ k: 'console', arg: l.slice(0, 500) }) },
    memories: () => { try { return JSON.parse(localStorage.getItem('fulato.memories') || '{}') } catch { return {} } }, soundLib: () => { c.pickMode('audio'); c.setLtab('audio'); c.setSheet('left') }, feed, openFeed, useLayout, dropLayout: (n: string) => { void saveLayouts(layouts().filter((x) => x.name !== n)); toast('Preset deleted') }, layoutNow: () => ({ hides: c.hides, tlH: c.tlH, pageH: c.pageH, scopes: c.scopes }),
    fullWin, fullWindow: () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => toast('Full screen is not available here.', false)) }, phone: isNative || !!c.phone, exactPreview: c.exactPreview, docs: (k?: string) => window.open(k === 'issues' ? `${REPO}/issues` : `${REPO}#readme`, '_blank', 'noopener'),
    diagnostics: async () => { try { const r = await post('/api/video/studio/diagnostics', {}); if (r.file) toast(`Saved on the Desktop: ${String(r.file).split(/[\\/]/).pop()}`); else { save(r.text, 'Fulato diagnostics.txt'); toast('Diagnostics saved in your Downloads folder') } } catch (e) { old(e) } },
    attrGroups: groups.map(([g]) => g), pasteLook, secs: (v: string) => secsOf(v, fps), setLen: (id: string, s: number) => { const n = setLen(cur(), id, s, c.media); if (typeof n !== 'string') c.hold(n); return n }, speed: (l: Set<string>, sp: number, keep: boolean) => { c.hold(setSpeed(cur(), l, sp, keep, c.media)); toast(`Speed ${Math.round(sp * 100)}%`) }, io: () => ioOf(p), keyOf, log: LOG,
    trackRows: () => { const rows = (l: any[]) => Math.max(1, ...l.map((x) => (x.row || 0) + 1)), n = (k: string, c2: number, l: string) => Array.from({ length: c2 }, (_, i) => [k, c2 - 1 - i, l]); return [...n('T', rows(p.texts), 'Text'), ...n('O', rows([...p.overlays, ...(p.adjust || [])]), 'Overlay'), ['V', 0, 'Video'], ...n('A', rows(p.audio), 'Audio').reverse()] },
    menus: () => menus, trans, tear: c.tear, tree: c.tree, stageBox: c.stageBox, zoomBy: c.zoomBy,
    goTo: (id: number) => { const r = c.tree.current.to(id); if (!r) return; c.past.current = r.past; c.future.current = r.future; const x = { ...r.p, dlv: cur().dlv, export: cur().export }; c.setSel(null); c.setP(x); c.persist(x) },
    /** the last n steps become one */
    fold: (n: number) => { const l = c.past.current as Project[]; l.splice(l.length - n + 1, n - 1); c.tree.current.fold(n); bump((x) => x + 1) },
    macros: () => macros, macroOn: rec, runMacro: (m: Macro) => void kitPal().then((q) => q.run(m)).catch(err), recMacro: () => { if (rec) setAsk({ k: 'macros', arg: recStop() }); else { recStart(); toast(tr('Recording. Change one clip the way you want; then press Stop.')) } },
    hover, setHover, trainer, setTrainer, torn: (k: string) => floating.includes(k), tearOff: (k: string) => (floating.includes(k) ? unfloat(k) : float(k)),
  }
  setLive(E)
  const color = (arg: any) => () => go('color', arg), fast = () => pref<number>('nudge') || 5, roll = () => pref<number>('roll') || 2
  const pasteOwn = () => { const r = paste(p, now(), sel?.kind === 'clip' ? sel.id : '', false); if (!r) return none('Copy something first.'); c.setMedia((x: any) => ({ ...kept()!.media, ...x })); put(r[0], r[1]) }
  const run: Record<string, () => void> = {
    play: c.playToggle, back: () => c.shuttleGo(-1), stop: () => { c.setPlaying(false); c.stopAt(null) }, fwd: () => c.shuttleGo(1), frameL: () => c.seek(now() - 1 / fps), frameR: () => c.seek(now() + 1 / fps), secL: () => c.seek(now() - 1), secR: () => c.seek(now() + 1), home: () => c.seek(0), end: () => c.seek(total(p)), cutP: () => c.more.cut(-1), cutN: () => c.more.cut(1), loop: () => c.setLoop(!c.loop),
    around: () => c.playSpan(Math.max(0, now() - roll()), Math.min(total(p), now() + roll()), now()), playIO: () => { const s = ioOf(p) || [0, total(p)]; c.playSpan(s[0], s[1]) },
    newBin: () => { go('media', { do: 'bin' }) }, newTl: () => setAsk({ k: 'new', arg: { kind: 'timeline' } }), save: () => { c.saveNow().then(() => { opened.current = cur(); bump((x) => x + 1); toast('Project saved') }).catch(err) }, saveAs: () => setAsk({ k: 'new', arg: { kind: 'as' } }), pm: () => setAsk({ k: 'pm' }), pset: () => setAsk({ k: 'pset' }), prefs: () => setAsk({ k: 'prefs' }), keys: () => c.setKeysOpen(true),
    quit: () => { c.saveNow().then(() => quitStudio()).catch(err) }, import: () => { void pickFile('video/*,image/*,audio/*,.mkv,.mxf,.dng,.cr2,.cr3,.nef,.arw', true).then(bringFiles) }, quick: () => (p.clips.length ? setAsk({ k: 'quick' }) : none('Add a clip to the timeline first.')),
    undo: () => (c.past.current.length ? c.undo() : none('Nothing to undo.')), redo: () => (c.future.current.length ? c.redo() : none('Nothing to redo.')),
    copy: () => { const n = copy(p, chosen(), c.media); if (!n) return none(); toast(n > 1 ? `${n} items copied` : 'Copied') }, cut: () => { const l = chosen(), n = copy(p, l, c.media); if (!n) return none(); c.hold(without(p, l)); c.setSel(null) },
    paste: () => { if (kept()) return pasteOwn(); void import('../kit/clip').then(async (k) => { const g = await k.fromMenu(); if (!g || !(await k.pasteIn(E, g))) none('Copy something first.') }) }, pasteIns: () => { const r = paste(p, now(), '', true); if (!r) return none('Copy something first.'); c.setMedia((x: any) => ({ ...kept()!.media, ...x })); put(r[0], r[1]) },
    attrs: () => (kept() ? setAsk({ k: 'attrs' }) : none('Copy a clip first.')), attrC: () => run.copy(), attrV: () => (from ? pasteLook(groups.map(([g]) => g).filter((g) => g !== 'Speed'), false) : none('Copy a clip first.')),
    del: () => { if (sel?.kind === 'trans') return c.remove(); const l = chosen(); if (!l.size) return none(); c.hold(without(p, l)); c.setSel(null) }, ripple: () => { const l = chosen(); if (!l.size) return none(); c.commit(ripple(p, l)); c.setSel(null) }, dup: () => { const l = chosen(); if (!l.size) return none(); put(...duplicate(p, l)) },
    selAll: () => choose(all(p).map((i) => i.x.id)), desel: () => { if (c.big) return c.setBig(''); c.setSel(null) }, pick: c.more.pick, insert: () => place('insert'), overwrite: () => place('overwrite'), replace: () => place('replace'), ontop: () => place('top'), append: () => place('append'), fitfill: () => place('fit'),
    select: () => c.setTool('select'), trim: () => c.setTool('trim'), dyn: c.toggleDyn, razor: () => c.setTool('razor'), trimL: () => c.trimTo('l'), trimR: () => c.trimTo('r'), extend: c.more.extend, nudgeL: () => step(-1), nudgeR: () => step(1), nudgeLL: () => step(-fast()), nudgeRR: () => step(fast()), roll: () => c.setTool('roll'), slip: () => c.setTool('slip'), slide: () => c.setTool('slide'), stretch: () => c.setTool('stretch'), track: () => c.setTool('track'), hand: () => c.setTool('hand'), zoom: () => c.setTool('zoom'),
    addTr: () => trans('both'), addTrV: () => trans('video'), addTrA: () => trans('audio'), split: () => c.split(), splitAll: c.more.splitAll, join: selJoin, enable, snap: () => c.setSnap(!c.snap), gaps: c.more.gaps, swapL: () => c.swapSel(-1), swapR: () => c.swapSel(1), text: c.addText,
    retime: () => { const x = pickClip(); if (!x) return none(); if (mode !== 'edit' && mode !== 'cut') c.pickMode('edit'); c.setSel({ kind: 'clip', id: x.id }); c.setItab('speed'); c.setSheet('insp'); c.setHides({ ...c.hides, edit: { ...(c.hides.edit || {}), R: false } }) }, speed: () => { const x = pickClip(); if (!x || c.media[x.media]?.kind !== 'video') return none('Select a video clip first, or put the playhead on one.'); setAsk({ k: 'speed' }) }, freeze: c.freeze, clipDur: () => (pickAny() ? setAsk({ k: 'clipDur' }) : none()), linkClips, compound: newCompound,
    markIn, markOut, markClip: () => { const x = pickClip(); if (!x) return none(); const i = find(p, x.id)!; setIo(i.start, i.end) }, markSel: () => { const s = span(p, chosen()); if (!s) return none(); setIo(s[0], s[1]) }, clrIn: () => setIo(null, io[1]), clrOut: () => setIo(io[0], null), clrIO: () => setIo(null, null), goIn: () => c.seek(io[0] ?? 0), goOut: () => c.seek(io[1] ?? total(p)), goTime: () => setAsk({ k: 'goTime' }),
    mark: () => { const had = (p.marks || []).length, id = addMark(); if ((cur().marks || []).length === had) setAsk({ k: 'marker', arg: id }) }, markMod: () => setAsk({ k: 'marker', arg: addMark() }), markDel: () => { const m = near(); if (!m) return none('Put the playhead on a marker first.'); c.commit({ ...p, marks: (p.marks || []).filter((x) => x.id !== m.id) }); toast('Marker deleted') }, markN: () => c.jumpMark(1), markP: () => c.jumpMark(-1), subclip: () => void subclip(),
    full: () => { if (document.fullscreenElement) void document.exitFullscreen(); else void c.stageBox.current?.requestFullscreen?.().catch(() => toast('Full screen is not available here.', false)) }, enhanced: () => c.setBig(c.big === 'enhanced' ? '' : 'enhanced'), cinema: () => c.setBig(c.big === 'cinema' ? '' : 'cinema'), overlay: () => setVw({ over: !c.vw.over }), compare: () => c.setCompare(!c.compare), bypass: () => { c.setBypass(!c.bypass); toast(c.bypass ? 'Grades and effects are shown again' : 'Shown without color grades and effects. Exports are not changed.') }, toolbox: () => { if (mode !== 'edit') c.pickMode('edit'); c.setBox(!c.box) }, zoomIn: () => c.zoomBy(1.4), zoomOut: () => c.zoomBy(1 / 1.4), zoomFit: c.zoomFit,
    nSer: color({ do: 'node', k: 'ser' }), nPar: color({ do: 'node', k: 'par' }), nLay: color({ do: 'node', k: 'lay' }), nOut: color({ do: 'node', k: 'out' }), autoColor: color({ do: 'auto' }), still: color({ do: 'still' }), lightbox: color({ do: 'light' }), console: () => setAsk({ k: 'console' }), palette: () => setAsk({ k: 'cmds' }), macro: () => E.recMacro(),
    ...Object.fromEntries((Object.keys(PAGE_ID) as Mode[]).filter((m) => PAGE_ID[m]).map((m) => [PAGE_ID[m], () => c.pickMode(m)])),
  }
  const menus: Menu[] = buildMenus(E)
  /** One line of the console: a menu command by name, an action by id, or a command with a value. */
  E.command = async (line: string): Promise<string> => {
    const [w, ...r] = line.split(/\s+/), rest = r.join(' '), name = line.toLowerCase().replace(/\.\.\.$/, '')
    if (name === 'help') return ['Type the name of any menu command, for example: Split Clip', 'Or an action: ' + KEY_ACTIONS.map((a) => a[0]).join(' '), 'go 10.5        move the playhead (seconds or timecode)', 'select 2       select clip number 2 of the main track', 'speed 150      speed of the selected clip in percent', 'set key value  a project setting, for example: set fps 25', 'get key        show a project setting', 'wait 2         wait two seconds', 'info           this project in numbers'].join('\n')
    if (w === 'go') { const s = secsOf(rest, fps); if (s === null) return 'Error: write a time, for example go 10.5'; c.seek(s); return tc(now()) }
    if (w === 'wait') { await new Promise((ok) => setTimeout(ok, Math.min(60, Math.max(0, +rest || 0)) * 1000)); return 'ok' }
    if (w === 'info') return `${p.name}: ${p.w} x ${p.h}, ${fps} fps, ${tc(total(p))}, ${p.clips.length} clips, ${p.texts.length} texts, ${p.overlays.length} overlays, ${p.audio.length} sounds`
    if (w === 'select' && rest) { const x = cur().clips[+rest - 1]; if (!x) return 'Error: there is no clip with that number'; c.setSel({ kind: 'clip', id: x.id }); return c.media[x.media]?.name || 'ok' }
    if (w === 'speed' && rest) { const v = parseFloat(rest), l = chosen(true); if (!(v >= 25 && v <= 400)) return 'Error: from 25 to 400'; if (!l.size) return 'Error: select a clip first'; E.speed(l, v / 100, false); return 'ok' }
    if (w === 'get') return rest in st ? `${rest} = ${JSON.stringify(st[rest])}` : 'Error: no setting with that name'
    if (w === 'set') { const k = r[0], v = r.slice(1).join(' '); if (!(k in st)) return 'Error: no setting with that name'; const was = st[k], n = typeof was === 'number' ? +v : typeof was === 'boolean' ? /^(1|true|on|yes)$/i.test(v) : v; if (typeof n === 'number' && !Number.isFinite(n)) return 'Error: a number is needed'; setPs({ [k]: n }); return `${k} = ${JSON.stringify(n)}` }
    if (run[line]) { run[line](); return 'ok' }
    const hit = flat(menus).filter((x) => x.item.l.toLowerCase().replace(/\.\.\.$/, '') === name)[0]; if (!hit) return `Error: "${line}" is not a command. Type help.`
    if (hit.item.off) return `Error: ${hit.item.why || 'not possible now'}`; hit.item.run?.(); return [...hit.path, hit.item.l].join(' > ')
  }

  // ── keyboard ──
  useEffect(() => { const e = document.activeElement as HTMLElement | null; if (e && !e.closest('[data-editor]')) e.blur() }, [])  // the card that opened the project must not keep the keys (Space plays)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (c.keysOpen || ask || sheet || e.defaultPrevented || document.querySelector('.fm-list')) return
      const el = e.target as HTMLElement, typing = el?.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]),textarea,select,[contenteditable="true"]'), combo = comboOf(e), mod = e.ctrlKey || e.metaKey
      if (typing && !(mod && !e.altKey && !/^[acvxz]$/.test(e.key.toLowerCase()) && combo !== 'ctrl+y' && combo !== 'ctrl+shift+z')) return
      if (el?.closest?.('button,[role=button],a') && (combo === 'space' || combo === 'enter') && el.matches(':focus-visible')) return  // the button itself answers
      if (!mod && !e.altKey && !e.shiftKey && /^[1-9]$/.test(e.key) && c.mcAt()) { e.preventDefault(); return c.switchAngle(+e.key - 1) }
      const id = actionsFor(c.keyMap, combo, mode).find((x) => run[x]); if (!id) return
      if (id === 'paste' && mod && e.key.toLowerCase() === 'v' && !e.altKey && !e.shiftKey) return  // the paste event below brings what other programs copied
      if (e.repeat && !/^(frame|sec|nudge|cut|zoom|undo|redo)/.test(id)) { e.preventDefault(); return }
      e.preventDefault(); run[id]()
    }
    const v = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement; if (c.keysOpen || ask || sheet || e.defaultPrevented || el?.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]),textarea,select,[contenteditable="true"]') || !e.clipboardData) return
      const files = [...e.clipboardData.files], text = e.clipboardData.getData('text/plain') || ''; e.preventDefault()
      if (kept() && (isMine(text) || !copied.marked || (!files.length && !text.trim()))) return pasteOwn()
      void import('../kit/clip').then(async (q) => { if (!(await q.pasteIn(E, { files, text }))) none('Copy something first.') })
    }
    window.addEventListener('keydown', k); window.addEventListener('paste', v); return () => { window.removeEventListener('keydown', k); window.removeEventListener('paste', v) }
  })
  // ── the selection follows the playhead, when asked ──
  const under = useMemo(() => { const s = starts(p); return p.clips.find((x, i) => c.t >= s[i] && c.t < s[i] + clipLen(x))?.id }, [p.clips, c.t])
  useEffect(() => { if (c.vw.follow && under && sel?.id !== under) c.setSel({ kind: 'clip', id: under }) }, [under, c.vw.follow])
  // ── a proxy setting or preference that the drawing code reads ──
  useEffect(() => { DRAW.k = { half: 0.5, quarter: 0.25 }[st.proxy as 'half'] || 1; DRAW.long = +st.fures ? Math.round((+st.fures * 16) / 9) : 0; DRAW.cache = st.fucache; clearFrames() }, [st.proxy, st.fures, st.fucache])
  useBus({ open: (a: [any, any]) => E.ask(a[0], a[1]) }); useMissing(E)
  // ── a connected control panel ──
  const knobs = useRef<(a: string, v: number, knob: boolean) => void>(() => {}), stick = useRef<Record<string, number>>({}), later = useRef<any>(0), pf = usePrefs()
  knobs.current = (a, v, knob) => {
    if (ask) return
    if (!knob) { run[a]?.(); return }
    if (a === 'scrub') return c.seek(v * total(cur())); if (a === 'tlzoom') return c.setZoom(6 * Math.pow(50, v))
    if (a === 'main') { const q = cur() as any, mix = q.mix || {}, n = { ...q, mix: { ...mix, m: { ...(mix.m || {}), g: +(v < 0.75 ? -60 + 80 * v : (v - 0.75) * 48).toFixed(1) } } }; c.live0.current ||= q; c.pRef.current = n; c.setP(n); clearTimeout(later.current); later.current = setTimeout(() => { c.commit(c.pRef.current, c.live0.current); c.live0.current = null }, 350); return }
    if (mode !== 'color') return; emit('color', { do: 'knob', k: [a, v] })
  }
  // a stick or trigger of a game controller moves a value for as long as it is held
  const pushes = useRef<(a: string, d: number) => void>(() => {})
  pushes.current = (a, d) => {
    if (ask) return
    if (a === 'scrub') return c.seek(Math.max(0, Math.min(total(cur()), now() + d * 12))); if (a === 'tlzoom') return c.zoomBy(Math.exp(d * 2.5))
    const g = ((cur() as any).mix?.m?.g ?? 0) as number, from = a === 'main' ? (g <= 0 ? (g + 60) / 80 : 0.75 + g / 48) : stick.current[a] ?? 0.5, v = Math.max(0, Math.min(1, from + d * 0.6)); stick.current[a] = v; knobs.current(a, v, true)
  }
  useEffect(() => (pf.midi ? startPads(() => pref('midimap') || {}, (a) => knobs.current(a, 1, false), (a, d) => pushes.current(a, d)) : undefined), [pf.midi])
  useEffect(() => (pf.midi ? startMidi(() => pref('midimap') || {}, (a, v, k) => knobs.current(a, v, k)) : undefined), [pf.midi])
  const others = mates.length > 1 || (p as any).fam
  useEffect(() => startWork(pid), [pid])
  // ── two fingers on a touch screen ──
  const fing = useRef(c), base = useRef(1); fing.current = c
  useEffect(() => touchZoom((k) => fing.current.zoomBy(k), () => fing.current.stageBox.current, (k, first) => { const q = fing.current; if (first) { const w = q.stageBox.current?.querySelector('[data-stage]')?.getBoundingClientRect().width || 0; base.current = q.pz === 'fit' ? (w * devicePixelRatio) / q.pRef.current.w : q.pz; return } const z = Math.max(0.05, Math.min(4, base.current * k)); q.setPz(q.pz === 'fit' && z <= base.current ? 'fit' : +z.toFixed(3)) }), [])
  useEffect(() => { void loadLib() }, [])  // names, ratings, takes and rights of the files: the Production windows need them on every page
  const here = useHere(pid, c.count.saves, c.count.loads); useEffect(() => { if (c.mob && (here.newer || here.others.length)) toast(tr(here.newer ? 'This project was changed in another window. Open it again to see the newer one.' : 'Also open in another window'), !here.newer) }, [!!here.newer, !!here.others.length])
  return <>
    {oldEngine && !seen && createPortal(<div role="alert" className="fresh-page fm-old"><span>{tr('Fulato Studio was updated. Close it and open it again before you edit, or new tools and settings are not saved.')}</span><button type="button" onClick={() => setSeen(true)}>{tr('OK')}</button></div>, document.body)}
    {c.mob ? c.slot && createPortal(<button className="nle-icon" aria-label={tr('Menu')} title={tr('Menu')} onClick={() => setSheet(true)}><svg viewBox="0 0 20 20" width="19" height="19" aria-hidden><path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg></button>, c.slot)
      : c.big !== 'cinema' && <MenuBar menus={menus} keyOf={keyOf} end={<><Others h={here} reload={c.readAgain} /><Chips p={p} ask={(k, arg) => setAsk({ k, arg })} />{others ? <span className="fm-tl"><small>{tr('Timeline')}</small><select aria-label={tr('Switch Timeline')} value={pid} onChange={(e) => void open(e.target.value)}>{(mates.some((x) => x.id === pid) ? mates : [{ id: pid, name: p.name }, ...mates]).map((x) => <option key={x.id} value={x.id}>{x.id === pid ? p.name : x.name}</option>)}</select></span> : null}</>} />}
    {sheet && <MenuSheet menus={menus} close={() => setSheet(false)} />}
    {ask && <Dialogs d={ask} E={E} close={() => setAsk(null)} />}{floats && <Suspense fallback={null}><Floats E={E} /></Suspense>}<BrandColors /><ColorVision /><Trainer E={E} />{rec && <Suspense fallback={null}><MacroBar E={E} /></Suspense>}{!E.phone && links && <Suspense fallback={null}><PhonePush E={E} /></Suspense>}{!E.phone && <Suspense fallback={null}><EvenNote E={E} /><AutoEar E={E} watch={watched} /></Suspense>}
    {box && createPortal(c.stageView(feed === 'dual'), box)}
    {c.vw.mon && <Suspense fallback={null}><Monitor close={() => setVw({ mon: false })} /></Suspense>}
  </>
}
const Monitor = lazy(() => import('../prod/Monitor'))
export { PAGE_NAMES, subOf }
