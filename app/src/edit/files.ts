/** Files of the studio in the page: their addresses, small copies, pictures and how a file is sent in. */
import { isNative, isStandaloneConn, mediaUrl, useStore } from '../api'
import { type Voice, type Lut, type Media, type Project, ASPECTS } from './model'

/** Studio running on a phone without a PC: files stay on the phone, and tools with large AI models are marked. */
export const phoneOnly = () => isStandaloneConn(useStore.getState().conn)
/** A screen for fingers: no double-clicks, no keys. `say` picks the right wording. */
export const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches
export const say = (mouse: string, touch: string) => (TOUCH ? touch : mouse)
/** Where the work is done, in words. */
export const here = () => (phoneOnly() ? 'this phone' : isNative ? 'your PC' : 'this PC')
/** Copies one file into Media, on the PC or in this phone's own storage. */
export async function sendFile(f: Blob, name: string): Promise<{ media: Media & { id: string } }> {
  if (/\.(json|lottie)$/i.test(name)) { // a drawn animation becomes a see-through video
    if (phoneOnly()) throw new Error('Lottie animations need Fulato Studio on a PC.')
    const { lottieFrames } = await import('../studio/lottie'), r = await lottieFrames(f, name, () => {}), c = useStore.getState().conn!
    const res = await fetch(`${c.base}/api/video/studio/frames?fps=${r.fps}`, { method: 'POST', body: r.data, headers: { 'X-Token': c.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(name.replace(/\.\w+$/, '')) } }), q = await res.json()
    if (!res.ok) throw new Error(res.status === 404 ? 'Close Fulato Studio and open it again to use this tool.' : q.error || 'The animation could not be added'); return q
  }
  if (phoneOnly()) return (await import('../phoneStudioApi')).upload(f, name) as any
  const conn = useStore.getState().conn!
  const res = await fetch(`${conn.base}/api/video/studio/upload`, {
    method: 'POST', body: f,
    headers: { 'X-Token': conn.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(name) },
  })
  const r = await res.json()
  if (!res.ok) throw new Error(r.error || 'Upload failed')
  return r
}
/** The shape by name; a size of one's own gives its ratio, like 1:2 or 2.35:1. */
export const aspectOf = (p: Project) => { const at = ASPECTS.find(([, w, h]) => w === p.w && h === p.h)?.[0]; if (at) return at; let a = p.w, b = p.h; while (b) [a, b] = [b, a % b]; return p.w / a <= 32 && p.h / a <= 32 ? `${p.w / a}:${p.h / a}` : p.w > p.h ? `${(p.w / p.h).toFixed(2)}:1` : `1:${(p.h / p.w).toFixed(2)}` }
export const file = (mid: string) => mediaUrl(`/api/video/studio/media/${mid}/file`)
/** proxies: the small editing copy of a big video is shown while editing (export always uses the original) */
export const isBig = (m: Media) => Math.max(m.w || 0, m.h || 0) > 1920
export const PROXY = { on: localStorage.getItem('nle.proxy') !== '0', ready: new Set<string>(), fix: new Set<string>() }
export const pic = (mid: string) => ((PROXY.on || PROXY.fix.has(mid)) && PROXY.ready.has(mid) ? mediaUrl(`/api/video/studio/media/${mid}/proxy`) : file(mid))
const cleanUrl = (mid: string) => mediaUrl(`/api/video/studio/media/${mid}/clean`)
export const hasVoice = (v?: Voice) => !!(v && (v.fx || v.ch || v.loud || v.eq?.some((g) => g) || v.comp || v.rev || v.echo || v.lim || v.vclean))
const mixQs = (v?: Voice) => (v?.eq?.some((g) => g) ? `&eq=${v.eq.join(',')}` : '') + (v?.comp ? `&comp=${v.comp}` : '') + (v?.rev ? `&rev=${v.rev}` : '')
  + (v?.echo ? `&echo=${v.echo}` : '') + (v?.lim ? '&lim=1' : '') + (v?.vclean ? '&vclean=1' : '')
export const soundUrl = (mid: string, denoise?: boolean, v?: Voice, lut0?: Lut) => { const lut = lut0?.id ? lut0 : undefined; return !hasVoice(v) && !lut ? (denoise ? cleanUrl(mid) : pic(mid))
  : mediaUrl(`/api/video/studio/media/${mid}/voice?fx=${v?.fx || ''}&ch=${v?.ch || ''}&loud=${v?.loud ? 1 : 0}&clean=${denoise ? 1 : 0}${mixQs(v)}${lut ? `&lut=${lut.id}&lamt=${lut.amt}` : ''}`) }
export const keyedUrl = (mid: string, color: string, s: number) => mediaUrl(`/api/video/studio/media/${mid}/keyed?color=${encodeURIComponent(color)}&strength=${s}`)
/** Record the camera or the screen straight into Media (the browser records; the PC turns it into a normal video). Kept outside
 * the panel so a recording goes on while another tab is open. */
export const live: { cur: { kind: 'Camera' | 'Screen'; at: number; r: MediaRecorder } | null } = { cur: null }
