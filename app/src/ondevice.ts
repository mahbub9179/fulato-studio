/** Small free AI models that run on the phone itself (ONNX Runtime, MIT). A model is fetched only when the user asks for
 *  something that needs it, from a pinned revision, checked by SHA-256, and kept on this phone. Pictures never leave it. */

export type ModelFile = { id: string; name: string; url: string; sha: string; size: number; license: string }
export const MODELS = {
  cutout: {
    id: 'u2netp', name: 'U-2-Net small', license: 'Apache-2.0', size: 4574861,
    url: 'https://huggingface.co/BritishWerewolf/U-2-Netp/resolve/7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8/onnx/model.onnx',
    sha: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
  },
  faces: {
    id: 'yunet', name: 'YuNet', license: 'MIT', size: 232589,
    url: 'https://huggingface.co/opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/face_detection_yunet_2023mar.onnx',
    sha: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  },
  ears: {
    id: 'whisper-base-encoder', name: 'Whisper base', license: 'Apache-2.0', size: 23159167,
    url: 'https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/onnx/encoder_model_quantized.onnx',
    sha: '2714484ebe1bae7c1646e8eadb768bb9d415cf11763466d21f23039a29c62e6f',
  },
  words: {
    id: 'whisper-base-decoder', name: 'Whisper base', license: 'Apache-2.0', size: 53712708,
    url: 'https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/onnx/decoder_model_merged_quantized.onnx',
    sha: 'cf9a8d5bcddc0917a0078135b484cedcaf44f28909cd91910abd29dced9171db',
  },
  spelling: {
    id: 'whisper-base-vocab', name: 'Whisper base', license: 'Apache-2.0', size: 1036584,
    url: 'https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/vocab.json',
    sha: '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a',
  },
} satisfies Record<string, ModelFile>

// ------------------------------------------------------------------ files
let dbP: Promise<IDBDatabase> | null = null
const db = () => (dbP ??= new Promise((ok, no) => {
  const r = indexedDB.open('fulato-models', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('files')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => { dbP = null; no(r.error) }
}))
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const tx = (await db()).transaction('files', mode), r = f(tx.objectStore('files'))
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(r.result as T)
    tx.onerror = tx.onabort = () => no(new Error('The phone is out of storage. Free some space and try again.'))
  })
}
export const hasModel = async (m: ModelFile) => (await store<number>('readonly', (s) => s.count(m.sha))) > 0
export const dropModel = (m: ModelFile) => store('readwrite', (s) => s.delete(m.sha))

const loading = new Map<string, Promise<ArrayBuffer>>()
/** The model's bytes: from this phone, or downloaded once and checked. */
export function modelFile(m: ModelFile, onPct?: (p: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  const had = loading.get(m.sha)
  if (had) return had
  const job = (async () => {
    const kept = await store<ArrayBuffer | undefined>('readonly', (s) => s.get(m.sha))
    if (kept) return kept
    const r = await fetch(m.url, { signal }).catch((e) => { if (signal?.aborted) throw e; throw new Error(`Connect to the internet once to get the free model (${mb(m.size)} MB).`) })
    if (!r.ok || !r.body) throw new Error(`The model could not be downloaded (${r.status}). Try again later.`)
    const buf = new Uint8Array(m.size), rd = r.body.getReader()
    let n = 0
    for (;;) {
      const { done, value } = await rd.read()
      if (done) break
      if (n + value.length > m.size) { void rd.cancel(); n = -1; break }
      buf.set(value, n); n += value.length; onPct?.((n / m.size) * 100)
    }
    const sum = n === m.size ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('') : ''
    if (sum !== m.sha) throw new Error('The downloaded model is damaged, so it was not used. Try again.')
    await store('readwrite', (s) => s.put(buf.buffer, m.sha))
    return buf.buffer
  })().finally(() => loading.delete(m.sha))
  loading.set(m.sha, job)
  return job
}
export const mb = (n: number) => (n < 10e6 ? (n / 1048576).toFixed(1) : String(Math.round(n / 1048576)))

// ------------------------------------------------------------------ running them
/** Numbers going into or out of a model; `ref` marks a result that stayed with the model for the next step. */
export type Tensor = { type: string; data: any; dims: number[]; ref?: number }
export const tensor = (type: 'float32' | 'int64' | 'bool', data: any, dims: number[]): Tensor => ({ type, data: type === 'bool' ? Uint8Array.from(data) : data, dims })
/** A model running in its own thread. */
export class Session {
  inputNames: string[] = []; outputNames: string[] = []
  private w = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' })
  private jobs = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>()
  private n = 0
  constructor() {
    this.w.onmessage = ({ data: d }) => { const j = this.jobs.get(d.id); this.jobs.delete(d.id); if (d.error) j?.no(new Error(d.error)); else j?.ok(d) }
    this.w.onerror = () => { this.jobs.forEach((j) => j.no(new Error('The phone ran out of memory for this model. Close other apps and try again.'))); this.jobs.clear() }
  }
  private ask(q: any): Promise<any> { const id = ++this.n; return new Promise((ok, no) => { this.jobs.set(id, { ok, no }); this.w.postMessage({ id, ...q }) }) }
  async load(b: ArrayBuffer) {
    const wasm = new URL((await import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url')).default, document.baseURI).href
    Object.assign(this, (({ inputNames, outputNames }) => ({ inputNames, outputNames }))(await this.ask({ load: b, wasm })))
    return this
  }
  /** `keep`: results whose name starts with this stay in the model's thread; `drop`: kept ones no longer needed after this run. */
  async run(feeds: Record<string, Tensor>, o: { fetch?: string[]; keep?: string; drop?: Tensor[] } = {}): Promise<Record<string, Tensor>> {
    const f = Object.fromEntries(Object.entries(feeds).map(([k, t]) => [k, t.ref ? { ref: t.ref } : { type: t.type, data: t.data, dims: t.dims }]))
    return (await this.ask({ feeds: f, fetch: o.fetch, keep: o.keep, drop: o.drop?.map((t) => t.ref) })).out
  }
  /** Lets go of results that were kept. */
  free(l: Tensor[]) { return this.ask({ drop: l.filter((t) => t.ref).map((t) => t.ref) }) }
  close() { this.w.terminate(); this.jobs.forEach((j) => j.no(new Error('Stopped.'))); this.jobs.clear() }
}
const live = new Map<string, { s: Promise<Session>; timer: number; busy: number }>()
/** How many copies of a small model may run at the same time on this phone. */
export const lanes = () => { const c = navigator.hardwareConcurrency || 2, m = (navigator as any).deviceMemory || 4; return m < 3 || c < 4 ? 1 : c < 8 || m < 6 ? 2 : 3 }
/** Runs `f` with a model that is ready; the model leaves memory a minute after its last use. */
export async function withModel<T>(m: ModelFile, f: (s: Session) => Promise<T>, onPct?: (p: number) => void, signal?: AbortSignal, lane = 0): Promise<T> {
  const key = `${m.sha}/${lane}`
  let e = live.get(key)
  if (!e) {
    const n = (e = { timer: 0, busy: 0, s: modelFile(m, onPct, signal).then(async (b) => { const s = new Session(); try { return await s.load(b) } catch (x) { s.close(); throw x } }) })
    live.set(key, n)
    n.s.catch(() => { if (live.get(key) === n) live.delete(key) })
  }
  const me = e
  clearTimeout(me.timer); me.busy++
  try { return await f(await me.s) } finally {
    if (!--me.busy) me.timer = window.setTimeout(() => { if (live.get(key) === me) live.delete(key); void me.s.then((s) => s.close()).catch(() => {}) }, lane ? 5_000 : 60_000)
  }
}

// ------------------------------------------------------------------ background removal
const N = 320
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
const ctx = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!
/** Where the subject is, as a 320 × 320 mask (0 to 1). */
export async function subjectMask(src: CanvasImageSource, onPct?: (p: number) => void, signal?: AbortSignal, lane = 0): Promise<Float32Array> {
  const c = canvas(N, N), x = ctx(c)
  x.fillStyle = '#fff'; x.fillRect(0, 0, N, N); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, N, N)
  const d = x.getImageData(0, 0, N, N).data, t = new Float32Array(3 * N * N)
  let top = 1
  for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i] > top) top = d[i]
  const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225]
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) t[k * N * N + i] = (d[i * 4 + k] / top - mean[k]) / sd[k]
  return withModel(MODELS.cutout, async (s) => {
    const r = await s.run({ [s.inputNames[0]]: tensor('float32', t, [1, 3, N, N]) }, { fetch: [s.outputNames[0]] })
    const a = r[s.outputNames[0]].data as Float32Array
    let lo = Infinity, hi = -Infinity
    for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v }
    const out = new Float32Array(a.length), q = Math.max(1e-6, hi - lo)
    for (let i = 0; i < a.length; i++) { const v = Math.min(1, Math.max(0, ((a[i] - lo) / q - 0.08) / 0.84)); out[i] = v * v * (3 - 2 * v) }  // clean edges
    return out
  }, onPct, signal, lane)
}
/** Draws `src` on `c` with everything but the subject see-through. */
export function applyMask(c: HTMLCanvasElement, src: CanvasImageSource, mask: Float32Array) {
  const m = canvas(N, N), mx = ctx(m), im = mx.createImageData(N, N)
  for (let i = 0; i < mask.length; i++) im.data[i * 4 + 3] = Math.round(mask[i] * 255)
  mx.putImageData(im, 0, 0)
  const x = ctx(c)
  x.save(); x.clearRect(0, 0, c.width, c.height); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'
  x.drawImage(m, 0, 0, c.width, c.height); x.globalCompositeOperation = 'source-in'; x.drawImage(src, 0, 0, c.width, c.height); x.restore()
}
/** The picture without its background: see-through, or on one colour. */
export async function cutPicture(src: Blob, o: { max?: number; color?: string; onPct?: (p: number) => void } = {}): Promise<Blob> {
  const b = await createImageBitmap(src).catch(() => { throw new Error("That picture can't be opened on this phone.") })
  try {
    const mask = await subjectMask(b, o.onPct)
    if (mask.reduce((a, v) => a + v, 0) / mask.length < 0.004) throw new Error('No clear person or object was found in this picture.')
    const k = Math.min(1, (o.max || 4096) / Math.max(b.width, b.height)), c = canvas(Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k)))
    applyMask(c, b, mask)
    if (o.color) { const x = ctx(c); x.globalCompositeOperation = 'destination-over'; x.fillStyle = o.color; x.fillRect(0, 0, c.width, c.height) }
    return await new Promise<Blob>((ok, no) => c.toBlob((r) => (r ? ok(r) : no(new Error('The phone ran out of memory for this picture.'))), 'image/png'))
  } finally { b.close() }
}

// ------------------------------------------------------------------ faces
/** A face, 0 to 1 across the picture; p: right eye, left eye, nose, right and left corner of the mouth. */
export type Face = { x: number; y: number; w: number; h: number; s: number; p: [number, number][] }
const F = 640
export async function faces(src: HTMLCanvasElement | ImageBitmap): Promise<Face[]> {
  const c = canvas(F, F), x = ctx(c), k = F / Math.max(src.width, src.height), W = src.width * k, H = src.height * k
  x.fillRect(0, 0, F, F); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, W, H)
  const d = x.getImageData(0, 0, F, F).data, t = new Float32Array(3 * F * F)
  for (let i = 0; i < F * F; i++) { t[i] = d[i * 4 + 2]; t[F * F + i] = d[i * 4 + 1]; t[2 * F * F + i] = d[i * 4] }
  return withModel(MODELS.faces, async (s) => {
    const r = await s.run({ [s.inputNames[0]]: tensor('float32', t, [1, 3, F, F]) }), got: Face[] = []
    for (const z of [8, 16, 32]) {
      const [cls, obj, box, pts] = ['cls', 'obj', 'bbox', 'kps'].map((n) => r[`${n}_${z}`].data as Float32Array), n = F / z
      for (let i = 0; i < n * n; i++) {
        const q = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])))
        if (q < 0.7) continue
        const X = i % n, Y = Math.floor(i / n), w = Math.exp(box[i * 4 + 2]) * z, h = Math.exp(box[i * 4 + 3]) * z
        got.push({ x: ((X + box[i * 4]) * z - w / 2) / W, y: ((Y + box[i * 4 + 1]) * z - h / 2) / H, w: w / W, h: h / H, s: q,
          p: Array.from({ length: 5 }, (_, j) => [((X + pts[i * 10 + j * 2]) * z) / W, ((Y + pts[i * 10 + j * 2 + 1]) * z) / H] as [number, number]) })
      }
    }
    got.sort((a, b) => b.s - a.s)
    const keep: Face[] = []
    for (const f of got) {  // one box for each face
      const same = (g: Face) => { const w = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), h = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y); return w > 0 && h > 0 && (w * h) / (f.w * f.h + g.w * g.h - w * h) > 0.3 }
      if (!keep.some(same)) keep.push(f)
    }
    return keep
  })
}
