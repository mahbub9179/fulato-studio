/** The cut as a file other editors read, and back: EDL (CMX 3600), FCPXML 1.9 and OTIO. Runs in the browser, so also on a phone. */
import { post } from '../api'
import { clipLen, newFit, starts, total, uid } from '../Editor'
import type { Clip, Media, Project } from './host'
import { codeSec, drops, tcf } from './tc'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
const secOf = (c: string, f: number) => { const m = c.match(/(\d+)[:;](\d+)[:;](\d+)[:;.](\d+)/); return m ? codeSec(+m[1], +m[2], +m[3], +m[4], f, c.includes(';')) : 0 }
export function toEdl(p: Project, media: Record<string, Media>): string {
  const f = p.fps || 30, st = starts(p), df = (p as any).set?.tcm === 'df' && drops(f), HOUR = codeSec(1, 0, 0, 0, f, df), tcOf = (t: number, r: number) => tcf(t, r, df), l = [`TITLE: ${p.name}`, `FCM: ${df ? '' : 'NON-'}DROP FRAME`, '']; let n = 1
  const ev = (reel: string, ch: string, a: number, b: number, at: number, len: number, name: string, speed = 1) => { l.push(`${String(n++).padStart(3, '0')}  ${reel.padEnd(8)} ${ch.padEnd(5)} C        ${tcOf(a, f)} ${tcOf(b, f)} ${tcOf(at + HOUR, f)} ${tcOf(at + len + HOUR, f)}`); if (speed !== 1) l.push(`M2   ${reel.padEnd(8)} ${(speed * f).toFixed(1).padStart(5, '0')}                ${tcOf(a, f)}`); l.push(`* FROM CLIP NAME: ${name}`, '') }
  const all: { at: number; go: () => void }[] = p.clips.map((c, i) => ({ at: st[i], go: () => { const len = (st[i + 1] ?? st[i] + clipLen(c)) - st[i], m = media[c.media]; ev('AX', m?.has_audio && c.volume > 0 ? 'B' : 'V', c.in, c.in + len * c.speed, st[i], len, m?.name || c.media, c.speed) } }))
  p.audio.forEach((a) => all.push({ at: a.start, go: () => ev('AX', 'A' + ((a.row || 0) + 2), a.in, a.out, a.start, a.out - a.in, media[a.media]?.name || a.media) }))
  all.sort((x, y) => x.at - y.at).forEach((x) => x.go()); return l.join('\r\n') // in the order of the film, as the format asks
}
/** `place`: where each file lies on this computer (file:///...), so that the other editor finds it by itself. */
export function toFcpxml(p: Project, media: Record<string, Media>, place: Record<string, string> = {}): string {
  const f = p.fps || 30, whole = Math.abs(f - Math.round(f)) < 0.001, [num, den] = whole ? [1, Math.round(f)] : [1001, Math.round(f) * 1000] // 29.97 is 30000/1001
  const st = starts(p), r = (t: number) => { const n = Math.round(t * f) * num; return n % den ? `${n}/${den}s` : `${n / den}s` }, used = [...new Set([...p.clips, ...p.overlays, ...p.audio].map((x) => x.media))].filter((m) => media[m]), id = (m: string) => 'r' + (used.indexOf(m) + 2)
  const still = (m: string) => media[m].kind === 'image', shape = (m: string) => `${still(m) ? 'still' : 'film'} ${media[m].w || p.w} ${media[m].h || p.h}`, shapes = [...new Set(used.filter((m) => media[m].kind !== 'audio').map(shape))], tag = (m: string) => (still(m) ? 'video' : 'asset-clip')
  const link = (x: any, len: number, from: number, lane: number, at: number, base: number) => `<${tag(x.media)} ref="${id(x.media)}" lane="${lane}" name="${esc(media[x.media].name)}" offset="${r(at - base)}" start="${r(from)}" duration="${r(len)}"/>`
  const spine = p.clips.map((c, i) => {
    if (!media[c.media]) return ''; const at = st[i], len = (st[i + 1] ?? at + clipLen(c)) - at, end = i === p.clips.length - 1 ? 1e9 : at + len, base = at - c.in / c.speed, on = (t: number) => (t >= at || i === 0) && t < end
    const kids = [...p.overlays.filter((o) => media[o.media] && on(o.start)).map((o) => link(o, o.dur, o.in, 1 + ((o as any).row || 0), o.start, base)), ...p.audio.filter((a) => media[a.media] && on(a.start)).map((a) => link(a, a.out - a.in, a.in, -1 - (a.row || 0), a.start, base)), ...(p.marks || []).filter((m) => on(m.t)).map((m) => `<marker start="${r(m.t - base)}" duration="${r(m.dur || 1 / f)}" value="${esc(m.name || 'Marker')}"${m.note ? ` note="${esc(m.note)}"` : ''}/>`)]
    const speed = c.speed !== 1 && !still(c.media) ? `<timeMap><timept time="0s" value="0s" interp="linear"/><timept time="${r((media[c.media].duration || c.out) / c.speed)}" value="${r(media[c.media].duration || c.out)}" interp="linear"/></timeMap>` : ''
    return `<${tag(c.media)} ref="${id(c.media)}" name="${esc(media[c.media].name)}" offset="${r(at)}" start="${r(c.in / c.speed)}" duration="${r(len)}">${speed}${kids.join('')}</${tag(c.media)}>`
  }).join('\n            ')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" frameDuration="${num}/${den}s" width="${p.w}" height="${p.h}"/>
    ${shapes.map((s, i) => { const [k, w, h] = s.split(' '); return `<format id="f${i + 1}"${k === 'still' ? ' name="FFVideoFormatRateUndefined"' : ''} width="${w}" height="${h}"/>` }).join('\n    ')}
    ${used.map((m) => { const x = media[m]; return `<asset id="${id(m)}" name="${esc(x.name)}" start="0s" duration="${still(m) ? '0s' : r(x.duration || 3600)}" hasVideo="${x.kind === 'audio' ? 0 : 1}" hasAudio="${x.has_audio || x.kind === 'audio' ? 1 : 0}"${x.kind === 'audio' ? '' : ` format="f${shapes.indexOf(shape(m)) + 1}"`}><media-rep kind="original-media" src="${esc(place[m] || './' + encodeURIComponent(x.name))}"/></asset>` }).join('\n    ')}
  </resources>
  <library><event name="${esc(p.name)}"><project name="${esc(p.name)}"><sequence format="r1" duration="${r(total(p))}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k"><spine>
            ${spine}
  </spine></sequence></project></event></library>
</fcpxml>
`
}
export function toOtio(p: Project, media: Record<string, Media>): string {
  const f = p.fps || 30, st = starts(p), rt = (t: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: f, value: Math.round(t * f) }), tr = (a: number, d: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: rt(a), duration: rt(d) })
  const clip = (m: string, a: number, d: number, speed = 1) => ({ OTIO_SCHEMA: 'Clip.1', name: media[m]?.name || m, source_range: tr(a, d), media_reference: { OTIO_SCHEMA: 'ExternalReference.1', target_url: media[m]?.name || m, available_range: tr(0, media[m]?.duration || a + d) }, effects: speed !== 1 ? [{ OTIO_SCHEMA: 'LinearTimeWarp.1', name: 'Speed', effect_name: 'LinearTimeWarp', time_scalar: speed }] : [], markers: [] })
  const track = (name: string, kind: string, l: { s: number; d: number; c: any }[]) => { const kids: any[] = []; let t = 0; for (const x of l.sort((a, b) => a.s - b.s)) { if (x.s > t + 0.01) kids.push({ OTIO_SCHEMA: 'Gap.1', name: '', source_range: tr(0, x.s - t) }); kids.push(x.c); t = x.s + x.d } return { OTIO_SCHEMA: 'Track.1', name, kind, children: kids } }
  const rows = (l: any[]) => [...new Set(l.map((x) => x.row || 0))].sort((a, b) => a - b)
  return JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: p.name, global_start_time: rt(0), tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', markers: (p.marks || []).map((m) => ({ OTIO_SCHEMA: 'Marker.2', name: m.name, comment: m.note || '', color: 'RED', marked_range: tr(m.t, m.dur || 0) })), children: [
    track('V1', 'Video', p.clips.map((c, i) => { const d = (st[i + 1] ?? st[i] + clipLen(c)) - st[i]; return { s: st[i], d, c: clip(c.media, c.in, d, c.speed) } })),
    ...rows(p.overlays).map((r) => track('V' + (r + 2), 'Video', p.overlays.filter((o: any) => (o.row || 0) === r).map((o) => ({ s: o.start, d: o.dur, c: clip(o.media, o.in, o.dur) })))),
    ...rows(p.audio).map((r) => track('A' + (r + 1), 'Audio', p.audio.filter((a) => (a.row || 0) === r).map((a) => ({ s: a.start, d: a.out - a.in, c: clip(a.media, a.in, a.out - a.in) }))))] } }, null, 1)
}
type Ev = { name: string; a: number; b: number; at: number; speed: number; kind: 'v' | 'o' | 'a'; row: number }
const base = (s: string) => decodeURIComponent(s.split(/[\\/]/).pop() || s).replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase().trim()
/** Reads a cut made elsewhere. Clips are found by their file name among the files of this account. */
/** `p`: the open project. Of two files with one name, the one this project already uses is taken, then one that is still there, then the newest. */
export function readCut(text: string, name: string, fps: number, media: Record<string, Media>, p?: Project): { evs: Ev[]; found: Map<string, string>; missing: string[] } {
  let evs: Ev[] = []; const f = fps || 30, have = new Set(Object.values(media).map((m) => base(m.name))), known = (s: string) => have.has(base(s))
  if (/\.edl$/i.test(name) || /^\s*TITLE:/m.test(text)) {
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(\d+)\s+(\S+)\s+(\S+)\s+([CDW]\S*)(?:\s+\d+)?\s+(\d+[:;]\d+[:;]\d+[:;]\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s*$/), q = evs[evs.length - 1]
      if (m) { const a = secOf(m[5], f), b = secOf(m[6], f), at = secOf(m[7], f), end = secOf(m[8], f), au = /^A/.test(m[3]) && m[3] !== 'A/V'; if (end > at) evs.push({ name: m[2], a, b, at, speed: end - at > 0.01 && b > a ? +((b - a) / (end - at)).toFixed(3) : 1, kind: au ? 'a' : 'v', row: au ? Math.max(0, (parseInt(m[3].slice(1)) || 1) - 2) : 0 }) }
      const n = line.match(/^\*\s*(?:FROM CLIP NAME|SOURCE FILE)\s*:\s*(.+)$/i); if (n && q) q.name = n[1].trim()
    }
    const t0 = Math.min(...evs.map((e) => e.at)); evs = evs.map((e) => ({ ...e, at: e.at - t0 }))
  } else if (text.trimStart().startsWith('{')) {
    const j = JSON.parse(text), S = (r: any) => (r ? r.value / r.rate : 0), st = j.tracks || j, tracks = (st.children || []).filter((x: any) => /^Track/.test(x.OTIO_SCHEMA)); let v = 0, au = 0
    for (const tk of tracks) { const isA = tk.kind === 'Audio', row = isA ? au++ : v++; let t = 0; for (const c of tk.children || []) { if (/^Transition/.test(c.OTIO_SCHEMA)) continue; const sr = c.source_range || c.media_reference?.available_range || Object.values(c.media_references || {} as any).map((x: any) => x.available_range)[0], d = S(sr?.duration), a = S(sr?.start_time), sp = (c.effects || []).find((e: any) => /TimeWarp/.test(e.OTIO_SCHEMA))?.time_scalar || 1; if (/^Clip/.test(c.OTIO_SCHEMA)) evs.push({ name: c.name || c.media_reference?.target_url || '', a, b: a + d * sp, at: t, speed: sp, kind: isA ? 'a' : row ? 'o' : 'v', row: isA ? row : Math.max(0, row - 1) }); t += d } }
  } else {
    const x = new DOMParser().parseFromString(text, 'application/xml'); if (x.querySelector('parsererror')) throw new Error('This file could not be read.')
    const R = (s: string | null | undefined) => { const m = (s || '0s').match(/^([\d.]+)(?:\/([\d.]+))?s$/); return m ? +m[1] / (+m[2] || 1) : 0 }
    if (x.querySelector('fcpxml')) {
      const names = new Map([...x.querySelectorAll('asset')].map((a) => [a.id || a.getAttribute('id')!, [a.getAttribute('name'), a.getAttribute('src'), a.querySelector('media-rep')?.getAttribute('src')].filter((s): s is string => !!s).sort((s, z) => +known(z) - +known(s))[0] || '']))
      const nm = (c: Element) => names.get(c.getAttribute('ref') || c.querySelector('[ref]')?.getAttribute('ref') || '') || c.getAttribute('name') || ''
      let t = 0; for (const c of [...(x.querySelector('spine')?.children || [])]) { const d = R(c.getAttribute('duration')), at = c.hasAttribute('offset') ? R(c.getAttribute('offset')) : t, a = R(c.getAttribute('start')); t = at + d; const pts = [...c.querySelectorAll(':scope > timeMap > timept')], sp = pts.length > 1 ? (R(pts[1].getAttribute('value')) - R(pts[0].getAttribute('value'))) / (R(pts[1].getAttribute('time')) - R(pts[0].getAttribute('time')) || 1) : 1
        if (/clip|video/.test(c.tagName) && c.tagName !== 'gap') evs.push({ name: nm(c), a: a * sp, b: (a + d) * sp, at, speed: +sp.toFixed(3) || 1, kind: 'v', row: 0 })
        for (const k of [...c.children].filter((z) => z.hasAttribute('lane'))) { const lane = +k.getAttribute('lane')!, ka = R(k.getAttribute('start')), kd = R(k.getAttribute('duration')); evs.push({ name: nm(k), a: ka, b: ka + kd, at: at + R(k.getAttribute('offset')) - a, speed: 1, kind: lane < 0 ? 'a' : 'o', row: Math.abs(lane) - 1 }) } }
    } else if (x.querySelector('xmeml')) {
      const files = new Map([...x.querySelectorAll('file[id]')].filter((q) => q.querySelector('name')).map((q) => [q.getAttribute('id')!, q.querySelector('name')!.textContent!])), g = (e: Element, k: string) => +(e.querySelector(':scope > ' + k)?.textContent || 0), rate = +(x.querySelector('sequence > rate > timebase')?.textContent || f)
      for (const [sel, au] of [['sequence > media > video > track', false], ['sequence > media > audio > track', true]] as const) [...x.querySelectorAll(sel)].forEach((tk, row) => { for (const c of [...tk.children].filter((z) => z.tagName === 'clipitem')) { const s = g(c, 'start'), e = g(c, 'end'), a = g(c, 'in') / rate, len = (e - s) / rate; if (s >= 0 && len > 0) evs.push({ name: files.get(c.querySelector('file')?.getAttribute('id') || '') || c.querySelector('name')?.textContent || '', a, b: a + len, at: s / rate, speed: 1, kind: au ? 'a' : row ? 'o' : 'v', row: au ? row : Math.max(0, row - 1) }) } })
      const vids = new Set(evs.filter((e) => e.kind !== 'a').map((e) => e.name + e.at.toFixed(2))); evs = evs.filter((e) => e.kind !== 'a' || !vids.has(e.name + e.at.toFixed(2)))  // the sound of a video clip comes with it
    } else throw new Error('This is not a timeline file that can be read (EDL, FCPXML, XML or OTIO).')
  }
  if (!evs.length) throw new Error('There are no clips in this file.')
  const used = new Set(p ? [...p.clips, ...p.audio, ...p.overlays].map((x) => x.media) : []), all = Object.entries(media).sort(([a, x], [b, y]) => +used.has(b) - +used.has(a) || +!!(x as any).lost - +!!(y as any).lost || ((y as any).added || 0) - ((x as any).added || 0))
  const found = new Map<string, string>(), missing = new Set<string>(); for (const e of evs) { const k = base(e.name), hit = all.find(([, m]) => base(m.name) === k) || all.find(([, m]) => k.length > 3 && base(m.name).endsWith(k)); if (hit) found.set(e.name, hit[0]); else missing.add(e.name) }
  return { evs, found, missing: [...missing] }
}
/** Saves the cut for another editor. On the computer of the studio the file says where the clips lie. */
export async function saveCut(k: 'edl' | 'xml' | 'otio', p: Project, media: Record<string, Media>): Promise<void> {
  const n = p.name.replace(/[<>:"/\\|?*]+/g, '').trim() || 'timeline'
  if (k === 'edl') return save(toEdl(p, media), n + '.edl'); if (k === 'otio') return save(toOtio(p, media), n + '.otio')
  const ids = [...new Set([...p.clips, ...p.overlays, ...p.audio].map((x) => x.media))]
  save(toFcpxml(p, media, ((await post('/api/video/studio/kit/places', { ids }).catch(() => null)) as any)?.places), n + '.fcpxml')
}
/** The project with the cut that was read; the files that were not found are left out. */
export function applyCut(p: Project, r: ReturnType<typeof readCut>, media: Record<string, Media>): Project {
  const own = r.evs.filter((e) => r.found.has(e.name)).map((e) => ({ ...e, m: r.found.get(e.name)! })), fit = (e: typeof own[0]) => { const top = media[e.m].kind === 'image' ? 3600 : media[e.m].duration || 3600, a = Math.max(0, Math.min(e.a, top - 0.1)); return [+a.toFixed(3), +Math.min(top, Math.max(a + 0.1, e.b)).toFixed(3)] }
  const clips: Clip[] = own.filter((e) => e.kind === 'v' && media[e.m].kind !== 'audio').sort((x, y) => x.at - y.at).map((e) => { const [a, b] = fit(e); return { id: uid(), media: e.m, in: a, out: b, speed: Math.max(0.1, Math.min(10, e.speed)), volume: 1, ...newFit(p, media[e.m]) } })
  const overlays: any[] = own.filter((e) => e.kind === 'o' && media[e.m].kind !== 'audio').map((e) => { const [a, b] = fit(e); return { id: uid(), media: e.m, start: +e.at.toFixed(3), dur: +(b - a).toFixed(3), in: a, x: 0.5, y: 0.5, w: 1, opacity: 1, round: false, anim: 'none', volume: 1, key: '', keyStrength: 0.15, ...(e.row ? { row: e.row } : {}) } })
  const audio: any[] = own.filter((e) => e.kind === 'a' && (media[e.m].kind === 'audio' || media[e.m].has_audio)).map((e) => { const [a, b] = fit(e); return { id: uid(), media: e.m, start: +e.at.toFixed(3), in: a, out: b, volume: 1, ...(e.row ? { row: e.row } : {}) } })
  return { ...p, clips, overlays, audio }
}
/** What changed between two cuts, clip by clip. */
export type Diff = { k: 'new' | 'gone' | 'moved' | 'trimmed' | 'changed'; name: string; at: number; note: string }
export function diff(a: Project, b: Project, media: Record<string, Media>): Diff[] {
  const out: Diff[] = [], n = (m: string) => media[m]?.name || 'Clip', sa = starts(a), sb = starts(b)
  const flat = (p: Project, st: number[]) => new Map<string, any>([...p.clips.map((c, i) => [c.id, { ...c, _t: st[i], _a: c.in, _b: c.out, _n: n(c.media) }] as [string, any]), ...p.overlays.map((o) => [o.id, { ...o, _t: o.start, _a: o.in, _b: o.in + o.dur, _n: n(o.media) }] as [string, any]), ...p.audio.map((o) => [o.id, { ...o, _t: o.start, _a: o.in, _b: o.out, _n: n(o.media) }] as [string, any]), ...p.texts.map((o) => [o.id, { ...o, _t: o.start, _a: 0, _b: o.dur, _n: `“${o.text.slice(0, 24)}”` }] as [string, any])])
  const A = flat(a, sa), B = flat(b, sb), strip = (x: any) => JSON.stringify({ ...x, _t: 0, _a: 0, _b: 0, start: 0, in: 0, out: 0, dur: 0 })
  for (const [id, y] of B) { const x = A.get(id); if (!x) out.push({ k: 'new', name: y._n, at: y._t, note: '' }); else if (Math.abs(x._a - y._a) > 0.02 || Math.abs(x._b - y._b) > 0.02) out.push({ k: 'trimmed', name: y._n, at: y._t, note: `${(x._b - x._a).toFixed(2)} s to ${(y._b - y._a).toFixed(2)} s` }); else if (strip(x) !== strip(y)) out.push({ k: 'changed', name: y._n, at: y._t, note: 'look, sound or motion' }); else if (Math.abs(x._t - y._t) > 0.02) out.push({ k: 'moved', name: y._n, at: y._t, note: `${y._t > x._t ? '+' : ''}${(y._t - x._t).toFixed(2)} s` }) }
  for (const [id, x] of A) if (!B.has(id)) out.push({ k: 'gone', name: x._n, at: x._t, note: '' })
  return out.sort((x, y) => x.at - y.at)
}
export const save = (text: string | Blob, name: string) => { const u = URL.createObjectURL(typeof text === 'string' ? new Blob([text], { type: 'text/plain;charset=utf-8' }) : text), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 20000) }
