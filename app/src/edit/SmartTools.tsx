/** Captions, silences, beats, translation and the other tools that listen to the film. */
import { Loader2, Music, Search, Sparkles, Captions, AudioLines, Crop, Activity, Speech, Languages } from 'lucide-react'
import { useState } from 'react'
import { post, toast } from '../api'
import { fontCss } from '../fonts'
import { DESIGNS } from '../textkit/Designed'
import { Working } from '../Working'
import { LANGS } from '../studio/langs'
import { type Txt, type Aud, type Media, type Project, ASPECTS, uid, err, clipLen, fmt } from './model'
import { phoneOnly, say, here } from './files'
import { overlapOf } from './times'
import { tfxStyle } from './motion'
import { CatPanel } from './library'

export type AiState = { tool?: string; status?: string; step?: string; result?: any; error?: string } | null
export type CapStyle = string
const CAP0: Partial<Txt> = { dz: undefined, big: undefined, acc: undefined, hl: '', hbg: '', said: '', wm: 'pop', out: '', loop: '' }
export const CAP_STYLES: [CapStyle, string, Partial<Txt>][] = ([
  ['clean', 'Clean', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'pop', size: 64 }],
  ['yellow', 'Highlight', { color: '#ffffff', hl: '#facc15', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['words', 'Word by word', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'words', size: 72 }],
  ['boxed', 'Boxed', { color: '#ffffff', bg: '#000000', font: 'sans', stroke: false, anim: 'fade', size: 56 }],
  ['karaoke', 'Karaoke', { color: '#ffffff', hl: '#22d3ee', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 70 }],
  ['dim', 'Spotlight', { color: '#9ca3af', hl: '#ffffff', said: '#ffffff', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 70 }],
  ['red-box', 'Red box', { color: '#ffffff', hl: '#ffffff', hbg: '#ef4444', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['purple-box', 'Purple box', { color: '#ffffff', hl: '#ffffff', hbg: '#7c3aed', wm: 'rise', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['green-pop', 'Green pop', { color: '#ffffff', hl: '#4ade80', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 78 }],
  ['slam', 'Slam', { color: '#ffffff', hl: '#f97316', wm: 'slam', bg: '', font: 'bold', stroke: true, anim: 'words', size: 84 }],
  ['bounce', 'Bounce', { color: '#fde047', wm: 'bounce', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['rise', 'Rise', { color: '#ffffff', wm: 'rise', bg: '', font: 'serif', stroke: true, anim: 'words', size: 66 }],
  ['neon', 'Neon', { color: '#f0abfc', hl: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: true, anim: 'words', size: 72, loop: 'flicker' }],
  ['yellow-box', 'Yellow box', { color: '#111111', bg: '#facc15', font: 'bold', stroke: false, anim: 'pop', size: 60 }],
  ['subtle', 'Subtle', { color: '#ffffff', bg: '#000000', font: 'sans', stroke: false, anim: 'fade', size: 46 }],
  ['float', 'Floating', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'rise', size: 66, loop: 'float' }],
  ['typer', 'One by one', { color: '#ffffff', wm: 'fade', bg: '', font: 'mono', stroke: true, anim: 'words', size: 60 }],
  ['lyric', 'Lyrics', { color: '#ffffff', hl: '#f9a8d4', said: '#f9a8d4', wm: 'fade', bg: '', font: 'serif', stroke: true, anim: 'words', size: 62 }],
  ['glow', 'Glow', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 68, tfx: 'glow' }],
  ['neon-blue', 'Neon blue', { color: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'neon-blue' }],
  ['neon-pink', 'Neon pink', { color: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'neon-pink' }],
  ['gold', 'Gold', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'gold' }],
  ['fire', 'Fire', { color: '#ffffff', wm: 'slam', bg: '', font: 'bold', stroke: false, anim: 'words', size: 76, tfx: 'fire' }],
  ['comic', 'Comic', { color: '#fde047', wm: 'bounce', bg: '', font: 'bold', stroke: false, anim: 'words', size: 74, tfx: 'comic' }],
  ['sticker', 'Sticker', { color: '#ffffff', wm: 'pop', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'sticker' }],
  ['3d-pop', '3D pop', { color: '#ffffff', wm: 'slam', bg: '', font: 'bold', stroke: false, anim: 'words', size: 78, tfx: '3d-pop' }],
  ['outline', 'Outline', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'fade', size: 72, tfx: 'outline' }],
  ['sunset', 'Sunset', { color: '#ffffff', wm: 'rise', bg: '', font: 'bold', stroke: false, anim: 'words', size: 72, tfx: 'sunset' }],
  ['rainbow', 'Rainbow', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'rainbow' }],
  ['chrome', 'Chrome', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'chrome' }],
  ['glitch', 'Glitch', { color: '#ffffff', wm: 'none', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'glitch', loop: 'flicker' }],
  ['blue-box', 'Blue box', { color: '#ffffff', hl: '#ffffff', hbg: '#2563eb', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['pink-box', 'Pink box', { color: '#ffffff', hl: '#ffffff', hbg: '#ec4899', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['cyan', 'Cyan pop', { color: '#ffffff', hl: '#22d3ee', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['news', 'News bar', { color: '#ffffff', bg: '#1d4ed8', font: 'sans', stroke: false, anim: 'fade', size: 52 }],
  ['white-box', 'White box', { color: '#111111', bg: '#ffffff', font: 'bold', stroke: false, anim: 'pop', size: 58 }],
  ...Object.entries(DESIGNS).filter(([, d]) => d.cat === 'caption').map(([k, d]) => [k, d.name, { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'none', size: 76, dz: k }] as [string, string, Partial<Txt>]),
  ['minimal', 'Minimal', { color: '#ffffff', bg: '', font: 'sans', stroke: false, anim: 'fade', size: 46, tfx: 'soft-shadow' }],
] as [CapStyle, string, Partial<Txt>][]).map(([k, l, v]) => [k, l, { ...CAP0, ...v }])
export const capStyle = (s: CapStyle): Partial<Txt> => ({ css: undefined, ...(CAP_STYLES.find(([k]) => k === s) || CAP_STYLES[0])[2] })
/** The translated line under a caption: smaller, plain, no per-word moves (keeps the caption's colors and effect). */
const trLine = (c: Txt, text: string, h: number): Txt => ({ ...c, id: uid(), text, tr: true, size: Math.round(c.size * 0.62), anim: 'fade', wm: 'none', hl: '', hbg: '', said: '',
  y: Math.min(0.97, c.y + (c.size * 1.25) / h), out: '', loop: '' })
/** languages with a natural voice on the PC (DUB in studio_tools.py) */
export const DUB_LANGS = ['en', 'bn', 'hi', 'es', 'fr', 'it', 'pt']
export function snapToBeats(p: Project, media: Record<string, Media>, marks: number[]): [Project, number] {
  const clips = p.clips.map((c) => ({ ...c }))
  let start = 0, moved = 0
  clips.forEach((c, i) => {
    start -= overlapOf(clips, i)
    const end = start + clipLen(c)
    if (i < clips.length - 1 && marks.length) {
      const b = marks.reduce((best, m) => (Math.abs(m - end) < Math.abs(best - end) ? m : best), marks[0])
      const nl = b - start, top = media[c.media]?.kind === 'video' ? media[c.media].duration : 3600
      if (nl >= 0.4 && Math.abs(b - end) < 1.2) {
        const out = +(c.in + nl * c.speed).toFixed(3)
        if (out <= top && Math.abs(out - c.out) > 0.005) { c.out = out; moved++ }
      }
    }
    start += clipLen(c)
  })
  return [{ ...p, clips }, moved]
}
export const beatMarks = (p: Project, b: { media: string; beats: number[] } | null) =>
  !b ? [] : p.audio.filter((a) => a.media === b.media).flatMap((a) => b.beats.filter((t) => t >= a.in && t <= a.out).map((t) => a.start + t - a.in))
function Tool({ icon, title, note, children, busy }: { icon: React.ReactNode; title: string; note: string; children: React.ReactNode; busy?: boolean }) {
  return (
    <div className={`rounded-xl p-3 space-y-2.5 transition ${busy ? 'bg-cyan-400/[.06] ring-1 ring-cyan-400/40' : 'bg-[var(--nle-card)] ring-1 ring-[color:rgba(255,255,255,0.08)] hover:ring-[color:rgba(129,140,248,0.5)]'}`}>
      <div className="flex gap-2.5">
        <div className="w-8 h-8 rounded-lg grid place-items-center bg-[color:#23264a] text-amber-200 shrink-0">{icon}</div>
        <div className="min-w-0"><div className="text-[13px] font-medium text-[var(--nle-t1)]">{title}</div><div className="text-[11px] text-[var(--nle-t2)] leading-snug">{note}</div></div>
      </div>
      {children}
    </div>
  )
}
const runBtn = 'w-full h-8 rounded-lg text-xs font-medium bg-[var(--nle-acc)] text-[var(--nle-ink)] hover:bg-[var(--nle-acc-hi)] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5'
export function SmartTools({ p, media, ai, run, commit, beats, seek, part, pick, setMedia, latest }: {
  setMedia: React.Dispatch<React.SetStateAction<Record<string, Media>>>; latest: () => Project
  part?: 'captions' | 'ai'; pick?: string
  p: Project; media: Record<string, Media>; ai: AiState; run: (tool: string, args: Record<string, any>) => void
  commit: (p: Project) => void; beats: { media: string; bpm: number; beats: number[] } | null; seek: (t: number) => void
}) {
  const [lang, setLang] = useState('auto')
  const [n, setN] = useState(3)
  const [style, setStyle] = useState<CapStyle>('words')
  const [pos, setPos] = useState(0.78)
  const [music, setMusic] = useState('')
  const busy = ai?.status === 'running'
  const caps = p.texts.filter((x) => x.cap).sort((a, b) => a.start - b.start || +!!a.tr - +!!b.tr)
  const mains = caps.filter((x) => !x.tr), trs = caps.filter((x) => x.tr)
  const songs = p.audio.filter((a) => media[a.media])
  const [tlang, setTlang] = useState('en')
  const [tbusy, setTbusy] = useState(false)
  const [find, setFind] = useState('')
  const [repl, setRepl] = useState('')
  const rx = find ? new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null
  const hits = rx ? caps.filter((x) => x.text.match(rx)) : caps
  const translate = async () => {
    setTbusy(true)
    try {
      const r = await post('/api/video/studio/translate-lines', { lines: mains.map((x) => x.text), target: tlang, name: LANGS.find(([k]) => k === tlang)?.[1] })
      const add = mains.map((c, i) => trLine(c, r.lines[i] || '', p.h)).filter((x) => x.text)
      commit({ ...p, texts: [...p.texts.filter((x) => !x.tr), ...add] }); toast(`${add.length} translated lines added (${r.by})`)
    } catch (e) { err(e) } finally { setTbusy(false) }
  }
  const [dlang, setDlang] = useState('en')
  const [man, setMan] = useState(false)
  const [quiet, setQuiet] = useState(true)
  const [dbusy, setDbusy] = useState(false)
  const isDub = (a: Aud) => /^Dubbed [a-z]{2} /.test(media[a.media]?.name || '')
  const dubbed = p.audio.filter(isDub)
  const dub = async () => {
    setDbusy(true)
    try {
      const r = await post('/api/video/studio/tools/dub', { lines: mains.map((x) => ({ text: x.text, start: x.start, end: x.start + x.dur })), target: dlang, name: LANGS.find(([k]) => k === dlang)?.[1], man })
      const { id, ...m } = r.media
      setMedia((y) => ({ ...y, [id]: m }))
      const cur = latest()
      commit({ ...cur, clips: cur.clips.map((c) => (media[c.media]?.has_audio && media[c.media]?.kind === 'video' ? { ...c, volume: quiet ? 0.12 : 0 } : c)),
        audio: [...cur.audio.filter((a) => !isDub(a)), { id: uid(), media: id, start: 0, in: 0, out: m.duration, volume: 1 }] })
      toast(`The voice now speaks ${LANGS.find(([k]) => k === dlang)?.[1]}. Undo brings the original back.`)
    } catch (e) { err(e) } finally { setDbusy(false) }
  }
  const talk = p.clips.filter((c) => media[c.media]?.kind === 'video' && media[c.media]?.has_audio)
  const heardAny = talk.length > 0 || p.audio.some((a) => media[a.media]) || p.overlays.some((o) => media[o.media]?.kind === 'video' && media[o.media]?.has_audio)
  const cleaned = talk.filter((c) => c.denoise).length
  const tracks = Array.from(new Set(p.audio.map((a) => a.media)))
  const mus = music && tracks.includes(music) ? music : tracks[0] || ''
  const now = (tool: string) => busy && ai?.tool === tool
  const pill = (on: boolean) => `h-7 px-2 rounded-md text-[11px] ${on ? 'bg-[var(--nle-acc)] text-[var(--nle-ink)]' : 'bg-[var(--nle-card)] border border-[var(--nle-line)] text-[var(--nle-t1)] hover:border-[var(--nle-acc-hi)]'}`
  const [ccat, setCcat] = useState('auto')
  const restyle = (k: CapStyle) => {
    setStyle(k); if (!caps.length) return
    const main = new Map<string, Txt>()
    const texts = p.texts.map((x) => { if (!x.cap || x.tr) return x; const y = { ...x, ...capStyle(k), y: x.y }; main.set(`${x.start}`, y); return y })
    commit({ ...p, texts: texts.map((x) => { const m = x.tr && main.get(`${x.start}`); return m ? { ...trLine(m, x.text, p.h), id: x.id } : x }) })
  }
  const capArt = (s: Partial<Txt>, big = false) => (
    <span className={`nle-an-${s.anim}`} style={{ fontFamily: fontCss(s.font!), fontSize: big ? 13 : 12, fontWeight: 700, color: s.color, ...(s.bg ? { background: s.bg, padding: '1px 5px', borderRadius: 3 } : { textShadow: '0 1px 3px #000', WebkitTextStroke: s.stroke ? '0.5px #000' : undefined }) }}>
      <span style={{ ...tfxStyle(s.tfx, s.hl || s.color!), color: s.hl || s.color, background: s.hbg || undefined, padding: s.hbg ? '0 3px' : undefined, borderRadius: 3 }}>Your</span> <span style={tfxStyle(s.tfx, s.color!)}>words</span></span>)
  if (part === 'captions') return (
    <CatPanel label="Captions" cat={ccat} setCat={setCcat} cats={[['auto', 'Auto captions'], ['lyrics', 'Lyrics'], ['bi', 'Bilingual', trs.length || undefined], ...(phoneOnly() ? [] : [['dub', 'Voice translation', dubbed.length || undefined] as [string, string, number?]]), ['styles', 'Styles', CAP_STYLES.length], ['edit', 'Edit words', caps.length]]}>
      {busy && ai?.tool === 'captions' && <div className="mb-2.5"><Working compact title="Making captions" step={ai?.step} /></div>}
      {ccat === 'auto' && <Tool icon={<Captions size={16} />} title="Auto captions" note="Listens to the speech and writes timed captions in any language." busy={now('captions')}>
        <div className="flex gap-1">{[['auto', 'Detect'], ['en', 'English']].map(([k, l]) => <button key={k} className={`${pill(lang === k)} flex-1`} onClick={() => setLang(k)}>{l}</button>)}</div>
        <button className="w-full flex items-center gap-2 h-11 px-2 rounded-md bg-[#2a2a30] border border-[var(--nle-line)] hover:border-[var(--nle-acc-hi)] text-left" onClick={() => setCcat('styles')} title="Pick a caption style">
          <span className="flex-1 min-w-0 truncate">{capArt(capStyle(style), true)}</span>
          <span className="text-[11px] text-[var(--nle-t2)] shrink-0">{CAP_STYLES.find(([k]) => k === style)?.[1]} · Change</span></button>
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--nle-t2)]">
          Words<div className="flex gap-0.5 ml-1">{[1, 2, 3, 4].map((k) => <button key={k} className={`${pill(n === k)} w-7`} onClick={() => setN(k)}>{k}</button>)}</div>
          <div className="flex-1" />{[['Low', 0.78], ['Mid', 0.6]].map(([l, y]) => <button key={l} className={pill(pos === y)} onClick={() => setPos(y as number)}>{l}</button>)}
        </div>
        <button className={runBtn} disabled={busy || !heardAny} onClick={() => run('captions', { lang, words: n, style, pos })}>
          <Sparkles size={13} />{caps.length ? 'Make captions again' : 'Generate captions'}</button>
        {!heardAny && <div className="text-[10px] text-[var(--nle-t2)]">Add a video or a voice first.</div>}
        {caps.length > 0 && <button className="text-[11px] text-[var(--nle-acc-hi)] hover:underline" onClick={() => setCcat('edit')}>{caps.length} captions made · edit the words</button>}
      </Tool>}
      {ccat === 'lyrics' && <Tool icon={<Music size={16} />} title="Song lyrics" note="Listens to the song on the audio track and writes its words line by line, in time with the singing." busy={now('captions')}>
        <div className="flex gap-1">{[['auto', 'Detect'], ['en', 'English']].map(([k, l]) => <button key={k} className={`${pill(lang === k)} flex-1`} onClick={() => setLang(k)}>{l}</button>)}</div>
        <button className={runBtn} disabled={busy || !songs.length} onClick={() => run('captions', { source: 'music', lang, words: 9, style: style === 'words' ? 'lyric' : style, pos })}>
          <Sparkles size={13} />Write the lyrics</button>
        <div className="text-[10px] text-[var(--nle-t2)] leading-snug">{songs.length ? `From ${media[songs[0].media]?.name}${songs.length > 1 ? ` and ${songs.length - 1} more` : ''}. Replaces the captions that are there now. Clear singing works best.` : 'Add a song in Audio first.'}</div>
      </Tool>}
      {ccat === 'bi' && <Tool icon={<Languages size={16} />} title="Bilingual captions" note={`Adds a second, translated line under every caption. ${phoneOnly() ? 'Translated by the AI model you use in Translate.' : `Translated on ${here()}: an offline language pack from Translate, or a local AI model.`}`} busy={tbusy}>
        <select className="field !h-8 !text-xs w-full" value={tlang} onChange={(e) => setTlang(e.target.value)} aria-label="Second language">
          {LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className={runBtn} disabled={tbusy || !mains.length} onClick={translate}>{tbusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}{trs.length ? 'Translate again' : 'Add translated line'}</button>
        {trs.length > 0 && <button className="hud-btn w-full justify-center !text-[11px] text-rose-300" onClick={() => commit({ ...p, texts: p.texts.filter((x) => !x.tr) })}>Remove the translated lines</button>}
        <div className="text-[10px] text-[var(--nle-t2)]">{mains.length ? `${mains.length} captions${trs.length ? ` · ${trs.length} translated` : ''}. Fix any line in Edit words.` : 'Make captions or lyrics first.'}</div>
      </Tool>}
      {ccat === 'dub' && <Tool icon={<Speech size={16} />} title="Voice translation" note={`Translates what is said and speaks it in the new language at the same moments. Everything happens on ${here()}.`} busy={dbusy}>
        <select className="field !h-8 !text-xs w-full" value={dlang} onChange={(e) => setDlang(e.target.value)} aria-label="New language">
          {LANGS.filter(([k]) => DUB_LANGS.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {!['bn', 'fr'].includes(dlang) && <div className="flex gap-1" role="group" aria-label="Voice">{[[false, 'Woman'], [true, 'Man']].map(([k, l]) => <button key={String(k)} aria-pressed={man === k} className={`${pill(man === k)} flex-1`} onClick={() => setMan(k as boolean)}>{l}</button>)}</div>}
        <label className="flex items-center gap-2 text-[11px] text-[var(--nle-t1)]"><input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} />Keep the original sound quietly underneath</label>
        <button className={runBtn} disabled={dbusy || !mains.length} onClick={dub}>{dbusy ? <Loader2 size={13} className="animate-spin" /> : <Speech size={13} />}{dbusy ? 'Translating and speaking…' : dubbed.length ? 'Translate the voice again' : 'Translate the voice'}</button>
        <div className="text-[10px] text-[var(--nle-t2)] leading-snug">{mains.length ? 'It follows the captions, so correct them first in Edit words. The voice is not the speaker\'s own.' : 'Make captions first: they say what is spoken and when.'}</div>
      </Tool>}
      {phoneOnly() && ['auto', 'lyrics'].includes(ccat) && <div className="text-[11px] text-[var(--nle-t3)] leading-snug mt-2">Runs on this phone with a small free speech model (74 MB, downloaded once). It is good at English and other big languages, but makes more mistakes in Bengali. A PC uses a bigger model.</div>}
      {ccat === 'styles' && <>
        <div className="text-[11px] text-[var(--nle-t3)] mb-2">{say('Click', 'Tap')} a style{caps.length ? ': every caption changes at once.' : ' for the next captions you make.'}</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-1.5 gap-y-2">{CAP_STYLES.map(([k, l, st]) => (
          <div key={k} className="nle-lib"><button className="nle-lib-art nle-capt" aria-pressed={style === k} title={l} onClick={() => restyle(k)}>{capArt(st)}</button>
            <div className="nle-lib-name">{l}</div></div>))}</div>
      </>}
      {ccat === 'edit' && (caps.length ? <div className="space-y-2">
        <div className="grid grid-cols-[1fr_1fr_auto] gap-1">
          <label className="nle-search !h-7"><Search size={12} /><input dir="auto" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find in captions" /></label>
          <input dir="auto" className="field !h-7 !text-xs" value={repl} onChange={(e) => setRepl(e.target.value)} placeholder="Replace with" aria-label="Replace with" />
          <button className="hud-btn !h-7 !text-[11px]" disabled={!rx || !hits.length} title="Replace in every caption"
            onClick={() => { commit({ ...p, texts: p.texts.map((y) => (y.cap && rx && y.text.match(rx) ? { ...y, text: y.text.replace(rx, repl).trim() || y.text } : y)) }); toast(`Replaced in ${hits.length} captions`) }}>Replace{rx ? ` (${hits.length})` : ''}</button>
        </div>
        {rx && !hits.length && <div className="text-[11px] text-[var(--nle-t3)]">Not found.</div>}
        <div className="space-y-1">{hits.map((x) => (
          <div key={x.id} className="flex items-start gap-1.5">
            <button className="text-[10px] text-[var(--nle-acc-hi)] tabular-nums pt-1.5 w-9 shrink-0 text-left hover:underline" title="Go to this caption" onClick={() => seek(x.start + 0.01)}>{fmt(x.start)}</button>
            <input key={x.text} dir="auto" className={`field bn !h-7 !text-xs flex-1 ${x.tr ? 'opacity-75' : ''}`} defaultValue={x.text} aria-label={`${x.tr ? 'Translated line' : 'Caption'} at ${fmt(x.start)}`}
              onBlur={(e) => e.target.value.trim() !== x.text && commit({ ...p, texts: p.texts.map((y) => (y.id === x.id ? { ...y, text: e.target.value.trim() || y.text } : y)) })} />
          </div>))}</div>
        <div className="flex gap-1">
          <button className="hud-btn flex-1 justify-center !text-[11px]" onClick={() => restyle(style)}>Restyle all</button>
          <button className="hud-btn !text-[11px] text-rose-300" onClick={() => commit({ ...p, texts: p.texts.filter((x) => !x.cap) })}>Remove all</button>
        </div>
      </div> : <div className="text-[12px] text-[var(--nle-t3)] py-4 text-center">No captions yet. Make them in Auto captions.</div>)}
    </CatPanel>)
  return (
    <div className="space-y-2.5">
      {busy && <Working compact title={{ captions: 'Making captions', beats: 'Finding the beat', reframe: 'Reframing' }[ai!.tool!] || 'Working'} step={ai?.step} />}
      <>
      {(!pick || pick === 'clean') && <Tool icon={<AudioLines size={16} />} title="Clean voice" note="Removes hum, hiss and background noise and evens out the loudness.">
        <button className={runBtn} disabled={!talk.length} onClick={() => commit({ ...p, clips: p.clips.map((c) => (talk.includes(c) ? { ...c, denoise: cleaned < talk.length } : c)), audio: p.audio })}>
          <Sparkles size={13} />{cleaned && cleaned === talk.length ? 'Turn off' : 'Clean every clip'}</button>
        <div className="text-[10px] text-[var(--nle-t2)]">{talk.length ? `${cleaned} of ${talk.length} clips cleaned. The first play after turning it on takes a few seconds.` : 'No clip with sound yet.'}</div>
      </Tool>}
      {(!pick || pick === 'reframe') && <Tool icon={<Crop size={16} />} title="Auto reframe" note="Changes the shape and keeps the subject in the picture." busy={now('reframe')}>
        <div className="grid grid-cols-4 gap-1">{ASPECTS.map(([k, w, h]) => (
          <button key={k} disabled={busy || !p.clips.length} className={pill(p.w === w && p.h === h)}
            onClick={() => { commit({ ...p, w, h }); setTimeout(() => run('reframe', {}), 900) }}>{k}</button>))}</div>
        <div className="text-[10px] text-[var(--nle-t2)]">Pick a shape. Fine-tune each clip with Framing in {say('the right panel', 'Edit')}.</div>
      </Tool>}
      {(!pick || pick === 'beats') && <Tool icon={<Activity size={16} />} title="Cut to the beat" note="Finds the beat of your music and moves every cut onto it." busy={now('beats')}>
        {tracks.length ? <>
          {tracks.length > 1 && <select className="field !h-8 !text-xs w-full" value={mus} onChange={(e) => setMusic(e.target.value)}>
            {tracks.map((m) => <option key={m} value={m}>{media[m]?.name}</option>)}</select>}
          <button className={runBtn} disabled={busy || p.clips.length < 2} onClick={() => run('beats', { media: mus })}><Sparkles size={13} />Sync cuts to the beat</button>
          {beats && beats.media === mus && <div className="text-[10px] text-[var(--nle-t2)]">{Math.round(beats.bpm)} BPM · {beats.beats.length} beats marked on the music track</div>}
          {p.clips.length < 2 && <div className="text-[10px] text-[var(--nle-t2)]">Split the video into a few clips first.</div>}
        </> : <div className="text-[11px] text-[var(--nle-t2)]">Add music from Media with + first.</div>}
      </Tool>}
      </>
    </div>
  )
}
