/** Runs the Video Studio's sound effects live, next to the sound thread of the browser. */
import { VoiceDsp } from './voiceDsp'
declare const registerProcessor: (name: string, c: unknown) => void
declare const AudioWorkletProcessor: { new(): { port: MessagePort } }
class FulatoVoice extends AudioWorkletProcessor {
  dsp: VoiceDsp | null = null
  constructor() {
    super()
    this.port.onmessage = (e) => { const d = e.data; if (d.gain != null && !d.v) { if (this.dsp) this.dsp.gain = d.gain } else this.dsp = d.v ? new VoiceDsp(d.v, d.denoise, d.gain) : null }
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const [l, r] = inputs[0], [x, y] = outputs[0]
    if (l) { x.set(l); y.set(r || l) }
    if (this.dsp) this.dsp.run(x, y)
    return true
  }
}
registerProcessor('fulato-voice', FulatoVoice)
