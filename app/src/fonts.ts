/** The fonts of the studio: five built-in families, and the ones a person added on the Fonts window. A text keeps the name of its family. */
import { create } from 'zustand'
import { api, isStandaloneConn, mediaUrl, useStore } from './api'

export const FONTS: [string, string][] = [['sans', 'Clean'], ['bold', 'Heavy'], ['serif', 'Serif'], ['mono', 'Mono'], ['bangla', 'Indic scripts']]
/** Fonts that come with the studio, by the name people know. They are the same on every computer (textkit/fonts.css, studio_text.NAMED_FONTS). */
export const STUDIO_FONTS = ['Baloo Da 2', 'Galada', 'Inter', 'Noto Sans Bengali', 'Noto Serif Bengali']
export const FONT_CSS: Record<string, string> = {
  sans: "'Segoe UI', 'Nirmala UI', 'FS Inter', 'FS Sans Bengali', Arial, sans-serif", bold: "'Arial Black', 'Segoe UI', 'Nirmala UI', 'FS Inter', 'FS Sans Bengali', sans-serif",
  serif: "Georgia, 'Times New Roman', 'Nirmala UI', 'FS Serif', serif", mono: "Consolas, 'Courier New', monospace", bangla: "'Nirmala UI', Vrinda, 'Segoe UI', 'FS Sans Bengali', 'FS Inter', sans-serif",
}
export const okFont = (k: unknown): k is string => typeof k === 'string' && /^[\p{L}\p{N}_ .&+'-]{1,60}$/u.test(k)
/** The CSS family list of a font: a built-in one, or any family by name with a plain one behind it. */
export const fontCss = (k?: string) => FONT_CSS[k || 'sans'] || (okFont(k) ? `"${k}", ${FONT_CSS.sans}` : FONT_CSS.sans)

export type MyFont = { id: string; family: string; style: string; weight: number; italic: boolean; embed: boolean; file: string; var?: boolean }
type Fonts = { mine: MyFont[]; pc: string[]; ready: boolean }
export const useFonts = create<Fonts>(() => ({ mine: [], pc: [], ready: false }))
const live = new Map<string, FontFace>()
const told = new Set<() => void>()
/** Called when a font has arrived, so pictures that were drawn without it are drawn again. */
export const onFont = (f: () => void) => { told.add(f); return () => { told.delete(f) } }

/** Takes a new list: fonts that are new are loaded, removed ones are let go. */
export function takeFonts(d: { mine: MyFont[]; pc: string[] }) {
  useFonts.setState({ mine: d.mine || [], pc: d.pc || [], ready: true })
  const ids = new Set((d.mine || []).map((f) => f.id))
  live.forEach((f, id) => { if (!ids.has(id)) { document.fonts.delete(f); live.delete(id) } })
  for (const f of d.mine || []) {
    if (live.has(f.id)) continue
    const face = new FontFace(f.family, `url(${JSON.stringify(mediaUrl(`/api/video/studio/kit/font/${f.id}`))})`, { weight: f.var ? '100 900' : String(f.weight), style: f.italic ? 'italic' : 'normal' })
    live.set(f.id, face); document.fonts.add(face); face.load().then(() => told.forEach((g) => g())).catch(() => {})
  }
}
let asked: Promise<void> | null = null
export const loadFonts = (again = false) => {
  if (isStandaloneConn(useStore.getState().conn as any)) return Promise.resolve()
  if (!asked || again) asked = api('/api/video/studio/kit/fonts', { method: 'POST', body: '{}' }).then(takeFonts).catch(() => { asked = null })
  return asked
}
/** A family that a project asks for and that is neither built in, added here, nor on this PC. */
export const missing = (fams: Iterable<string>, d: Fonts) => { const have = new Set([...d.mine.map((f) => f.family.toLowerCase()), ...d.pc.map((f) => f.toLowerCase())]); return [...new Set(fams)].filter((f) => f && !FONT_CSS[f] && !STUDIO_FONTS.includes(f) && !have.has(f.toLowerCase())) }
