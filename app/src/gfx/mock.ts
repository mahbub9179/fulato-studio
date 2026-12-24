/** Devices drawn around the picture: a phone, a tablet, a laptop, a browser window. Drawn from plain shapes, with no maker's marks. */
import { canvas } from './draw2d'
export type Rect = [number, number, number, number]
const BODY: Record<string, [string, string, string]> = { dark: ['#2a2c31', '#0c0d0f', '#4a4d55'], silver: ['#e3e5e9', '#a9adb5', '#ffffff'], sand: ['#e8dccb', '#b9a88f', '#fff8ee'] }
/** The picture of the device with a hole for the screen, and where the screen is (shares of the frame: x, y, width, height, and its corner). */
export function drawMock(id: string, p: Record<string, any>, w: number, h: number): { c: HTMLCanvasElement & { stamp?: string }; scr: Rect; r: number } {
  const c = canvas('d' + id, w, h), u = Math.min(w, h), H0 = p.s * h, [ar, top, bot, edge, rad] = p.m === 'phone' ? [9 / 19.3, 0, 0, 0.022, 0.075] : p.m === 'tablet' ? [3 / 4, 0, 0, 0.032, 0.05] : p.m === 'laptop' ? [16 / 10, 0, 0, 0.022, 0.03] : [16 / 9.6, 0.075, 0, 0.0, 0.022]
  let H = H0, W = H * ar; const max = w * 0.96 * Math.max(1, p.s); if (W > max) { W = max; H = W / ar }
  const x = p.c[0] * w - W / 2, y = p.c[1] * h - H / 2, e = edge * H, sx = x + e, sy = y + e + top * H, sw = W - 2 * e, sh = H - 2 * e - (top + bot) * H, sr = Math.max(0, rad * H - e)
  const scr: Rect = [sx / w, sy / h, sw / w, sh / h], stamp = JSON.stringify([p.m, p.s, p.c, p.bd, p.url, p.sh, w, h])
  if (c.stamp === stamp) return { c, scr, r: p.m === 'browser' ? 0 : sr }
  c.stamp = stamp; const g = c.getContext('2d')!, b = BODY[p.bd] || BODY.dark; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, w, h)
  const box = (a: number, d: number, q: number, z: number, r: number | number[]) => { g.beginPath(); g.roundRect(a, d, q, z, r as any) }, fill = () => { const l = g.createLinearGradient(x, y, x + W, y + H); l.addColorStop(0, b[0]); l.addColorStop(1, b[1]); return l }
  g.save(); if (p.sh > 0) { g.shadowColor = `rgba(0,0,0,${0.55 * p.sh})`; g.shadowBlur = u * 0.07 * p.sh; g.shadowOffsetY = u * 0.025 * p.sh }
  g.fillStyle = p.m === 'browser' ? (p.bd === 'dark' ? '#202227' : '#eceef2') : fill(); box(x, y, W, H, rad * H); g.fill(); g.restore()
  if (p.m === 'laptop') {
    const bw = W * 1.2, by = y + H, bh = H * 0.045; g.save(); g.shadowColor = `rgba(0,0,0,${0.5 * p.sh})`; g.shadowBlur = u * 0.04; g.shadowOffsetY = u * 0.02; const l = g.createLinearGradient(0, by, 0, by + bh); l.addColorStop(0, b[2]); l.addColorStop(0.25, b[0]); l.addColorStop(1, b[1]); g.fillStyle = l; box(p.c[0] * w - bw / 2, by, bw, bh, [bh * 0.12, bh * 0.12, bh * 0.85, bh * 0.85]); g.fill(); g.restore()
    g.fillStyle = b[1]; box(p.c[0] * w - W * 0.09, by, W * 0.18, bh * 0.36, [0, 0, bh * 0.3, bh * 0.3]); g.fill(); g.fillStyle = '#05060a'; g.beginPath(); g.arc(p.c[0] * w, y + e * 0.55, e * 0.16, 0, 7); g.fill()
  } else if (p.m === 'browser') {
    const t = top * H, ink = p.bd === 'dark' ? 'rgba(255,255,255,.72)' : 'rgba(20,24,32,.72)'; ['#ff5f57', '#febc2e', '#28c840'].forEach((q, i) => { g.fillStyle = q; g.beginPath(); g.arc(x + t * (0.55 + i * 0.45), y + t / 2, t * 0.13, 0, 7); g.fill() })
    const ux = x + t * 2.2, uw = W - t * 3.2; g.fillStyle = p.bd === 'dark' ? 'rgba(255,255,255,.08)' : '#ffffff'; box(ux, y + t * 0.2, uw, t * 0.6, t * 0.3); g.fill(); g.fillStyle = ink; g.font = `500 ${t * 0.32}px Inter, "Segoe UI", Roboto, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(p.url || ''), ux + uw / 2, y + t * 0.51, uw * 0.9)
  } else { g.strokeStyle = b[2]; g.lineWidth = Math.max(1, e * 0.12); box(x + 1, y + 1, W - 2, H - 2, rad * H); g.stroke() }
  g.globalCompositeOperation = 'destination-out'; box(sx, sy, sw, sh, p.m === 'browser' ? [0, 0, rad * H, rad * H] : sr); g.fill(); g.globalCompositeOperation = 'source-over'
  if (p.m === 'phone') { g.fillStyle = '#050507'; const iw = W * 0.27, ih = W * 0.075; box(x + W / 2 - iw / 2, sy + W * 0.03, iw, ih, ih / 2); g.fill() }
  return { c, scr, r: p.m === 'browser' ? 0 : sr }
}
