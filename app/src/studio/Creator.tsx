/** Creator Mode: the short way through a film. Four tabs (media, text, look, sound) and one switch for Pro Mode, which has everything. */
import { useRef, useState, type ReactNode } from 'react'
import { AudioLines, Film, Palette, RotateCcw, Type, Wand2 } from 'lucide-react'
import type { Aud, Clip, LTab, Media, Project, Sel } from '../Editor'
import { LOOKS, lookId, type AdjKey, type Grade } from '../grade'
import { Slider } from '../ui'

export type CTabK = 'media' | 'text' | 'look' | 'sound'
export const CREATOR_TABS: [CTabK, string, ReactNode, LTab][] = [
  ['media', 'Media', <Film size={19} key="m" />, 'media'], ['text', 'Text', <Type size={19} key="t" />, 'text'], ['look', 'Look', <Palette size={19} key="l" />, 'filters'], ['sound', 'Sound', <AudioLines size={19} key="s" />, 'audio']]
/** Pro Mode has more tabs: each one has its place in one of the four. */
export const creatorTab = (l: LTab): CTabK => (l === 'audio' ? 'sound' : l === 'text' || l === 'captions' || l === 'stickers' ? 'text' : l === 'media' || l === 'cutout' || l === 'smart' ? 'media' : 'look')

const KEY = 'fulato.pro'
export const isPro = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export const keepPro = (v: boolean) => { try { localStorage.setItem(KEY, v ? '1' : '0') } catch { /* private window */ } }
export function ProSwitch({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} className="cr-pro" onClick={() => set(!on)} title={on ? 'Back to Creator Mode: the short way, with four tabs' : 'Pro Mode: all pages, tools and panels. The film stays the same.'}><span>Pro</span><i /></button>
}

type P = { p: Project; media: Record<string, Media>; sel: Sel; at: number; setP: (p: Project) => void; commit: (p: Project, before?: Project) => void }
/** One undo step for a whole drag. */
function useDrag({ p, setP, commit }: P) {
  const before = useRef<Project | null>(null)
  return { live: (n: Project) => { if (!before.current) before.current = p; setP(n) }, done: () => { if (before.current) { commit(p, before.current); before.current = null } } }
}
const len = (c: Clip) => (c.out - c.in) / (c.speed || 1)
/** The chosen clip, or the one at the playhead. */
const under = ({ p, sel, at }: P) => { let x = 0; return p.clips.find((c) => sel?.kind === 'clip' && c.id === sel.id) || p.clips.find((c) => { x += len(c); return at < x - 1e-3 }) || p.clips[p.clips.length - 1] }
function Which({ all, set, name }: { all: boolean; set: (v: boolean) => void; name?: string }) {
  return <><div className="cr-seg" role="group" aria-label="What to change"><button type="button" className="nle-seg" aria-pressed={!all} onClick={() => set(false)}>This clip</button><button type="button" className="nle-seg" aria-pressed={all} onClick={() => set(true)}>All clips</button></div>
    {!all && name && <p className="cr-note" title={name}>{name}</p>}</>
}
const None = () => <p className="cr-note">Put a video or a picture on the timeline first.</p>

const TONES: [AdjKey, string][] = [['exposure', 'Light'], ['contrast', 'Contrast'], ['temperature', 'Warmth'], ['saturation', 'Color']]
export function QuickLook(x: P & { busy: string; onAuto: (c: Clip, on: boolean) => Promise<void> | void; more?: ReactNode }) {
  const [all, setAll] = useState(false), c = under(x), { live, done } = useDrag(x)
  if (!c) return <div className="cr-pane"><None /></div>
  const g = c.look || {}, put = (f: (l: Grade) => Grade) => ({ ...x.p, clips: x.p.clips.map((y) => (all || y.id === c.id ? { ...y, look: f(y.look || {}) } : y)) })
  const now = g.preset ? lookId(g.preset) : ''
  return <div className="cr-pane">
    <Which all={all} set={setAll} name={x.media[c.media]?.name} />
    <button type="button" className="btn w-full justify-center" disabled={!!x.busy} onClick={async () => { for (const y of all ? x.p.clips : [c]) await x.onAuto(y, true) }}><Wand2 size={15} />Improve the colors</button>
    <h3>Adjust</h3>
    {TONES.map(([k, n]) => <Slider key={k} label={n} value={g.adjust?.[k] || 0} min={-1} max={1} center onChange={(v) => live(put((l) => ({ ...l, adjust: { ...l.adjust, [k]: v } })))} onCommit={done} />)}
    <h3>Looks</h3>
    <div className="cr-looks"><button type="button" aria-pressed={!now} onClick={() => x.commit(put((l) => ({ ...l, preset: undefined, intensity: undefined })))}>None</button>
      {LOOKS.map(([id, l]) => <button type="button" key={id} aria-pressed={now === id} title={l.name} onClick={() => x.commit(put((q) => ({ ...q, preset: id, intensity: q.intensity ?? 1 })))}>{l.name}</button>)}</div>
    {now && <Slider label="Strength" value={g.intensity ?? 1} min={0} max={1} def={1} unit="%" onChange={(v) => live(put((l) => ({ ...l, intensity: v })))} onCommit={done} />}
    <button type="button" className="hud-btn w-full justify-center" onClick={() => x.commit({ ...x.p, clips: x.p.clips.map((y) => (all || y.id === c.id ? { ...y, look: undefined, tf: y.tf && { ...y.tf, auto: false } } : y)) })}><RotateCcw size={13} />Take the colors back</button>
  </div>
}

export function QuickSound(x: P & { library: ReactNode }) {
  const [all, setAll] = useState(true), c = under(x), { live, done } = useDrag(x)
  const hears = (y: Clip) => !!x.media[y.media]?.has_audio, mine = (y: Clip) => hears(y) && (all || y.id === c?.id), ref = c && hears(c) ? c : x.p.clips.find(mine)
  const clips = (ch: Partial<Clip>) => ({ ...x.p, clips: x.p.clips.map((y) => (mine(y) ? { ...y, ...ch } : y)) }), 
    talks = (y: Aud) => /voice|narrat|speech|dub/i.test(x.media[y.media]?.name || ''), songs = (ch: Partial<Aud>, v = false) => ({ ...x.p, audio: x.p.audio.map((y) => (talks(y) === v ? { ...y, ...ch } : y)) }), a = x.p.audio.find((y) => !talks(y)), vo = x.p.audio.find(talks)
  const box = (label: string, on: boolean, set: (v: boolean) => void, hint: string) => <label className="cr-check" title={hint}><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>
  return <div className="cr-pane is-sound">
    {ref ? <section><h3>Sound of the clips</h3><Which all={all} set={setAll} name={x.media[ref.media]?.name} />
      <Slider label="Volume" value={ref.volume} min={0} max={2} def={1} unit="%" onChange={(v) => live(clips({ volume: v }))} onCommit={done} />
      {box('Less noise', !!ref.denoise, (v) => x.commit(clips({ denoise: v })), 'Takes wind, hum and hiss out')}
      {box('Even loudness', !!ref.voice?.loud, (v) => x.commit({ ...x.p, clips: x.p.clips.map((y) => (mine(y) ? { ...y, voice: { ...y.voice, loud: v } } : y)) }), 'Quiet and loud parts come closer together')}</section> : !x.p.clips.length && <None />}
    {vo && <section><h3>Voice</h3><Slider label="Volume" value={vo.volume} min={0} max={2} def={1} unit="%" onChange={(v) => live(songs({ volume: v }, true))} onCommit={done} /></section>}
    {a && <section><h3>Music and sounds</h3>
      <Slider label="Volume" value={a.volume} min={0} max={2} def={1} unit="%" onChange={(v) => live(songs({ volume: v }))} onCommit={done} />
      {box('Quieter while somebody speaks', !!a.duck, (v) => x.commit(songs({ duck: v ? 12 : undefined })), 'The music goes down by itself under speech')}</section>}
    <section>{box('Loudness for social media (-14 LUFS)', x.p.master?.lufs === -14, (v) => x.commit({ ...x.p, master: v ? { lufs: -14 } : {} }), 'The whole film gets the loudness that YouTube, Instagram and TikTok use')}</section>
    <h3 className="cr-add">Add music or a sound</h3><div className="cr-lib">{x.library}</div>
  </div>
}
