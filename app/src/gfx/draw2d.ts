/** Things drawn with the 2D canvas and then used by the engine: text and brush strokes. Each canvas carries a `stamp` that changes with its content. */
export type Stroke = { m: 'paint' | 'erase' | 'clone' | 'blur' | 'restore'; pts: number[][]; /** what the pressure of a pen changes (third number of a point) */ pr?: 'size' | 'soft'; s: number; c?: string; op?: number; soft?: number; str?: number; dx?: number; dy?: number; a?: number; b?: number; wr?: number }
/** A font arrived: what was drawn without it is drawn again. */
export const newFonts = () => cans.forEach((c) => { c.stamp = '' })
const cans = new Map<string, HTMLCanvasElement & { stamp?: string }>()
export function canvas(id: string, w: number, h: number) {
  let c = cans.get(id)
  if (!c) { c = document.createElement('canvas'); cans.set(id, c); if (cans.size > 40) cans.delete(cans.keys().next().value!) }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.stamp = '' }
  return c
}
const FONT: Record<string, string> = { sans: 'Inter, "Segoe UI", Roboto, "Noto Sans", sans-serif', bold: '"Arial Black", Impact, "Roboto Black", sans-serif', serif: 'Georgia, "Noto Serif", serif', mono: 'Consolas, "Roboto Mono", monospace', bangla: '"Nirmala UI", "Noto Sans Bengali", sans-serif' }
export const fontOf = (k: string) => FONT[k] || (k ? `"${k.replace(/["\\;{}]/g, '')}", ${FONT.sans}` : FONT.sans)
const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
const letters = (s: string) => (seg ? [...seg.segment(s)].map((x) => x.segment) : [...s])

export function drawText(id: string, p: Record<string, any>, w: number, h: number): HTMLCanvasElement {
  const c = canvas('t' + id, w, h), stamp = JSON.stringify([p, w, h])
  if (c.stamp === stamp) return c
  c.stamp = stamp
  const g = c.getContext('2d')!, size = p.s * h
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.save()
  g.translate(p.c[0] * w, p.c[1] * h); g.rotate((p.r * Math.PI) / 180)
  g.font = `${Math.round(p.w)} ${size}px ${fontOf(p.fn)}`; g.textBaseline = 'middle'; g.lineJoin = 'round'
  if ('letterSpacing' in g) (g as any).letterSpacing = `${p.ls * size}px`
  const all = String(p.tx || ''), total = letters(all.replace(/\n/g, '')).length, show = Math.round(total * Math.max(0, Math.min(1, p.wr)))
  let left = show
  const lines = all.split('\n').map((s) => { const l = letters(s), k = Math.min(left, l.length); left -= k; return { full: s, now: l.slice(0, k).join('') } })
  const widths = lines.map((l) => g.measureText(l.full).width), wide = Math.max(1, ...widths), lh = size * p.lh
  const paint = (f: (t: string, x: number, y: number) => void) => lines.forEach((l, i) => {
    const y = (i - (lines.length - 1) / 2) * lh, x = p.al === 'left' ? -wide / 2 : p.al === 'right' ? wide / 2 - widths[i] : -widths[i] / 2
    if (!p.arc) { g.textAlign = 'left'; f(l.now, x, y); return }
    const R = wide / (p.arc * Math.PI), chars = letters(l.now); let at = x
    for (const ch of chars) { const cw = g.measureText(ch).width, a = (at + cw / 2) / R; g.save(); g.translate(Math.sin(a) * R, R - Math.cos(a) * R + y); g.rotate(a); g.textAlign = 'center'; f(ch, 0, 0); g.restore(); at += cw }
  })
  const deep = Math.round(p.ex * size * 0.35)
  if (deep > 0) { const a = (p.ea * Math.PI) / 180, st = Math.max(1, Math.floor(deep / 40)); g.fillStyle = p.ec; for (let i = deep; i > 0; i -= st) paint((t, x, y) => g.fillText(t, x + Math.cos(a) * i, y + Math.sin(a) * i)) }
  if (p.ow > 0) { g.lineWidth = p.ow * size * 2; g.strokeStyle = p.oc; paint((t, x, y) => g.strokeText(t, x, y)) }
  if (p.c2 && p.c2 !== p.col) { const gr = g.createLinearGradient(0, (-lh * lines.length) / 2, 0, (lh * lines.length) / 2); gr.addColorStop(0, css(p.col)); gr.addColorStop(1, css(p.c2)); g.fillStyle = gr } else g.fillStyle = css(p.col)
  paint((t, x, y) => g.fillText(t, x, y))
  g.restore(); return c
}
const css = (v: any) => (Array.isArray(v) ? `rgb(${v.map((x: number) => Math.round(x * 255)).join(',')})` : v)

/** Strokes that can be painted in one go: neighbours with the same brush. */
export function strokeRuns(st: Stroke[], t: number): Stroke[][] {
  const out: Stroke[][] = []
  const same = (a: Stroke, b: Stroke) => a.m === b.m && a.c === b.c && a.op === b.op && a.str === b.str && a.dx === b.dx && a.dy === b.dy
  for (const s of st) { if ((s.a !== undefined && t < s.a) || (s.b !== undefined && t > s.b)) continue; const l = out[out.length - 1]; if (l && same(l[0], s)) l.push(s); else out.push([s]) }
  return out
}
export function strokeMask(id: string, run: Stroke[], w: number, h: number, t: number): HTMLCanvasElement {
  // a stroke with `wr` seconds draws itself on
  const cut = run.map((s) => (s.wr ? Math.max(0, Math.min(1, (t - (s.a || 0)) / s.wr)) : 1))
  const c = canvas('w' + id, w, h), stamp = JSON.stringify([run, w, h, cut])
  if (c.stamp === stamp) return c
  c.stamp = stamp
  const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.lineCap = 'round'; g.lineJoin = 'round'
  run.forEach((s, i) => {
    const r = s.s * h, soft = (s.soft ?? 0.4) * r * 0.5
    g.filter = soft > 0.4 ? `blur(${soft}px)` : 'none'; g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = Math.max(0.5, r - soft)
    const pts = s.pts.slice(0, Math.max(1, Math.ceil(s.pts.length * cut[i]))); if (cut[i] <= 0) return
    if (s.pr && pts.length > 1 && pts.some((q) => q.length > 2)) {  // a pen: every piece as wide, or as soft, as it was pressed
      const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      for (let j = 0; j < pts.length; j++) {
        const q = pts[j], pr = Math.max(0, Math.min(1, q[2] ?? 1)), a = j ? mid(pts[j - 1], q) : q, b = j < pts.length - 1 ? mid(q, pts[j + 1]) : q
        if (s.pr === 'size') g.lineWidth = Math.max(0.5, (r - soft) * (0.12 + 0.88 * pr)); else { const f = Math.round((1 - pr) * 4) / 4 * r * 0.5; g.filter = f > 0.4 ? `blur(${f}px)` : 'none'; g.lineWidth = Math.max(0.5, r - f) }
        g.beginPath(); g.moveTo(a[0] * w, a[1] * h); g.quadraticCurveTo(q[0] * w, q[1] * h, b[0] * w, b[1] * h); g.stroke()
      }
      return
    }
    g.beginPath()
    if (pts.length === 1) { g.arc(pts[0][0] * w, pts[0][1] * h, g.lineWidth / 2, 0, 7); g.fill(); return }
    g.moveTo(pts[0][0] * w, pts[0][1] * h)
    for (let j = 1; j < pts.length - 1; j++) g.quadraticCurveTo(pts[j][0] * w, pts[j][1] * h, ((pts[j][0] + pts[j + 1][0]) / 2) * w, ((pts[j][1] + pts[j + 1][1]) / 2) * h)
    const e = pts[pts.length - 1]; g.lineTo(e[0] * w, e[1] * h); g.stroke()
  })
  g.filter = 'none'; return c
}
