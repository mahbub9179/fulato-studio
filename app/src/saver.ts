/** Puts files into the phone's gallery (videos in Movies/Fulato Studio, pictures in Pictures/Fulato Studio, sound in Music/Fulato Studio). */
import { Capacitor, registerPlugin } from '@capacitor/core'

export interface SaverPlugin {
  /** Only in apps that can save more than MP4 (Fulato Studio 1.5 and newer). */
  types(): Promise<{ types: string[] }>
  open(): Promise<void>
  write(o: { position: number; data: string }): Promise<void>
  /** side: a picture that goes with the video (its cover); Share keeps pointing at the video. */
  finish(o: { name: string; mime?: string; side?: boolean }): Promise<{ inGallery: boolean }>
  cancel(): Promise<void>
  share(): Promise<void>
}
export const Saver = registerPlugin<SaverPlugin>('VideoSaver')
export const b64 = (d: Uint8Array<ArrayBuffer>) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([d])) })
let held = false
/** The saver writes one file at a time: a video being exported keeps it until it is done. */
export function holdSaver() {
  if (held) throw new Error('A video is being saved right now. Wait until it is done.')
  held = true
  return () => { held = false }
}
export const saveBlob = async (b: Blob, name: string, side = false) => {
  await Saver.open()
  try {
    for (let i = 0; i < b.size; i += 2 ** 20) await Saver.write({ position: i, data: await b64(new Uint8Array(await b.slice(i, i + 2 ** 20).arrayBuffer())) })
    return (await Saver.finish({ name, mime: b.type, side })).inGallery
  } catch (e) { await Saver.cancel().catch(() => {}); throw e }
}

/** Saves one picture: to the gallery in the app, as a download in a browser. Returns what to tell the user. */
export async function savePicture(b: Blob, name: string): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    const a = document.createElement('a'), u = URL.createObjectURL(b)
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30_000)
    return 'Picture downloaded'
  }
  if (!Capacitor.isPluginAvailable('VideoSaver') || !(await Saver.types().then(() => true, () => false))) throw new Error('Saving pictures needs the Fulato Studio app 1.5.0 or newer. Install the newest Fulato Studio.apk.')
  const free = holdSaver()
  try {
    if (await saveBlob(b, name)) return 'Saved in the gallery, in Pictures/Fulato Studio'
    await Saver.share(); return 'Choose where to keep the picture'
  } finally { free() }
}
/** Opens the phone's share sheet with the picture. */
export async function sharePicture(b: Blob, name: string) {
  const f = new File([b], name, { type: b.type })
  if (navigator.canShare?.({ files: [f] })) return void (await navigator.share({ files: [f] }).catch((e) => { if (e?.name !== 'AbortError') throw e }))
  await savePicture(b, name)
  if (Capacitor.isNativePlatform()) await Saver.share()
}
