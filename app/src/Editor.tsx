import { createPortal } from 'react-dom'
import SourceView, { type PlaceHow } from './SourceView'
import { usedIn } from './studio/lib'
import { PageBar, Strip as PageStrip, type StripCtx } from './studio/Strip'
import { holdTime, isGap, noGaps } from './studio/kit/lock'
import { saw } from './studio/kit/macro'
import { useFloats } from './studio/kit/store'
import { Tree } from './studio/kit/tree'
import { HomeButton, BackTo } from './HomeButton'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronsRight, Gauge, LayoutGrid, SeparatorVertical, ListX, FoldHorizontal, ClipboardPaste, CopyPlus, Power, Paintbrush, PaintBucket, ArrowUpToLine,
  Flag, ListOrdered, AlignHorizontalJustifyStart, MousePointer2, Slice, ChevronsLeftRight, ArrowLeftRight, Columns2, Hand, UnfoldHorizontal, Copy,
  Download, FolderOpen, Share2, Loader2, Minus, Pause, Play, Plus, Redo2, Scissors, SkipBack, Trash2, Type, Undo2, XCircle, Captions, AudioLines, Crop,
  Activity, Rows3, CircleCheck, X, Clapperboard, SkipForward, StepBack, StepForward, Repeat, Magnet, Lock, Grid3x3, Blend, ArrowLeftToLine,
  ArrowRightToLine, Snowflake, Rewind, FlipHorizontal2, FlipVertical2, Mic, Link2, Unlink2, MoveHorizontal, Camera, Maximize, Scan as ScanIcon, RotateCw,
  SlidersHorizontal, ChevronRight, ZoomIn, ChevronLeft, Crosshair, Check, History as HistoryIcon, MoreHorizontal, FastForward, Upload,
  BetweenVerticalStart, Replace,
} from 'lucide-react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, mediaUrl, post, toast, useStore } from './api'
import { loadFonts } from './fonts'
import { Working } from './Working'
import { EDITION } from './edition'
import { LANGS } from './studio/langs'
import { glow, handsOff, idleFor, join, onLive, sameCut } from './studio/together'
import { scenesReady, useSceneLinks } from './studio/scenes'
import { creatorTab, CREATOR_TABS, isPro, keepPro, ProSwitch } from './studio/Creator'
import type { Graph } from './gfx/graph'
import { setView } from './studio/view'
import { swap, trim as trimCut } from './studio/cuts'
import { setDesk } from './sound/live'
import { RAWS } from './gfx/steps'
import { headOf, keepHead } from './studio/viewer'
import { Frame } from './studio/deliver/Frame'
import MenuHost, { subStyle } from './studio/menu/Host'
import KeysWin from './studio/menu/KeysWin'
import { keyLabel, loadKeys, saveKeys, type KeyMap } from './studio/menu/keys'
import { emit } from './studio/menu/bus'
import { HealthBox } from './studio/deliver/Health'
import { tr, useLang } from './studio/menu/i18n'
import { askName } from './studio/menu/ask'
import { PAGE_NAMES, VW0, type Vw } from './studio/menu/menus'
import { dropOf, timing } from './studio/prod/data'
import { all as allItems, bare, copy as copyItems, dress, duplicate as dupItems, find as findItem, ioOf, kept, paste as pasteItems, without } from './studio/menu/ops'
import { micOf, pref, setOf, usePrefs } from './studio/menu/prefs'
import { Load, busiest } from './studio/Load'
import {
  type Clip, type Ovl, type Txt, type Aud, type Media, type Project, type Mark, MARK_COLORS, type Sel, TF0, tfOf, type Cuttable, trimAt, headBy, cutAt,
  posAt, clipGeo, autoAdjust, toWav, SPEEDS, FPS, setRate, uid, err, clipLen, fmt, tc, type ToolKind, TOOLS, type Lane, type Flags, rowOf, rowFlags,
  setRowFlags, packRows, placeNew, FLAGS0, type Mode, Pages, type LTab, type ITab, type VSub, MODES, PAGE_IC, PAGE_H,
} from './edit/model'
import { phoneOnly, TOUCH, say, sendFile, aspectOf, isBig, PROXY } from './edit/files'
import { starts, total, followClips } from './edit/times'
import { actx, toSpeaker, startMeter, Scopes, VuMeter } from './edit/sound'
import type { Peek } from './edit/library'
import { Stage } from './edit/stage'
import { FREE_KEY, sameTrack, freeLen, freeAll, MarkerList, Timeline } from './edit/Timeline'
import { type AiState, capStyle, snapToBeats, beatMarks } from './edit/SmartTools'
import { isCut, isStab, isUp, needClip } from './edit/effects'
import { MediaBin } from './edit/MediaBin'
import type { AiOp } from './edit/AiTools'
import { RAIL, LeftPanel } from './edit/LeftPanel'
import { ATTR_GROUPS, type MenuItem, CtxMenu, Inspector } from './edit/Inspector'
import './studio/deliver/deliver.css'
export { CAP_STYLES, capStyle, DUB_LANGS } from './edit/SmartTools'
export { clipOpts, ovlDrawn, ovlOpts, ExportStage, forExport } from './edit/stage'
export { TemplateArt } from './edit/library'
export type { StudioTemplate } from './edit/library'
export { loudAt, stagePixels, startMeter, VuMeter } from './edit/sound'
export { seenEnd, starts, total } from './edit/times'
export { sendFile, pic, aspectOf, soundUrl } from './edit/files'
export { goTo, trimAt, headBy, startBy, cutAt, PRESETS, rowFlags, setRowFlags, FLAGS0, toWav, clipLen, kfCut, clipGeo, fmt, tc, uid, tfOf, OVERLAP, TF0, MARK_COLORS, TRANS } from './edit/model'
export type { Look, Trans, Clip, TF, KP, KF, Ovl, Txt, Aud, Voice, Lut, Media, Exp, Project, Mark, Sel, Adj, Lane, Flags, Mode, LTab } from './edit/model'
/** True while the media query matches (re-renders on change). */
function useMq(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => { const l = matchMedia(q); const f = () => setM(l.matches); l.addEventListener('change', f); return () => l.removeEventListener('change', f) }, [q])
  return m
}
/** Phone layout: a panel opens as a sheet from the bottom; on a computer it is just the panel. */
function MobSheet({ mob, open, close, title, children }: { mob: boolean; open: boolean; close: () => void; title: string; children: React.ReactNode }) {
  if (!mob) return <>{children}</>
  return <AnimatePresence>{open && <>
    <motion.div key="dim" className="fixed inset-0 z-[900] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
    <motion.div key="sheet" role="dialog" aria-label={title} className="nle-sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
      <div className="flex items-center h-11 px-3 shrink-0 border-b border-[var(--nle-line)]">
        <span className="flex-1 text-[14px] font-semibold">{title}</span>
        <button className="nle-icon" aria-label="Close" onClick={close}><X size={18} /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </motion.div></>}</AnimatePresence>
}

// ── editor ───────────────────────────────────────────────────────────────────
/** What the menus hide on each page (L left, R right, B bottom, T timeline, K its toolbar, V meters), and the page bar. */
type Hides = Partial<Record<Mode, Partial<Record<'L' | 'R' | 'B' | 'T' | 'K' | 'V' | 'MX' | 'DV', boolean>>>> & { bar?: { on: boolean } }
const stored = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? { ...d, ...v } : d } catch { return d } }
export default function Editor({ pid, onClose, onHome, onOpen, startTab = 'media' }: { pid: string; onClose: () => void; onHome?: () => void; onOpen?: (id: string) => void; startTab?: LTab }) {
  const [p, setP] = useState<Project | null>(null)
  const [media, setMedia] = useState<Record<string, Media>>({})
  const [proxyOn, setProxyOn] = useState(PROXY.on)
  PROXY.on = proxyOn; useEffect(() => { void loadFonts() }, [])
  PROXY.ready = useMemo(() => new Set(Object.entries(media).filter(([, m]) => m.proxy === 'ready').map(([k]) => k)), [media])
  PROXY.fix = useMemo(() => new Set(Object.entries(media).filter(([, m]) => (m.cv && !isBig(m)) || (m as any).hdr).map(([k]) => k)), [media])  // the same video with its missing color tags: always shown, else the browser guesses the colors
  const proxyMaking = Object.values(media).some((m) => m.proxy === 'making')
  const hasBig = Object.values(media).some((m) => !!m.proxy && isBig(m))
  const pf = usePrefs(); useLang(); useEffect(() => { if (actx) toSpeaker() }, [pf.spk])
  useEffect(() => { RAWS.clear(); for (const [k, m] of Object.entries(media)) if ((m as any).raw) RAWS.add(k) }, [media])
  const auto = pf.autoproxy !== false, noProxy = Object.entries(media).filter(([, m]) => m.proxy === 'none' && (proxyOn && auto || PROXY.fix.size && m.cv && !isBig(m))).map(([k]) => k).join(',')
  useEffect(() => {  // big videos added before proxies existed: make theirs now
    if (!noProxy) return
    noProxy.split(',').forEach((k) => post(`/api/video/studio/media/${k}/proxy?fmt=${pRef.current ? setOf(pRef.current).opt : '720'}`, {}).then((r) => setMedia((x) => ({ ...x, [k]: { ...x[k], proxy: r.proxy } }))).catch(() => {}))
  }, [noProxy])
  useEffect(() => {  // proxies being made: ask every few seconds until they are ready
    if (!proxyMaking) return
    const id = setInterval(() => { api(`/api/video/studio/projects/${pid}`).then((r) => setMedia((x) => ({ ...x, ...r.media }))).catch(() => {}) }, 4000)
    return () => clearInterval(id)
  }, [proxyMaking, pid])
  const [sel, setSelRaw] = useState<Sel>(null)
  /** more than one chosen item: hold Ctrl or Shift and click, or draw a box on the timeline */
  const [multi, setMulti] = useState<string[]>([])
  const setSel = useCallback((s: Sel) => { setSelRaw(s); setMulti((m) => (s && s.kind !== 'trans' && m.includes(s.id) ? m : m.length ? [] : m)) }, [])
  const [vw, setVwRaw] = useState<Vw>(() => stored('fulato.vw', VW0)), setVw = (v: Vw) => { setVwRaw(v); localStorage.setItem('fulato.vw', JSON.stringify(v)) }
  const [hides, setHidesRaw] = useState<Hides>(() => stored('fulato.hides', {})), setHides = (v: Hides) => { setHidesRaw(v); localStorage.setItem('fulato.hides', JSON.stringify(v)) }
  const [big, setBig] = useState<'' | 'enhanced' | 'cinema'>(''), [bypass, setBypass] = useState(false)
  const [burger, setBurger] = useState<HTMLElement | null>(null)
  /** playing one part: where it stops, and where the playhead goes then */
  const until = useRef<{ a: number; b: number; back?: number } | null>(null), vwRef = useRef(vw); vwRef.current = vw
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [zoom, setZoom] = useState(40)  // pixels per second
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const past = useRef<Project[]>([]); const future = useRef<Project[]>([]), tree = useRef(new Tree()), mixFar = useFloats((s) => s.l.some((x) => x.k === 'mixer')), scopeFar = useFloats((s) => s.l.some((x) => x.k === 'scopes'))
  const tRef = useRef(0); const pRef = useRef<Project | null>(null)
  const saveTimer = useRef<any>(null), holdRef = useRef(() => {})
  /** the project as it was last read or saved here, and the last AI change that is in it */
  const sync = useRef<{ base: Project | null; at: number }>({ base: null, at: 0 }), aiRun = useRef<Promise<any>>(Promise.resolve()), aiFrom = useRef<Project | null>(null), undoRef = useRef(() => {}), playRef = useRef(false)
  const evt = useStore((s) => s.studioEvt)
  const [ai, setAi] = useState<AiState>(null)
  const [beats, setBeats] = useState<{ media: string; bpm: number; beats: number[] } | null>(null)
  const [exCard, setExCard] = useState(false)  // the result card: only for an export seen running here
  useEffect(() => { if (p?.export?.status === 'running') setExCard(true) }, [p?.export?.status])
  const [tool, setTool] = useState<ToolKind>('select')
  const [box, setBox] = useState(false)  // the window with every tool
  const [loop, setLoop] = useState(false)
  const loopRef = useRef(false); loopRef.current = loop
  /** J/K/L shuttle: playback speed and direction (1 = normal play; other speeds show frames without sound) */
  const [shuttle, setShuttle] = useState(1)
  const shuttleRef = useRef(1); shuttleRef.current = shuttle
  const [keysOpen, setKeysOpen] = useState(false)
  const [keyMap, setKeyMap] = useState<KeyMap>(loadKeys)
  const setTlHs = (h: number) => { setTlH(h); localStorage.setItem('fulato.tlH', String(h)) }
  const [grid, setGrid] = useState(false)
  const [compare, setCompare] = useState(false)
  const [tlH, setTlH] = useState(() => Math.max(200, Math.min(640, +(localStorage.getItem('fulato.tlH') || 300))))
  const resizeTl = (e: React.PointerEvent) => {
    e.preventDefault(); const y0 = e.clientY, h0 = tlV
    const mv = (ev: PointerEvent) => setTlH(Math.max(200, Math.min(Math.round(innerHeight * 0.65), h0 + (y0 - ev.clientY))))
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setTlH((h) => { localStorage.setItem('fulato.tlH', String(h)); return h }) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const [pz, setPz] = useState<'fit' | number>('fit')
  const [snap, setSnap] = useState(true)
  const [posLock, setPosLock] = useState(false), posFrom = useRef<Project | null>(null)
  /** Dynamic trim: play from a cut, stop where the cut should be. */
  const [dyn, setDyn] = useState(false), dynAt = useRef<number | null>(null)
  // track lock / mute / hide are saved with the project; mute and hide also apply to the export
  const flags: Flags = { ...FLAGS0, ...(p?.tracks || {}) }
  const setFlags = (f: Flags) => { if (p) commit({ ...p, tracks: f }) }
  const [mode, setMode] = useState<Mode>('edit')
  useEffect(() => { if (p) setDesk(p.mix, [...p.clips, ...p.audio, ...p.overlays].map((x) => x.sfx), mode === 'audio') }, [p?.mix, p?.clips, p?.audio, p?.overlays, mode])
  const [pro, setPro0] = useState(isPro), creator = !pro
  const setPro = (v: boolean) => { keepPro(v); setPro0(v); setBig(''); setSheet(''); setMarkList(null); setBox(false); if (!v) { setMode('edit'); setTool('select') } }
  const [slot, setSlot] = useState<Record<string, HTMLElement | null>>({})
  const slotRef = useMemo(() => Object.fromEntries(['L', 'R', 'B', 'X', 'F', 'O', 'G', 'C', 'M', 'S'].map((k) => [k, (el: HTMLElement | null) => setSlot((x) => (x[k] === el ? x : { ...x, [k]: el }))])), [])
  const [pageH, setPageH] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem('fulato.pageH') || '{}') } catch { return {} } })
  const [vsub, setVsub] = useState<VSub>('basic')
  const [busy, setBusy] = useState('')
  useEffect(() => {  // a phone that turns its screen off stops the work
    if (!(busy || ai?.status === 'running') || !phoneOnly()) return
    let lock: any, over = false
    void (navigator as any).wakeLock?.request('screen').then((l: any) => { if (over) void l.release(); else lock = l }).catch(() => {})
    return () => { over = true; void lock?.release().catch(() => {}) }
  }, [!!busy, ai?.status])
  // a long job on the phone itself says how far it is
  useEffect(() => { const f = (e: Event) => setBusy((x) => (x ? (e as CustomEvent).detail : x)); window.addEventListener('nle-busy', f); return () => window.removeEventListener('nle-busy', f) }, [])
  const [scopes, setScopes] = useState(() => localStorage.getItem('nle.scopes') === '1')
  const [link, setLink] = useState(false)
  const [recOn, setRecOn] = useState(false), [arm, setArm] = useState<number | null>(null)  // arm: the sound track a recording goes to
  const recRef = useRef<{ r: MediaRecorder; chunks: Blob[]; at: number } | null>(null)
  const stageBox = useRef<HTMLElement>(null)
  const acts = useRef<{ trim?: (s: 'l' | 'r') => void }>({})
  const [ltab, setLtab] = useState<LTab>(startTab)
  const mob = useMq('(max-width: 899px)'), [winH, setWinH] = useState(innerHeight)
  useEffect(() => { const f = () => setWinH(innerHeight); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  const [sheet, setSheet] = useState<'' | 'left' | 'insp'>('')
  useEffect(() => { const f = () => { setLtab('cutout'); setSheet('left') }; window.addEventListener('nle-ai-open', f); return () => window.removeEventListener('nle-ai-open', f) }, [])
  const [peek, setPeek] = useState<Peek>(null)
  const [itab, setItab] = useState<ITab>('video'), [tryN, setTry] = useState(0), [count, setCount] = useState({ saves: 0, loads: 0 }), wrote = () => setCount((x) => ({ ...x, saves: x.saves + 1 }))
  pRef.current = p; playRef.current = playing
  setRate(p?.fps || 30, !!p && dropOf(p))

  useEffect(() => {
    api(`/api/video/studio/projects/${pid}`).then((r) => { const got = packRows({ ...r.project, overlays: r.project.overlays || [] }); sync.current = { base: got, at: r.project.ai_at || 0 }; if (!tryN) { tRef.current = headOf(pid, total(got)); setT(tRef.current) } setP(got); setMedia(r.media); setCount((x) => ({ ...x, loads: x.loads + 1 })); const n = [...usedIn(r.project)].filter((k) => r.media[k]?.lost).length; if (n) toast(`${n === 1 ? 'A file' : `${n} files`} of this project ${n === 1 ? 'is' : 'are'} missing. The Media page can find ${n === 1 ? 'it' : 'them'} again.`, false) }).catch(async (e) => {
      // a project with a password asks for it here
      if (/locked with a password/.test(String(e?.message))) { const { openLocked } = await import('./studio/prod/Key'); if (await openLocked(pid)) return setTry((x) => x + 1); return onClose() }
      err(e); onClose()
    })
  }, [pid, tryN])
  // the playhead stays where it was, also when the project is opened again
  useEffect(() => { if (playing || !pRef.current || insideOn) return; const id = setTimeout(() => keepHead(pid, tRef.current), 400); return () => clearTimeout(id) }, [t, playing, pid])
  useEffect(() => () => { if (pRef.current && !inside.current) keepHead(pid, tRef.current) }, [pid])
  useEffect(() => { if (evt && evt.project === pid) setP((x) => x && { ...x, export: evt.export }) }, [evt])
  // progress also by asking, while an export runs: live events go only to the project's owner and can drop with the connection
  const exportRuns = p?.export?.status === 'running'
  useEffect(() => {
    if (!exportRuns) return
    const id = setInterval(() => {
      api(`/api/video/studio/projects/${pid}`).then((r) => setP((x) => x && r.project?.export ? { ...x, export: r.project.export } : x)).catch(() => {})
    }, 3000)
    return () => clearInterval(id)
  }, [exportRuns, pid])

  /** Inside a compound clip: the timeline shows its own clips; the project around it is kept here. */
  const inside = useRef<{ outer: Project; id: string; orig: Clip[]; past: Project[]; future: Project[]; tree: Tree } | null>(null)
  const [insideOn, setInsideOn] = useState(false)
  /** What is saved: the project itself, or (inside a compound clip) the project with that clip's own clips put back. */
  const whole = (x: Project) => {
    const n = inside.current, q = n ? { ...n.outer, clips: n.outer.clips.map((y) => (y.id === n.id ? { ...y, sub: x.clips } : y)), prod: x.prod } : x
    return { ...q, aspect: aspectOf(q) }
  }
  /** Saves a version. When an AI app changed the project meanwhile, its change is taken in first, so neither side is lost. */
  const store = async (x: Project): Promise<any> => {
    for (let n = 0; ; n++) {
      try { const r = await post(`/api/video/studio/projects/${pid}`, { ...whole(x), seen: sync.current.at }); sync.current = { ...sync.current, base: x }; return r }
      catch (e: any) { if (n > 4 || !/changed by an AI app/i.test(String(e?.message))) throw e; x = await takeAi() }
    }
  }
  const takeAi = (): Promise<Project> => (aiRun.current = aiRun.current.catch(() => {}).then(async () => {
    const r = await api(`/api/video/studio/projects/${pid}`); await handsOff()
    const cur = pRef.current!, theirs: Project = packRows({ ...r.project, overlays: r.project.overlays || [] }), at = r.project.ai_at || 0, n = inside.current
    setMedia((x) => ({ ...x, ...r.media }))
    if (n) { n.past.push(n.outer); n.outer = theirs; sync.current = { ...sync.current, at }; return cur }  // inside a compound clip: the project around it is renewed
    const next = join(sync.current.base, cur, theirs)
    sync.current = { base: theirs, at }
    if (sameCut(cur, next)) return cur
    past.current.push(cur); if (past.current.length > 100) past.current.shift(); future.current = []; tree.current.add(cur, next); aiFrom.current = cur
    pRef.current = next; setP(next)
    if (next !== theirs) persist(next)
    return next
  }))
  useEffect(() => {
    const off = onLive((m) => {
      if (m.type !== 'studio_edit' || m.project !== pid || !pRef.current || (m.at || 0) <= sync.current.at) return
      void takeAi().then((x) => { if (m.by === 'You') return  // by hand, from a panel: the playhead stays where the person looks
        const ids = m.ids || []; glow(ids)
        const i = x.clips.findIndex((c) => ids.includes(c.id)), row: any = [...x.texts, ...x.overlays, ...x.audio, ...(x.adjust || [])].find((y) => ids.includes(y.id))
        if (!playRef.current && idleFor(6000) && ids.length) { tRef.current = Math.max(0, Math.min((i >= 0 ? starts(x)[i] : row?.start ?? tRef.current) + 0.05, total(x))); setT(tRef.current) } }).catch(() => {})
    })
    const back = () => { if (aiFrom.current && past.current.at(-1) === aiFrom.current) undoRef.current(); else toast('You changed something after that. Use Undo or the History menu to go back step by step.', false) }
    const hold = () => holdRef.current()  // an AI app starts to work: stop playing and keep what the person did last
    window.addEventListener('fulato-ai-undo', back); window.addEventListener('fulato-hold', hold); return () => { off(); window.removeEventListener('fulato-ai-undo', back); window.removeEventListener('fulato-hold', hold) }
  }, [pid])
  useSceneLinks(pid, p, (mid) => (media[mid]?.kind === 'video' ? media[mid].duration : 1e9))
  const persist = useCallback((next: Project) => {
    setSaved('unsaved')
    clearTimeout(saveTimer.current)
    if (pref('live') === false) return  // Preferences > Project Save and Load: only Save Project writes it
    saveTimer.current = setTimeout(async () => {
      setSaved('saving')
      try {
        const r = await store(next)
        setP((cur) => (cur ? { ...cur, export: r.project.export } : cur)); setSaved('saved'); wrote()
      } catch (e) { err(e); setSaved('unsaved') }
    }, 700)
  }, [pid])
  /** Every finished change goes through here: undo history + autosave. */
  const commit = useCallback((next: Project, before?: Project, force = false, placed = false) => {
    const prev = before || pRef.current
    // Picture Lock: clips and overlays keep their order and length, everything else stays free
    if (!force && prev?.prod?.lock && next.prod?.lock && (prev.clips !== next.clips || prev.overlays !== next.overlays) && timing(prev) !== timing(next)) { toast('The picture is locked, so cuts and lengths stay as they are. Unlock it in Production > Cut Stages and Versions.', false); pRef.current = prev; setP(prev); return }
    if (prev) { next = placeNew(prev, placed ? next : followClips(prev, next));  // placed: the caller has already moved titles and sounds
      past.current.push(prev); if (past.current.length > 100) past.current.shift(); saw(prev, next, tRef.current) }
    tree.current.add(prev, next)
    future.current = []
    setP(next); persist(next)
  }, [persist])
  const before0 = useRef<Project | null>(null)
  // Project Settings > Transcription: the words of new clips are found in the background, so subtitles come at once
  const heard = useRef(new Set<string>()), talk = p && setOf(p).trauto && !phoneOnly() ? [...new Set(p.clips.map((c) => c.media))].filter((k) => media[k]?.kind === 'video' && media[k].has_audio).join(',') : ''
  useEffect(() => { for (const k of talk ? talk.split(',') : []) if (!heard.current.has(k)) { heard.current.add(k); const s = setOf(pRef.current!); post(`/api/video/studio/media/${k}/words`, { lang: s.trlang, engine: s.treng }).catch(() => {}) } }, [talk])
  // the Deliver page's settings and presets are not steps of the edit: they stay as they are
  const withDlv = (x: Project): Project => ({ ...x, dlv: p?.dlv })
  const undo = () => { const q = past.current.pop(), x = q && withDlv(q); if (x && p) { future.current.push(p); tree.current.at(x); setP(x); persist(x) } }
  undoRef.current = undo
  const redo = () => { const q = future.current.pop(), x = q && withDlv(q); if (x && p) { past.current.push(p); tree.current.at(x); setP(x); persist(x) } }
  /** A change of the main track. In Track-Locked mode the rest keeps its time. */
  const hold = (next: Project, before?: Project) => { const from = before || pRef.current; if (vw.tl === 'lock' && from && from.clips !== next.clips) commit(holdTime(from, next, media), before, false, true); else commit(next, before) }

  const seek = (v: number) => { tRef.current = Math.max(0, Math.min(v, p ? total(p) : 0)); setT(tRef.current) }

  // split / delete / duplicate on the selection (or the clip under the playhead)
  const split = (s: Sel = sel, now = tRef.current) => {
    if (!p) return
    if (link) {  // track linkage: cut every track under the playhead
      const q = splitAll(p, now, media)
      if (q === p) return toast('Move the playhead inside a clip to split it.', false)
      return commit(q)
    }
    if (s?.kind === 'text') {
      const x = p.texts.find((y) => y.id === s.id); if (!x || now <= x.start + 0.1 || now >= x.start + x.dur - 0.1) return
      return commit({ ...p, texts: p.texts.flatMap((y) => y.id !== x.id ? [y] : [{ ...y, dur: now - y.start, ...cutAt(y, now - y.start, true) }, { ...y, id: uid(), start: now, dur: y.start + y.dur - now, ...cutAt(y, now - y.start, false) }]) })
    }
    if (s?.kind === 'audio') {
      const a = p.audio.find((y) => y.id === s.id); if (!a) return
      const cut = a.in + (now - a.start); if (cut <= a.in + 0.1 || cut >= a.out - 0.1) return
      return commit({ ...p, audio: p.audio.flatMap((y) => y.id !== a.id ? [y] : [{ ...y, out: cut, ...cutAt(y, cut - a.in, true) }, { ...y, id: uid(), start: now, in: cut, ...cutAt(y, cut - a.in, false) }]) })
    }
    if (s?.kind === 'adjust') {
      const j = (p.adjust || []).find((y) => y.id === s.id); if (!j || now <= j.start + 0.1 || now >= j.start + j.dur - 0.1) return
      return commit({ ...p, adjust: (p.adjust || []).flatMap((y) => y.id !== j.id ? [y] : [{ ...y, dur: now - j.start }, { ...y, id: uid(), start: now, dur: j.start + j.dur - now, ...cutAt(y as { gfx?: Graph; dur: number }, now - j.start, false) }]) })
    }
    if (s?.kind === 'overlay') {
      const o = p.overlays.find((y) => y.id === s.id); if (!o || now <= o.start + 0.1 || now >= o.start + o.dur - 0.1) return
      const isV = media[o.media]?.kind === 'video', d = now - o.start
      return commit({ ...p, overlays: p.overlays.flatMap((y) => y.id !== o.id ? [y] : [{ ...y, dur: d, ...cutAt(y, d, true) }, { ...y, id: uid(), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in, ...cutAt(y, d, false) }]) })
    }
    const st = starts(p)
    const i = p.clips.findIndex((c, k) => now > st[k] + 0.05 && now < st[k] + clipLen(c) - 0.05)
    if (i < 0) return toast('Move the playhead inside a clip to split it.', false)
    const c = p.clips[i], local = now - st[i], cut = c.in + local * c.speed
    const clips = [...p.clips]; clips.splice(i, 1, { ...c, out: cut, ...cutAt(c, local, true) }, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) })
    commit({ ...p, clips }); setSel({ kind: 'clip', id: clips[i + 1].id })
  }
  /** Everything chosen: the selection, the others chosen with it, and what is linked with them. */
  const ids = useMemo(() => {
    const s = new Set(multi); if (sel && sel.kind !== 'trans') s.add(sel.id)
    if (!p || !s.size || !vw.linksel) return s
    const l = allItems(p), lk = new Set(l.filter((i) => s.has(i.x.id) && i.x.lk).map((i) => i.x.lk)); if (lk.size) for (const i of l) if (i.x.lk && lk.has(i.x.lk)) s.add(i.x.id)
    return s
  }, [p, sel, multi, vw.linksel])
  /** Ctrl+click adds or takes away one item; Shift+click takes everything on that track up to it. */
  const pickMore = (s: NonNullable<Sel>, range: boolean) => {
    if (!p) return
    const has = new Set(multi); if (sel && sel.kind !== 'trans') has.add(sel.id)
    const from = sel && sel.kind !== 'trans' ? findItem(p, sel.id) : undefined, to = findItem(p, s.id)
    if (range && from && to && from.kind === to.kind && from.row === to.row) { const a = Math.min(from.start, to.start), b = Math.max(from.end, to.end); for (const i of allItems(p)) if (i.kind === to.kind && i.row === to.row && i.start >= a - 0.001 && i.end <= b + 0.001) has.add(i.x.id); return setMulti([...has]) }
    if (has.has(s.id)) { has.delete(s.id); const rest = [...has]; if (sel?.id === s.id) { const n = rest.length ? findItem(p, rest[0]) : undefined; setSelRaw(n ? { kind: n.kind, id: n.x.id } : null) } setMulti(rest.length > 1 ? rest : []); return }
    has.add(s.id); setSelRaw(s); setMulti([...has])
  }
  const pickBox = (l: string[]) => { const n = p && l.length ? findItem(p, l[0]) : undefined; setSelRaw(n ? { kind: n.kind, id: n.x.id } : null); setMulti(l.length > 1 ? l : []) }
  const remove = () => {
    if (!p || !sel) return
    if (sel.kind === 'trans') { commit({ ...p, clips: p.clips.map((c) => (c.id === sel.id ? { ...c, trans: { kind: 'none', dur: 0.5 } } : c)) }); setSel(null); return }
    hold(without(p, ids)); setSel(null)
  }
  const duplicate = () => { if (!p || !ids.size) return; const [n, l] = dupItems(p, ids); commit(n); const f = findItem(n, l[0]); if (f) setSelRaw({ kind: f.kind, id: f.x.id }); setMulti(l.length > 1 ? l : []) }
  // clipboard and right-click menu
  const attrs = useRef<Partial<Clip> | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const copySel = () => (p ? copyItems(p, ids, media) > 0 : false)
  const cutSel = () => { if (copySel()) remove() }
  const paste = () => { if (!p) return; const r = pasteItems(p, tRef.current, sel?.kind === 'clip' ? sel.id : ''); if (!r) return; setMedia((x) => ({ ...kept()!.media, ...x })); commit(r[0]); const f = findItem(r[0], r[1][0]); if (f) setSelRaw({ kind: f.kind, id: f.x.id }); setMulti(r[1].length > 1 ? r[1] : []) }
  const mapClip = (c: Clip, f: (y: Clip) => Clip) => { const cur = pRef.current!; commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? f(y) : y)) }) }
  const copyAttrs = (c: Clip) => {
    const a: Partial<Clip> = {}
    for (const [, keys] of ATTR_GROUPS) for (const k of keys) (a as any)[k] = (c as any)[k]
    attrs.current = a; toast('Attributes copied')
  }
  /** Paste copied attributes: every group, or only one (color, effects, mask...), onto one clip or every clip. */
  const [presets, setPresets] = useState<{ name: string; a: Partial<Clip> }[]>(() => { try { return JSON.parse(localStorage.getItem('studio.clipPresets') || '[]') } catch { return [] } })
  const keepPresets = (x: { name: string; a: Partial<Clip> }[]) => { localStorage.setItem('studio.clipPresets', JSON.stringify(x)); setPresets(x) }
  /** Clip preset: a clip's settings (color, effects, mask, animation, transform, sound, speed) kept under a name, for any clip later. */
  const savePreset = async (c: Clip) => {
    const name = await askName('Name for this preset', `Preset ${presets.length + 1}`); if (!name) return
    const a: Partial<Clip> = {}
    for (const [, keys] of ATTR_GROUPS) for (const k of keys) if ((c as any)[k] !== undefined) (a as any)[k] = JSON.parse(JSON.stringify((c as any)[k]))
    keepPresets([{ name, a }, ...presets.filter((x) => x.name !== name)].slice(0, 60)); toast(`Preset "${name}" saved`)
  }
  const pasteAttrs = (c: Clip | null, group = '', from?: Partial<Clip>, label = 'Attributes') => {
    const a = from || attrs.current, cur = pRef.current
    if (!a || !cur) return
    const keys = group ? ATTR_GROUPS.find(([g]) => g === group)?.[1] || [] : ATTR_GROUPS.flatMap(([, k]) => k)
    const put = (y: Clip): Clip => {
      const o: any = { ...y }
      for (const k of keys) { if (k === 'speed' && (y.ramp || media[y.media]?.kind === 'image' || (from && (a as any).speed === undefined))) continue; o[k] = (a as any)[k] }
      return o
    }
    commit({ ...cur, clips: cur.clips.map((y) => (!c || y.id === c.id ? put(y) : y)) })
    toast(from ? (c ? `${label} applied` : `${label} applied to ${cur.clips.length} clips`) : c ? 'Attributes pasted' : `Attributes pasted to ${cur.clips.length} clips`)
  }
  /** Compound clip: clips next to each other rendered into one video; the originals are kept for Break apart. */
  const compound = async (c: Clip, n: number) => {
    const cur = pRef.current; if (!cur) return
    const i = cur.clips.findIndex((y) => y.id === c.id), group = cur.clips.slice(i, i + n)
    if (!group.length) return
    setBusy(n > 1 ? 'Making the compound clip…' : 'Rendering the clip…')
    try {
      await store(cur)  // the server renders what is saved
      const r = await post(`/api/video/studio/projects/${pid}/compound`, { ids: group.map((y) => y.id) })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m }))
      const now = pRef.current!, j = now.clips.findIndex((y) => y.id === c.id)
      if (j < 0) return
      const one: Clip = { id: uid(), media: id, in: 0, out: m.duration, speed: 1, volume: 1, fit: 'cover', trans: group[0].trans, sub: group }
      commit({ ...now, clips: [...now.clips.slice(0, j), one, ...now.clips.slice(j + group.length)] }); setSel({ kind: 'clip', id: one.id })
      toast(group.length > 1 ? `${group.length} clips joined into one` : 'Rendered in place. Decompose in Place brings the original back.')
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** Open a compound clip: its own clips on the timeline, to change them; Done renders it again. */
  const openCompound = (c: Clip) => {
    const cur = pRef.current; if (!cur || !c.sub?.length || inside.current) return
    clearTimeout(saveTimer.current)
    inside.current = { outer: cur, id: c.id, orig: c.sub, past: past.current, future: future.current, tree: tree.current }
    past.current = []; future.current = []; tree.current = new Tree()
    setP({ ...cur, clips: c.sub, texts: [], audio: [], overlays: [], adjust: [], cover: null }); setSel(null); setInsideOn(true); tRef.current = 0; setT(0)
  }
  const closeCompound = async (keep: boolean) => {
    const n = inside.current, cur = pRef.current; if (!n || !cur) return
    clearTimeout(saveTimer.current)
    const host = n.outer.clips.find((y) => y.id === n.id)
    const back = () => {
      inside.current = null; setInsideOn(false); past.current = n.past; future.current = n.future; tree.current = n.tree
      setSel(host ? { kind: 'clip', id: host.id } : null)
    }
    if (!keep || !host || JSON.stringify(cur.clips) === JSON.stringify(n.orig)) {  // nothing changed (or Discard): the project as it was
      back(); setP(n.outer); persist(n.outer); return
    }
    if (!cur.clips.length) return toast('A compound clip needs at least one clip. Add one, or choose Discard.', false)
    setBusy('Rendering the compound clip again…')
    try {
      await store(cur)
      const r = await post(`/api/video/studio/projects/${pid}/compound`, { inside: n.id })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m }))
      const next = { ...n.outer, clips: n.outer.clips.map((y) => (y.id === n.id ? { ...y, media: id, in: 0, out: m.duration, sub: cur.clips, orig: '', ramp: null } : y)) }
      back(); setP(n.outer); pRef.current = n.outer; commit(next, n.outer)
      toast('Compound clip updated')
    } catch (e) { err(e) } finally { setBusy('') }
  }
  const breakApart = (c: Clip) => {
    const cur = pRef.current; if (!cur || !c.sub?.length) return
    const j = cur.clips.findIndex((y) => y.id === c.id)
    commit({ ...cur, clips: [...cur.clips.slice(0, j), ...c.sub.map((y, k) => (k === 0 ? { ...y, trans: c.trans } : y)), ...cur.clips.slice(j + 1)] })
    toast('Compound clip broken apart')
  }
  /** Replace clip: new picture or video in the same place, same length and settings (like CapCut). */
  const replaceClip = (c: Clip, mid: string) => {
    const m = media[mid]; if (!m) return
    const len = (c.out - c.in) / c.speed
    mapClip(c, (y) => m.kind === 'image' ? { ...y, media: mid, in: 0, out: len, speed: 1, orig: '', ramp: null }
      : { ...y, media: mid, in: 0, out: Math.min(m.duration, len * y.speed), orig: '', ramp: null })
    toast(m.kind === 'video' && m.duration < len * c.speed ? 'Clip replaced (the new video is shorter, so the clip is shorter too)' : 'Clip replaced')
  }
  const detachAudio = (c: Clip) => {
    if (!p) return
    const i = p.clips.findIndex((y) => y.id === c.id), st = starts(p)
    commit({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, volume: 0 } : y)),
      audio: [...p.audio, { id: uid(), media: c.media, start: st[i], in: c.in, out: c.out, volume: c.volume || 1, denoise: c.denoise }] })
    toast('Sound moved to its own audio track')
  }
  /** motion tracking: a text or overlay follows an object (what is under it) or a face in the video clip below it */
  const trackItem = async (kind: 'text' | 'overlay', id: string, face: boolean) => {
    const cur = pRef.current; if (!cur) return
    const it: Txt | Ovl | undefined = kind === 'text' ? cur.texts.find((y) => y.id === id) : (cur.overlays || []).find((y) => y.id === id)
    if (!it) return
    const st = starts(cur), i = cur.clips.findIndex((c, k) => it.start >= st[k] - 0.001 && it.start < st[k] + clipLen(c) - 0.05)
    const c = cur.clips[i], m = c && media[c.media]
    if (!c || m?.kind !== 'video' || !m.w) return toast('Put it over a video clip on V1 first: tracking follows things in the video.', false)
    const end = Math.min(it.start + it.dur, st[i] + clipLen(c)), l0 = it.start - st[i], g = clipGeo(c, m, cur.w, cur.h)
    const [cx, cy] = it.path ? posAt(it, it.start) : [it.x, it.y]
    const om = kind === 'overlay' ? media[(it as Ovl).media] : undefined
    const bw = kind === 'overlay' ? (it as Ovl).w * 0.8 : 0.12 * Math.min(cur.w, cur.h) / cur.w
    const bh = kind === 'overlay' && om?.w ? (it as Ovl).w * 0.8 * (om.h / om.w) * (cur.w / cur.h) : 0.12 * Math.min(cur.w, cur.h) / cur.h
    const [u0, v0] = g.toMedia(cx - bw / 2, cy - bh / 2, l0), [u1, v1] = g.toMedia(cx + bw / 2, cy + bh / 2, l0)
    const box = [Math.min(u0, u1), Math.min(v0, v1), Math.abs(u1 - u0), Math.abs(v1 - v0)].map((q) => Math.max(0, Math.min(1, q)))
    if (!face && (box[2] < 0.005 || box[3] < 0.005)) return toast('Move it onto the picture first.', false)
    setBusy(face ? 'Following the face…' : 'Following the object…')
    try {
      const r = await post('/api/video/studio/track', { media: c.media, from: c.in + l0 * c.speed, to: c.in + (end - st[i]) * c.speed, box, face })
      const pts = (r.pts as [number, number, number][]).map(([mt, u, v]) => { const local = (mt - c.in) / c.speed; return [st[i] + local - it.start, ...g.toFrame(u, v, local)] as [number, number, number] })
      const dx = cx - pts[0][1], dy = cy - pts[0][2]  // it keeps its place relative to what it follows
      const path = pts.map(([t, x, y]) => [+t.toFixed(3), +(x + dx).toFixed(4), +(y + dy).toFixed(4)] as [number, number, number])
      const now = pRef.current!
      commit(kind === 'text' ? { ...now, texts: now.texts.map((y) => (y.id === id ? { ...y, path } : y)) } : { ...now, overlays: now.overlays.map((y) => (y.id === id ? { ...y, path } : y)) })
      toast(r.lost > 0.2 ? 'Tracked, but it lost sight of it for a while. Check the result.' : face ? 'It follows the face now' : 'It follows the object now', r.lost <= 0.2)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** multicam: angles lined up by their sound, put in as one clip that shows the first angle */
  const makeMulticam = async (ids: string[]) => {
    setBusy('Lining up the angles by sound…')
    try {
      const r = await post('/api/video/studio/multicam', { media: ids })
      const angles = (r.angles as { media: string; off: number; sure: number }[])
      addMedia(ids[0], media[ids[0]], { mc: { angles: angles.map(({ media: m, off }) => ({ media: m, off })), a: 0 } })
      const weak = angles.filter((x) => x.sure < 0.2).map((x) => angles.indexOf(x) + 1)
      toast(weak.length ? `Multicam added. Angle ${weak.join(', ')} may not match: its sound is too different.` : `Multicam added: ${angles.length} angles. ${say(`Press 1-${angles.length} to switch at the playhead.`, 'Select it and open Edit to switch angles at the playhead.')}`, !weak.length)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** the multicam clip under the playhead */
  const mcAt = () => {
    const cur = pRef.current; if (!cur) return null
    const st = starts(cur), now = tRef.current
    const i = cur.clips.findIndex((c, k) => !!c.mc && now >= st[k] - 0.001 && now < st[k] + clipLen(c) - 0.001)
    return i < 0 ? null : { i, st: st[i] }
  }
  /** show another angle from the playhead to the end of this part (cuts there, same moment in the other angle) */
  const switchAngle = (b: number) => {
    const cur = pRef.current, hit = mcAt()
    if (!cur || !hit) return toast('Put the playhead on a multicam clip.', false)
    const c = cur.clips[hit.i], mc = c.mc!, A = mc.angles[b]
    if (!A || b === mc.a) return
    const local = tRef.current - hit.st, cut = c.in + local * c.speed
    const shift = mc.angles[mc.a].off - A.off, nin = cut + shift, nout = Math.min(c.out + shift, media[A.media]?.duration ?? 0)
    if (nin < 0 || nout - nin < 0.1) return toast(`Angle ${b + 1} has no picture at this point.`, false)
    const right: Clip = { ...c, ...(local < 0.05 ? {} : cutAt(c, local, false)), id: uid(), media: A.media, in: +nin.toFixed(3), out: +nout.toFixed(3), mc: { ...mc, a: b }, kf: undefined, orig: undefined, ramp: undefined, trans: undefined }
    const clips = [...cur.clips]
    if (local < 0.05) clips.splice(hit.i, 1, { ...right, id: c.id, trans: c.trans, kf: c.kf })
    else if (c.out - cut < 0.1) return
    else clips.splice(hit.i, 1, { ...c, out: +cut.toFixed(3), ...cutAt(c, local, true) }, right)
    commit({ ...cur, clips }); toast(`Angle ${b + 1}`)
  }
  /** another project rendered into one clip (a nested sequence), put in at the playhead */
  const nestProject = async (src: string, name: string) => {
    setBusy(`Making “${name}” into a clip…`)
    try {
      const r = await post(`/api/video/studio/projects/${pid}/nest`, { source: src })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m })); addMedia(id, m as Media, { seq: r.seq })
      toast(`“${name}” added as a clip`)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** make a nested clip again from its project, after that project was changed */
  const renest = async (c: Clip) => {
    if (!c.seq) return
    setBusy('Updating from the project…')
    try {
      const r = await post(`/api/video/studio/projects/${pid}/nest`, { source: c.seq.id })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m }))
      const d = (m as Media).duration
      mapClip(c, (y) => ({ ...y, media: id, seq: r.seq, in: Math.min(y.in, Math.max(0, d - 0.1)), out: Math.min(Math.max(y.out, y.in + 0.1), d) }))
      toast('Clip updated from the project')
    } catch (e) { err(e) } finally { setBusy('') }
  }
  const rampClip = async (c: Clip, name: string | null) => {
    if (!name) { if (c.ramp && c.orig) mapClip(c, (y) => ({ ...y, media: c.orig!, orig: '', in: c.ramp!.in, out: c.ramp!.out, ramp: null })); return }
    const base = c.ramp && c.orig ? { media: c.orig, in: c.ramp.in, out: c.ramp.out } : { media: c.media, in: c.in, out: c.out }
    if (media[base.media]?.kind !== 'video') return toast('Curve speed works on video clips.', false)
    const smooth = name.startsWith('smooth-')
    if (smooth && base.out - base.in > 20.05) return toast('Smooth slow motion works on up to 20 seconds. Split the clip first.', false)
    const got = await derive(base.media, smooth ? name : `ramp-${name}`, base.in, smooth ? 'Making new in-between frames…' : 'Changing the speed…', base.out); if (!got) return
    mapClip(c, (y) => ({ ...y, media: got[0], in: 0, out: got[1].duration, speed: 1, orig: base.media, ramp: { name, in: base.in, out: base.out }, kf: undefined }))
    toast(smooth ? `Smooth slow motion: ${name.slice(7)}× slower` : 'Curve speed applied')
  }
  const menuItems = (): MenuItem[] => {
    if (!p || !sel) return []
    const common: MenuItem[] = [
      { label: 'Copy', kbd: 'Ctrl+C', run: copySel }, { label: 'Cut', kbd: 'Ctrl+X', run: cutSel },
      { label: 'Paste', kbd: 'Ctrl+V', run: paste, dis: !kept() }, { label: 'Duplicate', kbd: 'Ctrl+D', run: duplicate },
      { label: 'Delete', kbd: 'Del', run: remove }, '-', { label: 'Split', kbd: 'S', run: () => split() },
    ]
    const lane = sel.kind === 'clip' || sel.kind === 'trans' ? 'V' : sel.kind === 'text' ? 'T' : sel.kind === 'overlay' || sel.kind === 'adjust' ? 'O' : 'A'
    const it = [...p.texts, ...(p.overlays || []), ...(p.adjust || []), ...p.audio].find((y) => y.id === sel.id), row = it && lane !== 'V' ? rowOf(it) : 0
    const locked = rowFlags(flags, lane as Lane, row).lock
    const lock: MenuItem = { label: locked ? 'Unlock track' : 'Lock track', run: () => setFlags(setRowFlags(flags, lane as Lane, row, { lock: !locked })) }
    if (sel.kind !== 'clip') return sel.kind === 'trans' ? [{ label: 'Remove transition', kbd: 'Del', run: remove }] : [...common, '-', lock]
    const c = p.clips.find((y) => y.id === sel.id); if (!c) return common
    const m = media[c.media], vid = m?.kind === 'video'
    return [
      ...common, '-',
      { label: 'Copy attributes', kbd: 'Ctrl+Alt+C', run: () => copyAttrs(c) },
      { label: 'Paste attributes', kbd: 'Ctrl+Alt+V', dis: !attrs.current, sub: [
        { label: 'All attributes', run: () => pasteAttrs(c) }, '-',
        ...ATTR_GROUPS.map(([g]) => ({ label: g, run: () => pasteAttrs(c, g) })), '-',
        { label: 'All attributes to every clip', run: () => pasteAttrs(null) }] },
      { label: 'Save settings as preset', run: () => savePreset(c) },
      { label: 'Apply preset', dis: !presets.length, sub: [
        ...presets.map((x) => ({ label: x.name, run: () => pasteAttrs(c, '', x.a, `Preset "${x.name}"`) })), '-',
        { label: 'To every clip', sub: presets.map((x) => ({ label: x.name, run: () => pasteAttrs(null, '', x.a, `Preset "${x.name}"`) })) },
        { label: 'Delete a preset', sub: presets.map((x) => ({ label: x.name, run: () => { keepPresets(presets.filter((y) => y.name !== x.name)); toast(`Preset "${x.name}" deleted`) } })) }] },
      { label: 'Replace clip', dis: !Object.values(media).some((x) => x.kind !== 'audio'), sub: (() => {
        const list = Object.entries(media).filter(([id, x]) => x.kind !== 'audio' && id !== c.media).slice(-24).reverse()
        return list.length ? list.map(([id, x]) => ({ label: `${x.kind === 'image' ? '🖼' : '🎬'} ${x.name.length > 34 ? x.name.slice(0, 33) + '…' : x.name}`, run: () => replaceClip(c, id) }))
          : [{ label: 'Add another picture or video first', dis: true }]
      })() },
      ...(c.sub?.length ? [{ label: 'Edit compound clip', run: () => openCompound(c), dis: !!busy || insideOn }] as MenuItem[] : []),
      c.sub?.length ? { label: 'Break apart compound clip', run: () => breakApart(c), dis: !!busy }
        : { label: 'Create compound clip', dis: !!busy || p.clips.indexOf(c) >= p.clips.length - 1, sub: (() => {
          const left = p.clips.length - 1 - p.clips.indexOf(c)
          return [...[1, 2, 3, 4].filter((k) => k < left).map((k) => ({ label: `This and the next ${k === 1 ? 'clip' : `${k} clips`}`, run: () => compound(c, k + 1) })),
            { label: `This and all ${left} clips after it`, run: () => compound(c, left + 1) }]
        })() }, '-',
      { label: 'Speed', sub: SPEEDS.map((v) => ({ label: `${v}×`, run: () => mapClip(c, (y) => ({ ...y, speed: v })), on: c.speed === v })) },
      { label: 'Freeze frame', run: freeze, dis: !vid }, { label: 'Reverse', run: reverse, dis: !vid },
      { label: 'Mirror', run: mirror }, { label: 'Rotate 90°', run: () => mapClip(c, (y) => ({ ...y, tf: { ...tfOf(y), r: (tfOf(y).r + 90) % 360 } })) },
      { label: 'Crop', run: crop }, '-',
      { label: isCut(m) ? 'Restore background' : 'Remove background', run: () => cutBg(c, !isCut(m)), dis: !!busy || (!vid && m?.kind !== 'image') },
      { label: isStab(m) ? 'Undo stabilize' : 'Stabilize', run: () => stabilize(c, !isStab(m)), dis: !!busy || (!vid && !isStab(m)) },
      { label: 'Separate audio', run: () => detachAudio(c), dis: !vid || !m?.has_audio || c.volume === 0 || c.speed !== 1 || !!c.ramp }, '-',
      { label: 'Reset color', run: () => mapClip(c, (y) => ({ ...y, look: undefined })), dis: !c.look },
      { label: 'Reset transform', run: () => mapClip(c, (y) => ({ ...y, tf: { ...TF0, key: tfOf(y).key, keyStrength: tfOf(y).keyStrength }, kf: undefined })) },
      { label: c.off ? 'Activate clip' : 'Deactivate clip', run: () => mapClip(c, (y) => ({ ...y, off: !y.off })) }, lock,
    ]
  }
  const addOverlay = (mid: string, m: Media) => {
    if (!p) return
    const o: Ovl = { id: uid(), media: mid, start: tRef.current, dur: m.kind === 'video' ? Math.min(m.duration, 5) : pref<number>('still') || 3, in: 0, x: 0.5, y: 0.3, w: 0.4,
      opacity: 1, round: false, anim: 'pop', volume: 0, key: '', keyStrength: 0.15 }
    commit({ ...p, overlays: [...p.overlays, o] }); setSel({ kind: 'overlay', id: o.id })
  }
  const [srcFrom, setSrcFrom] = useState(0), openSource = (id: string, at = 0) => { setPlaying(false); setSrcFrom(at); setSource(id) }
  const [source, setSource] = useState('')  // the file open in the source viewer
  /** Put a marked part of a file into the timeline, in one of seven ways. */
  const placePart = (mid: string, a: number, b: number, how: PlaceHow): boolean => {
    const m = media[mid], q = pRef.current
    if (!m || !q) return false
    const now = tRef.current
    if (m.kind === 'audio') { const x: Aud = { id: uid(), media: mid, start: now, in: a, out: b, volume: 1 }; commit({ ...q, audio: [...q.audio, x] }); setSel({ kind: 'audio', id: x.id }); return true }
    if (how === 'top') {
      const o: Ovl = { id: uid(), media: mid, start: now, dur: b - a, in: a, x: 0.5, y: 0.3, w: 0.4, opacity: 1, round: false, anim: 'pop', volume: 0, key: '', keyStrength: 0.15 }
      commit({ ...q, overlays: [...q.overlays, o] }); setSel({ kind: 'overlay', id: o.id }); return true
    }
    let nc: Clip = { id: uid(), media: mid, in: a, out: b, speed: 1, volume: 1, ...newFit(q, m) }
    if (how === 'insert') { addMedia(mid, m, { in: a, out: b }); return true }
    const st = starts(q), i = q.clips.findIndex((c, k) => now >= st[k] - 0.01 && now < st[k] + clipLen(c) - 0.01), under = q.clips[i]
    let clips: Clip[]
    if (how === 'append') clips = [...q.clips, nc]
    else if (how === 'overwrite') {
      const end = now + clipLen(nc), part = (c: Clip, x: number, y: number): Clip[] => y - x < 0.05 ? [] : [{ ...c, id: x > 0 ? uid() : c.id, in: c.in + x * c.speed, out: c.in + y * c.speed, trans: x > 0 ? undefined : c.trans, ...cutAt({ ...c, ...cutAt(c, y, true) }, x, false) }]
      const before = q.clips.flatMap((c, k) => part(c, 0, Math.min(clipLen(c), now - st[k])))
      const after = q.clips.flatMap((c, k) => part(c, Math.max(0, end - st[k]), clipLen(c)))
      clips = [...before, nc, ...after]
    } else {
      if (!under) { toast('Move the playhead onto a clip to replace it.', false); return false }
      const want = clipLen(under)
      if (how === 'fit') {
        const sp = (b - a) / want
        if (sp < 0.25 || sp > 4) { toast('That part is too long or too short to fit: the speed can go from 0.25x to 4x.', false); return false }
        nc = { ...nc, speed: +sp.toFixed(4) }
      } else if (how === 'replace') {
        if (m.duration < want - 0.05) { toast(`That file is shorter than the clip (${fmt(m.duration)}). Try Fit to fill.`, false); return false }
        const from = Math.min(a, Math.max(0, m.duration - want)); nc = { ...nc, in: from, out: Math.min(m.duration, from + want) }
      }
      nc = { ...nc, trans: under.trans, volume: under.volume, fit: under.fit, tf: under.tf }
      clips = q.clips.map((c) => (c.id === under.id ? nc : c))
    }
    commit({ ...q, clips }); setSel({ kind: 'clip', id: nc.id }); return true
  }
  const [markList, setMarkList] = useState<{ x: number; y: number; focus?: string } | null>(null)
  /** M: a marker at the playhead (or open the one already there). */
  const addMark = () => {
    const cur = pRef.current; if (!cur) return
    const at = tRef.current, ms = cur.marks || []
    const near = ms.find((m) => Math.abs(m.t - at) < 0.05)
    if (near) return openMarks(near.id)
    const m: Mark = { id: uid(), t: +at.toFixed(3), name: `Marker ${ms.length + 1}`, color: MARK_COLORS[0][0] }
    commit({ ...cur, marks: [...ms, m].sort((a, b) => a.t - b.t) }); toast(`Marker added at ${tc(at).slice(0, 8)}`)
  }
  /** Shift+M: the next marker; Ctrl+Shift+M: the one before. */
  const jumpMark = (dir: 1 | -1) => {
    const ms = [...(pRef.current?.marks || [])].sort((a, b) => a.t - b.t), at = tRef.current
    const m = dir > 0 ? ms.find((x) => x.t > at + 0.01) : [...ms].reverse().find((x) => x.t < at - 0.01)
    if (m) { setPlaying(false); seek(m.t) } else toast(ms.length ? (dir > 0 ? 'No marker after the playhead' : 'No marker before the playhead') : say('No markers yet: press M to add one', 'No markers yet: tap the flag to add one'), false)
  }
  const openMarks = (focus?: string) => {
    const r = document.querySelector('[data-marks-btn]')?.getBoundingClientRect()
    setMarkList({ x: r ? r.left : 8, y: r ? r.top : innerHeight / 2, focus })
  }
  const addText = () => {
    if (!p) return
    const x: Txt = { id: uid(), text: 'Your text', start: tRef.current, dur: 3, x: 0.5, y: 0.3, size: 80, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true }
    commit({ ...p, texts: [...p.texts, x] }); setSel({ kind: 'text', id: x.id })
  }
  const addMedia = (mid: string, m: Media, extra?: Partial<Clip>) => {
    if (!p) return
    if (m.kind === 'audio') commit({ ...p, audio: [...p.audio, { id: uid(), media: mid, start: tRef.current, in: 0, out: m.duration, volume: 1 }] })
    else {  // video / picture: in at the playhead (cuts the clip there if needed)
      const nc: Clip = { id: uid(), media: mid, in: 0, out: m.kind === 'image' ? pref<number>('still') || 3 : m.duration, speed: 1, volume: 1, ...newFit(p, m), ...extra }
      const st = starts(p), now = tRef.current, clips = [...p.clips]
      const i = p.clips.findIndex((c, k) => now > st[k] + 0.05 && now < st[k] + clipLen(c) - 0.05)
      if (i >= 0) {
        const c = p.clips[i], local = now - st[i], cut = c.in + local * c.speed
        clips.splice(i, 1, { ...c, out: cut, ...cutAt(c, local, true) }, nc, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) })
      } else {
        const k = p.clips.findIndex((_, j) => st[j] >= now - 0.05)
        clips.splice(k < 0 ? clips.length : k, 0, nc)
      }
      hold({ ...p, clips }); setSel({ kind: 'clip', id: nc.id })
    }
  }

  // smart tools run on the PC; their answer is applied here as one undoable change
  const applyAi = (tool: string, r: any, args: Record<string, any>) => {
    const cur = pRef.current
    if (!cur) return
    if (tool === 'captions') {
      const st = args.limits ? subStyle(setOf(cur)) as any : capStyle(args.style || 'words')
      const caps: Txt[] = r.captions.map((c: any) => ({ id: uid(), text: c.text, start: c.start, dur: c.dur, x: 0.5, y: args.pos ?? 0.78, size: 64, color: '#ffffff',
        bg: '', font: 'bold', anim: 'pop', stroke: true, ...st, cap: true }))
      commit({ ...cur, texts: [...cur.texts.filter((x) => !x.cap), ...caps] })
      toast(caps.length ? `${caps.length} captions added` : 'No speech found', !!caps.length)
    } else if (tool === 'reframe') {
      commit({ ...cur, clips: cur.clips.map((c) => (r.focus[c.id] ? { ...c, ...r.focus[c.id] } : c)) })
      toast('Reframed: the subject stays in the picture')
    } else if (tool === 'beats') {
      setBeats(r)
      const [next, moved] = snapToBeats(cur, media, beatMarks(cur, r))
      if (moved) commit(next)
      toast(moved ? `${moved} cuts moved onto the beat (${Math.round(r.bpm)} BPM)` : `Beat found (${Math.round(r.bpm)} BPM). The cuts were already on it.`)
    }
  }
  const runAi = async (tool: string, args: Record<string, any>) => {
    try {
      clearTimeout(saveTimer.current)
      if (pRef.current) await store(pRef.current)
      if (tool === 'captions' && pRef.current) { const s = setOf(pRef.current); args = { engine: s.treng, ...args, lang: args.lang || s.trlang, ...(args.limits ? { chars: s.subchars, lines: s.sublines, least: s.submin, gap: s.subgap / (pRef.current.fps || FPS) } : {}) } }
      const r = await post(`/api/video/studio/projects/${pid}/ai`, { tool, ...args }); setAi(r.ai)
      const poll = async () => {
        try {
          const s = (await api(`/api/video/studio/projects/${pid}/ai`)).ai
          setAi(s)
          if (s.status === 'running') return void setTimeout(poll, 900)
          if (s.status === 'done') applyAi(tool, s.result, args)
          if (s.status === 'error') err(s.error)
          setTimeout(() => setAi((x) => (x?.status === 'running' ? x : null)), 400)
        } catch (e) { err(e); setAi(null) }
      }
      setTimeout(poll, 700)
    } catch (e) { err(e) }
  }

  // edits of the free items (texts, overlays, adjustment layers, sounds) and moves of the playhead
  const freeSel = () => {
    const cur = pRef.current; if (!cur || !sel || sel.kind === 'clip' || sel.kind === 'trans') return null
    const key = FREE_KEY[sel.kind], x = ((cur as any)[key] || []).find((y: any) => y.id === sel.id)
    return x ? { cur, key, x, start: x.start as number, end: x.start + freeLen(x) } : null
  }
  const more = {
    /** Pull the end (or the start) of the selected item to the playhead, as far as its file goes. */
    extend: () => {
      const cur = pRef.current, now = tRef.current; if (!cur) return
      if (sel?.kind === 'clip') {
        const i = cur.clips.findIndex((c) => c.id === sel.id), c = cur.clips[i], end = c ? starts(cur)[i] + clipLen(c) : 0
        if (!c || now <= end + 0.02) return toast('Put the playhead after the end of the clip first.', false)
        const top = media[c.media]?.kind === 'video' ? media[c.media].duration : 3600, out = Math.min(top, c.out + (now - end) * c.speed)
        if (out - c.out < 0.02) return toast('This clip has no more footage after its end.', false)
        return mapClip(c, (y) => ({ ...y, out: +out.toFixed(3) }))
      }
      const s = freeSel(); if (!s) return toast('Select an item first.', false)
      const { x, key } = s, m = x.media ? media[x.media] : undefined, timed = !!m && m.kind !== 'image'
      if (now >= s.start - 0.02 && now <= s.end + 0.02) return toast('Put the playhead before or after the item first.', false)
      let y: any
      if (now > s.end) { const d = Math.min(now - s.end, timed ? m!.duration - (key === 'audio' ? x.out : x.in + x.dur) : 1e9); if (d < 0.02) return toast('There is no more of this file after its end.', false)
        y = key === 'audio' ? { ...x, out: x.out + d } : { ...x, dur: x.dur + d } }
      else { const d = Math.min(s.start - now, timed ? x.in : 1e9); if (d < 0.02) return toast('There is no more of this file before its start.', false)
        y = key === 'audio' ? { ...x, in: x.in - d, start: x.start - d } : { ...x, dur: x.dur + d, start: x.start - d, ...(timed ? { in: x.in - d } : {}) } }
      commit({ ...cur, [key]: (cur as any)[key].map((o: any) => (o.id === x.id ? y : o)) })
    },
    /** Delete, and move what comes later on the same track up to close the gap. */
    ripple: () => {
      const s = freeSel(); if (!s) return remove()  // the main track always closes its gaps
      const len = s.end - s.start, row = rowOf(s.x), next: any = { ...s.cur }
      for (const k of sameTrack(s.key)) next[k] = ((s.cur as any)[k] || []).filter((o: any) => o.id !== s.x.id).map((o: any) => (rowOf(o) === row && o.start >= s.end - 0.02 ? { ...o, start: Math.max(0, o.start - len) } : o))
      commit(next); setSel(null)
    },
    gaps: () => {
      const s = freeSel(); if (!s) { const q = pRef.current; if (q?.clips.some(isGap)) { commit(noGaps(q)); return toast('Gaps closed') } return toast('There are no gaps on the main track. Select a text, overlay or sound to close the gaps of its track.', false) }
      const row = rowOf(s.x), l = sameTrack(s.key).flatMap((k) => ((s.cur as any)[k] || []).filter((o: any) => rowOf(o) === row)).sort((a: any, z: any) => a.start - z.start)
      const at: Record<string, number> = {}; let end = -1
      for (const o of l) { at[o.id] = end >= 0 && o.start > end ? end : o.start; end = Math.max(end, at[o.id] + freeLen(o)) }
      if (l.every((o: any) => at[o.id] === o.start)) return toast('No gaps on this track.')
      const next: any = { ...s.cur }; for (const k of sameTrack(s.key)) next[k] = ((s.cur as any)[k] || []).map((o: any) => (at[o.id] === undefined ? o : { ...o, start: at[o.id] }))
      commit(next); toast('Gaps closed')
    },
    nudge: (dir: 1 | -1) => {
      const s = freeSel(); if (!s) return toast('Select a text, overlay or sound to move it by one frame.', false)
      commit({ ...s.cur, [s.key]: (s.cur as any)[s.key].map((o: any) => (o.id === s.x.id ? { ...o, start: Math.max(0, +(o.start + dir / FPS).toFixed(4)) } : o)) })
    },
    cut: (dir: 1 | -1) => {
      const cur = pRef.current; if (!cur) return
      const st = starts(cur), pts = [0, total(cur), ...cur.clips.flatMap((c, i) => [st[i], st[i] + clipLen(c)]), ...freeAll(cur).flatMap(([, o]) => [o.start, o.start + freeLen(o)])], now = tRef.current
      const to = dir > 0 ? Math.min(...pts.filter((v) => v > now + 0.01)) : Math.max(...pts.filter((v) => v < now - 0.01))
      if (Number.isFinite(to)) { setPlaying(false); seek(to) }
    },
    /** What the playhead is on: the clip first, then overlays, texts and sounds, one after another. */
    pick: () => {
      const cur = pRef.current, now = tRef.current; if (!cur) return
      const st = starts(cur), i = cur.clips.findIndex((c, k) => now >= st[k] - 0.001 && now < st[k] + clipLen(c)), l: NonNullable<Sel>[] = i >= 0 ? [{ kind: 'clip', id: cur.clips[i].id }] : []
      for (const [kind, o] of freeAll(cur)) if (now >= o.start - 0.001 && now < o.start + freeLen(o)) l.push({ kind, id: o.id } as NonNullable<Sel>)
      if (!l.length) return toast('Nothing at the playhead.', false)
      setSel(l[(l.findIndex((x) => x.id === sel?.id) + 1) % l.length])
    },
    splitAll: () => { const cur = pRef.current; if (!cur) return; const n = splitAll(cur, tRef.current, media); if (n === cur) toast('Move the playhead inside an item first.', false); else commit(n) },
  }
  const swapSel = (dir: 1 | -1) => { if (posLock) return toast(tr('Position Lock is on, so nothing moves. Switch it off in the Timeline menu.'), false); const cur = pRef.current; if (!cur || sel?.kind !== 'clip') return toast('Select a clip on the main track first.', false); const n = swap(cur, sel.id, dir); if (typeof n === 'string') toast(n, false); else commit(n) }
  useEffect(() => {
    const cur = pRef.current; if (!dyn || !cur) return
    if (playing) { const st = starts(cur), l = st.map((x, i) => ({ i, t: x })).slice(1), b = l.length ? l.reduce((x, y) => (Math.abs(y.t - tRef.current) < Math.abs(x.t - tRef.current) ? y : x)) : null; dynAt.current = b && Math.abs(b.t - tRef.current) < 3 ? b.i : null; if (dynAt.current === null) toast('There is no cut near the playhead to trim.', false); return }
    const i = dynAt.current; dynAt.current = null; if (i === null || !cur.clips[i]) return
    const d = tRef.current - starts(cur)[i]; if (Math.abs(d) < 0.02) return
    const n = trimCut(cur, media, i, 'roll', d), moved = starts(n)[i] - starts(cur)[i]; if (Math.abs(moved) < 0.01) return toast('There is no more footage on that side.', false)
    commit(n); toast(`Cut moved ${moved > 0 ? '+' : ''}${moved.toFixed(2)} s`)
  }, [playing])
  const toggleDyn = () => { dynAt.current = null; setDyn(!dyn); toast(dyn ? 'Dynamic trim off' : 'Dynamic trim on: put the playhead near a cut, play, and stop where the cut should be') }

  // playback clock
  useEffect(() => {
    if (!playing || !p) return
    let raf = 0, last = performance.now()
    const end = total(p)
    if (tRef.current >= end - 0.05 && shuttleRef.current > 0) tRef.current = 0
    let late = 0
    const tick = (now: number) => {
      const d = (now - last) / 1000; last = now
      if (d > 0.2 && document.visibilityState === 'visible') { if (vwRef.current.stopDrop && ++late > 1) { setPlaying(false); return toast('Playback stopped: this PC dropped frames here. Try a lower Timeline Proxy Resolution.', false) } } else if (d < 0.05) late = 0
      tRef.current += (vwRef.current.skip ? d : Math.min(d, 1 / FPS)) * shuttleRef.current
      const u = until.current, io = !u && loopRef.current && pRef.current ? ioOf(pRef.current) : null
      if (u && tRef.current >= u.b) { if (loopRef.current) tRef.current = u.a; else { until.current = null; tRef.current = u.back ?? u.b; setPlaying(false) } }
      else if (io && tRef.current >= io[1]) tRef.current = io[0]
      else if (tRef.current >= end) { if (loopRef.current && end > 0) tRef.current = 0; else { tRef.current = end; setPlaying(false) } }
      if (tRef.current <= 0 && shuttleRef.current < 0) { tRef.current = 0; setPlaying(false) }
      setT(tRef.current)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])
  useEffect(() => { if (!playing) until.current = null }, [playing])
  const shown = useMemo(() => (p && bypass ? bare(p) : p), [p, bypass])

  if (!p) return <div className="nle fixed inset-0 z-[60] grid place-items-center"><Loader2 className="animate-spin text-slate-400" /></div>
  const dur = total(p)
  const ex = p.export || {}
  const exporting = ex.status === 'running'
  /** The time the selected item covers (export only the selection). */
  const selSpan = (): [number, number] | null => {
    if (!sel) return null
    if (sel.kind === 'clip') { const i = p.clips.findIndex((y) => y.id === sel.id), c = p.clips[i]; if (!c) return null; const a = starts(p)[i]; return [a, a + (c.out - c.in) / c.speed] }
    const x: any = sel.kind === 'text' ? p.texts.find((y) => y.id === sel.id) : sel.kind === 'audio' ? p.audio.find((y) => y.id === sel.id)
      : sel.kind === 'overlay' ? p.overlays.find((y) => y.id === sel.id) : sel.kind === 'adjust' ? (p.adjust || []).find((y) => y.id === sel.id) : null
    return x ? [x.start, x.start + (x.dur ?? x.out - x.in)] : null
  }
  holdRef.current = () => { setPlaying(false); if (saved === 'unsaved' && pRef.current) void saveNow().catch(() => {}) }
  const saveNow = async () => { clearTimeout(saveTimer.current); await store(pRef.current!); if (await scenesReady()) await takeAi(); setSaved('saved'); wrote() }  // changed scenes are in their clips before anything is rendered
  const doExport = async (quality: string, range?: [number, number], opts?: ExpOpts, shapes?: string[]) => {
    clearTimeout(saveTimer.current)
    try {
      await saveNow(); await aiRun.current.catch(() => {})
      const r = await post(`/api/video/studio/projects/${pid}/${shapes && shapes.length ? 'versions' : 'export'}`, { quality, opts, aspects: shapes, ...(range ? { range: [+range[0].toFixed(3), +Math.min(range[1], dur).toFixed(3)] } : {}) }); setP((o) => ({ ...(o || p), export: r.export })); setExCard(true)
    } catch (e) { err(e) }
  }
  const exactPreview = async () => {
    const w = window.open('', '_blank')
    try {
      await saveNow()
      const r = await post(`/api/video/studio/projects/${pid}/preview`, {})
      if (w) w.location.href = r.url; else window.open(r.url, '_blank')
    } catch (e) { w?.close(); err(e) }
  }

  const aspect = aspectOf(p)
  const playToggle = () => { startMeter(); setShuttle(1); until.current = null; setPlaying((v) => !v) }
  /** Plays from a to b and stops there (or goes on from a again while Loop is on). */
  const playSpan = (a: number, b: number, back?: number) => { if (b - a < 0.02) return; startMeter(); setShuttle(1); tRef.current = a; setT(a); until.current = { a, b, back }; setPlaying(true) }
  const hide: Record<string, boolean> = { ...(creator ? { R: !sel && !mob } : hides[mode] || {}), ...(big ? { L: true, R: true } : {}), ...(big === 'cinema' ? { B: true, T: true, V: true } : {}) }, cinema = big === 'cinema'
  // the small mixer beside the timeline, and the second viewer: shown by themselves only where there is room
  const mixOn = pro && !mob && !big && (mode === 'edit' ? !!hides.edit?.MX : mode === 'cut' && (hides.cut?.MX ?? innerWidth >= 1500)), dualOn = pro && !mob && !big && (mode === 'edit' || mode === 'effects') && (hides[mode]?.DV ?? innerWidth >= 1600)
  const poolProps = { media, setMedia, onAdd: addMedia, onOverlay: addOverlay, onText: addText, onSource: (id: string) => openSource(id), pid }
  const tear = { scopes: () => <Scopes box={stageBox} t={t} playing={playing} />, pool: () => <MediaBin {...poolProps} />, viewer: () => stageView(true), mixer: slotRef.M }
  const setPanel = (k: string, v: boolean) => { setBig(''); setHides({ ...hides, [mode]: { ...(hides[mode] || {}), [k]: v } }) }
  const stripC: StripCtx = { mode, hide, setHide: setPanel, ltab, setLtab, mixer: mixOn, setMixer: (v) => setPanel('MX', v) }
  const safe = vw.title || vw.action || vw.app, setSafe = (v: boolean) => setVw({ ...vw, title: v, action: v, app: v })
  const undress = (f: (n: Project, b?: Project) => void) => (n: Project, b?: Project) => (bypass ? f(dress(n, pRef.current!), b && dress(b, pRef.current!)) : f(n, b))
  /** The picture again, for a second window: no sound, nothing to drag. */
  const stageView = (dual: boolean) => <div className="fm-feed-in"><Stage p={shown!} media={media} t={t} playing={playing && shuttle === 1} sel={null} setSel={() => {}} setP={() => {}} commit={() => {}} pz="fit" flags={flags} second />
    {dual && <footer><b>{p.name}</b><span className="tc">{tc(t)} / {tc(total(p))}</span></footer>}</div>
  /** J (dir -1) and L (dir 1): start playing that way, or go faster (1x, 2x, 4x, 8x); K stops. */
  const shuttleGo = (dir: 1 | -1) => {
    startMeter()
    const cur = playing ? shuttleRef.current : 0
    const next = Math.sign(cur) === dir ? Math.min(8, Math.abs(cur) * 2) * dir : dir
    setShuttle(next); setPlaying(true)
  }
  const pickMode = (m: Mode) => { if (creator && m !== 'edit') { keepPro(true); setPro0(true); toast('This page is part of Pro Mode, which is on now. The switch at the top brings you back.') } setMode(m); setBig(''); setSheet(''); if (m === 'audio') setLtab('audio'); if (m === 'cut') setLtab('media') }
  /** pages with their own bottom part take the timeline's place */
  const own = mode === 'media' || mode === 'effects' || mode === 'color', classic = mode === 'edit' || mode === 'cut'
  // the timeline gives way on a low screen, so the viewer above keeps its buttons
  const tlV = Math.max(180, Math.min(tlH, winH - (hide.B || (mode !== 'cut' && mode !== 'audio') ? 450 : mode === 'cut' ? 560 : 620)))
  const botH = Math.min(pageH[mode] || PAGE_H[mode] || 360, Math.round(winH * 0.68))
  const resizePage = (e: React.PointerEvent) => {
    e.preventDefault(); const y0 = e.clientY; let h = botH
    const mv = (ev: PointerEvent) => { h = Math.max(200, Math.min(Math.round(innerHeight * 0.68), botH + y0 - ev.clientY)); setPageH((x) => ({ ...x, [mode]: h })) }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); localStorage.setItem('fulato.pageH', JSON.stringify({ ...pageH, [mode]: h })) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  /** The selected clip, or the one under the playhead. */
  const pickClip = () => {
    const st = starts(p)
    let i = sel?.kind === 'clip' || sel?.kind === 'trans' ? p.clips.findIndex((c) => c.id === sel.id) : -1
    if (i < 0) i = p.clips.findIndex((c, k) => tRef.current >= st[k] && tRef.current < st[k] + clipLen(c))
    return i < 0 ? null : p.clips[i]
  }
  /** Delete left (Q) / right (W): trim the selected item (or the clip under the playhead) up to the playhead. */
  const trimTo = (side: 'l' | 'r') => {
    const now = tRef.current, inside = 'Move the playhead inside the item first.'
    if (sel?.kind === 'text') {
      const x = p.texts.find((y) => y.id === sel.id); if (!x || now <= x.start + 0.05 || now >= x.start + x.dur - 0.05) return toast(inside, false)
      return commit({ ...p, texts: p.texts.map((y) => (y.id !== x.id ? y : side === 'l' ? { ...y, ...headBy(y, now - x.start), start: now, dur: x.start + x.dur - now } : { ...y, dur: now - x.start })) })
    }
    if (sel?.kind === 'adjust') {
      const j = (p.adjust || []).find((y) => y.id === sel.id); if (!j || now <= j.start + 0.05 || now >= j.start + j.dur - 0.05) return toast(inside, false)
      return commit({ ...p, adjust: (p.adjust || []).map((y) => (y.id !== j.id ? y : side === 'l' ? { ...y, ...headBy(y as Cuttable, now - j.start), start: now, dur: j.start + j.dur - now } : { ...y, dur: now - j.start })) })
    }
    if (sel?.kind === 'overlay') {
      const o = p.overlays.find((y) => y.id === sel.id); if (!o || now <= o.start + 0.05 || now >= o.start + o.dur - 0.05) return toast(inside, false)
      const d = now - o.start, isV = media[o.media]?.kind === 'video'
      return commit({ ...p, overlays: p.overlays.map((y) => (y.id !== o.id ? y : side === 'l' ? { ...y, ...headBy(y, d), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in } : { ...y, dur: d })) })
    }
    if (sel?.kind === 'audio') {
      const a = p.audio.find((y) => y.id === sel.id); if (!a) return
      const cut = a.in + now - a.start; if (cut <= a.in + 0.05 || cut >= a.out - 0.05) return toast(inside, false)
      return commit({ ...p, audio: p.audio.map((y) => (y.id !== a.id ? y : side === 'l' ? { ...y, ...headBy(y as Cuttable, now - a.start), in: cut, start: now } : { ...y, out: cut })) })
    }
    const st = starts(p), i = p.clips.findIndex((c, k) => now > st[k] + 0.02 && now < st[k] + clipLen(c) - 0.02)
    if (i < 0) return toast('Move the playhead inside a clip first.', false)
    const c = p.clips[i], local = now - st[i], cut = c.in + local * c.speed
    hold({ ...p, clips: p.clips.map((y) => (y.id !== c.id ? y : side === 'l' ? { ...y, in: cut, ...trimAt(y, local, false) } : { ...y, out: cut, ...trimAt(y, local, true) })) })
    if (side === 'l' && vw.tl !== 'lock') seek(st[i])
    setSel({ kind: 'clip', id: c.id })
  }
  acts.current.trim = trimTo
  const derive = async (mid: string, op: string, at: number, label: string, to = 0) => {
    setBusy(label)
    try { const r = await post('/api/video/studio/derive', { media: mid, op, at, to }); const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m })); return [id, m as Media] as [string, Media] }
    catch (e) { err(e); return null } finally { setBusy('') }
  }
  const openCut = () => {
    if (sel?.kind === 'overlay') { setItab('video'); return setSheet('insp') }
    const c = pickClip(); if (!c) return noClip()
    setSel({ kind: 'clip', id: c.id }); setItab('video'); setVsub('cutout'); setSheet('insp')
  }
  const noClip = () => toast('Select a clip or move the playhead onto one.', false)
  const freeze = async () => {
    const c = pickClip(); if (!c) return noClip()
    const st = starts(p), i = p.clips.indexOf(c), local = Math.max(0, Math.min(clipLen(c) - 0.01, tRef.current - st[i]))
    const got = await derive(c.media, 'freeze', c.in + local * c.speed, 'Making a freeze frame…'); if (!got) return
    const cur = pRef.current!, k = cur.clips.findIndex((y) => y.id === c.id); if (k < 0) return
    const still: Clip = { id: uid(), media: got[0], in: 0, out: 2, speed: 1, volume: 1, fit: c.fit, look: c.look, tf: c.tf, fx: c.fx, fy: c.fy }
    const clips = [...cur.clips]
    if (local > 0.05 && local < clipLen(c) - 0.05) {
      const cut = c.in + local * c.speed
      clips.splice(k, 1, { ...c, out: cut, ...cutAt(c, local, true) }, still, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) })
    } else clips.splice(local <= 0.05 ? k : k + 1, 0, still)
    commit({ ...cur, clips }); setSel({ kind: 'clip', id: still.id }); toast('Freeze frame added (2 s)')
  }
  const reverse = async () => {
    const c = pickClip(); if (!c) return noClip()
    if (media[c.media]?.kind !== 'video') return toast('Only video clips can be reversed.', false)
    const got = await derive(c.media, 'reverse', 0, 'Reversing the clip…'); if (!got) return
    const D = got[1].duration, cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id !== c.id ? y : { ...y, media: got[0], in: Math.max(0, D - y.out), out: Math.max(Math.max(0, D - y.out) + 0.1, Math.min(D, D - y.in)), orig: '' })) })
    toast('Clip reversed')
  }
  const stabilize = async (c: Clip, on: boolean) => {
    if (!on) { const cur = pRef.current!; if (c.orig) commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: c.orig!, orig: '' } : y)) }); return }
    if (media[c.media]?.kind !== 'video' || isCut(media[c.media])) return toast(isCut(media[c.media]) ? 'Turn off Auto remove background first, then stabilise.' : 'Only video clips can be stabilised.', false)
    const got = await derive(c.media, 'stabilize', 0, 'Stabilising… this can take a minute'); if (!got) return
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: got[0], orig: c.orig || c.media } : y)) }); toast('Clip stabilised')
  }
  /** Remove flicker, motion blur, face retouch: a new copy of the clip made on this PC (the original is kept for "Back to the original"). */
  const fixClip = async (op: string) => {
    const c = pickClip(); if (!c) return noClip()
    if (op === 'off') { if (c.orig) { mapClip(c, (y) => ({ ...y, media: c.orig!, orig: '' })); toast('Back to the original clip') } return }
    const m = media[c.media], fam = op.replace(/-.*/, '')
    if (!m || m.kind === 'audio' || (m.kind === 'image' && fam !== 'retouch')) return toast(fam === 'retouch' ? 'Pick a video or picture clip.' : 'Pick a video clip.', false)
    if (isCut(m)) return toast('Turn off Remove background first, then try again.', false)
    // the same fix again (another strength) starts from the original instead of stacking on the last result
    const same = { deflicker: /\sdeflickered\.mp4$/i, mblur: /\smotion blur \d\.mp4$/i, retouch: /\sretouch \d+-\d+(-[fsc]-\d+-\d+)?\.(mp4|png)$/i }[fam]
    const base = same?.test(m.name) && c.orig ? c.orig : c.media
    const part = fam === 'retouch' && phoneOnly()  // on a phone only the part that is used
    const got = await derive(base, op, part ? c.in : 0, fam === 'deflicker' ? 'Removing the flicker…' : fam === 'mblur' ? 'Adding motion blur…' : 'Retouching… about as long as the clip', part ? c.out : 0); if (!got) return
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: got[0], orig: c.orig || c.media } : y)) })
    toast(fam === 'deflicker' ? 'Flicker removed' : fam === 'mblur' ? 'Motion blur added' : 'Retouched')
  }
  /** Color match: the selected clip (or every clip) gets a grade that makes it look like the reference clip. */
  const matchColor = async (refId: string, all: boolean) => {
    const cur = pRef.current!, ref = cur.clips.find((y) => y.id === refId); if (!ref) return
    const ok = (y: Clip) => y.id !== refId && ['video', 'image'].includes(media[y.media]?.kind || '') && !isCut(media[y.media])
    const one = all ? null : pickClip()
    if (!all && !one) return noClip()
    if (one && one.id === refId) return toast('Pick another clip as the reference.', false)
    const list = all ? cur.clips.filter(ok) : [one!].filter(ok)
    if (!list.length) return toast('Nothing to match.', false)
    setBusy(`Matching the colors (${list.length} ${list.length === 1 ? 'clip' : 'clips'})…`)
    try {
      const got: Record<string, Record<string, number>> = {}
      for (const y of list) {
        const r = await post('/api/video/studio/match', { media: y.media, in: y.in, out: y.out, ref: ref.media, ref_in: ref.in, ref_out: ref.out, ref_adjust: ref.look?.adjust || {} })
        got[y.id] = r.adjust
      }
      const now = pRef.current!
      commit({ ...now, clips: now.clips.map((y) => (got[y.id] ? { ...y, look: { ...(y.look || {}), adjust: { ...(y.look?.adjust || {}), ...got[y.id] } } } : y)) })
      toast(`Colors matched to ${media[ref.media]?.name || 'the reference'}${list.length > 1 ? ` on ${list.length} clips` : ''}. Fine-tune in Color.`)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** Where the playhead is inside a clip's own file, in seconds (its start if the playhead is elsewhere). */
  const srcAt = (c: Clip) => {
    const cur = pRef.current!, i = cur.clips.indexOf(c), st0 = starts(cur)[i] ?? 0
    return +Math.max(c.in, Math.min(c.out - 0.05, c.in + Math.max(0, tRef.current - st0) * c.speed)).toFixed(2)
  }
  /** On-device AI tools: voice and music apart, sharper copy, text read aloud. */
  const aiTool = async (op: AiOp, o: { keep?: 'voice' | 'music' | 'both'; text?: string; voice?: string; speed?: number; mask?: string; clip?: string; shape?: string; prompt?: string } = {}) => {
    const needClip = op !== 'speak' || o.voice === 'clone'
    const c = needClip ? (o.clip && pRef.current!.clips.find((y) => y.id === o.clip)) || pickClip() : undefined
    if (needClip && !c) return noClip()
    const k = c ? media[c.media]?.kind : undefined
    if (op === 'separate' && k === 'image') return toast('Pick a clip with sound.', false)
    if (op === 'upscale' && k === 'audio') return toast('Pick a video or picture clip.', false)
    if (op === 'upscale' && isUp(media[c!.media])) return toast('This clip is already upscaled.', false)
    if ((op === 'remove' || op === 'expand') && k === 'audio') return toast('Pick a video or picture clip.', false)
    setBusy(op === 'separate' ? 'Splitting voice and music…' : op === 'upscale' ? 'Making it sharper… about 15 frames a second' : op === 'remove' ? 'Removing it from every frame… about 6 frames a second' : op === 'expand' ? 'Making the new space around it… about 30 seconds' : (o.voice === 'clone' || o.voice === 'bn') ? 'Making the voice… about 10 seconds a sentence' : 'Making the voice…')
    try {
      const r = await post(`/api/video/studio/tools/${op}`, op === 'speak' ? { text: o.text, voice: o.voice, speed: o.speed, ref: c?.media || '' }
        : op === 'remove' ? { media: c!.media, mask: o.mask, a: c!.in, b: c!.out }
        : op === 'expand' ? { media: c!.media, shape: o.shape, prompt: o.prompt || '', t: srcAt(c!) } : { media: c!.media })
      if (r?.error) throw new Error(r.error)
      const put = (x: any) => { const { id, ...m } = x; setMedia((y) => ({ ...y, [id]: m })); return [id, m as Media] as [string, Media] }
      const cur = pRef.current!
      if (op === 'speak') {
        const [id, m] = put(r.media), a: Aud = { id: uid(), media: id, start: +tRef.current.toFixed(3), in: 0, out: m.duration, volume: 1 }
        commit({ ...cur, audio: [...cur.audio, a] }); setSel({ kind: 'audio', id: a.id }); toast('Voice added at the playhead')
      } else if (op === 'separate') {
        const keep = o.keep || 'voice', i = cur.clips.findIndex((y) => y.id === c!.id), at = starts(cur)[i] ?? 0
        const add: Aud[] = []
        for (const part of ['voice', 'music'] as const) {
          const [id] = put(r.media[part === 'voice' ? 'vocals' : 'music'])
          if (keep === part || keep === 'both') add.push({ id: uid(), media: id, start: +at.toFixed(3), in: c!.in, out: c!.in + clipLen(c!) * c!.speed, volume: 1 })
        }
        commit({ ...cur, clips: cur.clips.map((y) => (y.id === c!.id ? { ...y, volume: 0 } : y)), audio: [...cur.audio, ...add] })
        toast(keep === 'both' ? 'Voice and music are now on their own tracks' : keep === 'voice' ? 'Music removed: the voice is on its own track' : 'Voice removed: the music is on its own track')
      } else {
        const [id] = put(r.media)
        commit({ ...cur, clips: cur.clips.map((y) => (y.id === c!.id ? { ...y, media: id, orig: c!.orig || c!.media } : y)) })
        toast(op === 'remove' ? 'Removed from the whole clip. Undo brings it back.' : op === 'expand' ? `Clip expanded to ${o.shape}. Undo brings it back.` : 'Clip upscaled: twice as big and sharper')
      }
    } catch (e) { err(e) } finally { setBusy('') }
  }
  const cutBg = async (c: Clip, on: boolean, main = false) => {
    const cur0 = pRef.current!
    if (!on) {
      if (c.orig) commit({ ...cur0, clips: cur0.clips.map((y) => (y.id === c.id ? { ...y, media: c.orig!, orig: '' } : y)) })
      return
    }
    const k = media[c.media]?.kind
    if (k !== 'video' && k !== 'image') return toast('Pick a video or picture clip.', false)
    const src = (c.orig && isCut(media[c.media]) && c.orig) || c.media
    const got = await derive(src, main ? 'cutout-main' : 'cutout', 0, k === 'video' ? 'Removing the background… about 2 seconds for each second of video' : 'Removing the background…'); if (!got) return
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: got[0], orig: c.orig || c.media } : y)) }); toast('Background removed')
  }
  const autoColor = async (c: Clip, on: boolean) => {
    const adj: Record<string, number> = { ...(c.look?.adjust || {}) }
    if (on) { try { Object.assign(adj, await autoAdjust(c.media)) } catch { return toast('Could not read the picture for Auto color.', false) } }
    else { delete adj.exposure; delete adj.contrast; delete adj.saturation }
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, look: { ...(y.look || {}), adjust: adj }, tf: { ...tfOf(y), auto: on } } : y)) })
  }
  const mirror = () => {
    const c = pickClip(); if (!c) return noClip()
    commit({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, tf: { ...tfOf(y), fh: !tfOf(y).fh } } : y)) }); setSel({ kind: 'clip', id: c.id })
  }
  const crop = () => { const c = pickClip(); if (!c) return noClip(); setSel({ kind: 'clip', id: c.id }); setItab('video'); setVsub('mask') }
  const snapshot = async () => {
    const c = pickClip(); if (!c) return noClip()
    const st = starts(p), i = p.clips.indexOf(c), local = Math.max(0, Math.min(clipLen(c) - 0.01, tRef.current - st[i]))
    if (await derive(c.media, 'freeze', c.in + local * c.speed, 'Saving the frame…')) { setLtab('media'); toast('Frame saved to the Media Pool') }
  }
  const zoomFit = () => {
    const tl = document.querySelector<HTMLElement>('[data-tl-scroll]'), w = tl ? tl.clientWidth - (tl.querySelector<HTMLElement>('.nle-heads')?.offsetWidth || 0) : 800
    setZoom(Math.max(6, Math.min(300, (w - 40) / Math.max(1, dur))))
  }
  const voice = async () => {
    if (recRef.current) { recRef.current.r.stop(); return }
    const row = arm || 0; if (rowFlags(flags, 'A', row).lock) return toast('That track is locked. Unlock it to record on it.', false)
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: micOf({ echoCancellation: true, noiseSuppression: true }) }) }
    catch { return toast('The microphone is not available. Allow it and try again.', false) }
    const r = new MediaRecorder(stream), o = { r, chunks: [] as Blob[], at: tRef.current }
    recRef.current = o
    r.ondataavailable = (e) => { if (e.data.size) o.chunks.push(e.data) }
    r.onstop = async () => {
      stream.getTracks().forEach((x) => x.stop()); recRef.current = null; setRecOn(false); setPlaying(false)
      if (!o.chunks.length) return
      setBusy('Saving the voice-over…')
      try {
        const wav = await toWav(new Blob(o.chunks, { type: r.mimeType || 'audio/webm' }))
        const j = await sendFile(wav, `Voice-over ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.wav`)
        const { id, ...m } = j.media; setMedia((x) => ({ ...x, [id]: m }))
        const cur = pRef.current!, a: Aud = { id: uid(), media: id, start: o.at, in: 0, out: m.duration, volume: 1, ...(row ? { row } : {}) }
        commit({ ...cur, audio: [...cur.audio, a] }); setSel({ kind: 'audio', id: a.id }); toast('Voice-over added')
      } catch (e) { err(e) } finally { setBusy('') }
    }
    r.start(); setRecOn(true); startMeter(); setPlaying(true)
  }
  const vflags: Flags = recOn ? { ...flags, V: { ...flags.V, mute: true }, O: { ...flags.O, mute: true }, A: { ...flags.A, mute: true }, rows: Object.fromEntries([...new Set([...Object.keys(flags.rows || {}), ...(p?.audio || []).filter((a) => a.row).map((a) => 'A' + (a.row! + 1)), ...(p?.overlays || []).filter((o) => (o as any).row).map((o) => 'O' + ((o as any).row + 1))])].map((k) => [k, { ...flags.rows?.[k], mute: true }])) } as Flags : flags  // silent while recording, so the microphone does not hear the film
  const razor = (s: Sel, at: number) => { setPlaying(false); seek(at); setSel(s); split(s, at) }
  const dropMedia = (mid: string, lane: Lane, at: number) => {
    const m = media[mid]; if (!m || !p) return
    if (lane === 'O' && m.kind !== 'audio') { tRef.current = at; return addOverlay(mid, m) }
    if (m.kind === 'audio') { commit({ ...p, audio: [...p.audio, { id: uid(), media: mid, start: Math.max(0, at), in: 0, out: m.duration, volume: 1 }] }); return }
    seek(at); addMedia(mid, m)
  }
  const kl = (id: string, _d = '') => (keyMap[id] || []).slice(0, 1).map(keyLabel).join('')
  const zoomBy = (k: number) => setZoom((z) => Math.max(6, Math.min(300, z * k)))

  const fromSource = (how: string) => { if (!emit('source', how)) { emit('source-gone'); toast('Open a file in the source viewer first: double-click it in the Media Pool, then mark the part you want.', false) } }
  const nameBox = <div className="nh-name min-w-0 leading-tight">
          <input aria-label="Project name" maxLength={40} title={`${p.name} (click to rename)`} className="block bg-transparent font-medium text-[14px] outline-none rounded px-1 -mx-1 border border-transparent hover:border-[var(--nle-line)] focus:border-[var(--nle-acc-hi)] min-w-0 w-[clamp(120px,17vw,300px)] text-ellipsis overflow-hidden"
            value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} onBlur={() => commit(p)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          <div className={`text-[11px] ${saved === 'unsaved' ? 'text-amber-300' : 'text-[var(--nle-t3)]'}`}>{saved === 'saved' ? 'Saved' : saved === 'saving' ? 'Saving…' : 'Unsaved changes'}</div>
        </div>
  const sourceView = (dock = false) => <SourceView key={`${source}@${srcFrom}`} from={srcFrom} dock={dock} src={mediaUrl(`/api/video/studio/media/${source}/file`)} name={media[source].name} dur={media[source].duration} audio={media[source].kind === 'audio'} touch={TOUCH} close={() => setSource('')} place={(a, b, how) => placePart(source, a, b, how)} />

  return (
    <motion.div data-creator={creator || undefined} className="nle fixed inset-0 z-[60] flex flex-col pt-safe pb-safe select-none" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <MenuHost c={{ count, tear, tree, hold, readAgain: () => { clearTimeout(saveTimer.current); past.current = [...past.current, pRef.current!]; future.current = []; setSel(null); setTry((x) => x + 1); toast('The newer version is open. Undo goes back to yours.') }, p, pid, mode, ids, sel, media, t, tRef, pRef, past, future, pickClip, setSel, setMulti, commit, setP, persist, whole, saveNow, onOpen: onOpen || (() => {}), onClose, onHome, setMedia, setBusy, busy, vw, setVw, flags, setFlags, compound, breakApart, openCompound, insideOn, ATTR_GROUPS, stageView, pickMode, hides, hide: hides[mode] || {}, setHides,
        scopes, setScopes: (v: boolean) => { localStorage.setItem('nle.scopes', v ? '1' : '0'); setScopes(v) }, big, setBig, tlH, setTlH: setTlHs, pageH, setPageH: (v: Record<string, number>) => { setPageH(v); localStorage.setItem('fulato.pageH', JSON.stringify(v)) }, pz, setPz, keyMap, setKeyMap, keysOpen, setKeysOpen, seek: (v: number) => { setPlaying(false); seek(v) }, runAi, tool, setTool, dyn, toggleDyn, snap, setSnap, dropMedia, posLock, togglePosLock: () => { posFrom.current = null; setPosLock(!posLock) }, loop, setLoop, playing, setPlaying, playToggle, shuttleGo,
        stopAt: () => { until.current = null; setShuttle(1) }, playSpan, grid, setGrid, bypass, setBypass, compare, setCompare, undo, redo, openCut, openSource, reverse, freeze, setLtab, setSheet, setItab, openMarks, jumpMark, proxyOn, setProxy: (v: boolean) => { localStorage.setItem('nle.proxy', v ? '1' : '0'); setProxyOn(v) }, exactPreview, phone: phoneOnly(), remove, trimTo, more, split, swapSel, addText, stageBox, box, setBox, setZoom, live0: before0, zoomBy, zoomFit, switchAngle, mcAt, mob, slot: burger, mixer: mixOn, setMixer: (v: boolean) => setPanel('MX', v), dual: dualOn, setDual: (v: boolean) => setPanel('DV', v), dur, exporting, doExport }} />
      {/* top bar */}
      {!cinema && <header className="nle-head relative z-[700] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-2 h-12 bg-[var(--nle-panel)] border-b border-[var(--nle-line)] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-1 shrink-0">
          {onHome && <HomeButton title="Home (your work is saved)" onClick={() => { onClose(); onHome() }} />}
          <BackTo onClick={onClose} label="Projects" title="Back to your projects" />
          {mob && <span ref={setBurger} className={creator ? 'hidden' : 'contents'} />}
        </div>
        {pro && !mob && <PageStrip side="l" c={stripC} />}
        {creator && !mob && <div className="cr-undo"><button className="nle-icon" title="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 size={17} /></button>
          <button className="nle-icon" title="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 size={17} /></button></div>}
        {mob && nameBox}
        </div>
        {mob ? <span /> : nameBox}
        <div className="flex items-center gap-2 justify-end min-w-0">
        {pro && !mob && <PageStrip side="r" c={stripC} />}
        <ProSwitch on={pro} set={setPro} />
        {busy && <span role="status" title={busy} className="nh-busy relative hidden md:inline-flex shrink-0 items-center gap-1.5 h-7 pl-2.5 pr-3 max-w-[240px] rounded-full overflow-hidden text-[12px] text-[var(--nle-t1)] bg-[var(--nle-panel)] border border-[var(--nle-line)]">
          <Loader2 size={13} className="animate-spin shrink-0 text-[var(--nle-acc-hi)]" /><span className="truncate">{busy}</span>
          <span className="absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden"><i className="block h-full w-1/3 bg-[var(--nle-acc-hi)] animate-[fx-busy_1.2s_ease-in-out_infinite]" /></span></span>}
        {recOn && <span className="inline-flex items-center gap-1.5 text-[12px] text-rose-300"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />Recording{arm !== null && ` on ${rowFlags(flags, 'A', arm).name || `Audio ${arm + 1}`}`}</span>}
        <div className="nh-hist hidden md:flex items-center shrink-0">
          <HistoryMenu pid={pid} onRestore={(q) => { commit(q, p); toast(`Went back to that version. ${say('Ctrl+Z', 'Undo')} brings your edit back.`) }} />
        </div>
        {EDITION.Review && !insideOn && <EDITION.Review pid={pid} t={t} ids={multi.length ? multi : sel ? [sel.id] : []} seek={(v) => { setPlaying(false); seek(v) }} save={saveNow} pro={pro} />}
        {mob && pro && <HistoryMenu pid={pid} onRestore={(q) => { commit(q, p); toast(`Went back to that version. ${say('Ctrl+Z', 'Undo')} brings your edit back.`) }} />}
        {exporting
          ? <button className="hud-btn" onClick={() => post(`/api/video/studio/projects/${pid}/cancel`, {}).catch(err)}><XCircle size={15} />Stop export</button>
          : insideOn ? <div className="flex items-center gap-1.5">
            <span className="hidden md:inline text-[12px] text-[var(--nle-acc-hi)]">Inside a compound clip</span>
            <button className="hud-btn" disabled={!!busy} onClick={() => closeCompound(false)} title="Leave without the changes">Discard</button>
            <button className="btn btn-primary !h-9 !px-4 text-sm" disabled={!!busy} onClick={() => closeCompound(true)}><Check size={15} />Done</button></div>
          : !mob && !phoneOnly() ? <button className="btn btn-primary nh-quick !h-8 !px-3.5 text-[12.5px] shrink-0" title={tr('Quick Export')} onClick={() => (p.clips.length || p.audio.length ? emit('open', ['quick']) : toast('Add a clip to the timeline first.', false))}><Upload size={14} />{tr('Quick Export')}</button>
          : <ExportMenu onPick={doExport} t={t} dur={dur} span={selSpan()} cover={p.cover} setCover={(v) => commit({ ...p, cover: v })}
            lufs={p.master?.lufs} setLufs={(v) => commit({ ...p, master: v ? { lufs: v } : {} })} short={Math.min(p.w, p.h)} aspect={p.w * 16 === p.h * 9 ? '9:16' : p.w * 9 === p.h * 16 ? '16:9' : p.w === p.h ? '1:1' : p.w * 5 === p.h * 4 ? '4:5' : ''} />}
        </div>
      </header>}
      {mob && pro && <nav role="tablist" aria-label="Pages" className="nle-pages is-mob">{MODES.map(([k]) => <button key={k} role="tab" aria-selected={mode === k} onClick={(e) => { pickMode(k); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }}>{PAGE_NAMES[k]}</button>)}</nav>}
      {keysOpen && <KeysWin map={keyMap} set={(m, k) => { saveKeys(m, k); setKeyMap(loadKeys()) }} close={() => setKeysOpen(false)} />}
      <AnimatePresence>{(mob || mode !== 'deliver') && (exporting || (exCard && (ex.status === 'done' || ex.status === 'error'))) && (
        <motion.div key="exp" initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
          className={`nle-excard fixed right-3 sm:right-5 ${mob ? 'top-16' : 'top-[86px]'} z-[80] w-[min(380px,calc(100vw-24px))]`}>
          {exporting ? <Working compact title={ex.batch ? `Exporting ${ex.batch.aspect || ''} · ${ex.batch.i} of ${ex.batch.of}` : 'Exporting your video'} step={ex.step || 'Getting ready'} pct={ex.pct ?? 0}
            steps={['Prepare', 'Render frames', 'Encode']} at={(ex.pct || 0) < 3 ? 1 : (ex.pct || 0) < 92 ? 2 : 3}><Load use={ex.use} /></Working>
            : ex.status === 'done' ? (
              <div className="rounded-2xl bg-[color:#14161d] ring-1 ring-emerald-400/30 p-4">
                <div className="flex items-start gap-3">
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
                    className="w-10 h-10 rounded-full grid place-items-center bg-emerald-400/15 text-emerald-300 shrink-0"><CircleCheck size={22} /></motion.div>
                  <div className="min-w-0 flex-1">
                    <div className="text-white font-medium">{/\.m4a$/i.test(ex.output || '') ? 'Your sound is ready' : /\.gif$/i.test(ex.output || '') ? 'Your GIF is ready' : 'Your video is ready'}</div>
                    {ex.batch && ex.batch.of > 1 ? <div className="text-[11px] text-slate-400 space-y-0.5 mt-0.5">{[...ex.batch.files, ex.output || ''].map((f) => (
                      <div key={f} className="truncate" title={f}>{f.split(/[\\/]/).pop()}</div>))}</div>
                      : <div className="text-[11px] text-slate-400 truncate" title={ex.output}>{(ex.output || '').split(/[\\/]/).pop()}{ex.cover ? " + cover picture" : ""}</div>}
                    {busiest(ex.peak) && <div className="text-[11px] text-slate-500 mt-1">{busiest(ex.peak)}</div>}
                    {ex.health && <HealthBox x={ex.health} go={(t) => { setPlaying(false); seek(t) }} />}
                  </div>
                  <button className="p-1 text-slate-500 hover:text-white" onClick={() => setExCard(false)}><X size={15} /></button>
                </div>
                <button className="mt-3 w-full h-9 rounded-xl bg-white text-black text-sm flex items-center justify-center gap-1.5 hover:bg-slate-200"
                  onClick={() => post(`/api/video/studio/projects/${pid}/reveal`, {}).catch(err)}>{phoneOnly() ? <><Share2 size={15} />Share</> : <><FolderOpen size={15} />Show in folder</>}</button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[color:#1a0d12] ring-1 ring-rose-400/30 p-4 flex gap-3">
                <div className="min-w-0 flex-1"><div className="text-rose-200 font-medium">Export did not finish</div><div className="text-[11px] text-slate-400 break-words mt-0.5">{ex.error}</div></div>
                <button className="p-1 text-slate-500 hover:text-white self-start" onClick={() => setExCard(false)}><X size={15} /></button>
              </div>
            )}
        </motion.div>
      )}</AnimatePresence>

      <div className={`flex-1 min-h-0 flex ${mob ? 'flex-col p-1.5' : 'flex-row gap-2 p-2'}`}>
        {!mob && (mode === 'effects' || mode === 'color' || mode === 'media' || mode === 'deliver') && <div ref={slotRef.L} className="st-side" hidden={hide.L} data-page={mode} />}
        {mode === 'photo' && <div ref={slotRef.F} className="flex-1 min-w-0 min-h-0" />}
        {(classic || mode === 'audio') && (mob || !hide.L) && <MobSheet mob={mob} open={sheet === 'left'} close={() => setSheet('')} title={(creator && CREATOR_TABS.find(([k]) => k === creatorTab(ltab))?.[1]) || (RAIL.find(([k]) => k === ltab)?.[1] as string) || 'AI Tools'}>
        <LeftPanel creator={creator} setP={setP} onAuto={autoColor} bare={mob} tab={ltab} setTab={setLtab} sel={sel} setSel={setSel} at={t} busy={busy} onCut={cutBg} onOpenCut={openCut} onAi={aiTool} onFix={fixClip} onMatch={matchColor} media={media} setMedia={setMedia} onAdd={addMedia} onOverlay={addOverlay} onSource={(id) => openSource(id)} onText={addText} pid={pid} onNest={nestProject} onMulticam={makeMulticam} setPeek={setPeek}
          p={p} ai={ai} run={runAi} commit={commit} beats={beats} latest={() => pRef.current!} seek={(v) => { setPlaying(false); seek(v) }} />
        </MobSheet>}
        {dualOn && <section className="nle-panel v1" aria-label={mode === 'edit' ? 'Source viewer' : 'Viewer 1'}>{mode === 'effects' ? <div ref={slotRef.S} className="v1-in" /> : source && media[source] ? sourceView(true)
          : <><header className="v1-h"><span><b>Source</b></span><button className="nle-icon" title="Close the source viewer" aria-label="Close the source viewer" onClick={() => setPanel('DV', false)}><X size={14} /></button></header><div className="v1-b"><p>Double-click a file in the Media Pool to look at it here and choose a part.</p></div></>}</section>}
        <section ref={stageBox} className={`nle-panel flex-1 min-w-0 ${mob && own ? 'min-h-[180px]' : 'min-h-[220px]'} flex-col overflow-hidden ${mode === 'photo' ? 'hidden' : 'flex'}`}>
          <div className="nle-progbar flex items-center gap-2 px-3 h-11 border-b border-[var(--nle-line)] shrink-0 overflow-x-auto scroll-thin">
            {pro && !mob && (mode === 'edit' || mode === 'effects') && <button className="nle-icon shrink-0" aria-pressed={dualOn} title={mode === 'edit' ? 'Two viewers: the source beside the timeline' : 'Two viewers: the chosen node beside the finished picture'} aria-label="Two viewers" onClick={() => setPanel('DV', !dualOn)}><Columns2 size={15} /></button>}
            <span className="text-[13px] font-medium whitespace-nowrap">{mode === 'effects' ? 'MediaOut' : mode === 'edit' && dualOn ? 'Timeline' : 'Program'} <span className="nle-tbl text-[var(--nle-t3)] font-normal">· {aspect}</span></span>
            <div className="flex-1" />
            {pro && <><button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={grid} onClick={() => setGrid(!grid)} title="Rule-of-thirds grid and centre lines" aria-label="Grid">
              <Grid3x3 size={13} /><span className="nle-tbl">Grid</span></button>
            <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={safe} onClick={() => setSafe(!safe)} title="Show safe areas: titles inside the yellow line; on phones keep clear of the red app-button area" aria-label="Safe zone">
              <ScanIcon size={13} /><span className="nle-tbl">Safe Zone</span></button></>}
            <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={compare} onClick={() => setCompare(!compare)} title="Before / after the color grade, split down the middle (\\)" aria-label="Before and after">
              <Blend size={13} /><span className="nle-tbl">Before/After</span></button>
            {pro && <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={scopes} onClick={() => { localStorage.setItem('nle.scopes', scopes ? '0' : '1'); setScopes(!scopes) }}
              title="Scopes: waveform, RGB parade, vectorscope and histogram of the picture" aria-label="Scopes"><Activity size={13} /><span className="nle-tbl">Scopes</span></button>}
            <select aria-label="Preview zoom" className="nle-tbw field !h-7 !min-h-0 !py-0 !w-20 !text-xs" value={String(pz)} onChange={(e) => setPz(e.target.value === 'fit' ? 'fit' : (+e.target.value as 0.5 | 1))}>
              <option value="fit">Fit</option><option value="0.25">25%</option><option value="0.5">50%</option><option value="1">100%</option><option value="2">200%</option>{pz !== 'fit' && ![0.25, 0.5, 1, 2].includes(pz) && <option value={String(pz)}>{Math.round(pz * 100)}%</option>}
            </select>
            {!dualOn && <span className="nle-tbw tc text-[12px] text-[var(--nle-t2)] pl-1 whitespace-nowrap">{tc(t)} <span className="nle-tbt text-[var(--nle-t3)]">/ {tc(dur)}</span></span>}
          </div>
          <div className="flex-1 min-h-0 flex">
            <div data-monitor className="relative flex-1 min-w-0 min-h-0 flex" style={vw.cb ? { filter: `url(#fl-cb-${vw.cb})` } : undefined}>{vw.cb && <span className="fv-cb">{({ prot: 'Protanopia', deut: 'Deuteranopia', trit: 'Tritanopia' } as any)[vw.cb]}</span>}<Frame on={mode === 'deliver'} p={shown!}>{(fp, tight) => <Stage p={fp} tight={tight} media={media} t={t} playing={playing && shuttle === 1} sel={sel} setSel={setSel} setP={undress(setP)} commit={undress(commit)} grid={grid} pz={pz} flags={vflags} vw={vw} compare={compare} peek={peek}
              scan={ai?.status === 'running' ? ai.step || 'Working…' : ''} />}</Frame><div ref={slotRef.O} className="absolute inset-0 pointer-events-none z-[20]" /></div>
            {pro && scopes && !mob && mode !== 'color' && !scopeFar && <Scopes box={stageBox} t={t} playing={playing} />}
            {pro && !mob && mode !== 'audio' && mode !== 'deliver' && !hide.V && (mode !== 'edit' || !!hide.T) && <VuMeter on={playing} />}
          </div>
          {!mob && mode === 'deliver' && <div ref={slotRef.G} className="shrink-0" />}
          <div className="flex items-center gap-1 h-12 px-2 border-t border-[var(--nle-line)] shrink-0">
            <div className="flex-1 min-w-0 flex items-center gap-0.5">{dualOn && <span className="tc text-[11.5px] text-[var(--nle-t2)] whitespace-nowrap pl-1.5">{tc(t)}</span>}{mob && <>
              <span className="tc text-[11px] text-[var(--nle-t2)] whitespace-nowrap">{tc(t).slice(3, 8)} <span className="text-[var(--nle-t3)]">/ {tc(dur).slice(3, 8)}</span></span></>}</div>
            <button className="nle-icon" title="Go to start (Home)" onClick={() => { setPlaying(false); seek(0) }}><SkipBack size={16} /></button>
            {!mob && <button className="nle-icon" title="Previous frame (←)" onClick={() => { setPlaying(false); seek(tRef.current - 1 / FPS) }}><StepBack size={16} /></button>}
            <button className="nle-icon mx-1 !text-[var(--nle-t1)]" title="Play / pause (Space)" onClick={playToggle}>{playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}</button>
            {!mob && <button className="nle-icon" title="Next frame (→)" onClick={() => { setPlaying(false); seek(tRef.current + 1 / FPS) }}><StepForward size={16} /></button>}
            <button className="nle-icon" title="Go to end (End)" onClick={() => { setPlaying(false); seek(dur) }}><SkipForward size={16} /></button>
            <div className="flex-1 flex justify-end gap-0.5">
              {mob && <><button className="nle-icon" title="Undo" onClick={undo} disabled={!past.current.length}><Undo2 size={15} /></button>
                <button className="nle-icon" title="Redo" onClick={redo} disabled={!future.current.length}><Redo2 size={15} /></button></>}
              {!mob && <button className="nle-icon" aria-pressed={loop} title="Loop playback" onClick={() => setLoop(!loop)}><Repeat size={15} /></button>}
              {!mob && <button className="nle-icon" title="Snapshot: save this frame to the Media Pool" onClick={snapshot} disabled={!!busy}><Camera size={15} /></button>}
              {pro && hasBig && <button className={'hud-btn !h-7 !px-2 !text-[11px] ' + (proxyOn ? '!text-[var(--nle-acc-hi)]' : '')} aria-pressed={proxyOn}
                title={proxyOn ? 'Proxy on: big videos play from a small copy while you edit. Export always uses the originals.' : 'Proxy off: big videos play at full size.'}
                onClick={() => { localStorage.setItem('nle.proxy', proxyOn ? '0' : '1'); setProxyOn(!proxyOn) }}>
                {proxyMaking ? <Loader2 size={12} className="animate-spin" /> : null}Proxy</button>}
              <button className="nle-icon" title="Full screen preview (Esc to leave)" onClick={() => stageBox.current?.requestFullscreen?.().catch(() => {})}><Maximize size={15} /></button>
            </div>
          </div>
          {!mob && mode === 'deliver' && <div ref={slotRef.C} className="shrink-0" />}
        </section>
        {!mob && !classic && mode !== 'photo' && <div ref={slotRef.R} hidden={hide.R} className={`st-side is-right ${mode === 'color' || mode === 'effects' ? 'is-wide' : mode === 'audio' ? 'is-mix' : ''}`} data-page={mode} />}
        {classic && (mob || !hide.R) && <MobSheet mob={mob} open={sheet === 'insp'} close={() => setSheet('')} title="Edit">
        <Inspector simple={creator} bare={mob} tab={itab} setTab={setItab} p={p} media={media} sel={sel} setP={setP} commit={commit} onSplit={() => split()} onDelete={remove} onDuplicate={duplicate}
          t={t} vsub={vsub} setVsub={setVsub} busy={busy} onStab={stabilize} onAuto={autoColor} onCut={cutBg} onRamp={rampClip} onRenest={renest} onAngle={switchAngle} onTrack={trackItem} />
        </MobSheet>}
      </div>
      {own && <div className="st-bottom" hidden={hide.B} style={{ height: mob ? '52dvh' : botH }}>
        {!mob && <div role="separator" aria-orientation="horizontal" aria-label="Resize this part" title="Drag to make this part taller or shorter" className="absolute -top-1.5 inset-x-0 h-3 cursor-row-resize z-10 group" onPointerDown={resizePage}><div className="mx-auto mt-1 w-12 h-1 rounded-full bg-[var(--nle-line)] group-hover:bg-[var(--nle-acc-hi)]" /></div>}
        <div ref={slotRef.B} className="flex-1 min-h-0 min-w-0 flex" /></div>}
      {!own && mode !== 'edit' && mode !== 'photo' && <div ref={slotRef.X} className="shrink-0" hidden={cinema} />}
      {(mode !== 'edit' || mixOn || mixFar) && <Suspense fallback={null}><Pages arm={arm} setArm={setArm} recording={recOn} mixer={mixOn} setMixer={(v) => setPanel('MX', v)} setDual={(v) => setPanel('DV', v)} page={mode} slots={slot} p={p} media={media} setMedia={setMedia} pid={pid} t={t} dur={dur} playing={playing} sel={sel} setSel={setSel} setP={setP} commit={commit} pRef={pRef} tRef={tRef} mob={mob} stage={stageBox}
        seek={(v) => { setPlaying(false); seek(v) }} busy={busy} setBusy={setBusy} derive={derive} addMedia={addMedia} addOverlay={addOverlay} split={() => split()} doExport={doExport} placePart={placePart} setMode={pickMode} play={playToggle} rate={(r) => { startMeter(); setShuttle(r); setPlaying(true) }} openSource={openSource} exporting={exporting} zoomFit={zoomFit} saveNow={saveNow} /></Suspense>}

      {/* timeline */}
      {!own && mode !== 'photo' && <div hidden={hide.T || (mode === 'deliver' && !mob)} className="border-t border-[var(--nle-line)] shrink-0 bg-[var(--nle-panel)] relative">
        <div role="separator" aria-orientation="horizontal" aria-label="Resize the timeline" title="Drag to make the timeline taller or shorter (double-click to reset)" tabIndex={0}
          className="absolute -top-1.5 inset-x-0 h-3 cursor-row-resize z-10 group" onPointerDown={resizeTl} onDoubleClick={() => { setTlH(300); localStorage.setItem('fulato.tlH', '300') }}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setTlH((h) => { const n = Math.max(200, Math.min(640, h + (e.key === 'ArrowUp' ? 20 : -20))); localStorage.setItem('fulato.tlH', String(n)); return n }) } }}>
          <div className="mx-auto mt-1 w-12 h-1 rounded-full bg-[var(--nle-line)] group-hover:bg-[var(--nle-acc-hi)]" /></div>
        <div className="nle-tbar" hidden={hide.K} role="toolbar" aria-label="Timeline tools">
          {creator ? <>
          <button className="nle-split" title="Split at the playhead (S)" onClick={() => split()}><Scissors size={15} />Split{!TOUCH && <kbd>S</kbd>}</button>
          <button className="nle-alltools" title="Take away everything up to the playhead (Q)" onClick={() => trimTo('l')}><ArrowLeftToLine size={15} />Cut start</button>
          <button className="nle-alltools" title="Take away everything after the playhead (W)" onClick={() => trimTo('r')}><ArrowRightToLine size={15} />Cut end</button>
          <button className="nle-alltools" title="Delete the selected item (Del)" onClick={remove} disabled={!sel}><Trash2 size={15} />Delete</button>
          <span className="nle-sep" />
          <button className="nle-alltools" title="Add text at the playhead (T)" onClick={addText}><Type size={15} />Text</button>
          <button className={`nle-alltools ${recOn ? '!text-rose-400' : ''}`} aria-pressed={recOn} title={recOn ? 'Stop recording' : 'Record your voice from the playhead'} onClick={voice} disabled={!!busy && !recOn}><Mic size={15} />{recOn ? 'Stop' : 'Voice'}</button>
          <div className="flex-1 min-w-4" />
          <button className="nle-icon" title="Zoom to fit the whole video" onClick={zoomFit}><MoveHorizontal size={16} /></button>
          <button className="nle-icon" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15} /></button>
          <button className="nle-icon" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15} /></button>
          </> : <>
          {!mob && <><button className="nle-icon" title="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 size={16} /></button>
          <button className="nle-icon" title="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 size={16} /></button>
          <span className="nle-sep" /></>}
          <button className="nle-split" title={link ? 'Split every track at the playhead (S)' : 'Split at the playhead (S)'} onClick={() => split()}><Scissors size={15} />Split{!TOUCH && <kbd>S</kbd>}</button>
          {mob && <button className="nle-icon shrink-0" title="More: copy, paste, compound clip, presets" aria-label="More for the selected item" disabled={!sel} onClick={() => setMenu({ x: 0, y: 9999 })}><MoreHorizontal size={18} /></button>}
          <span className="nle-sep" />
          <div className="nle-tgroup" role="radiogroup" aria-label="Edit tool">
            {TOOLS.filter(([k]) => !mob || (k !== 'hand' && k !== 'zoom')).map(([k, name, key, what]) => {
              const Ic = { select: MousePointer2, trim: UnfoldHorizontal, track: ChevronsRight, stretch: Gauge, razor: Slice, roll: Columns2, slip: ArrowLeftRight, slide: ChevronsLeftRight, hand: Hand, zoom: ZoomIn }[k]
              return <button key={k} role="radio" aria-checked={tool === k} aria-label={name} className="nle-icon" title={`${name}${kl(k, key) ? ` (${kl(k, key)})` : ''}: ${what}`} onClick={() => setTool(k)}><Ic size={16} /></button>
            })}
          </div>
          <button className="nle-alltools" data-toolbox aria-expanded={box} aria-haspopup="dialog" title="Every tool, with its name and key (F2)" onClick={() => setBox(!box)}><LayoutGrid size={15} />All tools</button>
          <span className="nle-sep" />
          <button className="nle-icon" title="Delete left: trim the start up to the playhead (Q)" onClick={() => trimTo('l')}><ArrowLeftToLine size={16} /></button>
          <button className="nle-icon" title="Delete right: trim the end from the playhead (W)" onClick={() => trimTo('r')}><ArrowRightToLine size={16} /></button>
          <button className="nle-icon" title="Delete the selected item (Del)" onClick={remove} disabled={!sel}><Trash2 size={16} /></button>
          {!mob && mode === 'edit' && <span className="tb-wide"><span className="nle-sep" />
            <button className="nle-icon" title="Insert the marked part of the source at the playhead; what follows moves on" aria-label="Insert from the source" onClick={() => fromSource('insert')}><BetweenVerticalStart size={16} /></button>
            <button className="nle-icon" title="Overwrite: the marked part of the source replaces what is at the playhead" aria-label="Overwrite from the source" onClick={() => fromSource('overwrite')}><Replace size={16} /></button></span>}
          <span className="nle-sep" />
          <button className="nle-icon" title="Freeze frame: hold this frame for 2 seconds" onClick={freeze} disabled={!!busy}><Snowflake size={16} /></button>
          <button className="nle-icon" title="Reverse: play the clip backwards" onClick={reverse} disabled={!!busy}><Rewind size={16} /></button>
          <button className="nle-icon" title="Mirror: flip the clip left to right" onClick={mirror}><FlipVertical2 size={16} /></button>
          <button className="nle-icon" title="Crop and mask" onClick={crop}><Crop size={16} /></button>
          <button className="nle-icon" title="Add text at the playhead (T)" onClick={addText}><Type size={16} /></button>
          <button className={`nle-icon ${recOn ? '!text-rose-400' : ''}`} aria-pressed={recOn} title={recOn ? 'Stop recording' : 'Record a voice-over from the playhead (the video plays while you talk)'} onClick={voice} disabled={!!busy && !recOn}><Mic size={16} /></button>
          <span className="nle-sep" />
          <button className="nle-icon" title="Add a marker at the playhead (M). Shift+M goes to the next one" onClick={addMark}><Flag size={16} /></button>
          <button className="nle-icon" data-marks-btn aria-pressed={!!markList} title="All markers: rename, color, notes, chapters" onClick={() => (markList ? setMarkList(null) : openMarks())}><ListOrdered size={16} /></button>
          <div className="flex-1 min-w-4" />
          <button className="nle-icon" aria-pressed={snap} title="Snap to the playhead, clip edges and markers" onClick={() => setSnap(!snap)}><Magnet size={16} /></button>
          <button className="nle-icon" aria-pressed={vw.tl === 'lock'} title={vw.tl === 'lock' ? 'Track-locked: a cut leaves a gap and nothing else moves. Click for the magnetic timeline' : 'Magnetic: later clips close the gap. Click for the track-locked timeline'} onClick={() => { posFrom.current = null; setVw({ ...vw, tl: vw.tl === 'lock' ? 'mag' : 'lock' }) }}>{vw.tl === 'lock' ? <Rows3 size={16} /> : <AlignHorizontalJustifyStart size={16} />}</button>
          <button className="nle-icon" aria-pressed={posLock} title="Position lock: clips can be trimmed but not moved" onClick={() => { posFrom.current = null; setPosLock(!posLock) }}><Lock size={15} /></button>
          <button className="nle-icon" aria-pressed={dyn} title="Dynamic trim (Shift+W): play from a cut and stop where the cut should be" onClick={toggleDyn}><FastForward size={16} /></button>
          <button className="nle-icon" aria-pressed={link} title={link ? 'Track linkage on: Split cuts every track at the playhead' : 'Track linkage off: Split cuts only the selected item'} onClick={() => setLink(!link)}>{link ? <Link2 size={16} /> : <Unlink2 size={16} />}</button>
          <button className="nle-icon" title="Zoom to fit the whole video" onClick={zoomFit}><MoveHorizontal size={16} /></button>
          <span className="nle-sep" />
          <button className="nle-icon" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15} /></button>
          <input aria-label="Timeline zoom" type="range" min={Math.log(6)} max={Math.log(300)} step={0.01} value={Math.log(zoom)} onChange={(e) => setZoom(Math.exp(+e.target.value))} className="w-28 shrink-0" />
          <button className="nle-icon" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15} /></button>
          </>}
        </div>
        <div className="flex min-w-0"><div className="flex-1 min-w-0 relative"><Timeline marks={beatMarks(p, beats)} p={p} media={media} t={t} playing={playing} zoom={zoom} sel={sel} setSel={setSel} seek={(v) => { setPlaying(false); seek(v) }} setP={vw.tl === 'lock' && !posLock && tool !== 'trim' ? ((n) => setP((c) => (c && typeof n !== 'function' && n ? holdTime((posFrom.current ||= c), n, media) : (n as any)))) : posLock ? ((n) => setP((c) => (c && typeof n !== 'function' && n ? holdPlace((posFrom.current ||= c), n) : (n as any)))) : setP} commit={vw.tl === 'lock' && !posLock ? ((n, b) => { const from = b || posFrom.current || p; posFrom.current = null; if (tool === 'trim') commit(n, b); else commit(holdTime(from, n, media), b, false, true) }) : posLock ? ((n, b) => { const from = b || posFrom.current || p; posFrom.current = null; commit(holdPlace(from, n), b) }) : commit}
          tool={tool} flags={flags} setFlags={setFlags} snap={snap} onRazor={razor} zoomBy={zoomBy} onDrop={dropMedia} height={mob ? 200 : tlV} onMenu={(x, y) => setMenu({ x, y })} onMark={openMarks} ids={ids} onPick={pickMore} onBox={pickBox} vw={vw} /></div>
          {mixOn && !mixFar && <div ref={slotRef.M} className="tl-mix" style={{ height: tlV }} />}
          {pro && !mob && mode === 'edit' && !hide.V && <div className="tl-vu" style={{ height: tlV }}><b>Master</b><VuMeter on={playing} /></div>}</div>
        {box && <ToolBox close={() => setBox(false)} groups={(() => {
          const k = (id: string) => (keyMap[id] || []).slice(0, 1).map(keyLabel).join(''), z = 17, c = pickClip(), vid = !!c && media[c.media]?.kind === 'video', free = !!sel && sel.kind !== 'clip' && sel.kind !== 'trans'
          const on = (f: (c: Clip) => void) => () => { const x = pickClip(); if (x) f(x); else noClip() }
          return [
            ['Pointer', TOOLS.map(([id, n]) => [{ select: <MousePointer2 size={z} />, trim: <UnfoldHorizontal size={z} />, track: <ChevronsRight size={z} />, razor: <Slice size={z} />, stretch: <Gauge size={z} />, roll: <Columns2 size={z} />, slip: <ArrowLeftRight size={z} />, slide: <ChevronsLeftRight size={z} />, hand: <Hand size={z} />, zoom: <ZoomIn size={z} /> }[id], n, k(id), () => setTool(id), false, tool === id] as BoxItem)],
            ['Cut', [
              [<Scissors size={z} />, 'Split', k('split'), () => split()], [<SeparatorVertical size={z} />, 'Split all tracks', k('splitAll'), more.splitAll],
              [<ArrowLeftToLine size={z} />, 'Trim start', k('trimL'), () => trimTo('l')], [<ArrowRightToLine size={z} />, 'Trim end', k('trimR'), () => trimTo('r')],
              [<MoveHorizontal size={z} />, 'Extend to playhead', k('extend'), more.extend, !sel], [<Trash2 size={z} />, 'Delete', k('del'), remove, !sel],
              [<ListX size={z} />, 'Ripple delete', k('ripple'), more.ripple, !sel], [<FoldHorizontal size={z} />, 'Close gaps', k('gaps'), more.gaps, !free]]],
            ['Clip', [
              [<Copy size={z} />, 'Copy', k('copy'), copySel, !sel], [<ClipboardPaste size={z} />, 'Paste', k('paste'), paste, !kept()], [<CopyPlus size={z} />, 'Duplicate', k('dup'), duplicate, !sel || sel.kind === 'trans'],
              [<Gauge size={z} />, 'Speed', '', on((x) => { setSel({ kind: 'clip', id: x.id }); setItab('speed'); setSheet('insp') }), !c], [<Rewind size={z} />, 'Reverse', '', reverse, !vid || !!busy], [<Snowflake size={z} />, 'Freeze frame', '', freeze, !vid || !!busy],
              [<AudioLines size={z} />, 'Separate audio', '', on(detachAudio), !vid || !media[c!.media]?.has_audio || c!.volume === 0 || c!.speed !== 1 || !!c!.ramp], [<Power size={z} />, c?.off ? 'Turn clip on' : 'Turn clip off', '', on((x) => mapClip(x, (y) => ({ ...y, off: !y.off }))), !c]]],
            ['Picture', [
              [<Crop size={z} />, 'Crop and mask', '', () => { crop(); setSheet('insp') }, !c], [<FlipVertical2 size={z} />, 'Mirror', '', mirror, !c], [<FlipHorizontal2 size={z} />, 'Flip', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...tfOf(y), fv: !tfOf(y).fv } }))), !c],
              [<RotateCw size={z} />, 'Rotate 90°', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...tfOf(y), r: (tfOf(y).r + 90) % 360 } }))), !c],
              [<ScanIcon size={z} />, c?.fit === 'contain' ? 'Fill the frame' : 'Fit in frame', '', on((x) => mapClip(x, (y) => ({ ...y, fit: y.fit === 'contain' ? 'cover' : 'contain' }))), !c],
              [<Paintbrush size={z} />, 'Copy look', k('attrC'), on(copyAttrs), !c], [<PaintBucket size={z} />, 'Paste look', k('attrV'), on((x) => pasteAttrs(x)), !c || !attrs.current],
              [<Undo2 size={z} />, 'Reset picture', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...TF0, key: tfOf(y).key, keyStrength: tfOf(y).keyStrength }, kf: undefined }))), !c]]],
            ['Timeline', [
              [<ArrowUpToLine size={z} className="-rotate-90" />, 'Previous cut', k('cutP'), () => more.cut(-1)], [<ArrowUpToLine size={z} className="rotate-90" />, 'Next cut', k('cutN'), () => more.cut(1)], [<Crosshair size={z} />, 'Select at playhead', k('pick'), more.pick],
              [<ChevronLeft size={z} />, 'One frame earlier', k('nudgeL'), () => more.nudge(-1), !free], [<ChevronRight size={z} />, 'One frame later', k('nudgeR'), () => more.nudge(1), !free],
              [<ChevronLeft size={z} />, 'Swap back', k('swapL'), () => swapSel(-1), !c], [<ChevronRight size={z} />, 'Swap on', k('swapR'), () => swapSel(1), !c], [<FastForward size={z} />, 'Dynamic trim', k('dyn'), toggleDyn, false, dyn], [<Lock size={z} />, 'Position lock', '', () => { posFrom.current = null; setPosLock(!posLock) }, false, posLock],
              [<Captions size={z} />, 'Script cut', '', () => { setView({ want: 'script' }); pickMode('cut') }, !Object.keys(media).length], [<Clapperboard size={z} />, 'Angles', '', () => { setView({ want: 'angles' }); pickMode('cut') }, !p.clips.some((x) => x.mc)],
              [<Flag size={z} />, 'Marker', k('mark'), addMark], [<Type size={z} />, 'Text', k('text'), addText], [<Mic size={z} />, 'Record voice', '', voice, !!busy && !recOn]]],
          ] as [string, BoxItem[]][]
        })()} />}
        {menu && sel && <CtxMenu x={menu.x} y={menu.y} close={() => setMenu(null)} items={menuItems()} />}
        {markList && <MarkerList at={markList} p={p} t={t} commit={commit} seek={(v) => { setPlaying(false); seek(v) }} close={() => setMarkList(null)} onAdd={addMark} />}
      </div>}
      {source && media[source] && !(dualOn && mode === 'edit') && createPortal(<div className="nle">{sourceView()}</div>, document.body)}
      {pro && !mob && !cinema && !hides.bar && <PageBar mode={mode} pick={pickMode} pages={MODES.map(([k, d]) => [k, PAGE_IC[k], d])} />}
      {mob && (busy || ai?.status === 'running') && <div role="status" className="nle-mobbusy"><Loader2 size={15} className="animate-spin shrink-0" /><span className="truncate">{busy || ai?.step || 'Working…'}</span></div>}
      {mob && (classic || mode === 'audio') && <nav className="nle-mobbar" aria-label="Tools">
        <button aria-current={sheet === 'insp' ? 'page' : undefined} disabled={!sel} onClick={() => setSheet('insp')} className={sel ? 'nle-mob-on' : ''}><SlidersHorizontal size={20} /><span>Edit</span></button>
        {creator && CREATOR_TABS.map(([k, l, ic, to]) => <button key={k} aria-current={sheet === 'left' && creatorTab(ltab) === k ? 'page' : undefined} onClick={() => { setLtab(to); setSheet('left') }}>{ic}<span>{l}</span></button>)}
        {pro && RAIL.map(([k, l, ic]) => <button key={k} aria-current={sheet === 'left' && ltab === k ? 'page' : undefined} onClick={() => { setLtab(k); setSheet('left') }}>{ic}<span>{l}</span></button>)}
      </nav>}
    </motion.div>
  )
}

/** How a new clip fits the frame, from Project Settings > Image Scaling. */
export function newFit(p: Project, m?: Media): Pick<Clip, 'fit' | 'tf'> {
  const f = setOf(p).fit as string
  if (f === 'fit' || f === 'contain') return { fit: 'contain' }
  if (f === 'center' && m?.w && m.h) {  // its own pixels in the middle: neither made bigger nor smaller
    const s = setOf(p), [w, h] = String(s.res).split('x').map(Number), k = Math.min(w / m.w, h / m.h)
    return { fit: 'contain', tf: { ...TF0, s: +Math.max(0.05, Math.min(10, 1 / k)).toFixed(4) } }
  }
  return { fit: f === 'stretch' ? 'fill' : 'cover' }
}
type BoxItem = [icon: React.ReactNode, name: string, key: string, run: () => void, off?: boolean, on?: boolean]
/** With the position lock on, drags on the timeline may trim but not move: starts, rows and the order of clips stay. */
export function holdPlace(old: Project, next: Project): Project {
  const keep = (a: any[] = [], b: any[] = []) => b.map((x) => { const o = a.find((y) => y.id === x.id); return o && Math.abs(freeLen(o) - freeLen(x)) < 0.002 && (o.start !== x.start || rowOf(o) !== rowOf(x)) ? { ...x, start: o.start, row: o.row } : x })
  const same = old.clips.length === next.clips.length && old.clips.every((c) => next.clips.some((y) => y.id === c.id))
  return { ...next, clips: same ? old.clips.map((c) => next.clips.find((y) => y.id === c.id)!) : next.clips, texts: keep(old.texts, next.texts), overlays: keep(old.overlays, next.overlays), audio: keep(old.audio, next.audio), ...(next.adjust ? { adjust: keep(old.adjust, next.adjust) } : {}) }
}
/** Every tool with its picture, name and key, in groups. */
function ToolBox({ groups, close }: { groups: [string, BoxItem[]][]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-toolbox]')) close() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    addEventListener('pointerdown', out); addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc, true) }
  }, [])
  return <div ref={ref} role="dialog" aria-label="All tools" tabIndex={-1} className="nle-box">
    {groups.map(([g, l]) => <section key={g}><h4>{g}</h4><div>{l.map(([ic, n, k, run, off, on]) => (
      <button key={n} disabled={off} aria-pressed={on} title={k ? `${n} (${k})` : n} onClick={() => { close(); run() }}>{ic}<span>{n}</span>{!TOUCH && k && <kbd>{k}</kbd>}</button>))}</div></section>)}
  </div>
}
/** Split every track at `now` (track linkage). */
function splitAll(p: Project, now: number, media: Record<string, Media>): Project {
  const st = starts(p)
  let changed = false
  const clips = p.clips.flatMap((c, k) => {
    const local = now - st[k]
    if (local <= 0.05 || local >= clipLen(c) - 0.05) return [c]
    changed = true
    const cut = c.in + local * c.speed
    return [{ ...c, out: cut, ...cutAt(c, local, true) }, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) }]
  })
  const texts = p.texts.flatMap((x) => {
    if (now <= x.start + 0.1 || now >= x.start + x.dur - 0.1) return [x]
    changed = true; return [{ ...x, dur: now - x.start, ...cutAt(x, now - x.start, true) }, { ...x, id: uid(), start: now, dur: x.start + x.dur - now, ...cutAt(x, now - x.start, false) }]
  })
  const overlays = p.overlays.flatMap((o) => {
    if (now <= o.start + 0.1 || now >= o.start + o.dur - 0.1) return [o]
    changed = true; const d = now - o.start, isV = media[o.media]?.kind === 'video'
    return [{ ...o, dur: d, ...cutAt(o, d, true) }, { ...o, id: uid(), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in, ...cutAt(o, d, false) }]
  })
  const audio = p.audio.flatMap((a) => {
    const cut = a.in + now - a.start
    if (cut <= a.in + 0.1 || cut >= a.out - 0.1) return [a]
    changed = true; return [{ ...a, out: cut, ...cutAt(a, cut - a.in, true) }, { ...a, id: uid(), start: now, in: cut, ...cutAt(a, cut - a.in, false) }]
  })
  return changed ? { ...p, clips, texts, overlays, audio } : p
}

/** Export settings (studio.export_opts): format, size by the short side, frames a second, video bitrate. */
type ExpOpts = { fmt: 'mp4' | 'hevc' | 'webm' | 'gif' | 'audio'; res: 'project' | '720' | '1440' | '2160'; fps: number; rate: string }
const EXP0: ExpOpts = { fmt: 'mp4', res: 'project', fps: 30, rate: '' }
function ExportSettings({ o, set, short }: { o: ExpOpts; set: (o: ExpOpts) => void; short: number }) {
  const seg = <T extends string | number>(items: [T, string][], v: T, put: (v: T) => void, cols = items.length) => (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}>{items.map(([k, l]) => (
      <button key={String(k)} className="nle-seg !h-7 !text-[11px] !px-0" aria-pressed={v === k} onClick={() => put(k)}>{l}</button>))}</div>)
  const vid = o.fmt !== 'audio' && o.fmt !== 'gif'
  return <div className="space-y-1.5">
    <div className="text-[11px] text-slate-400">Format</div>
    {seg<ExpOpts['fmt']>([['mp4', 'MP4'], ['hevc', 'HEVC'], ['webm', 'WebM'], ['gif', 'GIF'], ['audio', 'Sound']], o.fmt, (fmt) => set({ ...o, fmt }))}
    {vid && <><div className="text-[11px] text-slate-400">Size</div>
      {seg<ExpOpts['res']>([['720', '720p'], ['project', `${short}p`], ['1440', '1440p'], ['2160', '4K']], o.res, (res) => set({ ...o, res }))}
      <div className="text-[11px] text-slate-400">Frames a second</div>
      {seg<number>([[24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60']], o.fps, (fps) => set({ ...o, fps }))}
      {o.fmt !== 'webm' && <><div className="text-[11px] text-slate-400">Video bitrate</div>
        {seg<string>([['', 'Auto'], ['4M', '4 Mb'], ['8M', '8 Mb'], ['16M', '16 Mb'], ['40M', '40 Mb']], o.rate, (rate) => set({ ...o, rate }))}</>}</>}
    <div className="text-[11px] text-slate-500 leading-snug">{o.fmt === 'hevc' ? 'HEVC (H.265): about half the size at the same quality; plays on phones and new PCs.'
      : o.fmt === 'webm' ? 'WebM (VP9) for the web.' : o.fmt === 'gif' ? 'A looping GIF, 640 px wide, 15 frames a second, no sound.'
        : o.fmt === 'audio' ? 'Only the mixed sound, as an .m4a file.' : 'MP4 (H.264): plays everywhere.'}</div>
  </div>
}
// ── keyboard shortcuts: a list of every action and its keys; any key can be changed (saved on this PC) ──
// ── version history: earlier versions kept from the autosaves (studio.history) ──
type Version = { id: string; at: number; label: string; name: string; clips: number; texts: number; audio: number; dur: number }
function ago(at: number) {
  const s = Math.max(0, Date.now() / 1000 - at)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  const d = new Date(at * 1000), today = new Date().toDateString() === d.toDateString()
  return today ? `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
function HistoryMenu({ pid, onRestore }: { pid: string; onRestore: (p: Project) => void }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Version[] | null>(null)
  const [sure, setSure] = useState('')
  const load = () => api<{ versions: Version[] }>(`/api/video/studio/projects/${pid}/history`).then((r) => setList(r.versions)).catch((e) => { setList([]); toast(String(e?.message || e)) })
  const back = async (v: Version) => {
    try {
      const r = await post(`/api/video/studio/projects/${pid}/history/${v.id}/restore`, {})
      setOpen(false); setSure(''); onRestore(r.project)
    } catch (e) { toast(String((e as Error)?.message || e)) }
  }
  return <div className="relative">
    <button className="nle-icon" title="Version history" aria-expanded={open} onClick={() => { setOpen((o) => !o); setSure(''); if (!open) { setList(null); load() } }}><HistoryIcon size={15} /></button>
    {open && <div className="nle-hist absolute right-0 top-9 z-30 w-80 max-h-[70vh] overflow-y-auto scroll-thin rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1.5 shadow-2xl" onMouseLeave={() => { setOpen(false); setSure('') }}>
      <div className="px-2.5 pt-1.5 pb-2 text-[12px] text-[var(--nle-t1)]">Version history<div className="text-[10.5px] text-slate-500">A version is kept every 2 minutes while you edit (the last 40).</div></div>
      {list === null ? <div className="px-3 py-4 text-[12px] text-slate-400 flex items-center gap-2"><Loader2 size={13} className="animate-spin" />Loading</div>
        : !list.length ? <div className="px-3 py-4 text-[12px] text-slate-400">No earlier versions yet. Keep editing; they appear here.</div>
          : list.map((v) => (
            <div key={v.id} className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/5">
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] text-white">{ago(v.at)}{v.label && <span className="ml-1.5 text-[10.5px] text-amber-300/90">{v.label}</span>}</div>
                <div className="text-[11px] text-slate-400 truncate">{v.clips} clip{v.clips === 1 ? '' : 's'} · {v.texts} text{v.texts === 1 ? '' : 's'}{v.audio ? ` · ${v.audio} sound` : ''} · {fmt(v.dur)}</div>
              </div>
              {sure === v.id
                ? <button className="btn btn-primary !h-7 !px-2.5 !text-[11.5px]" onClick={() => back(v)}>Go back</button>
                : <button className="hud-btn !h-7 !px-2.5 !text-[11.5px]" title="Open this version (your current edit is kept in the list)" onClick={() => setSure(v.id)}>Restore</button>}
            </div>))}
    </div>}
  </div>
}
const SHAPES: [string, string][] = [['9:16', 'Tall 9:16'], ['1:1', 'Square 1:1'], ['16:9', 'Wide 16:9'], ['4:5', 'Post 4:5']]
function ExportMenu({ onPick, t, dur, span, cover, setCover, lufs, setLufs, short, aspect }: {
  onPick: (q: string, range?: [number, number], opts?: ExpOpts, shapes?: string[]) => void; short: number; aspect: string; t: number; dur: number; span: [number, number] | null; cover?: number | null; setCover: (v: number | null) => void
  lufs?: number; setLufs: (v: number | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const [part, setPart] = useState<'all' | 'sel' | 'range'>('all')
  const [more, setMore] = useState<string[]>([])  // other shapes to export in the same go
  const shapes = more.length ? [aspect, ...SHAPES.map(([k]) => k).filter((k) => k !== aspect && more.includes(k))] : undefined
  const [opts, setOpts0] = useState<ExpOpts>(() => { try { return { ...EXP0, ...JSON.parse(localStorage.getItem('nle.exportOpts') || '{}') } } catch { return EXP0 } })
  const setOpts = (o: ExpOpts) => { setOpts0(o); localStorage.setItem('nle.exportOpts', JSON.stringify(o)) }
  const [rg, setRg] = useState<[number, number]>([0, dur])
  const r: [number, number] = [Math.min(rg[0], dur), Math.min(rg[1] || dur, dur)]
  const range = part === 'sel' && span ? span : part === 'range' ? r : undefined
  const bad = part === 'sel' ? !span : part === 'range' && r[1] - r[0] < 0.2
  return (
    <div className="relative">
      <button className="btn btn-primary !h-9 !px-4 text-sm" onClick={() => setOpen((v) => !v)}><Download size={15} />Export</button>
      {open && (
        <div className="absolute right-0 top-11 z-20 w-72 max-h-[calc(100vh-90px)] overflow-y-auto scroll-thin rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1.5 shadow-2xl" onMouseLeave={() => setOpen(false)}>
          {[['draft', 'Fast draft', 'Quick check'], ['looks', 'High quality', 'For sharing (recommended)'], ['delivery', 'Best quality', 'Largest file, slowest']].map(([q, l, d]) => (
            <button key={q} disabled={bad} className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 disabled:opacity-40" onClick={() => { setOpen(false); onPick(q, range, opts, shapes) }}>
              <div className="text-sm text-[var(--nle-t1)]">{l}</div><div className="text-[11px] text-slate-500">{d}</div>
            </button>
          ))}
          <div className="mt-1 pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">Settings</div>
            <ExportSettings o={opts} set={setOpts} short={short} />
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1">Also export as</div>
            <div className="grid grid-cols-3 gap-1">{SHAPES.filter(([k]) => k !== aspect).map(([k, l]) => (
              <button key={k} className="nle-seg !h-7 !text-[11px] !px-0" aria-pressed={more.includes(k)} title={`Also make a ${l} copy: the same edit reframed, exported right after`}
                onClick={() => setMore((m) => m.includes(k) ? m.filter((x) => x !== k) : [...m, k])}>{l}</button>))}</div>
            {shapes && <div className="text-[10.5px] text-slate-500 mt-1">{shapes.length} videos, one after another: {shapes.join(' · ')}</div>}
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">What to export</div>
            <div className="grid grid-cols-3 gap-1">{([['all', 'All'], ['sel', 'Selection'], ['range', 'A range']] as const).map(([k, l]) => (
              <button key={k} className="nle-seg !h-7 !text-[11px]" aria-pressed={part === k} onClick={() => setPart(k)}>{l}</button>))}</div>
            {part === 'sel' && <div className="text-[11px] text-slate-500 mt-1.5">{span ? `${fmt(span[0])} to ${fmt(span[1])} (the selected item)` : 'Select a clip, text or sound on the timeline first.'}</div>}
            {part === 'range' && <div className="mt-1.5 space-y-1">
              <div className="text-[11px] text-slate-500">{fmt(r[0])} to {fmt(r[1])} · {(r[1] - r[0]).toFixed(1)} s</div>
              <div className="flex gap-1.5">
                <button className="hud-btn !h-7 flex-1 justify-center !text-[11px]" onClick={() => setRg([+t.toFixed(3), Math.max(r[1], t + 0.2)])}>Start at playhead</button>
                <button className="hud-btn !h-7 flex-1 justify-center !text-[11px]" onClick={() => setRg([Math.min(r[0], Math.max(0, t - 0.2)), +t.toFixed(3)])}>End at playhead</button>
              </div></div>}
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">Sound loudness</div>
            <div className="grid grid-cols-4 gap-1">{([[undefined, 'As is'], [-14.5, '−14.5'], [-16, '−16'], [-23, '−23']] as const).map(([k, l]) => (
              <button key={l} className="nle-seg !h-7 !text-[11px]" aria-pressed={lufs === k || (k === -14.5 && lufs === -14)} onClick={() => setLufs(k)}>{l}</button>))}</div>
            <div className="text-[11px] text-slate-500 mt-1.5">{lufs === -14.5 ? '−14.5 LUFS: YouTube, TikTok, Instagram, Spotify.' : lufs === -16 ? '−16 LUFS: podcasts and Apple.' : lufs === -23 ? '−23 LUFS: TV broadcast.' : 'Sound is kept as mixed. Pick a target to bring the whole video to one loudness.'}</div>
          </div>
          <div className="pt-2 px-3 pb-1 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)]">Cover picture</div>
            <div className="text-[11px] text-slate-500 mb-1.5">{cover == null ? 'None. Saved as a .jpg beside the video.' : `Frame at ${fmt(cover)}, saved as a .jpg beside the video.`}</div>
            <div className="flex gap-1.5">
              <button className="hud-btn !h-7 flex-1 justify-center" onClick={() => setCover(+t.toFixed(3))}>Use playhead</button>
              {cover != null && <button className="hud-btn !h-7" onClick={() => setCover(null)}>Clear</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
export { LANGS }
