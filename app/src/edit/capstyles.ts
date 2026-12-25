/** The looks of captions, and cuts that follow the beat. */
import { DESIGNS } from '../textkit/Designed'
import { type Txt, type Media, type Project, clipLen } from './model'
import { overlapOf } from './times'

export type AiState = { tool?: string; status?: string; step?: string; result?: any; error?: string } | null
export type CapStyle = string
const CAP0: Partial<Txt> = { dz: undefined, big: undefined, acc: undefined, hl: '', hbg: '', said: '', wm: 'pop', out: '', loop: '' }
export const CAP_STYLES: [CapStyle, string, Partial<Txt>][] = ([
  ['clean', 'Clean', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'pop', size: 64 }],
  ['yellow', 'Highlight', { color: '#ffffff', hl: '#facc15', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['words', 'Word by word', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'words', size: 72 }],
  ['boxed', 'Boxed', { color: '#ffffff', bg: '#000000', font: 'sans', stroke: false, anim: 'fade', size: 56 }],
  ['karaoke', 'Karaoke', { color: '#ffffff', hl: '#22d3ee', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 70 }],
  ['dim', 'Spotlight', { color: '#9ca3af', hl: '#ffffff', said: '#ffffff', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 70 }],
  ['red-box', 'Red box', { color: '#ffffff', hl: '#ffffff', hbg: '#ef4444', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['purple-box', 'Purple box', { color: '#ffffff', hl: '#ffffff', hbg: '#7c3aed', wm: 'rise', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['green-pop', 'Green pop', { color: '#ffffff', hl: '#4ade80', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 78 }],
  ['slam', 'Slam', { color: '#ffffff', hl: '#f97316', wm: 'slam', bg: '', font: 'bold', stroke: true, anim: 'words', size: 84 }],
  ['bounce', 'Bounce', { color: '#fde047', wm: 'bounce', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['rise', 'Rise', { color: '#ffffff', wm: 'rise', bg: '', font: 'serif', stroke: true, anim: 'words', size: 66 }],
  ['neon', 'Neon', { color: '#f0abfc', hl: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: true, anim: 'words', size: 72, loop: 'flicker' }],
  ['yellow-box', 'Yellow box', { color: '#111111', bg: '#facc15', font: 'bold', stroke: false, anim: 'pop', size: 60 }],
  ['subtle', 'Subtle', { color: '#ffffff', bg: '#000000', font: 'sans', stroke: false, anim: 'fade', size: 46 }],
  ['float', 'Floating', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'rise', size: 66, loop: 'float' }],
  ['typer', 'One by one', { color: '#ffffff', wm: 'fade', bg: '', font: 'mono', stroke: true, anim: 'words', size: 60 }],
  ['lyric', 'Lyrics', { color: '#ffffff', hl: '#f9a8d4', said: '#f9a8d4', wm: 'fade', bg: '', font: 'serif', stroke: true, anim: 'words', size: 62 }],
  ['glow', 'Glow', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 68, tfx: 'glow' }],
  ['neon-blue', 'Neon blue', { color: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'neon-blue' }],
  ['neon-pink', 'Neon pink', { color: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'neon-pink' }],
  ['gold', 'Gold', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'gold' }],
  ['fire', 'Fire', { color: '#ffffff', wm: 'slam', bg: '', font: 'bold', stroke: false, anim: 'words', size: 76, tfx: 'fire' }],
  ['comic', 'Comic', { color: '#fde047', wm: 'bounce', bg: '', font: 'bold', stroke: false, anim: 'words', size: 74, tfx: 'comic' }],
  ['sticker', 'Sticker', { color: '#ffffff', wm: 'pop', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'sticker' }],
  ['3d-pop', '3D pop', { color: '#ffffff', wm: 'slam', bg: '', font: 'bold', stroke: false, anim: 'words', size: 78, tfx: '3d-pop' }],
  ['outline', 'Outline', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'fade', size: 72, tfx: 'outline' }],
  ['sunset', 'Sunset', { color: '#ffffff', wm: 'rise', bg: '', font: 'bold', stroke: false, anim: 'words', size: 72, tfx: 'sunset' }],
  ['rainbow', 'Rainbow', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'rainbow' }],
  ['chrome', 'Chrome', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'chrome' }],
  ['glitch', 'Glitch', { color: '#ffffff', wm: 'none', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'glitch', loop: 'flicker' }],
  ['blue-box', 'Blue box', { color: '#ffffff', hl: '#ffffff', hbg: '#2563eb', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['pink-box', 'Pink box', { color: '#ffffff', hl: '#ffffff', hbg: '#ec4899', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['cyan', 'Cyan pop', { color: '#ffffff', hl: '#22d3ee', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['news', 'News bar', { color: '#ffffff', bg: '#1d4ed8', font: 'sans', stroke: false, anim: 'fade', size: 52 }],
  ['white-box', 'White box', { color: '#111111', bg: '#ffffff', font: 'bold', stroke: false, anim: 'pop', size: 58 }],
  ...Object.entries(DESIGNS).filter(([, d]) => d.cat === 'caption').map(([k, d]) => [k, d.name, { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'none', size: 76, dz: k }] as [string, string, Partial<Txt>]),
  ['minimal', 'Minimal', { color: '#ffffff', bg: '', font: 'sans', stroke: false, anim: 'fade', size: 46, tfx: 'soft-shadow' }],
] as [CapStyle, string, Partial<Txt>][]).map(([k, l, v]) => [k, l, { ...CAP0, ...v }])
export const capStyle = (s: CapStyle): Partial<Txt> => ({ css: undefined, ...(CAP_STYLES.find(([k]) => k === s) || CAP_STYLES[0])[2] })
/** languages with a natural voice on the PC (DUB in studio_tools.py) */
export const DUB_LANGS = ['en', 'bn', 'hi', 'es', 'fr', 'it', 'pt']
export function snapToBeats(p: Project, media: Record<string, Media>, marks: number[]): [Project, number] {
  const clips = p.clips.map((c) => ({ ...c }))
  let start = 0, moved = 0
  clips.forEach((c, i) => {
    start -= overlapOf(clips, i)
    const end = start + clipLen(c)
    if (i < clips.length - 1 && marks.length) {
      const b = marks.reduce((best, m) => (Math.abs(m - end) < Math.abs(best - end) ? m : best), marks[0])
      const nl = b - start, top = media[c.media]?.kind === 'video' ? media[c.media].duration : 3600
      if (nl >= 0.4 && Math.abs(b - end) < 1.2) {
        const out = +(c.in + nl * c.speed).toFixed(3)
        if (out <= top && Math.abs(out - c.out) > 0.005) { c.out = out; moved++ }
      }
    }
    start += clipLen(c)
  })
  return [{ ...p, clips }, moved]
}
/** The music of the film: the sound that goes down under speech, else the longest one. */
export const songOf = (p: Project): string => { const n = new Map<string, number>(); for (const a of p.audio) if (!a.off) n.set(a.media, (n.get(a.media) || 0) + a.out - a.in + (a.duck ? 1000 : 0)); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '' }
/** How "Cut to the beat" was set last: every how many beats, and how far each clip pushes in. */
export const beatOpts = (): { cut: true; every: number; punch: number } => { let v: any = {}; try { v = JSON.parse(localStorage.getItem('fulato.beat') || '{}') } catch { /* first use */ } return { cut: true, every: [1, 2, 4, 8].includes(v.every) ? v.every : 1, punch: v.punch ? 0.05 : 0 } }
export const setBeatOpts = (v: { every: number; punch: number }): void => localStorage.setItem('fulato.beat', JSON.stringify(v))
export const beatMarks = (p: Project, b: { media: string; beats: number[] } | null) =>
  !b ? [] : p.audio.filter((a) => a.media === b.media).flatMap((a) => b.beats.filter((t) => t >= a.in && t <= a.out).map((t) => a.start + t - a.in))
