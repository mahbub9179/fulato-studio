/** The mixer in the preview: every playing element goes through one desk (a sound-thread worker) before the speakers. */
import url from './worklet.ts?worker&url'
import { create } from 'zustand'
import { acts, mixActs, type Mix, type Strip } from './types'

export type Look = { s: Record<string, number[]>; m: number[]; l: { m: number; s: number; i: number; lra: number; rms: number; tp: number }; w?: Float32Array; c?: number | null }
const PORTS = 32
let ctx: AudioContext | null = null, ends: AudioNode[] = [], node: AudioWorkletNode | null = null, making: Promise<void> | null = null, want = false, mix: Mix = {}, last = { t: 0, rate: 0, at: 0 }, watching = ''
const ports: ({ el: HTMLMediaElement; from: AudioNode; key: string; ref?: Strip } | undefined)[] = []
export let deskLook: Look | null = null
const subs = new Set<(l: Look) => void>()
export const onDesk = (f: (l: Look) => void) => { subs.add(f); return () => { subs.delete(f) } }
/** Where the desk plays to: the speakers and the meters. */
export function deskOut(c: AudioContext, to: AudioNode[]) { ctx = c; ends = to }
const direct = (n: AudioNode, on: boolean) => { try { n.disconnect() } catch { /* not connected */ } if (on) for (const e of ends) n.connect(e) }
function make() {
  if (!ctx || making) return
  making = ctx.audioWorklet.addModule(new URL(url, location.href).href).then(() => {
    node = new AudioWorkletNode(ctx!, 'fulato-desk', { numberOfInputs: PORTS, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' })
    node.port.onmessage = (e) => { deskLook = e.data; subs.forEach((f) => f(e.data)) }
    node.port.postMessage({ mix, watch: watching, one: useMono.getState().on, ...last }); for (const e of ends) node.connect(e)
  }).catch(() => { making = null })
}
/** Mono Check: hear the film the way a phone's one speaker plays it. For listening only; the export stays stereo. */
export const useMono = create<{ on: boolean }>(() => ({ on: false }))
let args: [Mix | undefined, (Strip | undefined)[], boolean] = [undefined, [], false]
export function setMono(on: boolean) { useMono.setState({ on }); node?.port.postMessage({ one: on }); setDesk(...args) }
/** Turn the desk on when something is set (or the Audio page shows its meters). Off = the elements play straight to the speakers. */
export function setDesk(m: Mix | undefined, items: (Strip | undefined)[], open: boolean) {
  args = [m, items, open]; mix = m || {}; const on = open || useMono.getState().on || mixActs(m) || items.some(acts); node?.port.postMessage({ mix })
  if (on === want) return; want = on
  if (!on) ports.forEach((p, i) => { if (p) { direct(p.from, true); ports[i] = undefined } })
}
/** `from` is the element's own output; `key` its track. Safe to call at every step of the playhead. */
export function deskPlug(el: HTMLMediaElement, from: AudioNode | undefined, key: string, sfx?: Strip) {
  if (!want || !from || !ctx) return
  if (!node) return make()
  let i = ports.findIndex((p) => p?.el === el)
  if (i < 0) { i = 0; while (i < PORTS && ports[i]?.el.isConnected) i++; if (i >= PORTS) return; if (ports[i]) try { ports[i]!.from.disconnect() } catch { /* gone */ } direct(from, false); from.connect(node, 0, i); ports[i] = { el, from, key: '', ref: undefined } }
  const p = ports[i]!; if (p.key !== key || p.ref !== sfx) { p.key = key; p.ref = sfx; node.port.postMessage({ bind: [i, key, sfx] }) }
}
/** Tells the desk where the film is, for automation. */
export function deskTime(t: number, rate: number) {
  const now = performance.now() / 1000, guess = last.t + (now - last.at) * last.rate; if (rate === last.rate && Math.abs(guess - t) < 0.04) return
  if (rate && !last.rate && t < 0.2) node?.port.postMessage({ reset: true }); last = { t, rate, at: now }; node?.port.postMessage({ t, rate })
}
export const deskReset = () => node?.port.postMessage({ reset: true })
export const deskWatch = (key: string) => { watching = key; node?.port.postMessage({ watch: key }) }
