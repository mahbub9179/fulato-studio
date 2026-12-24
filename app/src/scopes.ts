/** Video scopes for the editor: waveform, RGB parade, vectorscope and histogram (Rec.709), drawn from preview pixels. */
export type ScopeKind = 'wave' | 'parade' | 'vector' | 'hist'
type Img = { data: Uint8ClampedArray; width: number; height: number }

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** Rec.709 colour difference, about -128..128 */
export const cbcr = (r: number, g: number, b: number): [number, number] => [-0.1146 * r - 0.3854 * g + 0.5 * b, 0.5 * r - 0.4542 * g - 0.0458 * b]

/** Draws a scope of the picture `px` (w x h, RGBA) into `out`. Bright = many pixels there. */
export function renderScope(px: Uint8ClampedArray, w: number, h: number, kind: ScopeKind, out: Img) {
  const W = out.width, H = out.height, o = out.data
  o.fill(0)
  for (let i = 3; i < o.length; i += 4) o[i] = 255
  const n = w * h
  if (!n) return
  if (kind === 'hist') {
    const bins = [new Float32Array(256), new Float32Array(256), new Float32Array(256), new Float32Array(256)]
    for (let i = 0; i < n * 4; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2]
      bins[0][r]++; bins[1][g]++; bins[2][b]++; bins[3][Math.round(luma(r, g, b))]++
    }
    let top = 1  // scale to the tallest bar, leaving out pure black and white (often huge)
    for (const c of bins) for (let k = 1; k < 255; k++) top = Math.max(top, c[k])
    const col = [[255, 70, 70], [70, 230, 90], [80, 130, 255]]
    for (let x = 0; x < W; x++) {
      const k = Math.min(255, Math.floor((x / W) * 256))
      for (let c = 0; c < 4; c++) {
        const hh = Math.min(H, Math.round((bins[c][k] / top) * (H - 1)))
        for (let y = H - hh; y < H; y++) {
          const j = (y * W + x) * 4
          if (c < 3) { o[j] = Math.min(255, o[j] + col[c][0] * 0.55); o[j + 1] = Math.min(255, o[j + 1] + col[c][1] * 0.55); o[j + 2] = Math.min(255, o[j + 2] + col[c][2] * 0.55) }
          else if (y === H - hh) { o[j] = o[j + 1] = o[j + 2] = 235 }  // luma as a white outline
        }
      }
    }
    return
  }
  const acc = new Float32Array(W * H * 3)
  if (kind === 'wave' || kind === 'parade') {
    const third = Math.floor(W / 3)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2]
      if (kind === 'wave') {
        const col = Math.min(W - 1, Math.floor((x / w) * W)), row = H - 1 - Math.round((luma(r, g, b) / 255) * (H - 1))
        acc[(row * W + col) * 3 + 1]++
      } else {
        const cx = Math.min(third - 1, Math.floor((x / w) * third))
        ;[r, g, b].forEach((v, c) => { const row = H - 1 - Math.round((v / 255) * (H - 1)); acc[(row * W + c * third + cx) * 3 + c]++ })
      }
    }
    const per = kind === 'wave' ? (n / W) : (n / third)  // pixels landing in one column
    const s = 1 / Math.log1p(Math.max(2, per / 6))
    for (let k = 0; k < W * H; k++) {
      const j = k * 4
      if (kind === 'wave') { const v = Math.min(1, Math.log1p(acc[k * 3 + 1]) * s); o[j] = 120 * v; o[j + 1] = 255 * v; o[j + 2] = 150 * v }
      else {
        const r = Math.min(1, Math.log1p(acc[k * 3]) * s), g = Math.min(1, Math.log1p(acc[k * 3 + 1]) * s), b = Math.min(1, Math.log1p(acc[k * 3 + 2]) * s)
        o[j] = 255 * Math.max(r, b * 0.25); o[j + 1] = 255 * Math.max(g, b * 0.35); o[j + 2] = 255 * b
      }
    }
    return
  }
  // vectorscope: colour direction and strength; the centre is grey
  const R = Math.min(W, H) / 2 - 6, cx = (W - 1) / 2, cy = (H - 1) / 2
  const hit = new Float32Array(W * H), cr = new Float32Array(W * H), cg = new Float32Array(W * H), cb = new Float32Array(W * H)
  for (let i = 0; i < n * 4; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2], [u, v] = cbcr(r, g, b)
    const x = Math.round(cx + (u / 128) * R), y = Math.round(cy - (v / 128) * R)
    if (x < 0 || y < 0 || x >= W || y >= H) continue
    const k = y * W + x; hit[k]++; cr[k] += r; cg[k] += g; cb[k] += b
  }
  const s = 1 / Math.log1p(Math.max(4, n / 400))
  for (let k = 0; k < W * H; k++) {
    if (!hit[k]) continue
    const v = Math.min(1, 0.25 + Math.log1p(hit[k]) * s), j = k * 4
    // each dot takes the average colour of its pixels, made brighter so it reads on black
    const r = cr[k] / hit[k], g = cg[k] / hit[k], b = cb[k] / hit[k], m = Math.max(1, r, g, b)
    o[j] = (r / m) * 255 * v; o[j + 1] = (g / m) * 255 * v; o[j + 2] = (b / m) * 255 * v
  }
}

/** Where a colour lands on the vectorscope, 0..1 of the radius and angle in degrees (for the target boxes). */
export function vecPoint(r: number, g: number, b: number): [number, number] {
  const [u, v] = cbcr(r, g, b)
  return [Math.hypot(u, v) / 128, (Math.atan2(v, u) * 180) / Math.PI]
}
/** 75% colour bar targets on the vectorscope */
export const VEC_TARGETS: [string, number, number, number][] = [['R', 191, 0, 0], ['Mg', 191, 0, 191], ['B', 0, 0, 191], ['Cy', 0, 191, 191], ['G', 0, 191, 0], ['Yl', 191, 191, 0]]
