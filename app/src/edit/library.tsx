/** The library on the left: categories, search, favorites, tiles with a preview, text looks and graphics. */
import { Plus, Search, Star } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { fontCss } from '../fonts'
import { DesignArt, DESIGNS } from '../textkit/Designed'
import { LOOKS, gradeThumb, withFilter, type Grade } from '../grade'
import { type Clip, type Txt, type Project, type Sel, TRANSX, txCss, uid, type LTab } from './model'
import { say, live } from './files'
import { TFX, TFX_CATS, tfxStyle, useTileClock, PicMode, usePicSrc } from './motion'

export type Peek = { f: (c: Clip) => Clip } | null
export const LIB_TABS: LTab[] = ['media', 'audio', 'captions', 'text', 'effects', 'trans', 'filters', 'stickers', 'cutout', 'smart']
export type LibItem = { id: string; name: string; cats: string[]; art: React.ReactNode; on?: boolean; apply: () => void; peek?: (c: Clip) => Clip; disabled?: boolean; title?: string }
const favKey = (k: string) => `fulato.fav.${k}`
export function useFav(store: string) {
  const [fav, setFav] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(favKey(store)) || '[]') } catch { return [] } })
  const star = (id: string) => { const n = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id]; setFav(n); localStorage.setItem(favKey(store), JSON.stringify(n)) }
  return [fav, star] as const
}
/** Same layout as the asset library: category list on the left, a scrolling area on the right. */
export function CatPanel({ cats, cat, setCat, children, label, onDrop }: {
  cats: [string, React.ReactNode, number?][]; cat: string; setCat: (k: string) => void; children: React.ReactNode; label?: string; onDrop?: (f: FileList) => void
}) {
  const [drop, setDrop] = useState(false)
  return <>
    <nav className="nle-cats" aria-label={label || 'Categories'}>{cats.map(([k, l, n]) => k.startsWith('-') ? <div key={k} className="nle-cat-h">{l}</div> : (
      <button key={k} aria-current={cat === k ? 'true' : undefined} onClick={() => setCat(k)}>{k === 'fav' && <Star size={11} />}<span className="truncate">{l}</span>{n !== undefined && <span className="nle-cat-n">{n}</span>}</button>))}</nav>
    <div className={`flex-1 min-w-0 min-h-0 overflow-y-auto scroll-thin p-2.5 ${drop ? 'ring-2 ring-inset ring-[var(--nle-acc-hi)]' : ''}`}
      onDragOver={onDrop && ((e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } })} onDragLeave={() => setDrop(false)}
      onDrop={onDrop && ((e) => { setDrop(false); if (e.dataTransfer.files.length) { e.preventDefault(); onDrop(e.dataTransfer.files) } })}>{children}</div>
  </>
}
export function Library({ store, cats, items, cols = 3, top, foot, setPeek, empty, demo }: {
  demo?: boolean; store: string; cats: [string, string][]; items: LibItem[]; cols?: 2 | 3 | 4 | 6; top?: React.ReactNode; foot?: React.ReactNode; setPeek?: (p: Peek) => void; empty?: string
}) {
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [scene, setScene] = useState(() => localStorage.getItem('fulato.lib.pic') !== 'clip')
  const flip = (v: boolean) => { setScene(v); localStorage.setItem('fulato.lib.pic', v ? 'scene' : 'clip') }
  const [fav, setFav] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(favKey(store)) || '[]') } catch { return [] } })
  useEffect(() => () => setPeek?.(null), [])
  const star = (id: string) => { const n = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id]; setFav(n); localStorage.setItem(favKey(store), JSON.stringify(n)) }
  const words = q.trim().toLowerCase()
  const shown = items.filter((it) => (cat === 'all' || (cat === 'fav' ? fav.includes(it.id) : it.cats.includes(cat))) && (!words || it.name.toLowerCase().includes(words)))
  const all: [string, string][] = [['fav', 'Favorites'], ['all', 'All'], ...cats]
  // columns follow the panel width (no fixed count), so tiles never squash or overflow when the window is resized
  const grid = cols === 2 ? 'grid-cols-[repeat(auto-fill,minmax(82px,1fr))]' : cols === 4 ? 'grid-cols-[repeat(auto-fill,minmax(64px,1fr))]' : cols === 6 ? 'grid-cols-[repeat(auto-fill,minmax(44px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(72px,1fr))]'
  return <PicMode.Provider value={scene || !!demo}>
    <nav className="nle-cats" aria-label="Categories">{all.map(([k, l]) => (
      <button key={k} aria-current={cat === k ? 'true' : undefined} onClick={() => setCat(k)}>{k === 'fav' && <Star size={11} />}{l}</button>))}</nav>
    <div className="flex-1 min-w-0 flex flex-col min-h-0">
      <div className="p-2 pb-1.5 space-y-2 shrink-0">
        <label className="nle-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search" /></label>
        {top}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin px-2 pb-3" onMouseLeave={() => setPeek?.(null)}>
        <div className="flex items-center gap-2 py-1"><span className="flex-1 text-[11px] text-[var(--nle-t3)]">{all.find(([k]) => k === cat)?.[1]} · {shown.length}</span>
          {store !== 'stickers' && store !== 'text' && !demo && <div className="nle-seg2" role="group" aria-label="Tile pictures">
            <button aria-pressed={scene} onClick={() => flip(true)} title="Show every item on the sample picture">Sample</button>
            <button aria-pressed={!scene} onClick={() => flip(false)} title="Show every item on a frame of your clip">My clip</button></div>}
        </div>
        {!shown.length ? <div className="text-[12px] text-[var(--nle-t3)] py-6 text-center">{cat === 'fav' ? say('Click the ☆ on an item to keep it here.', 'Tap the ☆ on an item to keep it here.') : words ? 'Nothing matches your search.' : empty || 'Nothing here yet.'}</div>
          : <div className={`grid ${grid} gap-x-1.5 gap-y-2`}>{shown.map((it) => (
            <div key={it.id} className="nle-lib" aria-disabled={it.disabled || undefined}>
              <button className="nle-lib-art" aria-pressed={!!it.on} disabled={it.disabled} title={it.title || it.name} onClick={it.apply}
                onMouseEnter={() => it.peek && !it.disabled && setPeek?.({ f: it.peek })} onFocus={() => it.peek && setPeek?.({ f: it.peek })} onBlur={() => setPeek?.(null)}>{it.art}</button>
              <button className="nle-lib-star" aria-pressed={fav.includes(it.id)} title={fav.includes(it.id) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => star(it.id)}><Star size={11} fill={fav.includes(it.id) ? 'currentColor' : 'none'} /></button>
              <div className="nle-lib-name">{it.name}</div>
            </div>))}</div>}
        {foot}
      </div>
    </div>
  </PicMode.Provider>
}
/** A frame with a CSS look, for library tiles. */
export function Pic({ mid, filter, cls, children }: { mid?: string; filter?: string; cls?: string; children?: React.ReactNode }) {
  const src = usePicSrc()(mid)
  return <span className={`nle-pic ${cls || ''}`}>{src ? <img src={src} alt="" loading="lazy" style={{ filter: filter || undefined }} /> : <i className="nle-pic-ph" />}{children}</span>
}
/** Pixelated copy of a frame, drawn small then scaled up. */
export function PixPic({ mid }: { mid?: string }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const src = usePicSrc()(mid)
  useEffect(() => {
    if (!src) return
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = src
    im.onload = () => { const c = cv.current; if (!c) return; const x = c.getContext('2d')!; c.width = 16; c.height = 12; x.drawImage(im, 0, 0, 16, 12) }
  }, [src])
  return <span className="nle-pic"><canvas ref={cv} style={{ imageRendering: 'pixelated' }} /></span>
}
/** A frame of the user's clip drawn through the real color engine (same as the preview and export). */
const GRADE_THUMBS = new Map<string, string>()
export function GradePic({ mid, g, id }: { mid?: string; g: Grade; id: string }) {
  const base = usePicSrc()(mid)
  const key = `${base}|${id}`
  const [src, setSrc] = useState(() => GRADE_THUMBS.get(key) || '')
  useEffect(() => {
    if (!base || GRADE_THUMBS.has(key)) { setSrc(GRADE_THUMBS.get(key) || ''); return }
    let live = true
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = base
    im.onload = () => { const u = gradeThumb(im, withFilter(g), 120, 120); if (u) GRADE_THUMBS.set(key, u); if (live) setSrc(u) }
    return () => { live = false }
  }, [key])
  return <span className="nle-pic">{src ? <img src={src} alt="" /> : base ? <img src={base} alt="" loading="lazy" /> : <i className="nle-pic-ph" />}</span>
}
export function TrPic({ a, b, k }: { a?: string; b?: string; k: string }) {
  const scene = useContext(PicMode), src = usePicSrc(), A = src(a), B = scene ? src(b, true) : src(b)
  const js = !!TRANSX[k], hot = js
  const [box, now] = useTileClock<HTMLSpanElement>(js)
  const ph = (now / 1.6) % 1, u = Math.min(1, Math.max(0, (ph - 0.15) / 0.45))
  const st: React.CSSProperties = !scene && b === a ? { filter: 'hue-rotate(150deg) saturate(1.3)' } : {}
  const jsSt: React.CSSProperties = js ? (hot ? { ...txCss(TRANSX[k], u), opacity: (txCss(TRANSX[k], u).opacity as number) ?? 1, ...(st.filter && !TRANSX[k].from.filter ? { filter: st.filter } : {}) } : { opacity: 0 }) : st
  return <span ref={box} className={`nle-pic nle-tr ${js ? 'tr-js' : `tr-${k}`}`}>
    {A ? <img src={A} alt="" loading="lazy" /> : <i className="nle-pic-ph" />}{B && <img src={B} alt="" loading="lazy" className="b" style={jsSt} />}</span>
}
export const FILTER_CATS: [string, string][] = [['portrait', 'Portrait'], ['life', 'Life'], ['landscape', 'Landscape'], ['night', 'Night'], ['mono', 'Mono'], ['movies', 'Movies'], ['film', 'Film'], ['retro', 'Retro'], ['food', 'Food'], ['editorial', 'Editorial']]
export const FILTER_CAT: Record<string, string[]> = {
  '': ['portrait', 'life', 'night', 'mono', 'film', 'editorial'], ...Object.fromEntries(LOOKS.map(([k, l]) => [k, l.cats || []])),
}
export const TRANS_CATS: [string, string][] = [['basic', 'Basic'], ['light', 'Light'], ['slide', 'Slide'], ['wipe', 'Wipe'], ['shape', 'Shape'], ['camera', 'Camera'], ['glitch', 'Glitch'], ['blur', 'Blur']]
export const TRANS_CAT: Record<string, string[]> = {
  ...Object.fromEntries(Object.entries(TRANSX).map(([k, d]) => [k, d.cats])),
  none: ['basic'], fade: ['basic'], black: ['basic', 'light'], white: ['light'], blur: ['light', 'camera', 'blur'], 'slide-left': ['slide'], 'slide-up': ['slide'], 'slide-right': ['slide'], 'slide-down': ['slide'],
  'whip-left': ['slide', 'camera', 'blur'], 'whip-right': ['slide', 'camera', 'blur'], drop: ['slide'], wipe: ['wipe'], 'wipe-right': ['wipe'], 'wipe-up': ['wipe'], 'wipe-down': ['wipe'], 'split-v': ['wipe', 'shape'], 'split-h': ['wipe', 'shape'],
  iris: ['shape'], diagonal: ['shape', 'wipe'], zoom: ['camera'], 'zoom-out': ['camera'], spin: ['camera'], pop: ['camera', 'basic'], 'box': ['shape'], 'corner': ['shape', 'wipe'], 'diamond': ['shape'], 'flip': ['camera'], 'turn': ['camera', 'slide'], 'zoom-blur': ['camera', 'light', 'blur'], 'glitch': ['light', 'glitch'], 'swirl': ['camera'], 'stretch': ['shape'], 'tilt': ['slide'], 'bounce': ['slide'],
}
export function newText(p: Project, commit: (p: Project) => void, at: number, setSel: (s: Sel) => void, ch: Partial<Txt>) {
  const x: Txt = { id: uid(), text: 'Your text', start: at, dur: 3, x: 0.5, y: 0.3, size: 80, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true, ...ch }
  commit({ ...p, texts: [...p.texts, x] }); setSel({ kind: 'text', id: x.id })
}
const TEXT_PRESETS: [string, Partial<Txt>][] = [
  ['Title', { text: 'Title', size: 120, font: 'bold', y: 0.3, stroke: true, anim: 'pop' }],
  ['Subtitle', { text: 'Subtitle', size: 64, font: 'sans', y: 0.42, stroke: true, anim: 'fade' }],
  ['Lower third', { text: 'Name · Role', size: 52, font: 'sans', y: 0.82, bg: '#000000', stroke: false, anim: 'slide' }],
  ['Caption box', { text: 'Your caption', size: 60, font: 'bold', y: 0.75, bg: '#4f46e5', stroke: false, anim: 'pop' }],
  ['Yellow pop', { text: 'WOW', size: 150, font: 'bold', y: 0.5, color: '#facc15', stroke: true, anim: 'bounce' }],
  ['Word by word', { text: 'One word at a time', size: 72, font: 'bold', y: 0.6, stroke: true, anim: 'words' }],
  ['Serif quote', { text: '“A quote”', size: 84, font: 'serif', y: 0.45, stroke: false, anim: 'blur' }],
  ['Code label', { text: 'npm run dev', size: 56, font: 'mono', y: 0.2, bg: '#111827', stroke: false, anim: 'fade' }],
  ['Big headline', { text: 'BIG NEWS', size: 170, font: 'bold', y: 0.35, color: '#ffffff', stroke: true, anim: 'zoom' }],
  ['Red alert', { text: 'BREAKING', size: 96, font: 'bold', y: 0.2, color: '#ffffff', bg: '#dc2626', stroke: false, anim: 'slide' }],
  ['Neon pink', { text: 'Tonight', size: 110, font: 'serif', y: 0.4, color: '#f472b6', stroke: true, anim: 'blur' }],
  ['Mint label', { text: 'New', size: 70, font: 'bold', y: 0.15, color: '#052e16', bg: '#6ee7b7', stroke: false, anim: 'pop' }],
  ['Sky title', { text: 'Travel diary', size: 100, font: 'serif', y: 0.3, color: '#7dd3fc', stroke: true, anim: 'fade' }],
  ['Orange punch', { text: 'SALE', size: 160, font: 'bold', y: 0.5, color: '#fb923c', stroke: true, anim: 'bounce' }],
  ['Clean caption', { text: 'Clean caption', size: 58, font: 'sans', y: 0.78, color: '#ffffff', stroke: true, anim: 'fade' }],
  ['Yellow words', { text: 'Every word pops', size: 70, font: 'bold', y: 0.72, color: '#fde047', stroke: true, anim: 'words' }],
  ['Boxed caption', { text: 'Boxed caption', size: 56, font: 'sans', y: 0.8, color: '#ffffff', bg: '#000000', stroke: false, anim: 'pop' }],
  ['Purple box', { text: 'Subscribe', size: 64, font: 'bold', y: 0.85, color: '#ffffff', bg: '#7c3aed', stroke: false, anim: 'slide' }],
  ['Mono tag', { text: '#tag', size: 60, font: 'mono', y: 0.1, color: '#a3e635', stroke: false, anim: 'words' }],
  ['Quiet note', { text: 'a quiet note', size: 50, font: 'serif', y: 0.88, color: '#e5e7eb', stroke: false, anim: 'blur' }],
  ['Indic title', { text: 'शीर्षक', size: 110, font: 'bangla', y: 0.3, color: '#ffffff', stroke: true, anim: 'pop' }],
  ['Countdown', { text: '3 · 2 · 1', size: 130, font: 'bold', y: 0.5, color: '#ffffff', stroke: true, anim: 'zoom' }],
]
const TEXT_CAT: Record<string, string[]> = {
  Title: ['titles'], Subtitle: ['titles'], 'Lower third': ['labels', 'captions'], 'Caption box': ['captions'], 'Yellow pop': ['titles', 'bold'], 'Word by word': ['captions'], 'Serif quote': ['titles', 'elegant'], 'Code label': ['labels'],
  'Big headline': ['titles', 'bold'], 'Red alert': ['labels', 'bold'], 'Neon pink': ['titles', 'elegant'], 'Mint label': ['labels'], 'Sky title': ['titles', 'elegant'], 'Orange punch': ['bold'],
  'Clean caption': ['captions'], 'Yellow words': ['captions', 'bold'], 'Boxed caption': ['captions'], 'Purple box': ['labels'], 'Mono tag': ['labels'], 'Quiet note': ['elegant', 'captions'], 'Indic title': ['titles'], Countdown: ['bold', 'titles'],
}
// more original text styles: each of the five groups gets 10 colors x 3 looks
const TEXT_TONES: [string, string, string][] = [['White', '#ffffff', '#111827'], ['Gold', '#facc15', '#422006'], ['Coral', '#fb7185', '#ffffff'], ['Sky', '#7dd3fc', '#0c4a6e'], ['Mint', '#6ee7b7', '#052e16'],
  ['Lilac', '#c4b5fd', '#2e1065'], ['Orange', '#fb923c', '#ffffff'], ['Lime', '#a3e635', '#1a2e05'], ['Rose', '#f9a8d4', '#500724'], ['Ice', '#e0f2fe', '#0f172a']]
const TEXT_LOOKS: [string, string, string, (c: string, d: string) => Partial<Txt>][] = [
  ['titles', 'Title', 'Title', (c) => ({ size: 120, font: 'bold', y: 0.3, color: c, stroke: true, anim: 'pop' })],
  ['titles', 'Headline', 'HEADLINE', (c) => ({ size: 140, font: 'bold', y: 0.35, color: c, stroke: true, anim: 'zoom' })],
  ['titles', 'Heading', 'Heading', (c) => ({ size: 104, font: 'serif', y: 0.3, color: c, stroke: true, anim: 'fade' })],
  ['captions', 'Caption', 'Your caption here', (c) => ({ size: 58, font: 'bold', y: 0.78, color: c, stroke: true, anim: 'fade' })],
  ['captions', 'Words', 'Word by word', (c) => ({ size: 66, font: 'bold', y: 0.72, color: c, stroke: true, anim: 'words' })],
  ['captions', 'Caption box', 'Boxed caption', (c, d) => ({ size: 56, font: 'sans', y: 0.8, color: d, bg: c, stroke: false, anim: 'pop' })],
  ['labels', 'Label', 'Label', (c, d) => ({ size: 56, font: 'bold', y: 0.15, color: d, bg: c, stroke: false, anim: 'slide' })],
  ['labels', 'Tag', '#tag', (c) => ({ size: 58, font: 'mono', y: 0.12, color: c, stroke: false, anim: 'words' })],
  ['labels', 'Badge', 'NEW', (c, d) => ({ size: 64, font: 'bold', y: 0.18, color: d, bg: c, stroke: false, anim: 'bounce' })],
  ['bold', 'Punch', 'WOW', (c) => ({ size: 160, font: 'bold', y: 0.5, color: c, stroke: true, anim: 'bounce' })],
  ['bold', 'Shout', 'NOW!', (c) => ({ size: 170, font: 'bold', y: 0.45, color: c, stroke: true, anim: 'zoom' })],
  ['bold', 'Impact', 'BOOM', (c) => ({ size: 150, font: 'bold', y: 0.5, color: c, stroke: true, anim: 'pop' })],
  ['elegant', 'Serif', 'Elegant', (c) => ({ size: 96, font: 'serif', y: 0.4, color: c, stroke: false, anim: 'blur' })],
  ['elegant', 'Quote', '“A quote”', (c) => ({ size: 80, font: 'serif', y: 0.45, color: c, stroke: false, anim: 'fade' })],
  ['elegant', 'Whisper', 'softly', (c) => ({ size: 64, font: 'serif', y: 0.85, color: c, stroke: false, anim: 'blur' })],
]
for (const [cat, look, text, mk] of TEXT_LOOKS) for (const [tone, c, d] of TEXT_TONES) {
  const n = `${tone} ${look.toLowerCase()}`
  if (TEXT_CAT[n]) continue
  TEXT_PRESETS.push([n, { text, ...mk(c, d) }]); TEXT_CAT[n] = [cat]
}
type GPart = Partial<Txt> & { dt?: number }
const LT = (name: Partial<Txt>, role: Partial<Txt>, al: 'l' | 'r' = 'l'): GPart[] => {
  const x = al === 'l' ? 0.06 : 0.94
  return [{ text: 'Your Name', x, y: 0.79, size: 58, font: 'bold', anim: al === 'l' ? 'slide-right' : 'slide-left', out: 'fade', stroke: false, al, ...name },
    { text: 'Title or role', x, y: 0.855, size: 38, font: 'sans', anim: al === 'l' ? 'slide-right' : 'slide-left', out: 'fade', stroke: false, al, dt: 0.18, ...role }]
}
const GRAPHICS: [string, string, GPart[]][] = [
  ['lower', 'Classic', LT({ color: '#ffffff', bg: '#111827' }, { color: '#111827', bg: '#ffffff' })],
  ['lower', 'Red accent', LT({ color: '#ffffff', bg: '#e11d48' }, { color: '#ffffff', bg: '#111111' })],
  ['lower', 'Indigo', LT({ color: '#ffffff', bg: '#4f46e5' }, { color: '#e0e7ff', bg: '#312e81' })],
  ['lower', 'Minimal', LT({ color: '#ffffff', stroke: true, anim: 'fade' }, { color: '#e5e7eb', stroke: true, anim: 'fade' })],
  ['lower', 'Neon', LT({ tfx: 'neon-blue', anim: 'flicker-in' }, { color: '#bae6fd', stroke: true, anim: 'fade' })],
  ['lower', 'Gold', LT({ tfx: 'gold', font: 'serif', size: 64, anim: 'rise' }, { color: '#fef3c7', font: 'serif', stroke: true, anim: 'fade' })],
  ['lower', 'Right side', LT({ color: '#ffffff', bg: '#0f766e' }, { color: '#ccfbf1', bg: '#134e4a' }, 'r')],
  ['lower', 'Breaking news', [{ text: 'LIVE', x: 0.06, y: 0.8, size: 40, font: 'bold', color: '#ffffff', bg: '#dc2626', anim: 'pop', out: 'fade', stroke: false, al: 'l', loop: 'blink' },
    { text: 'Your headline goes here', x: 0.06, y: 0.87, size: 50, font: 'bold', color: '#ffffff', bg: '#0b1220', anim: 'wipe', out: 'fade', stroke: false, al: 'l', dt: 0.2 }]],
  ['title', 'Cinema', [{ text: 'The Title', y: 0.45, size: 130, font: 'serif', color: '#ffffff', anim: 'blur', out: 'fade', stroke: false },
    { text: 'A  FILM  BY  YOUR  NAME', y: 0.57, size: 36, font: 'sans', color: '#d1d5db', anim: 'fade', out: 'fade', stroke: false, dt: 0.6 }]],
  ['title', 'Big and bold', [{ text: 'BIG TITLE', y: 0.45, size: 170, font: 'bold', color: '#facc15', anim: 'zoom', out: 'zoom', stroke: true },
    { text: 'with a short line under it', y: 0.58, size: 48, font: 'bold', color: '#111111', bg: '#ffffff', anim: 'rise', out: 'fade', stroke: false, dt: 0.3 }]],
  ['title', 'Chapter', [{ text: 'CHAPTER 1', y: 0.4, size: 42, font: 'mono', color: '#facc15', anim: 'letters', out: 'fade', stroke: false },
    { text: 'The Beginning', y: 0.5, size: 112, font: 'serif', color: '#ffffff', anim: 'rise', out: 'fade', stroke: true, dt: 0.5 }]],
  ['title', 'Sunset', [{ text: 'Summer', y: 0.45, size: 160, font: 'bold', tfx: 'sunset', anim: 'pop', out: 'fade', stroke: false },
    { text: 'memories', y: 0.57, size: 60, font: 'serif', color: '#ffffff', anim: 'fade', out: 'fade', stroke: true, dt: 0.4 }]],
  ['title', 'Chrome', [{ text: 'CHROME', y: 0.47, size: 150, font: 'bold', tfx: 'chrome', anim: 'flip', out: 'fade', stroke: false },
    { text: 'presents', y: 0.36, size: 44, font: 'sans', color: '#e5e7eb', anim: 'fade', out: 'fade', stroke: true }]],
  ['title', 'Neon sign', [{ text: 'OPEN LATE', y: 0.47, size: 130, font: 'bold', tfx: 'neon-pink', anim: 'flicker-in', out: 'flicker-out', loop: 'flicker', stroke: false }]],
  ['title', 'Arch', [{ text: 'ONCE UPON A TIME', y: 0.5, size: 90, font: 'serif', color: '#ffffff', anim: 'letters', wm: 'fade', out: 'fade', stroke: true, arc: 0.45 }]],
  ['social', 'Subscribe', [{ text: 'SUBSCRIBE', y: 0.8, size: 64, font: 'bold', color: '#ffffff', bg: '#dc2626', anim: 'pop', out: 'pop', loop: 'pulse', stroke: false },
    { text: '🔔', x: 0.72, y: 0.8, size: 72, font: 'sans', anim: 'pop', out: 'fade', loop: 'swing', stroke: false, dt: 0.4 },
    { text: '👆', x: 0.56, y: 0.87, size: 70, font: 'sans', anim: 'rise', out: 'fade', stroke: false, dt: 0.8 }]],
  ['social', 'Like and subscribe', [{ text: '👍 LIKE', x: 0.485, y: 0.8, size: 56, font: 'bold', color: '#ffffff', bg: '#2563eb', anim: 'slide-right', out: 'fade', stroke: false, al: 'r' },
    { text: 'SUBSCRIBE', x: 0.515, y: 0.8, size: 56, font: 'bold', color: '#ffffff', bg: '#dc2626', anim: 'slide-left', out: 'fade', stroke: false, al: 'l', dt: 0.2, loop: 'pulse' }]],
  ['social', 'Follow', [{ text: '+ FOLLOW', y: 0.78, size: 60, font: 'bold', color: '#ffffff', bg: '#ec4899', anim: 'bounce', out: 'pop', stroke: false },
    { text: '@yourname', y: 0.86, size: 44, font: 'bold', color: '#ffffff', anim: 'fade', out: 'fade', stroke: true, dt: 0.3 }]],
  ['social', 'Comment below', [{ text: '💬 Tell me in the comments', y: 0.8, size: 50, font: 'bold', color: '#111827', bg: '#ffffff', anim: 'rise', out: 'fade', loop: 'bob', stroke: false }]],
  ['social', 'Swipe up', [{ text: '⬆', y: 0.8, size: 80, font: 'sans', color: '#ffffff', anim: 'fade', out: 'fade', loop: 'bob', stroke: true },
    { text: 'SWIPE UP', y: 0.87, size: 48, font: 'bold', color: '#ffffff', anim: 'letters', out: 'fade', stroke: true, dt: 0.2 }]],
  ['end', 'Thanks for watching', [{ text: 'Thanks for watching', y: 0.45, size: 100, font: 'serif', color: '#ffffff', anim: 'blur', out: 'fade', stroke: true },
    { text: 'See you next time', y: 0.56, size: 50, font: 'sans', color: '#d1d5db', anim: 'fade', out: 'fade', stroke: true, dt: 0.5 }]],
  ['end', 'Up next', [{ text: 'UP NEXT', y: 0.35, size: 54, font: 'bold', color: '#111111', bg: '#facc15', anim: 'pop', out: 'fade', stroke: false },
    { text: 'Your next video', y: 0.45, size: 84, font: 'bold', color: '#ffffff', anim: 'rise', out: 'fade', stroke: true, dt: 0.25 }]],
]
const GRAPHICS_CATS: [string, string][] = [['lower', 'Lower thirds'], ['title', 'Title cards'], ['social', 'Subscribe & social'], ['end', 'End cards']]
function newGraphic(p: Project, commit: (p: Project) => void, at: number, setSel: (s: Sel) => void, parts: GPart[]) {
  const k = Math.min(p.w, p.h) / 1080, dur = 4
  const made: Txt[] = parts.map(({ dt = 0, ...ch }) => ({ id: uid(), text: 'Text', x: 0.5, y: 0.5, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true,
    ...ch, start: +(at + dt).toFixed(3), dur: +(dur - dt).toFixed(3), size: Math.round((ch.size || 60) * k) }))
  commit({ ...p, texts: [...p.texts, ...made] }); setSel({ kind: 'text', id: made[0].id })
}
/** A project starter (studio_templates.json) drawn small for the home page: its gradient and texts with the real styles. */
export type StudioTemplate = { id: string; name: string; cat: string; aspect: string; dur: number; bg: string[]; texts: GPart[] }
export function TemplateArt({ t, h }: { t: StudioTemplate; h: number }) {
  const [a, b] = t.aspect.split(':').map(Number), w = Math.round((h * a) / b), k = Math.min(w, h) / 1080
  const col = (c?: string) => '#' + String(c || '0x111827').slice(2)
  return <span style={{ position: 'relative', overflow: 'hidden', display: 'block', borderRadius: 8, width: w, height: h, background: `radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,.35)), linear-gradient(${Math.atan2(h, w) * 180 / Math.PI + 90}deg, ${col(t.bg[0])}, ${col(t.bg[1])})` }}>
    {t.texts.map((q, i) => (
      <span key={i} style={{ position: 'absolute', whiteSpace: 'pre-wrap', left: `${(q.x ?? 0.5) * 100}%`, top: `${(q.y ?? 0.5) * 100}%`, lineHeight: 1.12, maxWidth: w * 0.9, width: 'max-content',
        transform: (q.al === 'l' ? 'translate(0,-50%)' : q.al === 'r' ? 'translate(-100%,-50%)' : 'translate(-50%,-50%)') + (q.arc ? ` perspective(${h}px) rotateX(${q.arc * 25}deg)` : ''),
        textAlign: q.al === 'l' ? 'left' : q.al === 'r' ? 'right' : 'center', fontFamily: fontCss(q.font || 'bold'), fontWeight: 800, fontSize: Math.max(4, (q.size || 60) * k), color: q.color || '#fff',
        background: q.bg && !q.tfx ? q.bg : undefined, padding: q.bg && !q.tfx ? '0.15em 0.45em' : undefined, borderRadius: '0.25em',
        WebkitTextStroke: q.stroke && !q.tfx ? '0.4px #000' : undefined, ...tfxStyle(q.tfx, q.color || '#ffffff') }}>{q.text}</span>))}
  </span>
}
/** A small drawing of a template for its tile (the real styles, shrunk). */
function GraphicArt({ parts }: { parts: GPart[] }) {
  return <span className="nle-pic relative overflow-hidden block" style={{ background: 'linear-gradient(135deg,#334155,#0f172a)' }}>{parts.map((q, i) => (
    <span key={i} className="absolute whitespace-nowrap" style={{ left: `${(q.x ?? 0.5) * 100}%`, top: `${(q.y ?? 0.5) * 100}%`, lineHeight: 1.1,
      transform: (q.al === 'l' ? 'translate(0,-50%)' : q.al === 'r' ? 'translate(-100%,-50%)' : 'translate(-50%,-50%)') + (q.arc ? ` perspective(80px) rotateX(${q.arc * 25}deg)` : ''),
      fontFamily: fontCss(q.font || 'bold'), fontWeight: 800, fontSize: Math.max(5, (q.size || 60) * 0.085), color: q.color || '#fff',
      background: q.bg && !q.tfx ? q.bg : undefined, padding: q.bg && !q.tfx ? '0.15em 0.45em' : undefined, borderRadius: '0.25em',
      WebkitTextStroke: q.stroke && !q.tfx ? '0.3px #000' : undefined, ...tfxStyle(q.tfx, q.color || '#ffffff') }}>{q.text}</span>))}</span>
}
/** The first whole words of a style's text, and a size at which the longest of them fits its tile. */
const tileWords = (s: string, max = 16) => s.split(/\s+/).reduce((a, w) => (a && (a + ' ' + w).length > max ? a : a ? a + ' ' + w : w), '')
const tileFont = (s: string, line = false) => Math.min(13, 50 / (Math.max(...(line ? [tileWords(s, 10)] : tileWords(s).split(' ')).map(w => w.length)) * (line ? 0.62 : 0.72)))
export function TextPane({ p, commit, at, setSel }: { p: Project; commit: (p: Project) => void; at: number; setSel: (s: Sel) => void }) {
  return <Library store="text" cols={2} cats={[['designs', 'Designs'], ...GRAPHICS_CATS.map(([k, l]) => ['g-' + k, l] as [string, string]), ['titles', 'Titles'], ['captions', 'Captions'], ['labels', 'Labels'], ['bold', 'Bold'], ['elegant', 'Elegant'], ['effects', 'Text effects'], ...TFX_CATS.map(([k, l]) => ['fx-' + k, '· ' + l] as [string, string])]}
    top={<button className="btn btn-primary w-full justify-center !h-8 text-[12.5px]" onClick={() => newText(p, commit, at, setSel, {})}><Plus size={14} />Add text</button>}
    items={TEXT_PRESETS.map(([n, ch]) => ({
      id: n, name: n, cats: TEXT_CAT[n] || [], title: `Add “${n}” at the playhead`, apply: () => newText(p, commit, at, setSel, ch),
      art: <span className="nle-pic nle-pic-text"><span className={`nle-an-${ch.anim}`} style={{ fontFamily: fontCss(ch.font || 'bold'), color: ch.color || '#fff', background: ch.bg || undefined, WebkitTextStroke: ch.stroke ? '0.6px #000' : undefined, fontSize: tileFont(ch.text || n, ch.anim === 'words'), whiteSpace: ch.anim === 'words' ? 'nowrap' : undefined }}>{tileWords(ch.text || n, ch.anim === 'words' ? 10 : 16)}</span></span>,
    })).concat(Object.entries(TFX).map(([k, fx]) => ({
      id: 'fx-' + k, name: fx.name, cats: ['effects', 'fx-' + fx.cat], title: `Add text with the “${fx.name}” effect`,
      apply: () => newText(p, commit, at, setSel, { tfx: k, stroke: false, color: '#ffffff', size: 110, anim: 'pop' }),
      art: <span className="nle-pic nle-pic-text nle-fxart"><b style={{ fontFamily: fontCss('bold'), fontWeight: 900, color: '#ffffff', ...tfxStyle(k, '#ffd84a') }}>ART</b></span>,
    }))).concat(Object.entries(DESIGNS).map(([k, d]) => ({
      id: 'dz-' + k, name: d.name, cats: ['designs', 'dz-' + d.cat], title: `Add text with the “${d.name}” design`,
      apply: () => newText(p, commit, at, setSel, { dz: k, stroke: false, color: '#ffffff', size: d.cat === 'caption' ? 80 : 120, anim: 'none' }),
      art: <DesignArt k={k} />,
    }))).concat(GRAPHICS.map(([cat, n, parts]) => ({
      id: 'g-' + n, name: n, cats: ['g-' + cat], title: `Add the “${n}” graphic at the playhead (${parts.length} text${parts.length > 1 ? 's' : ''}; edit each one)`,
      apply: () => newGraphic(p, commit, at, setSel, parts), art: <GraphicArt parts={parts} />,
    })))} />
}
const STICKERS: [string, string][] = [
  ['react', '🔥 ❤️ 😂 😍 👍 👏 🎉 👀 😮 🤯 😎 🙌 🥹 😭 🤣 😅 🤔 🙄 😴 🥳 🤩 😱 🫶 💀'],
  ['love', '💖 💕 💘 💝 💞 💓 💗 💜 💙 💚 💛 🧡 🤍 🖤 💋 🌹'],
  ['party', '🎈 🎂 🎁 🎊 🪅 🥂 🍾 🎆 🎇 🕺 💃 🎤 🎧 🎶'],
  ['nature', '🌸 🌺 🌻 🌼 🍀 🌿 🌈 ☀️ 🌙 ⭐ 🌊 ❄️ 🔆 🌴 🦋 🐝'],
  ['food', '🍕 🍔 🍟 🌮 🍩 🍪 🍰 🧁 🍫 🍿 ☕ 🧋 🍓 🍉 🥭 🍋'],
  ['symbols', '✨ 💯 ⚡ 🚀 💡 ✅ ❌ ⚠️ 📌 📢 🔔 💬 🔒 🏆 🥇 💰 📈 🎯 🔴 🟢'],
  ['arrows', '➡️ ⬅️ ⬆️ ⬇️ ↗️ ↘️ 🔄 🔁 ▶️ ⏸️ ⏩ 👉 👈 👆 👇 ☝️'],
  ['faces', '😀 😃 😄 😁 😆 😊 🙂 😉 😇 🥰 😘 😋 😜 🤪 🤗 🤫 🤭 😐 😑 😶 😏 😒 😬 😌 😔 😪 🤤 😷 🤒 🥵 🥶 🥴 😵 🤠 🤓 🧐 😕 😟 🙁 😯 😲 🥺 😦 😨 😰 😥 😢 😤 😡 🤬 😈 👻 👽 🤖 💩 🤡'],
  ['hands', '👋 🤚 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👊 ✊ 🤛 🤜 🫡 🙏 💪 🫵 ✍️ 🤝 👐'],
  ['animals', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦉 🦄 🐴 🐢 🐍 🐙 🐠 🐬 🐳 🦈 🐊 🦒 🐘 🦋 🐞'],
  ['sports', '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏏 🏓 🏸 🥊 🥋 ⛳ 🏹 🎣 🛹 🏂 🏋️ 🚴 🏊 🏆 🥈 🥉 🏅 🎖️'],
  ['gaming', '🎮 🕹️ 👾 🎲 ♟️ 🧩 🃏 🎯 🎰 💣 🗡️ 🛡️ 🏰 🐉 💎 🪙 ❤️‍🔥 ⚔️'],
  ['travel', '✈️ 🚗 🚕 🚌 🏎️ 🚲 🛵 🚀 🛸 🚁 ⛵ 🚢 🗺️ 🧭 🏖️ 🏝️ 🏔️ 🗻 🏕️ 🏙️ 🌉 🗽 🗼 🕌 🎡 🎢'],
  ['weather', '☀️ 🌤️ ⛅ 🌥️ ☁️ 🌦️ 🌧️ ⛈️ 🌩️ 🌨️ ❄️ ☃️ ⛄ 🌬️ 💨 🌪️ 🌫️ 🌈 ☔ ⚡ 🔥 💧 🌊 🌙 🌛 ⭐ 🌟 ☄️'],
  ['objects', '📱 💻 ⌨️ 🖥️ 📷 🎥 📺 📻 🎙️ ⏰ ⌛ 💡 🔦 🕯️ 📚 📖 ✏️ 🖊️ 📝 📎 ✂️ 🔑 🗝️ 🔨 🧰 🧲 💊 🧪 🎨 🧵 👑 💍 👓 🕶️ 🎒 👟 🧢'],
  ['shapes', '🔴 🟠 🟡 🟢 🔵 🟣 🟤 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛ ⬜ 🔶 🔷 🔸 🔹 🔺 🔻 💠 🔘 🔳 🔲 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 ⭐ ✴️ ❇️ ✳️'],
  ['signs', '🆕 🆓 🆒 🆗 🆙 🔝 🔜 🔛 💲 ©️ ®️ ™️ #️⃣ 🔟 💯 ❗ ❓ ‼️ ⁉️ ⭕ 🚫 ⛔ 📵 🔞 ♻️ ✔️ ☑️ ➕ ➖ ✖️ ➗ 🟰 💤 🔊 🔇 📣'],
  ['celebrate', '🎄 🎅 🤶 🎃 🦃 🧧 🪔 🕎 🎍 🎑 🎐 🎀 🎗️ 🎟️ 🎫 🏮 🧨 ✨ 🎉 🎊 🥳 🍰 🎂'],
]
export const EMOJI = STICKERS.flatMap(([, l]) => l.split(' '))
export const EMOJI_CAT: Record<string, string> = Object.fromEntries(STICKERS.flatMap(([c, l]) => l.split(' ').map((e) => [e, c])))
