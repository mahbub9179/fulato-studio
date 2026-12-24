/** Draws credits: a roll cut into pieces that fit the graphics card, and the billing block of a poster. */
import type { Credit } from './data'

export const SECS: [Credit['sec'], string][] = [['main', 'Main credits'], ['cast', 'Cast'], ['crew', 'Crew'], ['thanks', 'Thanks'], ['legal', 'Legal lines']]
export type Look = { font: string; size: number; gap: number; lay: 'two' | 'stack' | 'center'; color: string; heads: boolean }
export const LOOK0: Look = { font: "Georgia, 'Times New Roman', 'Nirmala UI', serif", size: 34, gap: 1, lay: 'two', color: '#ffffff', heads: true }
export const FACES: [string, string][] = [["Georgia, 'Times New Roman', 'Nirmala UI', serif", 'Serif'], ["'Segoe UI', 'Nirmala UI', Arial, sans-serif", 'Sans'], ["Consolas, 'Courier New', 'Nirmala UI', monospace", 'Mono']]
type Line = { y: number; h: number; draw: (g: CanvasRenderingContext2D, y: number) => void }

const wrap = (g: CanvasRenderingContext2D, t: string, w: number) => t.split('\n').flatMap((p) => { const out: string[] = []; let l = ''; for (const x of p.split(/\s+/)) { const n = l ? `${l} ${x}` : x; if (l && g.measureText(n).width > w) { out.push(l); l = x } else l = n } out.push(l); return out })
/** The lines of the roll from top to bottom, in pixels of a picture W wide and H high. */
export function lay(l: Credit[], o: Look, W: number, H: number): { lines: Line[]; height: number } {
  const k = Math.min(W, H) / 1080, s = o.size * k, g = document.createElement('canvas').getContext('2d')!, lines: Line[] = []; let y = 0, was = ''
  const say = (t: string, px: number, x: number, al: CanvasTextAlign, w = 400, sp = 0, a = 1) => (c: CanvasRenderingContext2D, at: number) => { c.font = `${w} ${px}px ${o.font}`; c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = o.color; c.globalAlpha = a; (c as any).letterSpacing = `${sp}px`; c.fillText(t, x + (al === 'center' ? sp / 2 : al === 'right' ? sp : 0), at + px); (c as any).letterSpacing = '0px'; c.globalAlpha = 1 }
  const add = (h: number, ...d: Line['draw'][]) => { lines.push({ y, h, draw: (c, at) => d.forEach((f) => f(c, at)) }); y += h }, skip = (h: number) => { y += h * o.gap }, side = Math.max(W * 0.03, s), mid = W / 2, narrow = W < H
  for (const [sec, head] of SECS) {
    const L = l.filter((c) => c.sec === sec && (c.name.trim() || c.role.trim())); if (!L.length) continue; if (was) skip(s * 3.2); was = sec
    if (o.heads && (sec === 'cast' || sec === 'crew')) { add(s * 1.5, say(head, s * 1.05, mid, 'center', 600, s * 0.06)); skip(s * 0.7) }
    if (sec === 'legal' || sec === 'thanks') { if (sec === 'thanks' && o.heads) { add(s * 1.4, say('Special thanks', s * 1.0, mid, 'center', 600)); skip(s * 0.5) } const px = sec === 'legal' ? s * 0.62 : s * 0.92; for (const c of L) { g.font = `400 ${px}px ${o.font}`; for (const t of wrap(g, [c.name, c.role].filter(Boolean).join(sec === 'legal' ? '\n' : ', '), W * (narrow ? 0.86 : 0.62))) add(px * 1.45, say(t, px, mid, 'center', 400, 0, sec === 'legal' ? 0.85 : 1)); skip(px * (sec === 'legal' ? 0.9 : 0.25)) } continue }
    let last = ''; for (const c of L) {
      const names = c.name.split(/\n|;/).map((x) => x.trim()).filter(Boolean), role = c.role.trim(), same = role && role === last; last = role; if (!names.length) names.push('')
      if (sec === 'main') { skip(s * 1.1); if (role) add(s * 0.98, say(role, s * 0.66, mid, 'center', 400, s * 0.03, 0.78)); for (const t of names) add(s * 1.6, say(t, s * 1.3, mid, 'center', 500)); continue }
      if (o.lay === 'two') { const cw = mid - side - W * 0.05; g.font = `400 ${s * 0.92}px ${o.font}`; const R = same ? [''] : wrap(g, role, cw), N = names.flatMap((t) => { g.font = `600 ${s}px ${o.font}`; return wrap(g, t, cw) }); for (let i = 0; i < Math.max(R.length, N.length); i++) add(s * 1.42, ...(R[i] ? [say(R[i], s * 0.92, mid - side, 'right', 400, 0, 0.78)] : []), ...(N[i] ? [say(N[i], s, mid + side, 'left', 600)] : [])) }
      else if (o.lay === 'stack') { if (role && !same) { skip(s * 0.7); add(s * 0.95, say(role, s * 0.66, mid, 'center', 400, s * 0.03, 0.78)) } for (const t of names) add(s * 1.4, say(t, s, mid, 'center', 600)) }
      else for (const t of names) { g.font = `500 ${s}px ${o.font}`; for (const q of wrap(g, role ? `${t}, ${role}` : t, W * 0.86)) add(s * 1.42, say(q, s, mid, 'center', 500)) }
    }
  }
  return { lines, height: Math.ceil(y + s * 0.4) }
}
/** The roll as pictures, each at most `most` pixels high and cut between two lines: [picture, its distance from the top]. */
export function sheets(l: Credit[], o: Look, W: number, H: number, most: number): { list: { c: HTMLCanvasElement; y: number }[]; height: number } {
  const { lines, height } = lay(l, o, W, H), list: { c: HTMLCanvasElement; y: number }[] = []; let i = 0
  while (i < lines.length) { const y0 = Math.floor(lines[i].y); let j = i; while (j < lines.length && lines[j].y + lines[j].h * 1.3 - y0 <= most) j++; if (j === i) j++; const last = lines[j - 1], c = document.createElement('canvas'); c.width = W; c.height = Math.max(2, Math.ceil((last.y + last.h * 1.3 - y0) / 2) * 2); const g = c.getContext('2d')!; for (; i < j; i++) lines[i].draw(g, lines[i].y - y0); list.push({ c, y: y0 }) }
  return { list, height }
}
/** The billing block under a poster: narrow capitals in centered lines, small words for the roles and large ones for the names. */
export function billing(l: Credit[], W: number, size: number, color: string): HTMLCanvasElement {
  const L = l.filter((c) => c.sec === 'main' && c.name.trim()), FONT = "'Arial Narrow', 'Segoe UI', 'Nirmala UI', Arial, sans-serif", thin = 0.5, big = size, small = size * 0.56, words: { t: string; px: number; w: number; tie: boolean }[] = [], m = document.createElement('canvas').getContext('2d')!
  const width = (t: string, px: number) => { m.font = `500 ${px}px ${FONT}`; return m.measureText(t).width * thin }
  for (const c of L) { const r = c.role.trim().toUpperCase().split(/\s+/).filter(Boolean), n = c.name.trim().replace(/\n|;/g, ', ').replace(/,\s*,/g, ',').toUpperCase().split(/\s+/); r.forEach((t) => words.push({ t, px: small, w: width(t, small), tie: true })); n.forEach((t, i) => words.push({ t, px: big, w: width(t, big), tie: i < n.length - 1 })) }
  const gap = (a: { px: number; tie: boolean }) => (a.tie ? a.px * 0.17 : big * 0.42), max = W * 0.86, rows: (typeof words)[] = []; let row: typeof words = [], x = 0
  for (const w of words) { const g = row.length ? gap(row[row.length - 1]) : 0; if (row.length && x + g + w.w > max) { rows.push(row); row = []; x = 0 } x += (row.length ? g : 0) + w.w; row.push(w) } if (row.length) rows.push(row)
  const c = document.createElement('canvas'), lh = big * 1.16; c.width = W; c.height = Math.max(2, Math.ceil((rows.length * lh + big * 0.3) / 2) * 2); const g = c.getContext('2d')!; g.fillStyle = color; g.textBaseline = 'alphabetic'
  rows.forEach((r, i) => { const all = r.reduce((s, w, k) => s + w.w + (k ? gap(r[k - 1]) : 0), 0); let q = (W - all) / 2; r.forEach((w, k) => { if (k) q += gap(r[k - 1]); g.save(); g.translate(q, i * lh + big); g.scale(thin, 1); g.font = `500 ${w.px}px ${FONT}`; g.fillText(w.t, 0, w.px === small ? -(big - small) * 0.36 : 0); g.restore(); q += w.w }) }); return c
}
/** Reads a pasted list: "Role: Name", "Role - Name", "Role <tab> Name", and headings like CAST or CREW. */
export function readCredits(text: string): Omit<Credit, 'id'>[] {
  let sec: Credit['sec'] = 'crew'; const out: Omit<Credit, 'id'>[] = []
  for (const raw of text.split(/\r?\n/)) { const s = raw.trim(); if (!s) continue; const h = s.replace(/[:#*]/g, '').trim().toLowerCase(), hit = ({ cast: 'cast', starring: 'cast', crew: 'crew', 'main credits': 'main', main: 'main', thanks: 'thanks', 'special thanks': 'thanks', legal: 'legal', 'legal lines': 'legal', copyright: 'legal' } as Record<string, Credit['sec']>)[h]; if (hit) { sec = hit; continue }
    if (sec === 'legal' || sec === 'thanks') { out.push({ sec, role: '', name: s }); continue } const m = s.match(/^(.+?)\s*(?:\t+|:|\s[-–—]\s|\.{3,}|\s{3,})\s*(.+)$/); out.push(m ? { sec, role: m[1].trim(), name: m[2].trim() } : { sec, role: '', name: s }) }
  return out
}
