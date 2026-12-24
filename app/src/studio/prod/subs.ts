/** What broadcasters check in subtitles, mending it, and closed captions as .scc files (CEA-608). */
import { uid } from '../../Editor'
import type { Project } from '../host'
import { codeSec, tcf } from '../tc'

type Cap = Project['texts'][number]
export type Rules = { cps: number; chars: number; lines: number; min: number; max: number; gap: number; sdh: boolean; cut: boolean }
export const RULES: Record<string, { name: string; r: Rules }> = {
  stream: { name: 'Streaming', r: { cps: 17, chars: 42, lines: 2, min: 0.833, max: 7, gap: 2, sdh: false, cut: true } },
  tv: { name: 'Television', r: { cps: 15, chars: 37, lines: 2, min: 1, max: 7, gap: 3, sdh: false, cut: true } },
  sdh: { name: 'Hard of hearing (SDH)', r: { cps: 20, chars: 42, lines: 2, min: 0.833, max: 7, gap: 2, sdh: true, cut: true } },
  social: { name: 'Short videos', r: { cps: 22, chars: 32, lines: 3, min: 0.3, max: 5, gap: 0, sdh: false, cut: false } },
}
export type Sub = { id: string; at: number; k: string; bad: boolean; name: string; note: string; fix: boolean }
export const capsOf = (p: Project) => p.texts.filter((x) => x.cap && !(x as any).off).sort((a, b) => a.start - b.start)
const seg = 'Segmenter' in Intl ? new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' }) : null
/** Letters as a reader sees them, so Bengali and other joined scripts are counted fairly. */
export const count = (s: string) => (seg ? [...seg.segment(s)].length : [...s].length)
const TAG = /\[[^\]]+\]|\([^)]+\)|♪/g, SMALL = /\s(?:a|an|the|of|to|in|on|at|for|and|but|or|with|my|your|his|her|their|our|is|are|was|i)$/i
/** Two lines of about the same length; it never parts a small word from the word it belongs to when that can be helped. */
export function wrapCap(text: string, chars: number, lines: number): string {
  const s = text.replace(/\s+/g, ' ').trim(), said = text.split('\n').map((x) => x.trim()).filter(Boolean); if (said.length > 1 && said.every((x) => /^[-–]/.test(x))) return said.join('\n'); if (count(s) <= chars) return s
  const w = s.split(' '); let best = '', cost = Infinity; const go = (i: number, out: string[]) => { if (i >= w.length) { const n = out.map(count), c = Math.max(...n) * 2 - Math.min(...n) + out.length * 6 + n.reduce((a, b) => a + Math.max(0, b - chars) * 50, 0) + out.slice(0, -1).reduce((a, x) => a + (SMALL.test(x) ? 9 : /[,.;:!?…]$/.test(x) ? -6 : 0), 0); if (c < cost) { cost = c; best = out.join('\n') } return } if (out.length >= lines) return; for (let j = w.length; j > i; j--) { const l = w.slice(i, j).join(' '); if (out.length + 1 < lines ? count(l) <= chars : j === w.length) go(j, [...out, l]) } }
  go(0, []); return best || s
}
export function lint(p: Project, r: Rules, skip: Set<string> = new Set()): Sub[] {
  const out: Sub[] = [], fps = p.fps || 30, cuts: number[] = []; let at = 0; p.clips.forEach((c) => { at += (c.out - c.in) / c.speed; cuts.push(at) }); cuts.pop()
  const rows = [capsOf(p).filter((x) => !x.tr), capsOf(p).filter((x) => x.tr)]
  for (const l of rows) l.forEach((x, i) => {
    const add = (k: string, bad: boolean, name: string, note: string, fix = false) => { if (!skip.has(`${x.id}:${k}`)) out.push({ id: x.id, at: x.start, k, bad, name, note, fix }) }, t = x.text.trim(), plain = t.replace(TAG, '').replace(/\s+/g, ' ').trim(), n = count(plain), L = t.split('\n'), end = x.start + x.dur, nx = l[i + 1]
    if (!t) return add('empty', true, 'Empty subtitle', 'There is no text in it.', true)
    if (n && n / x.dur > r.cps + 0.5) add('fast', n / x.dur > r.cps * 1.25, 'Too fast to read', `${(n / x.dur).toFixed(0)} letters a second, ${r.cps} are allowed.`, !nx || nx.start - end > 0.1)
    const long = L.length === 1 ? n > r.chars * r.lines || (n > r.chars && r.lines === 1) : L.some((y) => count(y) > r.chars); if (long) add('long', true, 'Line too long', `${Math.max(...L.map(count))} letters in one line, ${r.chars} are allowed.`, true); else if (L.length === 1 && n > r.chars) add('wrap', false, 'No line break', `${n} letters in one line: it needs a break.`, true)
    if (L.length > r.lines) add('lines', true, 'Too many lines', `${L.length} lines, ${r.lines} are allowed.`, true)
    if (L.length > 1 && L.slice(0, -1).some((y) => SMALL.test(' ' + y))) add('break', false, 'Awkward line break', `"${L[0].split(' ').pop()}" stands alone at the end of a line.`, true)
    if (x.dur < r.min - 0.01) add('short', false, 'Too short', `${x.dur.toFixed(2)} s, at least ${r.min.toFixed(2)} s.`, !nx || nx.start - x.start > r.min); if (x.dur > r.max + 0.01) add('stay', false, 'Stays too long', `${x.dur.toFixed(1)} s, at most ${r.max} s.`, true)
    if (nx && nx.start < end - 0.001) add('over', true, 'Overlaps the next one', `${Math.round((end - nx.start) * fps)} frames.`, true); else if (nx && r.gap && nx.start - end > 0.002 && nx.start - end < r.gap / fps - 0.002) add('gap', false, 'Gap too small', `${Math.round((nx.start - end) * fps)} frames, ${r.gap} are needed to see the change.`, true)
    if (r.cut) { const c = cuts.find((q) => (q > x.start + 0.5 / fps && q < x.start + 0.4) || (q < end - 0.5 / fps && q > end - 0.4)); if (c !== undefined) add('cut', false, 'Hangs over a cut', `${Math.round(Math.min(Math.abs(c - x.start), Math.abs(end - c)) * fps)} frames past the picture cut.`, true) }
    if (/ {2,}| [,.!?;:](?:\s|$)|^\s|\s$/.test(x.text)) add('space', false, 'Spaces', 'Doubled spaces, or a space before a full stop.', true); const twice = plain.match(/\b([\p{L}]{2,})\s+\1\b/iu); if (twice && !/^(had|that|so|very|no|bye|ha|la|na)$/i.test(twice[1])) add('twice', false, 'Word twice', `"${twice[0]}"`)
    if (r.sdh && /♪|\bmusic\b/i.test(t) && !/^[♪[(]/.test(t)) add('tag', false, 'Sound without brackets', 'Sounds and music stand in square brackets, for example [soft music].')
  })
  if (r.sdh && capsOf(p).length && !capsOf(p).some((x) => /\[[^\]]+\]/.test(x.text))) out.push({ id: '', at: 0, k: 'sdh', bad: false, name: 'No sounds are described', note: 'Subtitles for hard of hearing viewers name music, noises and speakers in square brackets.', fix: false })
  return out.sort((a, b) => a.at - b.at)
}
/** Mends everything that has one right answer: line breaks, spaces, small gaps, overlaps, too short or too long. */
export function mend(p: Project, r: Rules, only?: Sub): Project {
  const fps = p.fps || 30, bad = new Map<string, Set<string>>(); for (const x of only ? [only] : lint(p, r)) if (x.fix) bad.set(x.id, (bad.get(x.id) || new Set()).add(x.k)); const cuts: number[] = [], sn = (t: number) => Math.round(t * fps) / fps; let at = 0; p.clips.forEach((c) => { at += (c.out - c.in) / c.speed; cuts.push(at) })
  const next = new Map<string, Cap>(); for (const tr of [false, true]) { const l = capsOf(p).filter((x) => !!x.tr === tr); l.forEach((x, i) => { if (l[i + 1]) next.set(x.id, l[i + 1]) }) }
  const texts = p.texts.flatMap((x): Cap[] => {
    const b = bad.get(x.id); if (!b) return [x]; if (b.has('empty')) return []; let { text, start, dur } = x; const nx = next.get(x.id), room = nx ? nx.start - r.gap / fps : Infinity
    if (b.has('space')) text = text.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.!?;:])(?=\s|$)/g, '$1').trim(); if (b.has('cut')) { const a = cuts.find((q) => q > start && q < start + 0.4), z = cuts.find((q) => q < start + dur && q > start + dur - 0.4); if (a !== undefined && start + dur - a > r.min) { dur -= a - start; start = a } if (z !== undefined && z - start > r.min) dur = z - start }
    const need = Math.max(r.min, b.has('fast') ? count(text.replace(TAG, '')) / r.cps : 0); if (b.has('short') || b.has('fast')) dur = Math.max(dur, Math.min(need, room - start)); if (b.has('stay')) dur = r.max; if (b.has('over') || b.has('gap')) dur = Math.max(2 / fps, room - start); dur = Math.floor((start + dur) * fps + 0.01) / fps - start
    if (!['long', 'lines', 'break', 'wrap'].some((k) => b.has(k))) return [{ ...x, text, start: +start.toFixed(4), dur: +dur.toFixed(4) }]
    const flat = text.replace(/\s+/g, ' ').trim(), most = r.chars * r.lines, whole = wrapCap(text, r.chars, r.lines); if (count(flat) <= most && whole.split('\n').every((y) => count(y) <= r.chars)) return [{ ...x, text: whole, start: +start.toFixed(4), dur: +dur.toFixed(4) }]
    // too much for one subtitle: it becomes several, each as long as its share of the letters
    const parts: string[] = []; let now = ''; for (const w of flat.split(' ')) { const y = now ? `${now} ${w}` : w; if (now && (count(y) > most * 0.9 || (/[.!?…]$/.test(now) && count(now) > r.chars * 0.6))) { parts.push(now); now = w } else now = y } if (now) parts.push(now)
    const tot = parts.reduce((s, y) => s + count(y), 0); let t = start; return parts.map((y, i) => { const d = (dur * count(y)) / tot, s = sn(t); t += d; const e = i === parts.length - 1 ? start + dur : sn(t) - r.gap / fps; return { ...x, id: i ? uid() : x.id, text: wrapCap(y, r.chars, r.lines), start: +s.toFixed(4), dur: +Math.max(2 / fps, e - s).toFixed(4), words: undefined } as Cap })
  })
  return { ...p, texts: texts.slice(0, 500) }
}

// ── .scc ──
const odd = (b: number) => { let n = b & 127, k = 0; for (let i = n; i; i >>= 1) k += i & 1; return k % 2 ? n : n | 128 }, hex = (a: number, b: number) => odd(a).toString(16).padStart(2, '0') + odd(b).toString(16).padStart(2, '0')
const ONE: Record<string, number> = { á: 0x2a, é: 0x5c, í: 0x5e, ó: 0x5f, ú: 0x60, ç: 0x7b, '÷': 0x7c, Ñ: 0x7d, ñ: 0x7e }, TWO = ['®', '°', '½', '¿', '™', '¢', '£', '♪', 'à', ' ', 'è', 'â', 'ê', 'î', 'ô', 'û'], ROW = [[0x11, 0x40], [0x11, 0x60], [0x12, 0x40], [0x12, 0x60], [0x15, 0x40], [0x15, 0x60], [0x16, 0x40], [0x16, 0x60], [0x17, 0x40], [0x17, 0x60], [0x10, 0x40], [0x13, 0x40], [0x13, 0x60], [0x14, 0x40], [0x14, 0x60]]
const BACK = Object.fromEntries(Object.entries(ONE).map(([k, v]) => [v, k]))
/** Closed captions for television: four lines of 32 letters at most, Latin letters only. `lost` counts letters this old format does not have. */
export function toScc(p: Project): { text: string; lost: number; late: number } {
  const F = 30000 / 1001, l = capsOf(p).filter((x) => !x.tr && x.text.trim()), out = ['Scenarist_SCC V1.0']; let lost = 0, late = 0, busy = 0, gone = -1  // gone: when the caption before has to leave the screen, if that is still to do
  l.forEach((x, i) => {
    const w: string[] = [], ctl = (a: number, b: number) => { w.push(hex(a, b), hex(a, b)) }; ctl(0x14, 0x20); ctl(0x14, 0x2e)
    const lines = wrapCap(x.text, 32, 4).split('\n').flatMap((y) => (y.length > 32 ? y.match(/.{1,32}/g)! : [y])).slice(-4)
    lines.forEach((y, k) => {
      const [a, b] = ROW[14 - (lines.length - 1 - k)], ind = Math.max(0, Math.floor((32 - y.length) / 2)); ctl(a, b | 0x10 | (Math.floor(ind / 4) << 1)); if (ind % 4) ctl(0x17, 0x20 + (ind % 4)); let half = -1; const put = (c: number) => { if (half < 0) half = c; else { w.push(hex(half, c)); half = -1 } }
      for (let ch of y.normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')) { const t = TWO.indexOf(ch); if (t >= 0 && ch !== ' ') { if (half >= 0) put(0); ctl(0x11, 0x30 + t); continue } if (ONE[ch]) { put(ONE[ch]); continue } let c = ch.charCodeAt(0); if (c < 32 || c > 122 || [0x2a, 0x5c, 0x5e, 0x5f, 0x60].includes(c)) { ch = ch.normalize('NFD').replace(/[^\x20-\x7a]/g, '')[0] || ''; if (!ch) { lost++; ch = '?' } c = ch.charCodeAt(0) } put(c) } if (half >= 0) put(0)
    }); ctl(0x14, 0x2f)
    const show = Math.round(x.start * F); let at = Math.max(busy, show - w.length + 2)
    if (gone >= 0) { if (gone + 2 <= at) out.push(`${tcf(gone / F, 30, true)}\t942c 942c`); else { let k = Math.max(0, Math.min(w.length - 2, gone - at)); while (k > 0 && w[k] === w[k - 1] && parseInt(w[k].slice(0, 2), 16) % 128 < 0x20) k--; w.splice(k, 0, '942c', '942c'); at = Math.max(busy, show - w.length + 2) } gone = -1 }
    if (at > show - w.length + 4) late++; out.push(`${tcf(at / F, 30, true)}\t${w.join(' ')}`); busy = at + w.length
    const end = Math.round((x.start + x.dur) * F), nx = l[i + 1]; if (!nx) out.push(`${tcf(Math.max(busy, end) / F, 30, true)}\t942c 942c`); else if (Math.round(nx.start * F) - end > 3) gone = Math.max(busy, end)
  }); return { text: out.join('\n\n') + '\n', lost, late }
}
/** Reads the first caption channel: captions that appear at once, that roll up and that are painted on. */
export function readScc(text: string): { start: number; dur: number; text: string }[] {
  const F = 30000 / 1001, out: { start: number; dur: number; text: string }[] = []; type Buf = Record<number, string>; let back: Buf = {}, front: Buf = {}, mode: 'pop' | 'roll' | 'paint' = 'pop', row = 15, since = 0, first = -1
  const say = (b: Buf) => Object.keys(b).map(Number).sort((x, y) => x - y).map((k) => b[k].replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'), close = (t: number) => { const s = say(front); if (s && t > since + 0.02) out.push({ start: since, dur: t - since, text: s }) }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^(\d+):(\d\d):(\d\d)([:;.])(\d\d)\s+(.+)$/); if (!m) continue; let t = m[4] === ':' ? codeSec(+m[1], +m[2], +m[3], +m[5], 30, false) * 1.001 : codeSec(+m[1], +m[2], +m[3], +m[5], 30, true); if (first < 0) first = t >= 3590 ? 3600 : 0; t -= first; let was = ''
    for (const h of m[6].trim().split(/\s+/)) {
      const a = parseInt(h.slice(0, 2), 16) & 127, b = parseInt(h.slice(2), 16) & 127; t += 1 / F; const buf = () => (mode === 'pop' ? back : front), add = (s: string) => { const q = buf(); if (mode !== 'pop' && !say(front)) since = t; q[row] = (q[row] || '') + s }
      if (a >= 0x10 && a < 0x18) { if (h === was) { was = ''; continue } was = h
        if (a === 0x14 && b >= 0x20 && b <= 0x2f) { if (b === 0x20) mode = 'pop'; else if (b >= 0x25 && b <= 0x27) { if (mode !== 'roll') { close(t); front = {} } mode = 'roll' } else if (b === 0x29) { mode = 'paint' } else if (b === 0x21) { const q = buf(); q[row] = (q[row] || '').slice(0, -1) } else if (b === 0x2c) { close(t); front = {} } else if (b === 0x2e) back = {}; else if (b === 0x2f) { close(t); const q = front; front = back; back = q; since = t; mode = 'pop' } else if (b === 0x2d) { close(t); const keep = front[row]; front = keep && mode === 'roll' ? {} : front } }
        else if (a === 0x11 && b >= 0x30 && b <= 0x3f) add(TWO[b - 0x30]); else if (b >= 0x40) { const k = ROW.findIndex(([x, y]) => x === a && (b & 0x60) === y); if (k >= 0) { row = k + 1; if (mode !== 'roll' && buf()[row]) buf()[row] += ' ' } } else if (a === 0x11 && b >= 0x20 && b < 0x30) add(' ') }
      else { was = ''; for (const c of [a, b]) if (c >= 32) add(BACK[c] || String.fromCharCode(c)) }
    }
  } if (say(front)) out.push({ start: since, dur: 3, text: say(front) }); return out.map((x) => ({ ...x, start: +Math.max(0, x.start).toFixed(3), dur: +x.dur.toFixed(3) }))
}
export const toVtt = (p: Project) => { const f = (t: number) => { const z = Math.round(t * 1000), q = (v: number, d = 2) => String(v).padStart(d, '0'); return `${q(Math.floor(z / 3600000))}:${q(Math.floor(z / 60000) % 60)}:${q(Math.floor(z / 1000) % 60)}.${q(z % 1000, 3)}` }; return `WEBVTT\n\n${capsOf(p).map((x, i) => `${i + 1}\n${f(x.start)} --> ${f(x.start + x.dur)}\n${x.text.replace(/-->/g, '→')}\n`).join('\n')}` }
