/** A small GIF maker for the phone: 256 colours chosen per frame (median cut), looping for ever. */

/** The 256 colours that suit a picture best, and which of them every 15-bit colour becomes. */
function palette(d: Uint8ClampedArray): [Uint8Array, Uint8Array] {
  const count = new Uint32Array(32768)
  for (let i = 0; i < d.length; i += 4) count[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)]++
  const used: number[] = []
  for (let i = 0; i < 32768; i++) if (count[i]) used.push(i)
  const ch = (c: number, k: number) => (c >> (10 - k * 5)) & 31
  type Box = { c: number[]; n: number; k: number; span: number }
  const box = (c: number[]): Box => {
    let k = 0, span = -1, n = 0
    for (let q = 0; q < 3; q++) { let lo = 31, hi = 0; for (const v of c) { const x = ch(v, q); if (x < lo) lo = x; if (x > hi) hi = x } if (hi - lo > span) { span = hi - lo; k = q } }
    for (const v of c) n += count[v]
    return { c, n, k, span }
  }
  const boxes = [box(used)]
  while (boxes.length < 256) {
    let at = -1, top = 0
    boxes.forEach((b, i) => { const v = b.span * Math.sqrt(b.n); if (b.span > 0 && v > top) { top = v; at = i } })
    if (at < 0) break
    const b = boxes[at]; b.c.sort((x, y) => ch(x, b.k) - ch(y, b.k))
    let n = 0, cut = 0
    while (cut < b.c.length - 1 && n < b.n / 2) n += count[b.c[cut++]]
    boxes.splice(at, 1, box(b.c.slice(0, cut)), box(b.c.slice(cut)))
  }
  const pal = new Uint8Array(768), map = new Uint8Array(32768)
  boxes.forEach((b, i) => {
    const s = [0, 0, 0]
    for (const v of b.c) { map[v] = i; for (let q = 0; q < 3; q++) s[q] += (ch(v, q) * 8 + 4) * count[v] }
    for (let q = 0; q < 3; q++) pal[i * 3 + q] = Math.min(255, Math.round(s[q] / Math.max(1, b.n)))
  })
  return [pal, map]
}
/** GIF's own compression (LZW, 8-bit), in blocks of 255 bytes. */
function lzw(px: Uint8Array): Uint8Array<ArrayBuffer> {
  const out: number[] = [8], block: number[] = []
  let bits = 0, n = 0, size = 9, next = 258, dict = new Map<number, number>()
  const put = (c: number) => { bits |= c << n; n += size; while (n >= 8) { block.push(bits & 255); bits >>>= 8; n -= 8; if (block.length === 255) flush() } }
  const flush = () => { if (block.length) { out.push(block.length); for (const b of block) out.push(b); block.length = 0 } }
  put(256)
  let cur = px[0]
  for (let i = 1; i < px.length; i++) {
    const k = (cur << 8) | px[i], had = dict.get(k)
    if (had !== undefined) { cur = had; continue }
    put(cur)
    if (next === 4096) { put(256); dict = new Map(); next = 258; size = 9 } else { if (next === 1 << size) size++; dict.set(k, next++) }
    cur = px[i]
  }
  put(cur); put(257)
  if (n) block.push(bits & 255)
  flush(); out.push(0)
  return Uint8Array.from(out)
}
export async function gif(w: number, h: number, fps: number, n: number, frame: (i: number) => Promise<HTMLCanvasElement>): Promise<Blob> {
  const w16 = (v: number) => [v & 255, (v >> 8) & 255]
  const parts: BlobPart[] = [Uint8Array.from([...new TextEncoder().encode('GIF89a'), ...w16(w), ...w16(h), 0x70, 0, 0, 0x21, 0xff, 11, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0])]
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })!, ix = new Uint8Array(w * h)
  for (let i = 0; i < n; i++) {
    x.drawImage(await frame(i), 0, 0, w, h)
    const d = x.getImageData(0, 0, w, h).data, [pal, map] = palette(d)
    for (let q = 0, k = 0; q < ix.length; q++, k += 4) ix[q] = map[((d[k] >> 3) << 10) | ((d[k + 1] >> 3) << 5) | (d[k + 2] >> 3)]
    const wait = Math.round(((i + 1) * 100) / fps) - Math.round((i * 100) / fps)
    parts.push(Uint8Array.from([0x21, 0xf9, 4, 4, ...w16(wait), 0, 0, 0x2c, 0, 0, 0, 0, ...w16(w), ...w16(h), 0x87]), pal as Uint8Array<ArrayBuffer>, lzw(ix))
  }
  parts.push(Uint8Array.from([0x3b]))
  return new Blob(parts, { type: 'image/gif' })
}
