/** Moving graphics drawn with the 2D canvas: charts, map routes, typed code, sound bars, notes on the picture and tracked cards.
 *  The preview, the PC export and the phone export all call drawShow, so they show the same thing. */
import { canvas, fontOf } from './draw2d'
import { LAND } from './world'

type G = CanvasRenderingContext2D
export type Spec = (media: string, t: number) => ArrayLike<number> | null
export type Mark = { t: 'arrow' | 'line' | 'circle' | 'box' | 'free' | 'mark'; pts: [number, number, number?][]; c: string; w: number; a: number; d: number; e?: number }
const HUES = ['#f2a541', '#4fc08d', '#e0607e', '#a98bf0', '#56c7d6', '#d9d36a']
const cl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), io = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2), out = (k: number) => 1 - Math.pow(1 - cl(k), 3)
const num = (v: any) => (Number.isFinite(+v) ? +v : 0)
const alpha = (hex: string, a: number) => { const m = /^#?([0-9a-f]{6})/i.exec(hex || ''); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }
function rr(g: G, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2))) }
export const nice = (v: number) => { if (!(v > 0)) return 1; const e = 10 ** Math.floor(Math.log10(v)), k = v / e; return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 2.5 ? 2.5 : k <= 5 ? 5 : 10) * e }
export const say = (v: number, d: any) => `${d.pre || ''}${v.toLocaleString('en-US', { minimumFractionDigits: d.dec || 0, maximumFractionDigits: d.dec || 0 })}${d.unit || ''}`

// ── charts ──
function chart(g: G, p: any, d: any, W: number, H: number, t: number, k: number, font: string) {
  const rows = ((d.rows || []) as any[][]).slice(0, 60), names = (d.cols || []) as string[], ser = Math.max(1, ...rows.map((r) => r.length - 1)), hue = (i: number) => (i ? HUES[(i - 1) % HUES.length] : p.col), fs = Math.min(W, H) * 0.052, ink = p.c2
  const pad = fs * 1.1; let top = pad
  g.fillStyle = ink; g.textBaseline = 'middle'
  if (d.title) { g.font = `700 ${fs * 1.25}px ${font}`; g.textAlign = 'left'; g.globalAlpha = cl(t / 0.4); g.fillText(d.title, pad, top + fs * 0.65, W - pad * 2); g.globalAlpha = 1; top += fs * 2.1 }
  if (d.k === 'count') {
    const v = num(d.from) + (num(rows[0]?.[1]) - num(d.from)) * out(k), s = say(v, d); let z = Math.min(H - top, W) * 0.42; g.font = `800 ${z}px ${font}`; const wide = g.measureText(say(num(rows[0]?.[1]), d)).width; if (wide > W - pad * 2) z *= (W - pad * 2) / wide
    g.font = `800 ${z}px ${font}`; g.textAlign = 'center'; g.fillStyle = p.col; g.fillText(s, W / 2, top + (H - top) * 0.44); if (rows[0]?.[0]) { g.font = `600 ${fs * 1.2}px ${font}`; g.fillStyle = ink; g.fillText(String(rows[0][0]), W / 2, top + (H - top) * 0.44 + z * 0.75, W - pad * 2) } return
  }
  if (ser > 1 && names.length && d.k !== 'pie') { let x = pad; g.font = `600 ${fs * 0.8}px ${font}`; g.textAlign = 'left'; names.slice(0, ser).forEach((n, i) => { g.fillStyle = hue(i); rr(g, x, top + fs * 0.1, fs * 0.7, fs * 0.7, fs * 0.15); g.fill(); g.fillStyle = ink; g.fillText(n, x + fs, top + fs * 0.5); x += fs * 2 + g.measureText(n).width }); top += fs * 1.7 }
  if (d.k === 'pie') {
    const sum = rows.reduce((s, r) => s + Math.max(0, num(r[1])), 0) || 1, R = Math.min(W - pad * 2, (H - top - pad) * (W > H ? 1 : 0.7)) * (W > H ? 0.46 : 0.42), cx = W > H ? pad + R + W * 0.05 : W / 2, cy = top + R + fs * 0.3; let a = -Math.PI / 2; const ang = Math.PI * 2 * out(k)
    rows.forEach((r, i) => { const s = (Math.max(0, num(r[1])) / sum) * ang; g.beginPath(); g.arc(cx, cy, R, a, a + s); g.arc(cx, cy, R * 0.58, a + s, a, true); g.closePath(); g.fillStyle = hue(i % 7); g.fill(); g.strokeStyle = alpha(p.bgc, 1); g.lineWidth = fs * 0.1; g.stroke(); a += s })
    g.font = `600 ${fs * 0.85}px ${font}`; g.textAlign = 'left'; const lx = W > H ? cx + R + fs * 1.6 : pad, ly = W > H ? cy - (rows.length - 1) * fs * 0.8 : cy + R + fs * 1.6
    rows.forEach((r, i) => { const y = ly + i * fs * 1.6; if (y > H - fs * 0.5) return; g.globalAlpha = cl(k * rows.length - i); g.fillStyle = hue(i % 7); rr(g, lx, y - fs * 0.35, fs * 0.7, fs * 0.7, fs * 0.15); g.fill(); g.fillStyle = ink; g.fillText(`${r[0]}  ${say(num(r[1]), d)}`, lx + fs * 1.1, y, W - lx - fs * 1.6); g.globalAlpha = 1 }); return
  }
  const vals = rows.flatMap((r) => r.slice(1).map(num)), hi0 = Math.max(0, ...vals), lo0 = Math.min(0, ...vals), step = nice((hi0 - lo0) / 4), hi = Math.ceil(hi0 / step) * step || step, lo = Math.floor(lo0 / step) * step, flat = d.k === 'hbar'
  g.font = `500 ${fs * 0.78}px ${font}`
  const left = pad + (flat ? Math.min(W * 0.3, Math.max(...rows.map((r) => g.measureText(String(r[0])).width)) + fs * 0.6) : Math.max(g.measureText(say(hi, d)).width, g.measureText(say(lo, d)).width) + fs * 0.6), bot = H - pad - fs * 1.2, right = W - pad - (flat && d.vals !== false ? fs * 3 : 0), X = (v: number) => left + ((v - lo) / (hi - lo)) * (right - left), Y = (v: number) => bot - ((v - lo) / (hi - lo)) * (bot - top)
  if (d.grid !== false) for (let v = lo; v <= hi + step / 2; v += step) { g.strokeStyle = alpha(ink, Math.abs(v) < step / 1e3 ? 0.45 : 0.14); g.lineWidth = Math.max(1, fs * 0.045); g.beginPath(); if (flat) { g.moveTo(X(v), top); g.lineTo(X(v), bot) } else { g.moveTo(left, Y(v)); g.lineTo(right, Y(v)) } g.stroke(); g.fillStyle = alpha(ink, 0.65); g.textAlign = flat ? 'center' : 'right'; g.fillText(say(v, d), flat ? X(v) : left - fs * 0.5, flat ? bot + fs * 0.9 : Y(v)) }
  const n = rows.length || 1, slot = (flat ? bot - top : right - left) / n
  if (d.k === 'line' || d.k === 'area') {
    const px = (i: number) => left + slot * (i + 0.5), end = io(cl(k)) * (n - 1)
    for (let s = 0; s < ser; s++) {
      const pt = (i: number) => { const a = Math.floor(i), b = Math.min(n - 1, a + 1), u = i - a; return [px(i), Y(num(rows[a]?.[s + 1]) * (1 - u) + num(rows[b]?.[s + 1]) * u)] }, l: number[][] = []; for (let i = 0; i <= Math.floor(end); i++) l.push(pt(i)); if (end % 1 > 0.001) l.push(pt(end)); if (!l.length) continue
      g.lineJoin = g.lineCap = 'round'; const go = () => { g.beginPath(); l.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))) }
      if (d.k === 'area') { go(); g.lineTo(l[l.length - 1][0], Y(Math.max(lo, 0))); g.lineTo(l[0][0], Y(Math.max(lo, 0))); g.closePath(); g.fillStyle = alpha(hue(s), 0.25); g.fill() }
      go(); g.strokeStyle = hue(s); g.lineWidth = fs * 0.17; g.stroke(); const e = l[l.length - 1]; g.fillStyle = hue(s); g.beginPath(); g.arc(e[0], e[1], fs * 0.24, 0, 7); g.fill()
      if (d.vals !== false && k > 0) { g.font = `700 ${fs * 0.85}px ${font}`; g.fillStyle = ink; g.textAlign = 'center'; const a = Math.floor(end), u = end - a, v = num(rows[a]?.[s + 1]) * (1 - u) + num(rows[Math.min(n - 1, a + 1)]?.[s + 1]) * u; g.fillText(say(v, d), cl(e[0], left + fs, right - fs), e[1] - fs * 0.85); g.font = `500 ${fs * 0.78}px ${font}` }
    }
  } else rows.forEach((r, i) => { for (let s = 0; s < ser; s++) {
    const e = out(cl(k * (1 + n * 0.12) - i * 0.12)), v = num(r[s + 1]), th = (slot * 0.68) / ser, o = slot * 0.16 + th * s; g.fillStyle = ser === 1 && d.each ? hue(i % 7) : hue(s); g.textAlign = 'center'
    if (flat) { const a = X(0), b = X(v * e); rr(g, Math.min(a, b), top + slot * i + o, Math.max(1, Math.abs(b - a)), th, fs * 0.2); g.fill(); if (d.vals !== false && e > 0.05) { g.fillStyle = ink; g.textAlign = v < 0 ? 'right' : 'left'; g.fillText(say(v * e, d), b + (v < 0 ? -1 : 1) * fs * 0.3, top + slot * i + o + th / 2) } }
    else { const a = Y(0), b = Y(v * e); rr(g, left + slot * i + o, Math.min(a, b), th, Math.max(1, Math.abs(b - a)), fs * 0.2); g.fill(); if (d.vals !== false && e > 0.05 && th > fs * 0.8) { g.fillStyle = ink; g.fillText(say(v * e, d), left + slot * i + o + th / 2, b + (v < 0 ? 1 : -1) * fs * 0.6, th * 1.4) } }
  } })
  g.fillStyle = alpha(ink, 0.85); const skip = flat ? 1 : Math.max(1, Math.ceil((Math.max(...rows.map((r) => g.measureText(String(r[0])).width), 1) + fs * 0.4) / slot)); g.textAlign = flat ? 'right' : 'center'
  rows.forEach((r, i) => { if (i % skip) return; if (flat) g.fillText(String(r[0]), left - fs * 0.5, top + slot * (i + 0.5), left - pad); else g.fillText(String(r[0]), left + slot * (i + 0.5), bot + fs * 0.9) })
}

// ── a route on a map ──
const mx = (lon: number) => (lon + 180) / 360, my = (lat: number) => { const s = Math.sin((cl(lat, -84, 84) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
const ICONS: Record<string, string> = {
  plane: 'M10 0 L2.5 -1.6 L-1.5 -8 L-3.6 -8 L-1.8 -1.6 L-6 -1.3 L-7.8 -3.6 L-9.3 -3.6 L-8.2 0 L-9.3 3.6 L-7.8 3.6 L-6 1.3 L-1.8 1.6 L-3.6 8 L-1.5 8 L2.5 1.6 Z',
  car: 'M-9 -4 Q-9 -4.6 -8 -4.6 L6 -4.6 Q9 -4 9 0 Q9 4 6 4.6 L-8 4.6 Q-9 4.6 -9 4 Z M2 -3.4 L4.4 -2.8 L4.4 2.8 L2 3.4 Z M-5 -3.2 L-3 -3.4 L-3 3.4 L-5 3.2 Z',
  ship: 'M10 0 Q5 -4.6 -2 -4.6 L-9 -4 L-9 4 L-2 4.6 Q5 4.6 10 0 Z M-6 -2 L0 -2 L0 2 L-6 2 Z', train: 'M-10 -3.2 L6 -3.2 Q10 -2 10 0 Q10 2 6 3.2 L-10 3.2 Z M4 -2 L6.4 -1.4 L6.4 1.4 L4 2 Z M-3 -3.2 L-2 -3.2 L-2 3.2 L-3 3.2 Z', dot: 'M5 0 A5 5 0 1 0 -5 0 A5 5 0 1 0 5 0 Z',
}
function map(g: G, p: any, d: any, W: number, H: number, k: number, font: string) {
  const l = ((d.pts || []) as [string, number, number][]).filter((q) => Number.isFinite(q[1]) && Number.isFinite(q[2])).slice(0, 30); const P: [number, number][] = []
  for (const [, la, lo] of l) { let x = mx(lo); const b = P[P.length - 1]; if (b) { if (x - b[0] > 0.5) x -= 1; else if (b[0] - x > 0.5) x += 1 } P.push([x, my(la)]) }
  if (!P.length) P.push([0.5, 0.4])
  const u = Math.min(W, H), legs = P.length - 1, dist = Array.from({ length: Math.max(0, legs) }, (_, i) => Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) || 1e-6), sum = dist.reduce((a, b) => a + b, 0) || 1, go = io(cl(k)) * sum
  const ctl = (i: number): [number, number] => { const [a, b] = [P[i], P[i + 1]], c = num(d.arc ?? 0.25) * dist[i]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - c] }, at = (i: number, q: number): [number, number] => { const a = P[i], b = P[i + 1], c = ctl(i), r = 1 - q; return [r * r * a[0] + 2 * r * q * c[0] + q * q * b[0], r * r * a[1] + 2 * r * q * c[1] + q * q * b[1]] }
  let leg = 0, left = go; while (leg < legs - 1 && left > dist[leg]) { left -= dist[leg]; leg++ } const part = legs > 0 ? cl(left / dist[leg]) : 0, here = legs > 0 ? at(leg, part) : P[0]
  const all = [...P, ...dist.map((_, i) => at(i, 0.5))], x0 = Math.min(...all.map((q) => q[0])), x1 = Math.max(...all.map((q) => q[0])), y0 = Math.min(...all.map((q) => q[1])), y1 = Math.max(...all.map((q) => q[1])), whole = Math.min((W * 0.68) / Math.max(x1 - x0, 0.012), (H * 0.62) / Math.max(y1 - y0, 0.012)), f = d.follow ? 1 : 0
  const near = whole * (1 + 1.4 * f * Math.sin(Math.PI * cl(k))), z = near * num(d.zoom || 1), cx = ((x0 + x1) / 2) * (1 - f) + here[0] * f, cy = ((y0 + y1) / 2) * (1 - f) + here[1] * f, X = (x: number) => W / 2 + (x - cx) * z, Y = (y: number) => H / 2 + (y - cy) * z
  if (d.land !== false) {
    g.fillStyle = alpha(p.c2, 0.16); g.strokeStyle = alpha(p.c2, 0.34); g.lineWidth = u * 0.0016; g.lineJoin = 'round'
    for (const off of [-1, 0, 1]) for (const s of LAND) { const q = s.map(([a, b]) => [X(mx(a) + off), Y(my(b))]); if (q.every((v) => v[0] < -9) || q.every((v) => v[0] > W + 9)) continue; g.beginPath(); const n = q.length, m = (i: number) => [(q[i % n][0] + q[(i + 1) % n][0]) / 2, (q[i % n][1] + q[(i + 1) % n][1]) / 2]; const a = m(0); g.moveTo(a[0], a[1]); for (let i = 1; i <= n; i++) { const e = m(i); g.quadraticCurveTo(q[i % n][0], q[i % n][1], e[0], e[1]) } g.closePath(); g.fill(); g.stroke() }
  }
  const way = (i: number, to: number) => { g.beginPath(); for (let s = 0; s <= 48; s++) { const q = at(i, (s / 48) * to); if (s) g.lineTo(X(q[0]), Y(q[1])); else g.moveTo(X(q[0]), Y(q[1])) } g.stroke() }
  g.lineCap = 'round'; g.lineWidth = u * 0.007; for (let i = 0; i < legs; i++) { g.setLineDash([u * 0.002, u * 0.016]); g.strokeStyle = alpha(p.c2, 0.5); way(i, 1); g.setLineDash([]); if (i <= leg) { g.strokeStyle = p.col; way(i, i < leg ? 1 : part) } }
  let gone = 0; l.forEach(([name], i) => { const [x, y] = [X(P[i][0]), Y(P[i][1])], reach = i === 0 ? 1 : cl((go - gone + sum * 0.02) / (sum * 0.03)); gone += dist[i] || 0; const r = u * 0.014 * (0.6 + 0.4 * reach)
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r * 1.35, 0, 7); g.fill(); g.fillStyle = reach > 0.5 ? p.col : '#8b8f98'; g.beginPath(); g.arc(x, y, r * 0.85, 0, 7); g.fill(); if (!name) return
    g.globalAlpha = 0.35 + 0.65 * reach; const fs = u * 0.034; g.font = `700 ${fs}px ${font}`; const w = g.measureText(name).width, bx = cl(x - w / 2 - fs * 0.5, 4, W - w - fs - 4), by = y + r * 2.1; rr(g, bx, by, w + fs, fs * 1.6, fs * 0.45); g.fillStyle = alpha(p.bgc, 0.86); g.fill(); g.fillStyle = p.c2; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(name, bx + fs * 0.5, by + fs * 0.84); g.globalAlpha = 1 })
  if (legs > 0 && d.icon && d.icon !== 'none' && ICONS[d.icon] && k < 1.0001) { const a = at(leg, Math.max(0, part - 0.01)), b = at(leg, Math.min(1, part + 0.01)), s = (u * 0.075) / 20; g.save(); g.translate(X(here[0]), Y(here[1])); g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0])); g.scale(s, s); const q = new Path2D(ICONS[d.icon]); g.lineWidth = 2.2; g.strokeStyle = alpha(p.bgc, 0.9); g.lineJoin = 'round'; g.stroke(q); g.fillStyle = '#fff'; g.fill(q, 'evenodd'); g.restore() }
}

// ── typed code ──
const WORDS: Record<string, string> = {
  js: 'const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this super null undefined true false interface type enum implements public private readonly void number string boolean',
  py: 'def return if elif else for while break continue class import from as with try except finally raise lambda yield async await and or not in is None True False pass global nonlocal del assert self',
  c: 'int float double char void long short unsigned signed struct class public private protected return if else for while do switch case break continue new delete const static using namespace include define template typename auto bool true false nullptr this virtual override fn let mut pub impl use match func package import var defer go chan map range string',
  sh: 'if then else fi for in do done while case esac function return export local echo cd ls cat grep sudo npm pip git docker python node', css: 'important media keyframes from to import supports', html: '', json: 'true false null', sql: 'select from where insert into values update set delete create table drop alter join left right inner outer on group by order having limit as and or not null primary key distinct count sum avg min max',
}
const INK = { k: '#c792ea', s: '#a5d6a7', n: '#f7a072', c: '#7c8594', f: '#82aaff', t: '#ff8a80', p: '#d6dbe4' }
export function tokens(src: string, lang: string): [string, string][] {
  const kw = new Set((WORDS[lang] ?? WORDS.js).split(' ')), low = lang === 'sql', rem = lang === 'py' || lang === 'sh' ? '#[^\\n]*' : lang === 'sql' ? '--[^\\n]*' : lang === 'html' ? '<!--[\\s\\S]*?-->' : lang === 'css' ? '/\\*[\\s\\S]*?\\*/' : '//[^\\n]*|/\\*[\\s\\S]*?\\*/'
  const rx = new RegExp(`(${rem})|("(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?|\`(?:\\\\.|[^\`\\\\])*\`?)|(${lang === 'html' ? '</?[\\w-]+|/?>' : '(?!)'})|(\\b\\d[\\w.]*\\b|#[0-9a-fA-F]{3,8}\\b)|([A-Za-z_$][\\w$-]*)|(\\s+)|([^\\s])`, 'g'), l: [string, string][] = []
  for (const m of src.matchAll(rx)) l.push([m[0], m[1] ? INK.c : m[2] ? INK.s : m[3] ? INK.t : m[4] ? INK.n : m[5] ? (kw.has(low ? m[0].toLowerCase() : m[0]) ? INK.k : /^\s*\(/.test(src.slice(m.index! + m[0].length, m.index! + m[0].length + 3)) ? INK.f : INK.p) : INK.p])
  return l
}
function code(g: G, p: any, d: any, W: number, H: number, t: number, k: number) {
  const src = String(d.src || '').replace(/\t/g, '  ').replace(/\r/g, ''), rows = src.split('\n'), mono = 'Consolas, "Cascadia Mono", "Roboto Mono", monospace', bar = d.win !== false ? Math.min(W, H) * 0.075 : 0, pad = Math.min(W, H) * 0.045, nums = d.nums !== false
  g.font = `500 100px ${mono}`; const cw = g.measureText('0').width / 100, longest = Math.max(20, ...rows.map((r) => [...r].length)) + (nums ? 4 : 0), fs = Math.min((W - pad * 2) / (longest * cw), Math.min(W, H) * num(d.fs || 0.05)), lh = fs * 1.5, fit = Math.max(1, Math.floor((H - bar - pad * 2) / lh))
  if (bar) { g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, 0, W, bar); ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(bar * (0.55 + i * 0.5), bar / 2, bar * 0.15, 0, 7); g.fill() }); if (d.title) { g.fillStyle = 'rgba(255,255,255,.65)'; g.font = `500 ${bar * 0.36}px ${mono}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(d.title, W / 2, bar / 2, W * 0.5) } }
  const n = [...src].length, shown = d.how === 'line' ? rows.slice(0, Math.ceil(cl(k) * rows.length)).join('\n').length : Math.floor(cl(k) * n), row = src.slice(0, shown).split('\n').length - 1, from = Math.max(0, row - fit + 1)
  g.save(); g.beginPath(); g.rect(0, bar, W, H - bar); g.clip(); g.font = `500 ${fs}px ${mono}`; g.textBaseline = 'middle'; g.textAlign = 'left'; const x0 = pad + (nums ? fs * cw * 4 : 0); let x = x0, y = 0, c = 0; const Y = (r: number) => bar + pad + (r - from + 0.5) * lh
  if (nums) for (let r = from; r <= Math.min(row, from + fit); r++) { g.fillStyle = r === row && k < 1 ? '#c8ccd4' : 'rgba(255,255,255,.28)'; g.fillText(String(r + 1).padStart(3), pad, Y(r)) }
  for (const [s, col] of tokens(src, d.lang || 'js')) { if (c >= shown) break; for (const part of s.split(/(\n)/)) { if (!part || c >= shown) continue; if (part === '\n') { y++; x = x0; c++; continue } const v = part.slice(0, shown - c); if (y >= from) { g.fillStyle = col; g.fillText(v, x, Y(y)) } x += g.measureText(v).width; c += v.length } }
  if (d.caret !== false && (k < 1 || t % 1 < 0.55)) { g.fillStyle = p.col; g.fillRect(x + fs * 0.06, Y(y) - fs * 0.6, Math.max(2, fs * 0.1), fs * 1.2) }
  g.restore()
}

// ── bars that follow a sound ──
function sound(g: G, p: any, d: any, W: number, H: number, v: ArrayLike<number> | null, t: number) {
  const n = Math.round(cl(num(d.n || 48), 8, 128)), src = v && v.length ? v : [], at = (i: number) => { if (!src.length) return 0; const x = (i / Math.max(1, n - 1)) * (src.length - 1), a = Math.floor(x), b = Math.min(src.length - 1, a + 1); return cl((src[a] * (1 - x + a) + src[b] * (x - a)) * num(d.gain || 1)) }, thick = cl(num(d.gap ?? 0.35), 0, 0.9)
  const gr = d.c3 ? g.createLinearGradient(0, 0, W, 0) : null; if (gr) { gr.addColorStop(0, p.col); gr.addColorStop(1, d.c3) } g.fillStyle = g.strokeStyle = gr || p.col
  if (d.k === 'ring') { const R = Math.min(W, H) * 0.24, top = Math.min(W, H) * 0.23, m = n * 2; g.lineCap = 'round'; g.lineWidth = Math.max(1, ((Math.PI * 2 * R) / m) * (1 - thick)); g.save(); g.translate(W / 2, H / 2); g.rotate(num(d.spin || 0) * t); for (let i = 0; i < m; i++) { const a = (i / m) * Math.PI * 2 - Math.PI / 2, h = Math.max(1, at(i < n ? i : m - 1 - i) * top); g.beginPath(); g.moveTo(Math.cos(a) * R, Math.sin(a) * R); g.lineTo(Math.cos(a) * (R + h), Math.sin(a) * (R + h)); g.stroke() } g.restore(); return }
  if (d.k === 'line') { g.lineWidth = Math.max(2, H * 0.02); g.lineJoin = g.lineCap = 'round'; for (const s of [-1, 1]) { g.beginPath(); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * W, y = H / 2 + s * at(i) * H * 0.46; if (!i) g.moveTo(x, y); else { const px = ((i - 1) / (n - 1)) * W, py = H / 2 + s * at(i - 1) * H * 0.46; g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2) } } g.stroke() } return }
  const w = W / n, b = Math.max(1, w * (1 - thick)); for (let i = 0; i < n; i++) { const mid = d.k === 'mirror', h = Math.max(b * 0.5, at(mid ? Math.abs(i - (n - 1) / 2) * 2 : i) * H * 0.96); rr(g, i * w + (w - b) / 2, mid ? (H - h) / 2 : H - h, b, h, d.round === false ? 0 : b / 2); g.fill() }
}

// ── arrows, circles, pen lines and a spotlight ──
function notes(g: G, p: any, d: any, W: number, H: number, t: number) {
  const s = d.spot; if (s?.on) { const a = num(s.dim ?? 0.65) * cl((t - num(s.a)) / 0.35) * (s.e ? cl((num(s.e) - t) / 0.35) : 1); if (a > 0.002) { const x = p.c[0] * W, y = p.c[1] * H, k = Math.max(0.01, p.s), rw = num(s.w ?? 0.3) * W * k, rh = num(s.h ?? 0.3) * H * k; g.fillStyle = `rgba(0,0,0,${a})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'destination-out'; const soft = num(s.soft ?? 0.15) * Math.min(W, H) * 0.5; g.filter = soft > 0.5 ? `blur(${soft}px)` : 'none'; g.fillStyle = '#000'; if (s.box) rr(g, x - rw / 2, y - rh / 2, rw, rh, Math.min(rw, rh) * 0.08); else { g.beginPath(); g.ellipse(x, y, rw / 2, rh / 2, 0, 0, 7) } g.fill(); g.filter = 'none'; g.globalCompositeOperation = 'source-over' } }
  for (const m of (d.l || []) as Mark[]) {
    const k = m.d > 0 ? cl((t - m.a) / m.d) : t >= m.a ? 1 : 0; if (k <= 0 || !m.pts?.length || (m.e && t > m.e + 0.3)) continue
    g.save(); g.globalAlpha = (m.e ? cl((m.e + 0.3 - t) / 0.3) : 1) * (m.t === 'mark' ? 0.42 : 1); g.strokeStyle = g.fillStyle = m.c; const lw = m.w * Math.min(W, H); g.lineWidth = lw; g.lineCap = m.t === 'mark' ? 'butt' : 'round'; g.lineJoin = 'round'; const P = m.pts.map((q) => [q[0] * W, q[1] * H, q[2] ?? 1]), a = P[0], z = P[P.length - 1], e = io(k)
    if (m.t !== 'mark') { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = lw * 0.9 }
    if (m.t === 'arrow' || m.t === 'line') { const x = a[0] + (z[0] - a[0]) * e, y = a[1] + (z[1] - a[1]) * e, an = Math.atan2(z[1] - a[1], z[0] - a[0]), hd = m.t === 'arrow' ? Math.min(lw * 4.2, Math.hypot(z[0] - a[0], z[1] - a[1]) * 0.45) * cl(e * 3) : 0; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(x - Math.cos(an) * hd * 0.7, y - Math.sin(an) * hd * 0.7); g.stroke(); if (hd) { g.beginPath(); g.moveTo(x, y); g.lineTo(x - Math.cos(an - 0.46) * hd, y - Math.sin(an - 0.46) * hd); g.lineTo(x - Math.cos(an + 0.46) * hd, y - Math.sin(an + 0.46) * hd); g.closePath(); g.fill() } }
    else if (m.t === 'circle' || m.t === 'box') { const x = Math.min(a[0], z[0]), y = Math.min(a[1], z[1]), w = Math.abs(z[0] - a[0]), h = Math.abs(z[1] - a[1]); if (m.t === 'circle') { g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, -0.03, -1.9, -1.9 + e * Math.PI * 2.03); g.stroke() } else { const L = 2 * (w + h); g.setLineDash([L * e, L]); g.beginPath(); g.roundRect(x, y, w, h, lw); g.stroke() } }
    else { const n = Math.max(1, Math.ceil(P.length * k)); if (P.length > 1 && P.some((q) => q[2] !== 1)) { for (let i = 1; i < n; i++) { g.lineWidth = lw * (0.25 + 1.1 * P[i][2]); g.beginPath(); g.moveTo(P[i - 1][0], P[i - 1][1]); g.lineTo(P[i][0], P[i][1]); g.stroke() } } else { g.beginPath(); g.moveTo(a[0], a[1]); for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2); const q = P[n - 1]; g.lineTo(q[0], q[1]); g.stroke() } }
    g.restore()
  }
}

// ── a card tied to something that moves ──
export const rowAt = (l: number[][] | undefined, t: number): number[] | null => { if (!l?.length) return null; if (t <= l[0][0]) return l[0].slice(1); for (let i = 1; i < l.length; i++) if (t <= l[i][0]) { const a = l[i - 1], b = l[i], k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k) } return l[l.length - 1].slice(1) }
function card(g: G, p: any, d: any, W: number, H: number, t: number, font: string) {
  const at = rowAt(d.trk, t) || [num(d.x ?? 0.5), num(d.y ?? 0.5)], k = out(t / 0.5), u = Math.min(W, H) * p.s, x = at[0] * W, y = at[1] * H, fs = u * 0.05, hi = String(d.title || ''), lo = String(d.sub || ''), pr = String(d.price || ''), pic = null as null
  g.font = `700 ${fs}px ${font}`; const w1 = g.measureText(hi).width; g.font = `500 ${fs * 0.72}px ${font}`; const w2 = g.measureText(lo).width; g.font = `800 ${fs * 1.15}px ${font}`; const w3 = pr ? g.measureText(pr).width + fs * 0.9 : 0, pad = fs * 0.7, w = Math.max(w1, w2) + pad * 2 + w3, h = pad * 1.5 + fs * 1.1 + (lo ? fs * 0.95 : 0); void pic
  const bx = cl(x + (p.c[0] - 0.5) * W - (p.c[0] < 0.5 ? w : 0), 6, W - w - 6), by = cl(y + (p.c[1] - 0.5) * H - h / 2, 6, H - h - 6), ex = cl(x, bx, bx + w), ey = by + h / 2 > y ? by : by + h, side = x < bx || x > bx + w, sx = side ? ex : cl(x, bx + pad, bx + w - pad), sy = side ? by + h / 2 : ey
  if (d.line !== false) { g.strokeStyle = p.col; g.lineWidth = Math.max(2, fs * 0.09); g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (sx - x) * k, y + (sy - y) * k); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, fs * 0.26 * k, 0, 7); g.fill(); g.fillStyle = p.col; g.beginPath(); g.arc(x, y, fs * 0.16 * k, 0, 7); g.fill() }
  const q = cl((t - 0.2) / 0.35); if (q <= 0) return; g.save(); g.globalAlpha = q; g.translate(0, (1 - out(q)) * fs * 0.6); g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = fs * 0.7; g.shadowOffsetY = fs * 0.15; rr(g, bx, by, w, h, fs * (d.st === 'tag' ? 9 : 0.4)); g.fillStyle = alpha(p.bgc, Math.max(0.05, p.bo)); g.fill(); g.shadowColor = 'transparent'
  if (d.st !== 'tag') { g.fillStyle = p.col; rr(g, bx, by, fs * 0.16, h, 0); g.save(); g.clip(); rr(g, bx, by, w, h, fs * 0.4); g.fill(); g.restore() }
  g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = p.c2; g.font = `700 ${fs}px ${font}`; g.fillText(hi, bx + pad, by + (lo ? pad * 0.75 + fs * 0.55 : h / 2)); if (lo) { g.font = `500 ${fs * 0.72}px ${font}`; g.fillStyle = alpha(p.c2, 0.75); g.fillText(lo, bx + pad, by + pad * 0.75 + fs * 1.6) }
  if (pr) { g.font = `800 ${fs * 1.15}px ${font}`; g.fillStyle = p.col; g.textAlign = 'right'; g.fillText(pr, bx + w - pad, by + h / 2) } g.restore()
}

/** One picture of a moving graphic, at t seconds after it started. */
export function drawShow(id: string, p: Record<string, any>, w: number, h: number, t: number, spec?: Spec): HTMLCanvasElement {
  const c = canvas('g' + id, w, h), d = p.d || {}, m = p.m, v = m === 'spec' ? (d.media ? spec?.(d.media, num(d.off) + t * num(d.sp || 1)) : null) || null : null, k = cl(t / Math.max(0.05, p.tm)), still = t >= p.tm && !['spec', 'note', 'card', 'code'].includes(m), stamp = JSON.stringify([p, w, h, still ? 'end' : Math.round(t * 1000), v && Array.from(v)])
  if (c.stamp === stamp) return c
  c.stamp = stamp; const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.filter = 'none'; g.clearRect(0, 0, w, h); g.save(); const font = fontOf(p.fn)
  if (m === 'note') notes(g, p, d, w, h, t)
  else if (m === 'card') card(g, p, d, w, h, t, font)
  else {
    const W = Math.max(8, p.w * w), H = Math.max(8, p.h * h); g.translate(p.c[0] * w - W / 2, p.c[1] * h - H / 2); if (p.bo > 0 && m !== 'spec') { rr(g, 0, 0, W, H, Math.min(w, h) * p.rd); g.fillStyle = alpha(p.bgc, p.bo); g.fill(); g.clip() }
    if (m === 'chart') chart(g, p, d, W, H, t, k, font); else if (m === 'map') map(g, p, d, W, H, k, font); else if (m === 'code') code(g, p, d, W, H, t, k); else if (m === 'spec') sound(g, p, d, W, H, v, t)
  }
  g.restore(); return c
}
