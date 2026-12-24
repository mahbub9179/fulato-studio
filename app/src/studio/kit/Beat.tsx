/** A montage made by the music: the beat decides the cuts, strong beats get a flash or a push in. */
import { useMemo, useState } from 'react'
import { toast } from '../../api'
import { clipLen, uid, type Adj } from '../../Editor'
import { chain } from '../../gfx/graph'
import type { Clip, Media, Project } from '../host'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { hms } from '../prod/data'
import { Empty, Sel, thumb, type P } from '../prod/ui'
import { kit, node, oops } from './data'
import { useKept } from './store'
import { Slide } from './ui'

type Beats = { bpm: number; beats: number[]; force: number[] }
/** Where the cuts fall: every n-th beat, counted so that the strong beats are hit; fast parts of the song may cut twice as often. */
export function cutsOn(r: Beats, every: number, from: number, to: number, live: boolean): { t: number; f: number }[] {
  const l = r.beats.map((t, i) => ({ t, f: r.force[i] ?? 0.5, i })).filter((x) => x.t >= from - 0.01 && x.t < to - 0.25); if (!l.length) return []
  let shift = 0, top = -1; for (let k = 0; k < every; k++) { const q = l.filter((_, i) => i % every === k), s = q.reduce((v, x) => v + x.f, 0) / Math.max(1, q.length); if (s > top) { top = s; shift = k } }
  const mean = l.reduce((s, x) => s + x.f, 0) / l.length, half = Math.max(1, every / 2)
  return l.filter((x, i) => (i - shift) % every === 0 || (live && every > 1 && (i - shift + every * 9) % half === 0 && l.slice(Math.max(0, i - 4), i + 5).reduce((s, y) => s + y.f, 0) / Math.min(9, l.length) > mean * 1.12)).map(({ t, f }) => ({ t, f }))
}
type Opt = { every: number; live: boolean; zoom: boolean; flash: boolean; shuffle: boolean; mute: boolean; secs: number }
/** The clips of the montage: each fills the time between two cuts, with a part of its file that was not used yet. */
export function onBeat(src: Clip[], media: Record<string, Media>, cuts: { t: number; f: number }[], from: number, to: number, o: Opt): Clip[] {
  const at = [from, ...cuts.map((c) => c.t).filter((t) => t > from + 0.2), to], pool = o.shuffle ? [...src].map((c, i) => [Math.sin((i + 1) * 91.7) * 1e4 % 1, c] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]) : src, used = new Map<string, number>(), strong = [...cuts].sort((a, b) => b.f - a.f)[Math.floor(cuts.length / 4)]?.f ?? 1, out: Clip[] = []
  for (let i = 0, k = 0; i < at.length - 1; i++) {
    const d = at[i + 1] - at[i]; let c = pool[k % pool.length], n = 0; const room = (x: Clip) => (media[x.media]?.kind === 'video' ? clipLen(x) - (used.get(x.id) || 0) : 1e9)
    while (room(c) < d && n < pool.length) { k++; n++; c = pool[k % pool.length] } if (n >= pool.length) { used.clear(); c = pool.reduce((a, b) => (room(b) > room(a) ? b : a)) }
    k++; const still = media[c.media]?.kind !== 'video', off = still ? 0 : used.get(c.id) || 0, speed = still ? 1 : Math.max(0.25, Math.min(c.speed, (clipLen(c) * c.speed) / d)), a = still ? 0 : c.in + off * speed, hit = (cuts.find((x) => Math.abs(x.t - at[i]) < 0.02)?.f ?? 0) >= strong && i > 0
    used.set(c.id, off + d); const z = { ...c, id: uid(), in: +a.toFixed(3), out: +(a + d * speed).toFixed(3), speed, trans: undefined, fadeIn: 0, fadeOut: 0, motion: 'none', lk: undefined, grp: undefined, ...(o.mute ? { volume: 0 } : {}) } as Clip
    // a push in on every cut, stronger on strong beats, settles within a third of a second
    if (o.zoom && i) { const s = c.tf?.s ?? 1, up = hit ? 1.16 : 1.07; (z as any).kf = { ...((c as any).kf || {}), s: [[0, +(s * up).toFixed(3), 0, 0, 0.58, 1], [+Math.min(0.32, d * 0.8).toFixed(3), s]] } } else if ((c as any).kf) (z as any).kf = undefined
    out.push(z)
  }
  return out
}
/** Short white flashes on the strong beats: one item over the whole montage whose strength follows the beat. */
function flashes(cuts: { t: number; f: number }[], from: number, to: number, row: number): Adj {
  const s = [...cuts].sort((a, b) => b.f - a.f)[Math.floor(cuts.length / 4)]?.f ?? 1, mix: [number, number][] = [[0, 0]]; let z = 0
  for (const c of cuts) { const t = c.t - from; if (c.f < s || t < z + 0.25 || mix.length > 1900) continue; mix.push([+(t - 0.012).toFixed(3), 0], [+t.toFixed(3), 0.72], [+(t + 0.2).toFixed(3), 0]); z = t }
  return { id: uid(), start: 0, dur: +(to - from).toFixed(3), b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0, row, gfx: chain([{ ...node('duo', { a: '#ffffff', b: '#ffffff', c: '#ffffff', amt: 1 }, tr('Flash on the beat')), kf: { mix } as any }]) }
}

export function BeatWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, song = [...new Set([...p.audio.map((a) => a.media), ...Object.keys(media).filter((id) => media[id].kind === 'audio' && !media[id].lost)])].filter((id) => media[id]), [id, setId] = useState(song.find((s) => p.audio.some((a) => a.media === s && a.duck)) || song[0] || '')
  const [o, set] = useKept<Opt>('beat', { every: 2, live: true, zoom: true, flash: true, shuffle: false, mute: true, secs: 0 }), [r, setR] = useState<Record<string, Beats>>({}), [busy, setBusy] = useState(false), b = r[id], ids: Set<string> = E.ids || new Set(), picked = p.clips.filter((c) => ids.has(c.id)), src = (picked.length > 1 ? picked : p.clips).filter((c) => media[c.media] && media[c.media].kind !== 'audio')
  const mine = p.audio.find((a) => a.media === id), from = mine?.in || 0, end = Math.min(media[id]?.duration || 0, mine ? mine.out : 1e9), to = o.secs ? Math.min(end, from + o.secs) : end, cuts = useMemo(() => (b ? cutsOn(b, o.every, from, to, o.live) : []), [b, o.every, o.live, from, to])
  const find = async () => { setBusy(true); try { const x = await kit<Beats>('beats', { media: id }); if (!x.beats.length) throw new Error(tr('No beat was found in this sound.')); setR((v) => ({ ...v, [id]: x })) } catch (e) { oops(e) } finally { setBusy(false) } }
  const make = () => {
    const q = E.pRef.current as Project, clips = onBeat(src, media, cuts, from, to, o), row = Math.max(-1, ...[...q.overlays, ...(q.adjust || [])].map((x: any) => x.row || 0)) + 1, music = { ...(mine || { id: uid(), media: id, volume: 1, duck: false }), start: 0, in: +from.toFixed(3), out: +to.toFixed(3), fadeOut: 0.6 } as any
    E.commit({ ...q, clips, audio: [...q.audio.filter((a) => a.id !== mine?.id), music], adjust: [...(q.adjust || []), ...(o.flash ? [flashes(cuts, from, to, row)] : [])] }); E.seek(0); toast(`${tr('Montage made. Cuts on the beat')}: ${clips.length - 1}`); close()
  }
  return <Win title="Beat-Sync Montage" size="is-l" close={close} foot={<><span className="pr-sum">{b ? `${Math.round(b.bpm)} BPM · ${tr('Cuts')}: ${cuts.length} · ${hms(to - from)}` : ''}</span>{b ? <Btn l="Make the Montage" main off={!src.length || !cuts.length} on={make} /> : <Btn l={busy ? 'Listening…' : 'Find the Beat'} main first off={!id || busy} on={() => void find()} />}</>}>
    {!song.length ? <Empty>{tr('Import a song first. Then every cut can follow its beat.')}</Empty> : <>
      <Row l="Music"><Sel label="Music" v={id} l={song.map((s) => [s, media[s].name] as [string, string])} set={setId} /></Row>
      <Row l="Clips" note={picked.length > 1 ? 'Only the clips you selected are used.' : 'All clips of the main track are used. Select some first to use only those.'}><div className="kt-thumbs">{src.slice(0, 10).map((c) => <img key={c.id} src={thumb(c.media)} alt="" />)}{src.length > 10 && <span className="kt-hint">+{src.length - 10}</span>}</div></Row>
      {b && <div className="kt-beats" role="img" aria-label={`${tr('Cuts')}: ${cuts.length}`}>{b.beats.map((t, i) => (t >= from && t <= to ? <i key={i} data-cut={cuts.some((c) => c.t === t) || undefined} style={{ left: `${((t - from) / Math.max(0.1, to - from)) * 100}%`, height: `${18 + (b.force[i] || 0) * 82}%` }} /> : null))}</div>}
      <Row l="Cut on"><Pick label="Cut on" v={o.every} l={[[1, 'Every beat'], [2, '2 beats'], [4, '4 beats'], [8, '8 beats']]} set={(v) => set({ every: v })} /></Row>
      <Row l="Length"><Slide label="Length" v={o.secs} min={0} max={Math.max(15, Math.floor(end - from))} step={5} set={(v) => set({ secs: v })} say={(v) => (v ? `${v} s` : tr('Whole song'))} /></Row>
      <Row l="Movement"><div className="kt-checks"><Check v={o.live} set={(v) => set({ live: v })} l="Cut faster where the song is loud" /><Check v={o.zoom} set={(v) => set({ zoom: v })} l="Push in on every cut" /><Check v={o.flash} set={(v) => set({ flash: v })} l="Flash on strong beats" /></div></Row>
      <Row l="Clips are"><div className="kt-checks"><Check v={o.shuffle} set={(v) => set({ shuffle: v })} l="Mixed up" /><Check v={o.mute} set={(v) => set({ mute: v })} l="Without their own sound" /></div></Row>
      <p className="kt-hint">{tr('The clips on the main track are replaced by the montage. Undo brings them back in one step.')}</p></>}
  </Win>
}
