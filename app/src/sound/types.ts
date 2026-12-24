/** The mixer's settings, saved with a project (`project.mix`, and `sfx` on single clips and sounds). Everything is optional: nothing set = untouched sound. */
export type Band = { t: 'hp' | 'ls' | 'pk' | 'hs' | 'lp' | 'no'; f: number; g: number; q: number; off?: boolean }
export type Fx = { id: string; k: string; p: Record<string, number>; mix?: number; off?: boolean }
export type Pt = [number, number, ...number[]]
export type Strip = {
  /** gain in dB, -1 left .. 1 right, stereo width is an effect */
  g?: number; pan?: number; mute?: boolean; solo?: boolean; ph?: boolean; name?: string; col?: string
  /** link group 1..8: faders, mute and solo of a group move together */
  lg?: number
  eq?: Band[]; eqOff?: boolean
  gate?: { th: number; ra: number; at: number; ho: number; re: number; off?: boolean }
  comp?: { th: number; ra: number; at: number; re: number; kn: number; mk: number; off?: boolean }
  lim?: { ce: number; re: number; off?: boolean }
  fx?: Fx[]
  /** where it goes: 'M' (main) or a bus; and copies sent to buses, in dB */
  out?: string; snd?: Record<string, number>
  /** automation over the film's time: gain in dB, pan -1..1, mute 0/1 */
  au?: { g?: Pt[]; pan?: Pt[]; mute?: Pt[] }
}
/** s: strips by track ('V', 'O', 'A0', 'A1' …) and bus ('B1' … 'B4'); m: the main strip. */
export type Mix = { s?: Record<string, Strip>; b?: { id: string; name: string }[]; m?: Strip }
type P = { k: string; l: string; min: number; max: number; d: number; u?: string; step?: number; o?: string[] }
const N = (k: string, l: string, min: number, max: number, d: number, u = '', step = 0): P => ({ k, l, min, max, d, u, step })
/** Every effect of the mixer, with its settings. */
export const FX: { k: string; name: string; cat: 'space' | 'motion' | 'tone' | 'voice' | 'tools'; desc: string; p: P[] }[] = [
  { k: 'reverb', name: 'Reverb', cat: 'space', desc: 'A room around the sound, from a small booth to a hall.', p: [N('size', 'Size', 0, 1, 0.55), N('damp', 'Damping', 0, 1, 0.45), N('pre', 'Pre-delay', 0, 200, 15, ' ms', 1), N('wid', 'Width', 0, 1, 1)] },
  { k: 'delay', name: 'Delay', cat: 'space', desc: 'Repeats the sound after a set time; can bounce left and right.', p: [N('ms', 'Time', 1, 2000, 320, ' ms', 1), N('fb', 'Feedback', 0, 0.95, 0.35), N('pp', 'Ping-pong', 0, 1, 0), N('hi', 'Tone', 500, 18000, 6000, ' Hz', 10)] },
  { k: 'echo', name: 'Echo', cat: 'space', desc: 'Several fading repeats, like a valley.', p: [N('ms', 'Time', 60, 1500, 420, ' ms', 1), N('n', 'Repeats', 1, 8, 4, '', 1), N('fall', 'Fall-off', 0.1, 0.95, 0.6)] },
  { k: 'chorus', name: 'Chorus', cat: 'motion', desc: 'Several slightly detuned copies: thicker and wider.', p: [N('r', 'Speed', 0.05, 5, 0.8, ' Hz'), N('d', 'Depth', 0, 1, 0.5), N('ms', 'Delay', 5, 40, 18, ' ms')] },
  { k: 'flanger', name: 'Flanger', cat: 'motion', desc: 'A sweeping, jet-like comb.', p: [N('r', 'Speed', 0.02, 5, 0.25, ' Hz'), N('d', 'Depth', 0, 1, 0.7), N('fb', 'Feedback', -0.95, 0.95, 0.5)] },
  { k: 'phaser', name: 'Phaser', cat: 'motion', desc: 'Moving notches: a slow swirl.', p: [N('r', 'Speed', 0.02, 5, 0.4, ' Hz'), N('d', 'Depth', 0, 1, 0.8), N('fb', 'Feedback', 0, 0.95, 0.5)] },
  { k: 'trem', name: 'Tremolo', cat: 'motion', desc: 'The volume goes up and down in a wave.', p: [N('r', 'Speed', 0.1, 20, 5, ' Hz'), N('d', 'Depth', 0, 1, 0.5), N('st', 'Left / right shift', 0, 1, 0)] },
  { k: 'autopan', name: 'Auto pan', cat: 'motion', desc: 'Moves the sound from side to side.', p: [N('r', 'Speed', 0.02, 8, 0.3, ' Hz'), N('d', 'Depth', 0, 1, 0.8)] },
  { k: 'pitch', name: 'Pitch', cat: 'tone', desc: 'Higher or lower without changing the length.', p: [N('st', 'Semitones', -12, 12, 0, ' st', 0.1), N('fine', 'Fine', -100, 100, 0, ' ct', 1)] },
  { k: 'dist', name: 'Distortion', cat: 'tone', desc: 'From warm drive to hard clipping.', p: [N('dr', 'Drive', 0, 48, 14, ' dB'), N('hard', 'Hardness', 0, 1, 0.2), N('hi', 'Tone', 500, 18000, 9000, ' Hz', 10), N('g', 'Output', -30, 6, -6, ' dB')] },
  { k: 'crush', name: 'Bit crusher', cat: 'tone', desc: 'Old game console and lo-fi sampler sound.', p: [N('b', 'Bits', 1, 16, 8, '', 1), N('s', 'Hold', 1, 40, 4, ' smp', 1)] },
  { k: 'phone', name: 'Telephone', cat: 'tone', desc: 'A narrow band, like a call or an old radio.', p: [N('lo', 'Low cut', 80, 1200, 320, ' Hz', 10), N('hi', 'High cut', 1500, 9000, 3300, ' Hz', 10), N('dr', 'Drive', 0, 24, 6, ' dB')] },
  { k: 'width', name: 'Stereo width', cat: 'tone', desc: 'From mono to extra wide.', p: [N('w', 'Width', 0, 2, 1.3)] },
  { k: 'ms', name: 'Mid and side EQ', cat: 'tone', desc: 'One equalizer for the center (a voice) and one for the sides (the room and the width).', p: [N('ml', 'Mid low', -18, 18, 0, ' dB'), N('mf', 'Mid frequency', 200, 8000, 2500, ' Hz', 10), N('mg', 'Mid gain', -18, 18, 0, ' dB'), N('mh', 'Mid high', -18, 18, 0, ' dB'), N('sl', 'Side low', -18, 18, 0, ' dB'), N('sf', 'Side frequency', 200, 8000, 2500, ' Hz', 10), N('sg', 'Side gain', -18, 18, 0, ' dB'), N('sh', 'Side high', -18, 18, 0, ' dB'), N('w', 'Width', 0, 2, 1), N('b', 'Mono below', 0, 300, 0, ' Hz', 5)] },
  { k: 'excite', name: 'Exciter', cat: 'tone', desc: 'Adds fresh highs to a dull recording.', p: [N('f', 'From', 1500, 9000, 3500, ' Hz', 10), N('a', 'Amount', 0, 1, 0.35)] },
  { k: 'deess', name: 'De-esser', cat: 'voice', desc: 'Softens sharp S sounds.', p: [N('f', 'Frequency', 2500, 12000, 6000, ' Hz', 10), N('th', 'Threshold', -60, 0, -32, ' dB'), N('ra', 'Most reduction', 0, 24, 9, ' dB')] },
  { k: 'dehum', name: 'De-hummer', cat: 'voice', desc: 'Takes out mains hum and its overtones.', p: [N('f', 'Mains', 40, 70, 50, ' Hz', 0.1), N('n', 'Overtones', 1, 10, 6, '', 1), N('q', 'Narrowness', 5, 60, 30), N('a', 'Amount', 0, 1, 1)] },
  { k: 'nr', name: 'Noise reduction', cat: 'voice', desc: 'Learns the steady noise by itself and turns it down.', p: [N('a', 'Reduction', 0, 40, 16, ' dB'), N('s', 'Sensitivity', 0.5, 4, 1.6)] },
  { k: 'derev', name: 'De-reverb', cat: 'voice', desc: 'Makes a voice from an echoing room drier: the tail after each sound is turned down, the sound itself stays.', p: [N('a', 'Amount', 0, 1, 0.7), N('t', 'Room tail', 0.15, 3, 0.7, ' s'), N('m', 'Most reduction', 3, 40, 18, ' dB')] },
  { k: 'pop', name: 'De-plosive and de-wind', cat: 'voice', desc: 'Catches the thump of P, B and F and the rumble of wind, and leaves a deep voice alone.', p: [N('f', 'Below', 60, 300, 150, ' Hz', 5), N('p', 'Pops', 0, 36, 20, ' dB'), N('th', 'Pop threshold', 3, 24, 6, ' dB'), N('w', 'Wind', 0, 36, 14, ' dB')] },
  { k: 'level', name: 'Dialogue leveler', cat: 'voice', desc: 'Keeps a voice at one loudness: quiet words up, loud words down.', p: [N('t', 'Target', -36, -10, -20, ' dB'), N('max', 'Most lift', 0, 24, 10, ' dB'), N('cut', 'Most cut', 0, 24, 10, ' dB'), N('sp', 'Speed', 50, 2000, 400, ' ms', 10), N('fl', 'Ignore below', -80, -30, -52, ' dB')] },
  { k: 'osc', name: 'Tone and noise', cat: 'tools', desc: 'Test tone or noise in place of the sound.', p: [{ ...N('w', 'Kind', 0, 6, 0, '', 1), o: ['Sine', 'Square', 'Saw', 'Triangle', 'White noise', 'Pink noise', 'Brown noise'] }, N('f', 'Frequency', 20, 18000, 1000, ' Hz', 1), N('g', 'Level', -60, 0, -20, ' dB')] },
]
export const FXK = Object.fromEntries(FX.map((x) => [x.k, x]))
export const EQ0: Band[] = [{ t: 'hp', f: 40, g: 0, q: 0.71, off: true }, { t: 'ls', f: 120, g: 0, q: 0.71 }, { t: 'pk', f: 400, g: 0, q: 1 }, { t: 'pk', f: 1500, g: 0, q: 1 }, { t: 'pk', f: 4500, g: 0, q: 1 }, { t: 'hs', f: 10000, g: 0, q: 0.71 }]
export const GATE0 = { th: -45, ra: 4, at: 2, ho: 60, re: 150 }, COMP0 = { th: -20, ra: 3, at: 10, re: 120, kn: 6, mk: 0 }, LIM0 = { ce: -1, re: 60 }
/** Does this strip change anything? */
export const acts = (s?: Strip) => !!s && !!(s.g || s.pan || s.mute || s.ph || s.solo || (s.out && s.out !== 'M') || Object.keys(s.snd || {}).length || (!s.eqOff && s.eq?.some((b) => !b.off && (b.g || b.t === 'hp' || b.t === 'lp' || b.t === 'no'))) || (s.gate && !s.gate.off) || (s.comp && !s.comp.off) || (s.lim && !s.lim.off) || s.fx?.some((f) => !f.off) || s.au?.g?.length || s.au?.pan?.length || s.au?.mute?.length)
export const mixActs = (m?: Mix | null) => !!m && (acts(m.m) || Object.values(m.s || {}).some(acts))
