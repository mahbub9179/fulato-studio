/** Paste from other programs: screenshots, copied files, SVG drawings and plain text become items at the playhead. */
import { toast } from '../../api'
import { sendFile, uid, type Txt } from '../../Editor'
import type { Media, Project } from '../host'
import { topOvl } from '../cuts'
import { tr } from '../menu/i18n'
import { lane, oops } from './data'
import { isMine } from './mark'

const isSvg = (s: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(s) && /<\/svg>\s*$/i.test(s)
/** A drawing as a see-through picture, sharp at the size of the film. Scripts in it never run: it is only drawn as an image. */
export async function svgPng(src: string, W: number, H: number): Promise<Blob> {
  const d = new DOMParser().parseFromString(src, 'image/svg+xml'), r = d.documentElement; if (d.querySelector('parsererror') || r.nodeName !== 'svg') throw new Error(tr('This SVG drawing could not be read.'))
  const vb = (r.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number), w0 = parseFloat(r.getAttribute('width') || '') || vb[2] || 300, h0 = parseFloat(r.getAttribute('height') || '') || vb[3] || 150, k = Math.min(W / w0, H / h0), w = Math.max(2, Math.round(w0 * k)), h = Math.max(2, Math.round(h0 * k))
  if (vb.length !== 4) r.setAttribute('viewBox', `0 0 ${w0} ${h0}`); r.setAttribute('width', String(w)); r.setAttribute('height', String(h)); if (!r.getAttribute('xmlns')) r.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const u = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(d)], { type: 'image/svg+xml' })); try { const im = new Image(); im.src = u; await im.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(im, 0, 0, w, h); return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error(tr('This SVG drawing could not be read.')))), 'image/png')) } finally { URL.revokeObjectURL(u) }
}
type Got = { files: File[]; text: string }
export const fromEvent = (d: DataTransfer): Got => ({ files: [...d.files], text: d.getData('text/plain') || '' })
/** Reads the clipboard for the menu command; the browser may ask first. */
export async function fromMenu(): Promise<Got | null> {
  try {
    const files: File[] = []; let text = ''; for (const it of await navigator.clipboard.read()) { const im = it.types.find((t) => /^image\//.test(t)); if (im) files.push(new File([await it.getType(im)], `Pasted.${im.split('/')[1].replace('svg+xml', 'svg').replace('jpeg', 'jpg')}`, { type: im })); else if (it.types.includes('text/plain')) text = await (await it.getType('text/plain')).text() } return { files, text }
  } catch { return null }
}
const KNOWN = /^(video|audio|image)\//
/** Adds what was pasted. Returns false when there was nothing that can become an item. */
export async function pasteIn(E: any, got: Got): Promise<boolean> {
  const at = E.tRef.current as number, p0 = E.pRef.current as Project, texts = got.text.trim(); const files: [Blob, string][] = got.files.filter((f) => KNOWN.test(f.type) || /\.(mkv|mxf|mov|mts)$/i.test(f.name)).map((f) => [f, /^image\.png$/i.test(f.name) || !f.name ? `Pasted ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png` : f.name])
  if (!files.length && isSvg(texts)) files.push([new Blob([texts], { type: 'image/svg+xml' }), 'Pasted drawing.svg'])
  if (!files.length) { if (!texts || isMine(texts)) return false; const t: Txt = { id: uid(), text: texts.slice(0, 300), start: +at.toFixed(3), dur: Math.max(2, Math.min(12, texts.split(/\s+/).length / 2.5)), x: 0.5, y: 0.5, size: texts.length > 120 ? 44 : 72, color: '#ffffff', bg: '', font: 'sans', anim: 'none', stroke: false } as Txt; let row = 0; while (p0.texts.some((x) => (x.row || 0) === row && x.start < t.start + t.dur && x.start + x.dur > t.start)) row++; E.commit({ ...p0, texts: [...p0.texts, { ...t, row }] }); E.setSel?.({ kind: 'text', id: t.id }); toast(tr('Text added at the playhead')); return true }
  E.wait(tr('Adding what you pasted')); try {
    const put: [string, Media][] = []; for (const [b, n] of files) { const svg = /svg/.test(b.type) || /\.svg$/i.test(n), r = await sendFile(svg ? await svgPng(await b.text(), p0.w, p0.h) : b, svg ? n.replace(/\.svg$/i, '') + '.png' : n); const { id, ...m } = r.media; E.addMedia(r.media); put.push([id, m as Media]) }
    await new Promise((f) => setTimeout(f, 30)); let p = E.pRef.current as Project, t = at
    for (const [id, m] of put) { const x = m as any, d = m.kind === 'image' ? 3 : x.duration; if (m.kind === 'audio') { let row = 0; while (p.audio.some((a) => (a.row || 0) === row && a.start < t + d && a.start + a.out - a.in > t)) row++; p = { ...p, audio: [...p.audio, { id: uid(), media: id, start: +t.toFixed(3), in: 0, out: d, volume: 1, row }] } } else { const w = Math.min(0.8, (x.w || p.w) / p.w, (0.8 * p.h * (x.w || 16)) / (x.h || 9) / p.w); p = { ...p, overlays: [...p.overlays, { ...topOvl(id, t, d, 0), volume: x.has_audio ? 1 : 0, w: +Math.max(0.08, w).toFixed(4), row: lane(p, t, t + d) } as any] }; t += d } }
    E.commit(p); toast(put.length > 1 ? `${tr('Pasted at the playhead')}: ${put.length}` : tr('Pasted at the playhead'))
  } catch (e) { oops(e) } finally { E.wait('') } return true
}
