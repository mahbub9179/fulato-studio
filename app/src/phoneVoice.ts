/** Plays a clip's sound effects live on the phone, while editing. */
import { voiceGain } from './phoneAudio'
import { hasVoice, wantLoud, type Voice } from './voiceDsp'
import worklet from './voiceWorklet.ts?worker&url'

const loaded = new WeakMap<BaseAudioContext, Promise<void>>()
const nodes = new WeakMap<HTMLMediaElement, { key: string; node: AudioWorkletNode | null }>()

/** `src` plays into `out`; with a setting on, it goes through the effects first. */
export async function setVoice(el: HTMLMediaElement, src: AudioNode, out: AudioNode, mid: string, v: Voice | undefined, denoise: boolean) {
  const on = hasVoice(v, denoise), key = on ? JSON.stringify([mid, v, denoise]) : '', st = nodes.get(el) || { key: '', node: null }
  if (st.key === key) return
  st.key = key; nodes.set(el, st)
  if (!on) { if (st.node) { src.disconnect(st.node); st.node.disconnect(); st.node = null; src.connect(out) } return }
  const ctx = src.context
  if (!st.node) {
    if (!loaded.has(ctx)) loaded.set(ctx, ctx.audioWorklet.addModule(new URL(worklet, location.href).href))
    await loaded.get(ctx)
    if (st.key !== key || st.node) return
    st.node = new AudioWorkletNode(ctx, 'fulato-voice', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' })
    src.disconnect(out); src.connect(st.node); st.node.connect(out)
  }
  st.node.port.postMessage({ v: v || {}, denoise, gain: 1 })
  if (wantLoud(v, denoise)) { const g = await voiceGain(mid, v, denoise); if (st.key === key) st.node?.port.postMessage({ gain: g }) }
}
