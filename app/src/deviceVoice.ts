/** The phone's own speech services inside the Android app. The web view has neither speech to text nor text to speech, so this
 *  gives the page both, under the names a browser uses: the chat mic, Translate and the voice test then work as they do in Chrome. */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type PhoneVoice = { id: string; lang: string; name: string; online: boolean }
interface DeviceVoice {
  available(): Promise<{ listen: boolean }>
  listen(o: { lang?: string }): Promise<void>
  stopListening(): Promise<void>
  cancelListening(): Promise<void>
  voices(): Promise<{ voices: PhoneVoice[] }>
  speak(o: { text: string; voice?: string; lang?: string; rate?: number }): Promise<{ wav: string }>
  addListener(e: 'start', f: () => void): Promise<PluginListenerHandle>
  addListener(e: 'text', f: (d: { text: string; final: boolean }) => void): Promise<PluginListenerHandle>
  addListener(e: 'end', f: (d: { error: string }) => void): Promise<PluginListenerHandle>
}
const Voice = registerPlugin<DeviceVoice>('DeviceVoice')
/** Only in Fulato Studio for Android that is new enough to have it. */
export const hasDeviceVoice = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('DeviceVoice')

let list: PhoneVoice[] | null = null
export const phoneVoices = async () => (list ??= (await Voice.voices()).voices)
/** Text read by the phone's voice, as a WAV file. */
export async function voiceFile(o: { text: string; voice?: string; lang?: string; rate?: number }): Promise<Blob> {
  const { wav } = await Voice.speak(o), s = atob(wav), d = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) d[i] = s.charCodeAt(i)
  return new Blob([d], { type: 'audio/wav' })
}

const SCRIPTS: [RegExp, string][] = [
  [/[\u0980-\u09ff]/g, 'bn-BD'], [/[\u0900-\u097f]/g, 'hi-IN'], [/[\u0600-\u06ff]/g, 'ar-SA'], [/[\u3040-\u30ff]/g, 'ja-JP'], [/[\uac00-\ud7af]/g, 'ko-KR'], [/[\u4e00-\u9fff]/g, 'zh-CN'],
  [/[\u0400-\u04ff]/g, 'ru-RU'], [/[\u0e00-\u0e7f]/g, 'th-TH'], [/[\u0b80-\u0bff]/g, 'ta-IN'], [/[\u0c00-\u0c7f]/g, 'te-IN'], [/[\u0a80-\u0aff]/g, 'gu-IN'], [/[\u0a00-\u0a7f]/g, 'pa-IN'],
  [/[\u0370-\u03ff]/g, 'el-GR'], [/[\u0590-\u05ff]/g, 'he-IL'],
]
/** The language a text is written in, told by its letters; '' for Latin letters, which many languages share. */
export function langOfText(s: string): string {
  let best = '', n = 0
  for (const [r, l] of SCRIPTS) { const k = s.match(r)?.length || 0; if (k > n) { n = k; best = l } }
  if (best === 'ar-SA' && /[\u0679\u0688\u0691\u06ba\u06d2]/.test(s)) return 'ur-PK'
  return n * 3 > (s.match(/[a-z]/gi)?.length || 0) ? best : ''
}

/** What went wrong with the microphone, in words. */
export const micProblem = (e: string) => ({
  'not-allowed': 'Allow the microphone for Fulato Studio in the phone settings.',
  network: 'Voice input needs the internet for this language. Connect and try again.',
  'language-not-supported': 'The phone has no voice input for this language. Add it in the phone settings.',
  'audio-capture': 'Another app is using the microphone.',
  'service-not-allowed': 'This phone has no speech service. Install or turn on Speech Services by Google.',
} as Record<string, string>)[e] || 'Voice input stopped. Try again.'

class Ears {
  continuous = false; interimResults = false; lang = ''; maxAlternatives = 1
  onresult: ((e: any) => void) | null = null; onerror: ((e: any) => void) | null = null
  onend: (() => void) | null = null; onstart: (() => void) | null = null
  private subs: PluginListenerHandle[] = []
  private on = false
  start() {
    if (this.on) throw new Error('Already listening.')
    this.on = true
    void this.go()
  }
  private async go() {
    const said: { transcript: string; isFinal: boolean }[] = []
    try {
      this.subs = await Promise.all([
        Voice.addListener('start', () => this.onstart?.()),
        Voice.addListener('text', ({ text, final }) => {
          if (!final && !this.interimResults) return
          said[0] = { transcript: text, isFinal: final }
          this.onresult?.({ resultIndex: 0, results: said.map((r) => Object.assign([{ transcript: r.transcript, confidence: 1 }], { isFinal: r.isFinal })) })
        }),
        Voice.addListener('end', ({ error }) => {
          if (this.on && this.continuous && (!error || error === 'no-speech')) { void Voice.listen({ lang: this.lang || undefined }).catch(() => this.over('service-not-allowed')); return }
          this.over(error)
        }),
      ])
      await Voice.listen({ lang: this.lang || undefined })
    } catch (e: any) { this.over(e?.code || 'service-not-allowed') }
  }
  private over(error: string) {
    if (!this.on) return
    this.on = false
    this.subs.forEach((s) => void s.remove()); this.subs = []
    if (error) this.onerror?.({ error })
    this.onend?.()
  }
  stop() { this.continuous = false; if (this.on) void Voice.stopListening().catch(() => {}) }
  abort() { this.continuous = false; if (this.on) void Voice.cancelListening().catch(() => {}) }
}

class Said {
  lang = ''; rate = 1; voice: any = null; onend: (() => void) | null = null; onerror: ((e: any) => void) | null = null; onstart: (() => void) | null = null
  constructor(public text = '') {}
}
const w = window as any
if (hasDeviceVoice()) {
  if (!w.SpeechRecognition && !w.webkitSpeechRecognition) w.SpeechRecognition = Ears
  if (!w.speechSynthesis) {
    let au: HTMLAudioElement | null = null, turn = 0
    const cancel = () => { turn++; if (au) { au.pause(); URL.revokeObjectURL(au.src); au = null } }
    w.SpeechSynthesisUtterance ||= Said
    w.speechSynthesis = {
      getVoices: () => [], cancel,
      speak: (u: Said) => {
        cancel(); const me = turn
        voiceFile({ text: u.text, lang: u.lang || undefined, rate: u.rate }).then(async (b) => {
          if (me !== turn) return
          const a = new Audio(URL.createObjectURL(b)); au = a
          a.onended = () => { if (me === turn) cancel(); u.onend?.() }
          await a.play(); u.onstart?.()
        }).catch((e) => { if (me === turn) u.onerror?.({ error: String(e?.message || e) }) })
      },
    }
  }
}
