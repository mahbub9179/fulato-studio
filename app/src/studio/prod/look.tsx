/** What can be wrong with a film: seen from the project itself, and the list that shows it. */
import { useMemo } from 'react'
import { clipLen, starts, tfOf, total } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { tr } from '../menu/i18n'
import { Btn } from '../menu/Win'
import { hms, prodOf } from './data'
import { isBlack } from './make'
import { capsOf, lint, RULES } from './subs'

export type Fault = { key: string; t: number; d: number; k: string; lv: 'bad' | 'warn' | 'info'; name: string; note: string; id?: string; fix?: (p: Project) => Project }
const lvl = { bad: 0, warn: 1, info: 2 }
/** Everything that can be seen from the project itself, without reading the files. */
export function look(p: Project, media: Record<string, Media>): Fault[] {
  const out: Fault[] = [], st = starts(p), fps = p.fps || 30, ratio = p.w / p.h, add = (f: Omit<Fault, 'key'>) => out.push({ ...f, key: `${f.k}:${f.id || f.t.toFixed(2)}` }), nm = (id: string) => media[id]?.name || 'A file that is no longer in the library'
  const gone = (x: { id: string; media: string }, t: number, d: number) => { if (!media[x.media] || media[x.media].lost) { add({ k: 'lost', t, d, lv: 'bad', id: x.id, name: 'File is missing', note: `${nm(x.media)}. Find it again on the Media page.` }); return true } return false }
  p.clips.forEach((c: Clip, i) => {
    if (c.off) { add({ k: 'off', t: st[i], d: clipLen(c), lv: 'warn', id: c.id, name: 'Clip is switched off', note: `${nm(c.media)}: this part of the film is black.` }); return } if (gone(c, st[i], clipLen(c))) return
    const d = clipLen(c), n = Math.round(d * fps), m = media[c.media], t = tfOf(c), black = isBlack(media, c); if (n < 5) add({ k: 'flash', t: st[i], d, lv: 'bad', id: c.id, name: black && n < 3 ? 'Black flash' : 'Flash frame', note: `${nm(c.media)}: only ${n} ${n === 1 ? 'frame' : 'frames'} long.`, fix: (q) => ({ ...q, clips: q.clips.filter((x) => x.id !== c.id) }) }); if (black) return
    if (!m.w || c.tf && (c as any).kf?.tf || (c as any).gfx || (c as any).crop) return; const r = (Math.abs(t.r % 180) === 90 ? m.h / m.w : m.w / m.h), cover = c.fit !== 'contain', kx = cover ? Math.max(1, r / ratio) : Math.min(1, r / ratio), ky = cover ? Math.max(1, ratio / r) : Math.min(1, ratio / r), w = kx * t.s, h = ky * t.s, open = Math.max((1 - w) / 2 + Math.abs(t.x), (1 - h) / 2 + Math.abs(t.y))
    if (open > 0.004 && !(t.r % 90)) add({ k: 'blank', t: st[i], d, lv: 'warn', id: c.id, name: 'Edge of the frame shows', note: `${nm(c.media)}: up to ${Math.max(1, Math.round(open * (((1 - w) / 2 + Math.abs(t.x)) > ((1 - h) / 2 + Math.abs(t.y)) ? p.w : p.h)))} pixels are empty.` })
    const s = m.w * (Math.min(p.w, p.h) / 1080), up = (p.w * w) / m.w; if (up > 1.6 && m.kind === 'video' && s) add({ k: 'soft', t: st[i], d, lv: 'info', id: c.id, name: 'Enlarged a lot', note: `${nm(c.media)}: shown at ${Math.round(up * 100)}% of its size, so it looks soft.` })
  })
  p.overlays.forEach((o) => { if (!o.off && !gone(o, o.start, o.dur) && o.dur * fps < 3.5) add({ k: 'flash', t: o.start, d: o.dur, lv: 'bad', id: o.id, name: 'Flash frame', note: `${nm(o.media)}: this overlay is only ${Math.round(o.dur * fps)} frames long.`, fix: (q) => ({ ...q, overlays: q.overlays.filter((x) => x.id !== o.id) }) }) })
  p.audio.forEach((a) => {
    if (a.off || gone(a, a.start, a.out - a.in)) return; if (a.lk) { const i = p.clips.findIndex((c) => c.lk === a.lk && c.media === a.media && c.speed === 1); if (i >= 0) { const c = p.clips[i], off = a.start - a.in - (st[i] - c.in), n = Math.round(off * fps); if (n) add({ k: 'sync', t: st[i], d: clipLen(c), lv: 'bad', id: a.id, name: 'Sound out of sync', note: `${nm(a.media)}: the sound is ${Math.abs(n)} ${Math.abs(n) === 1 ? 'frame' : 'frames'} ${n > 0 ? 'late' : 'early'}.`, fix: (q) => ({ ...q, audio: q.audio.map((x) => (x.id === a.id ? { ...x, start: +Math.max(0, x.start - off).toFixed(4) } : x)) }) }) } }
    if (a.start >= total(p) - 0.01) add({ k: 'after', t: a.start, d: a.out - a.in, lv: 'warn', id: a.id, name: 'Sound after the end', note: `${nm(a.media)} starts after the last picture.` })
  })
  const words = p.texts.filter((x) => !x.off); words.forEach((x) => { const two = x.text.match(/\b([\p{L}]{2,})\s+\1\b/iu); if (!x.cap && two && !/^(had|that|so|very|no|bye|ha|la|na)$/i.test(two[1])) add({ k: 'twice', t: x.start, d: x.dur, lv: 'warn', id: x.id, name: 'Word twice in a title', note: `"${two[0]}"` }); if (!x.cap && !x.path?.length && (x.x < 0.04 || x.x > 0.96 || x.y < 0.05 || x.y > 0.95)) add({ k: 'safe', t: x.start, d: x.dur, lv: 'warn', id: x.id, name: 'Title outside the safe area', note: `"${x.text.slice(0, 50)}"` }); if (x.start >= total(p)) add({ k: 'after', t: x.start, d: x.dur, lv: 'warn', id: x.id, name: 'Title after the end', note: `"${x.text.slice(0, 50)}"` }) })
  const cap = capsOf(p).length ? lint(p, RULES[prodOf(p).check?.rules || 'stream'].r, new Set(prodOf(p).check?.subs || [])) : []; if (cap.length) add({ k: 'subs', t: cap[0].at, d: 0, lv: cap.some((x) => x.bad) ? 'warn' : 'info', name: 'Subtitles', note: `${cap.length} notes in Production > Check Subtitles.` })
  const open = (prodOf(p).notes || []).filter((x) => !x.done).length; if (open) add({ k: 'notes', t: 0, d: 0, lv: 'info', name: 'Open review notes', note: `${open} notes are not marked as done.` }); const goal = prodOf(p).target; if (goal && Math.abs(total(p) - goal) > Math.max(1, goal * 0.02)) add({ k: 'len', t: total(p), d: 0, lv: 'info', name: 'Length', note: `${hms(total(p))}, planned are ${hms(goal)}.` })
  return out.sort((a, b) => a.t - b.t)
}
/** Beside an export button: how many errors are still in the film. */
export function Warn({ p, media, ask }: { p: Project; media: Record<string, Media>; ask: () => void }) {
  const ck = prodOf(p).check || {}, n = useMemo(() => { const s = new Set<string>(ck.skip || []); return ck.before === false ? 0 : look(p, media).filter((f) => f.lv === 'bad' && !s.has(f.key)).length }, [p, media]) // eslint-disable-line react-hooks/exhaustive-deps
  return n ? <button type="button" className="pr-warn" onClick={ask}><i />{n} {tr(n === 1 ? 'error in the film' : 'errors in the film')}</button> : null
}
/** The list every check of this family shows: a click goes to the place, a cross puts a note aside. */
export function Faults({ l, go, fix, skip, code }: { l: Fault[]; go: (f: Fault) => void; fix?: (f: Fault) => void; skip?: (f: Fault) => void; code: (t: number) => string }) {
  return <div className="pr-find is-act">{l.slice(0, 400).map((f, i) => <div key={f.key + i}><button type="button" onClick={() => go(f)}><i data-k={f.lv === 'warn' ? undefined : f.lv} /><time>{code(f.t)}</time><b>{tr(f.name)}</b><span title={f.note}>{f.note}</span></button>{fix && f.fix && <Btn l="Mend" on={() => fix(f)} />}{skip && <button type="button" className="nle-icon" title={tr('It is meant this way')} aria-label={tr('It is meant this way')} onClick={() => skip(f)}>✓</button>}</div>)}</div>
}
