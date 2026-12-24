/** Timecode, written and read. Drop-frame numbers (with ;) skip two numbers a minute, but not every tenth minute, so 29.97 and 59.94 stay with the clock. */
export const drops = (fps: number) => Math.round(fps) % 30 === 0
export function tcf(t: number, fps: number, drop = false): string {
  let n = Math.max(0, Math.round(t * fps)); const r = Math.max(1, Math.round(fps)), q = (v: number) => String(v).padStart(2, '0'), df = drop && r % 30 === 0
  if (df) { const d = r / 15, ten = r * 600 - d * 9, min = r * 60 - d, a = Math.floor(n / ten), b = n % ten; n += d * 9 * a + (b >= r * 60 ? d * (Math.floor((b - r * 60) / min) + 1) : 0) }
  const s = Math.floor(n / r); return `${q(Math.floor(s / 3600))}:${q(Math.floor(s / 60) % 60)}:${q(s % 60)}${df ? ';' : ':'}${q(n % r)}`
}
/** Seconds of the four numbers of a timecode. */
export function codeSec(h: number, m: number, s: number, f: number, fps: number, drop = false): number {
  const r = Math.max(1, Math.round(fps)), all = h * 60 + m; return ((all * 60 + s) * r + f - (drop && r % 30 === 0 ? (r / 15) * (all - Math.floor(all / 10)) : 0)) / fps
}
