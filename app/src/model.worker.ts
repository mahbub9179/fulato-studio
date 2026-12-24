/** Runs one model away from the page, so the screen never freezes while it thinks (ondevice.ts talks to it). Big results the next
 *  step needs again stay here and are passed on by number. */
import * as ort from 'onnxruntime-web/wasm'

export type Sent = { type: string; data: any; dims: number[] } | { ref: number }
type Ask = { id: number; load?: ArrayBuffer; wasm?: string; feeds?: Record<string, Sent>; fetch?: string[]; keep?: string; drop?: number[] }
let session: ort.InferenceSession | null = null, next = 1
const kept = new Map<number, ort.Tensor>()
self.onmessage = async ({ data: q }: MessageEvent<Ask>) => {
  const say = (m: any, t: Transferable[] = []) => (self as any).postMessage({ id: q.id, ...m }, t)
  try {
    if (q.load) {
      ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { wasm: q.wasm! }; ort.env.logLevel = 'error'
      session = await ort.InferenceSession.create(new Uint8Array(q.load), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
      return say({ inputNames: session.inputNames, outputNames: session.outputNames })
    }
    if (!q.feeds) { for (const n of q.drop || []) { kept.get(n)?.dispose(); kept.delete(n) } return say({}) }
    const feeds: Record<string, ort.Tensor> = {}
    for (const [k, v] of Object.entries(q.feeds)) feeds[k] = 'ref' in v ? kept.get(v.ref)! : new ort.Tensor(v.type as any, v.data, v.dims)
    const r = await (q.fetch ? session!.run(feeds, q.fetch) : session!.run(feeds)), out: Record<string, Sent & { dims: readonly number[] }> = {}, move: Transferable[] = []
    for (const [k, t] of Object.entries(r)) {
      if (q.keep && k.startsWith(q.keep)) { kept.set(next, t); out[k] = { ref: next++, dims: t.dims } as any; continue }
      const d = (t.data as Float32Array).slice(); out[k] = { type: t.type, data: d, dims: [...t.dims] }; move.push(d.buffer as ArrayBuffer)
    }
    for (const n of q.drop || []) { kept.get(n)?.dispose(); kept.delete(n) }
    say({ out }, move)
  } catch (e: any) { say({ error: String(e?.message || e) }) }
}
