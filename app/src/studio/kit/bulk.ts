/** One film as a template: {{price}} in any text or graphic, and pictures that change, filled from a table. The engine does the same when it renders a row. */
import { clipLen } from '../../Editor'
import type { Clip, Media, Project } from '../host'

const HOLE = /\{\{\s*([^{}]{1,60}?)\s*\}\}/g
/** The names written between double braces, in the order they are met. */
export function holes(p: Project): string[] {
  const out = new Map<string, string>(), see = (x: any): void => { if (typeof x === 'string') { for (const m of x.matchAll(HOLE)) if (!out.has(m[1].toLowerCase())) out.set(m[1].toLowerCase(), m[1]) } else if (x && typeof x === 'object') Object.values(x).forEach(see) }
  p.texts.forEach((t) => see(t.text)); for (const l of [p.clips, p.overlays, p.adjust || []] as any[][]) l.forEach((x) => x.gfx && see(x.gfx)); return [...out.values()]
}
export type Fill = { fill: Record<string, string>; swap: Record<string, string> }
/** The film with one row in it. */
export function filled(p: Project, r: Fill, media: Record<string, Media>): Project {
  const row = Object.fromEntries(Object.entries(r.fill).map(([k, v]) => [k.toLowerCase(), v])), put = (s: string) => s.replace(HOLE, (a, k) => row[k.toLowerCase()] ?? a)
  const deep = (x: any): any => (typeof x === 'string' ? put(x) : Array.isArray(x) ? x.map(deep) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v)])) : x)
  const item = (c: any): any => {
    const n = media[r.swap[c.id]]; let x = c
    if (n && n.kind !== 'audio') { x = { ...c, media: r.swap[c.id], in: 0 }; if (c.dur === undefined) { const long = clipLen(c as Clip), got = n.kind === 'image' ? long : Math.min(long, n.duration || long); x.out = +got.toFixed(4); x.speed = +(got / long).toFixed(5) } }
    return x.gfx ? { ...x, gfx: deep(x.gfx) } : x
  }
  return { ...p, texts: p.texts.map((t: any) => { if (!HOLE.test(t.text)) return t; HOLE.lastIndex = 0; const { said: _s, ...x } = t; return { ...x, text: put(t.text).slice(0, 300) } }).filter((t) => { HOLE.lastIndex = 0; return t.text.trim() }), clips: p.clips.map(item), overlays: p.overlays.map(item), adjust: (p.adjust || []).map(item) } as Project
}
/** A picture cell names a file of the Media Pool: with or without its ending, or as a path. */
export function fileNamed(media: Record<string, Media>, cell: string): string {
  const n = cell.trim().split(/[\\/]/).pop()!.toLowerCase(); if (!n) return ''; const l = Object.entries(media).filter(([, m]) => !m.lost && m.kind !== 'audio').reverse()
  return (l.find(([, m]) => m.name.toLowerCase() === n) || l.find(([, m]) => m.name.toLowerCase().replace(/\.\w+$/, '') === n.replace(/\.\w+$/, '')))?.[0] || ''
}
