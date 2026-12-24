import { useCallback, useEffect, useRef, useState } from 'react'
import { stagePixels } from '../Editor'
import { VEC_TARGETS, renderScope, vecPoint, cbcr, type ScopeKind } from '../scopes'

type K = ScopeKind | 'yrgb' | 'ycc' | 'cie'
const KS: [K, string][] = [['parade', 'Parade (RGB)'], ['yrgb', 'Parade (YRGB)'], ['ycc', 'Parade (YCbCr)'], ['wave', 'Waveform'], ['vector', 'Vectorscope'], ['hist', 'Histogram'], ['cie', 'CIE colors']]
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const LOCUS = [[.1741, .005], [.144, .0297], [.1241, .0578], [.0913, .1327], [.0454, .295], [.0082, .5384], [.0139, .7502], [.0743, .8338], [.1547, .8059], [.2296, .7543], [.3016, .6923], [.3731, .6245], [.4441, .5547], [.5125, .4866], [.5752, .4242], [.627, .3725], [.6658, .334], [.6915, .3083], [.714, .2859], [.7347, .2653]]
type Pic = { px: Uint8ClampedArray; w: number; h: number }
/** Four lanes or the color chart: what the common scopes do not draw. */
function extra(q: Pic, k: K, out: ImageData) {
  const { width: W, height: H, data: o } = out, add = (x: number, y: number, r: number, g: number, b: number) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; o[i] = Math.min(255, o[i] + r); o[i + 1] = Math.min(255, o[i + 1] + g); o[i + 2] = Math.min(255, o[i + 2] + b); o[i + 3] = 255 }
  for (let i = 3; i < o.length; i += 4) o[i] = 255
  const n = k === 'yrgb' ? 4 : 3, L = W / n, C = k === 'yrgb' ? [[46, 46, 46], [70, 14, 14], [12, 60, 18], [18, 30, 80]] : [[46, 46, 46], [22, 40, 80], [78, 24, 30]]
  for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) {
    const i = (y * q.w + x) * 4, r = q.px[i], g = q.px[i + 1], b = q.px[i + 2], Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (k === 'cie') { const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255), X = 0.4124 * R + 0.3576 * G + 0.1805 * B, Yy = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = 0.0193 * R + 0.1192 * G + 0.9505 * B, s = X + Yy + Z; if (s > 0.02) add(Math.round((X / s / 0.8) * (W - 1)), Math.round((1 - Yy / s / 0.9) * (H - 1)), 20 + r / 5, 20 + g / 5, 20 + b / 5); continue }
    const [cb, cr] = cbcr(r, g, b), v = k === 'yrgb' ? [Y, r, g, b] : [Y, cb + 128, cr + 128]
    v.forEach((u, j) => add(Math.floor(j * L + (x / q.w) * (L - 2)), Math.round((1 - u / 255) * (H - 1)), C[j][0], C[j][1], C[j][2]))
  }
}
function One({ pic, k, set }: { pic: React.RefObject<Pic | null>; k: K; set: (k: K) => void }) {
  const cv = useRef<HTMLCanvasElement>(null), sq = k === 'vector' || k === 'cie', [ver, setVer] = useState(0)
  useEffect(() => { const el = cv.current!.parentElement!, f = () => setVer((x) => x + 1); el.addEventListener('scope', f); return () => el.removeEventListener('scope', f) }, [])
  useEffect(() => {
    const c = cv.current!, q = pic.current, d = Math.min(2, devicePixelRatio || 1), bw = Math.max(80, Math.round(c.clientWidth * d * 0.75)), bh = Math.max(60, Math.round(c.clientHeight * d * 0.75)), W = sq ? Math.min(bw, bh) : bw, H = sq ? W : bh
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H } const g = c.getContext('2d')!; g.fillStyle = '#060606'; g.fillRect(0, 0, W, H); if (!q) return
    const out = g.createImageData(W, H); if (k === 'yrgb' || k === 'ycc' || k === 'cie') extra(q, k, out); else renderScope(q.px, q.w, q.h, k, out); g.putImageData(out, 0, 0)
    const f = Math.round(9 * d * 0.85); g.font = `${f}px ui-monospace,monospace`; g.lineWidth = 1; g.strokeStyle = 'rgba(214,170,74,.28)'; g.fillStyle = 'rgba(214,180,100,.75)'
    if (!sq && k !== 'hist') { for (const v of [0, 25, 50, 75, 100]) { const y = Math.round((H - 1) * (1 - v / 100)) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.fillText(String(v), 2, Math.min(H - 2, Math.max(f, y - 2))) } const n = k === 'yrgb' ? 4 : k === 'wave' ? 1 : 3; for (let i = 1; i < n; i++) { g.beginPath(); g.moveTo((W / n) * i, 0); g.lineTo((W / n) * i, H); g.stroke() } }
    if (k === 'vector') { const R = Math.min(W, H) / 2 - 6, x = (W - 1) / 2, y = (H - 1) / 2; g.beginPath(); g.arc(x, y, R, 0, 7); g.moveTo(x - R, y); g.lineTo(x + R, y); g.moveTo(x, y - R); g.lineTo(x, y + R); g.stroke(); const s = (123 * Math.PI) / 180; g.strokeStyle = 'rgba(255,190,140,.7)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(s) * R, y - Math.sin(s) * R); g.stroke(); for (const [l, r, gg, b] of VEC_TARGETS) { const [D, a] = vecPoint(r, gg, b), X = x + Math.cos((a * Math.PI) / 180) * D * R, Y = y - Math.sin((a * Math.PI) / 180) * D * R; g.strokeRect(X - 4, Y - 4, 8, 8); g.fillText(l, X + 6, Y + 3) } }
    if (k === 'cie') { const P = (x: number, y: number): [number, number] => [(x / 0.8) * (W - 1), (1 - y / 0.9) * (H - 1)]; g.strokeStyle = 'rgba(255,255,255,.4)'; g.beginPath(); LOCUS.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y)))); g.closePath(); g.stroke(); for (const [l, t, c2] of [['709', [.64, .33, .3, .6, .15, .06], '#d6aa4a'], ['P3', [.68, .32, .265, .69, .15, .06], '#7fb0e8']] as const) { g.strokeStyle = c2; g.fillStyle = c2; g.beginPath(); g.moveTo(...P(t[0], t[1])); g.lineTo(...P(t[2], t[3])); g.lineTo(...P(t[4], t[5])); g.closePath(); g.stroke(); const [x, y] = P(t[2], t[3]); g.fillText(l, x + 4, y) } }
  }, [ver, k])
  return <div className="st-scope"><select aria-label="Scope" value={k} onChange={(e) => set(e.target.value as K)}>{KS.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select><canvas ref={cv} className={sq ? 'is-sq' : ''} role="img" aria-label={KS.find((x) => x[0] === k)![1]} /></div>
}
/** One, two or four scopes of the finished picture. */
export function ScopeWall({ box, t, playing, stamp }: { box: React.RefObject<HTMLElement | null>; t: number; playing: boolean; stamp: unknown }) {
  const [ks, setKs] = useState<K[]>(() => { try { const x = JSON.parse(localStorage.getItem('studio.scopes') || ''); return Array.isArray(x) && x.length ? x.slice(0, 4) : ['parade', 'vector', 'wave', 'hist'] } catch { return ['parade', 'vector', 'wave', 'hist'] } }), wall = useRef<HTMLDivElement>(null), work = useRef<HTMLCanvasElement | null>(null), pic = useRef<Pic | null>(null)
  const draw = useCallback(() => { work.current ||= document.createElement('canvas'); try { pic.current = stagePixels(box.current, work.current) } catch { pic.current = null } wall.current?.querySelectorAll('.st-scope').forEach((e) => e.dispatchEvent(new Event('scope'))) }, [])
  useEffect(() => { if (!playing) return; const h = setInterval(draw, 160); return () => clearInterval(h) }, [playing])
  useEffect(() => { if (playing) return; const a = [40, 250, 800].map((d) => setTimeout(draw, d)); return () => a.forEach(clearTimeout) }, [t, playing, stamp, ks.length])
  const put = (l: K[]) => { setKs(l); localStorage.setItem('studio.scopes', JSON.stringify(l)) }
  return <div className="st-scopes"><div className="st-ph"><b>Scopes</b><span className="flex-1" />{[1, 2, 4].map((n) => <button key={n} className="nle-chip" aria-label={`${n} scopes`} aria-pressed={ks.length === n} onClick={() => put([...ks, 'parade', 'vector', 'wave', 'hist'].slice(0, n) as K[])}>{n}</button>)}</div><div ref={wall} data-n={ks.length} className="st-wall">{ks.map((k, i) => <One key={i} pic={pic} k={k} set={(x) => put(ks.map((o, j) => (j === i ? x : o)))} />)}</div></div>
}
