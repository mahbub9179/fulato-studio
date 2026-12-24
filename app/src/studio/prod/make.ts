/** Pictures and sounds the Production windows make themselves, and moving a whole timeline to make room. */
import { post } from '../../api'
import { clipLen, sendFile, starts, uid } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { newClip } from '../cuts'
import { prodOf, PROD, withProd, type Role } from './data'

const blob = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be written.'))), 'image/png'))
/** Puts a drawn picture into the Media Pool. */
export async function addPicture(E: any, c: HTMLCanvasElement, name: string): Promise<[string, Media]> { const { id, ...m } = (await sendFile(await blob(c), name)).media; E.addMedia({ id, ...m }); return [id, m as Media] }
const BLACK = 'Black leader.png'
export async function black(E: any): Promise<[string, Media]> {
  const p = E.pRef.current as Project, had = Object.entries(E.media as Record<string, Media>).find(([, m]) => m.name.endsWith(BLACK) && m.kind === 'image' && Math.abs((m.w || 1) / (m.h || 1) - p.w / p.h) < 0.01); if (had) return had
  const c = document.createElement('canvas'); c.width = p.w; c.height = p.h; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); return addPicture(E, c, BLACK)
}
export const isBlack = (media: Record<string, Media>, c?: Clip) => !!c && !!media[c.media]?.name.endsWith(BLACK)
/** Everything that is not on the main track moves by d seconds; nothing goes in front of the start. */
export function shift(p: Project, d: number): Project {
  const t = (v: number) => Math.max(0, +(v + d).toFixed(4)), io = (p as any).io as [number | null, number | null] | null | undefined
  return { ...p, texts: p.texts.map((x) => ({ ...x, start: t(x.start) })), overlays: p.overlays.map((x) => ({ ...x, start: t(x.start) })), audio: p.audio.map((x) => ({ ...x, start: t(x.start) })), adjust: (p.adjust || []).map((x) => ({ ...x, start: t(x.start) })), marks: (p.marks || []).map((m) => ({ ...m, t: t(m.t) })), ...(io ? { io: io.map((v) => (v === null ? null : t(v))) } : {}) } as Project
}
const POP = '2-pop'
export const popMedia = async (E: any): Promise<string> => { const { id, ...m } = (await post(PROD + 'tone', { kind: 'pop', fps: (E.pRef.current as Project).fps || 30 })).media; E.addMedia({ id, ...m }); return id }
/** Takes leader, 2-pop, tail pop and tail away again. */
export function noPops(p: Project, media: Record<string, Media>): Project {
  let q = { ...p, audio: p.audio.filter((a) => !media[a.media]?.name.toLowerCase().startsWith(POP)) }; if (isBlack(media, q.clips[0])) { const d = clipLen(q.clips[0]); q = shift({ ...q, clips: q.clips.slice(1) }, -d) }
  return isBlack(media, q.clips[q.clips.length - 1]) && prodOf(p).check?.tail ? { ...q, clips: q.clips.slice(0, -1) } : q
}
/** Black before the film with a beep two seconds before the first picture, and a beep two seconds after the last one. */
export function pops(p: Project, media: Record<string, Media>, bl: string, pop: string, lead: number, tail: boolean): Project {
  const fps = p.fps || 30; let q = noPops(p, media); const at = (t: number, row: number) => ({ id: uid(), media: pop, start: +t.toFixed(4), in: 0, out: 0.5, volume: 1, row }) as Project['audio'][number]
  q = shift({ ...q, clips: [newClip(bl, 0, lead, q, media[bl]), ...q.clips] }, lead); const end = lengthOf(q), row = nextRow(q); q = { ...q, audio: [...q.audio, at(lead - 2, row)] }
  if (tail) q = { ...q, clips: [...q.clips, newClip(bl, 0, 3, q, media[bl])], audio: [...q.audio, at(end + 2 - 1 / fps, row)] }
  return named(withProd(q, { check: { ...prodOf(q).check, tail } }), row, 'Sync pops', 'fx')
}
export const lengthOf = (p: Project) => { const s = starts(p), n = p.clips.length; return n ? s[n - 1] + clipLen(p.clips[n - 1]) : 0 }
export const nextRow = (p: Project) => Math.max(-1, ...p.audio.map((a) => a.row || 0)) + 1
/** Gives a sound track its name and says what it carries. */
export function named(p: Project, row: number, name: string, role: Role): Project {
  const k = `A${row}`, s = { ...((p.mix?.s || {}) as any) }; s[k] = { ...(s[k] || {}), name }; return withProd({ ...p, mix: { ...(p.mix || {}), s } } as Project, { roles: { ...prodOf(p).roles, [k]: role } })
}
