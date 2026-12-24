/** Hardware control panels over Web MIDI and game controllers: knobs and faders send c<channel>.<number>, buttons n<channel>.<number>. */
export const KNOBS: [string, string][] = [['scrub', 'Playhead'], ['tlzoom', 'Timeline zoom'], ['main', 'Main volume'], ['lift', 'Lift brightness'], ['gam', 'Gamma brightness'], ['gain', 'Gain brightness'], ['off', 'Offset brightness'], ['exp', 'Exposure'], ['con', 'Contrast'], ['sat', 'Saturation'], ['temp', 'Temperature'], ['tint', 'Tint']]
type Msg = (key: string, v: number, down: boolean) => void
let access: any = null
const subs = new Set<Msg>()
const hear = (e: any) => { const [s, n, v] = e.data as Uint8Array, k = s >> 4, ch = (s & 15) + 1; if (k === 11) subs.forEach((f) => f(`c${ch}.${n}`, v / 127, true)); else if (k === 9 || k === 8) subs.forEach((f) => f(`n${ch}.${n}`, v / 127, k === 9 && v > 0)) }
const wire = () => { for (const i of access.inputs.values()) i.onmidimessage = hear }
async function open() {
  if (access) return access
  const f = (navigator as any).requestMIDIAccess; if (!f) throw new Error('This browser cannot talk to control panels. Use Fulato Studio in Chrome or Edge, or the desktop app.')
  try { access = await f.call(navigator) } catch { throw new Error('The browser did not allow control panels for this page.') }
  wire(); access.addEventListener?.('statechange', wire); return access
}
/** The names of the connected panels, again when one is plugged in or out. */
export async function midiInputs(on: (l: string[]) => void) {
  const a = await open(), tell = () => on([...a.inputs.values()].filter((i: any) => i.state !== 'disconnected').map((i: any) => i.name || 'MIDI')); tell(); a.addEventListener?.('statechange', tell)
}
let learning = false
/** Gives the next control that is moved. */
export function learnMidi(on: (key: string) => void) {
  learning = true; const f: Msg = (k, _, down) => { if (down) on(k) }; subs.add(f); void open().catch(() => {}); const end = readPads((k, v, down) => { if (down || Math.abs(v) > 0.6) on(k) })
  return () => { subs.delete(f); end(); setTimeout(() => { learning = false }, 400) }
}
/** Runs the mapped actions while the editor is open. */
export function startMidi(map: () => Record<string, string>, on: (action: string, v: number, knob: boolean) => void) {
  const f: Msg = (k, v, down) => { if (learning) return; const a = map()[k]; if (a && (k[0] === 'c' || down)) on(a, v, k[0] === 'c') }
  subs.add(f); open().catch(() => {}); return () => { subs.delete(f) }
}

// ── game controllers and jog wheels that Windows shows as one: buttons p<pad>.b<number>, sticks and triggers p<pad>.a<number> ──
type Pad = (key: string, v: number, down: boolean) => void
/** Reads every connected controller about 30 times a second. A button is told once when it goes down, a stick for as long as it is off its middle. */
function readPads(on: Pad) {
  const was = new Map<string, number>()
  const look = () => { for (const g of navigator.getGamepads?.() || []) if (g) {
    const p = `p${g.index + 1}`; g.buttons.forEach((b, i) => { const k = `${p}.b${i}`, o = was.get(k) || 0; if (b.value > 0.5 && o <= 0.5) on(k, 1, true); was.set(k, b.value) })
    g.axes.forEach((v, i) => { const k = `${p}.a${i}`; if (!was.has(k)) was.set(k, v); const rest = Math.abs(was.get(k)!) > 0.9 ? was.get(k)! : 0; if (Math.abs(v - rest) > 0.14) on(k, v - rest, false) })
  } }
  const h = setInterval(look, 33); return () => clearInterval(h)
}
export const padNames = () => [...(navigator.getGamepads?.() || [])].filter(Boolean).map((g) => g!.id.replace(/\s*\(.*$/, '').trim() || 'Controller')
/** Runs the mapped actions: `press` for buttons, `push` for sticks (how far, times the time that went by). */
export function startPads(map: () => Record<string, string>, press: (action: string) => void, push: (action: string, d: number) => void) {
  return readPads((k, v, down) => { if (learning || document.hidden) return; const a = map()[k]; if (!a) return; const knob = KNOBS.some(([q]) => q === a); if (down) { if (knob) push(a, 0.12); else press(a) } else if (knob) push(a, Math.sign(v) * v * v * 0.033) })
}
/** Any other panel (Stream Deck, TourBox, Loupedeck) can send keys: every action with its keys, as a table to copy from. */
export const keySheet = (rows: [string, string, string, string][]) => '\ufeff' + [['Group', 'Action', 'Keys', 'Name in the console'], ...rows].map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(',')).join('\r\n')
