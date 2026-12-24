import { pref, setPrefs } from './prefs'
/** Every action that can have a key: id, name, group, and its keys in each preset. "=" means the same as Default. */
const D = 0, PR = 1, FC = 2, AV = 3
type Row = [id: string, label: string, group: string, def: string, pr?: string, fcp?: string, avid?: string]
const R: Row[] = [
  // Playback
  ['play', 'Play / Stop', 'Playback', 'space', '=', '=', 'space 5'], ['back', 'Play backward (again: faster)', 'Playback', 'j'], ['stop', 'Stop', 'Playback', 'k'], ['fwd', 'Play forward (again: faster)', 'Playback', 'l'],
  ['frameL', 'One frame back', 'Playback', 'arrowleft'], ['frameR', 'One frame forward', 'Playback', 'arrowright'], ['secL', 'One second back', 'Playback', 'shift+arrowleft'], ['secR', 'One second forward', 'Playback', 'shift+arrowright'],
  ['home', 'Go to the start', 'Playback', 'home'], ['end', 'Go to the end', 'Playback', 'end'], ['cutP', 'Previous cut', 'Playback', 'arrowup', '=', '=', 'arrowup a'], ['cutN', 'Next cut', 'Playback', 'arrowdown', '=', '=', 'arrowdown s'],
  ['loop', 'Loop', 'Playback', 'ctrl+/', 'ctrl+l', 'ctrl+l'], ['around', 'Play Around Current Frame', 'Playback', '/', 'shift+k', 'shift+/'], ['playIO', 'Play In to Out', 'Playback', 'alt+/', 'ctrl+shift+space', '/', '6'],
  // File
  ['newBin', 'New Bin', 'File', 'ctrl+shift+n alt+shift+n', 'ctrl+b', 'alt+n'], ['newTl', 'New Timeline', 'File', 'ctrl+n alt+n', '=', 'ctrl+n'], ['save', 'Save Project', 'File', 'ctrl+s'], ['saveAs', 'Save Project As', 'File', 'ctrl+shift+s'],
  ['pm', 'Project Manager', 'File', 'shift+1'], ['pset', 'Project Settings', 'File', 'shift+9'], ['prefs', 'Preferences', 'File', 'ctrl+,'], ['keys', 'Keyboard Customization', 'File', 'ctrl+alt+k ?'], ['quit', 'Quit Fulato Studio', 'File', 'ctrl+q'],
  ['import', 'Import Media', 'File', 'ctrl+i'], ['quick', 'Quick Export', 'File', 'ctrl+shift+e', 'ctrl+m', 'ctrl+e'],
  // Edit
  ['undo', 'Undo', 'Edit', 'ctrl+z'], ['redo', 'Redo', 'Edit', 'ctrl+shift+z ctrl+y'], ['copy', 'Copy', 'Edit', 'ctrl+c'], ['cut', 'Cut', 'Edit', 'ctrl+x'], ['paste', 'Paste', 'Edit', 'ctrl+v'], ['pasteIns', 'Paste Insert', 'Edit', 'ctrl+shift+v'],
  ['attrs', 'Paste Attributes', 'Edit', 'alt+v', 'ctrl+alt+v', 'ctrl+shift+v'], ['attrC', 'Copy clip look (effects, color, motion)', 'Edit', 'ctrl+alt+c'], ['attrV', 'Paste clip look', 'Edit', 'ctrl+alt+v', 'alt+v', 'ctrl+alt+v'],
  ['del', 'Delete Selected', 'Edit', 'backspace delete'], ['ripple', 'Ripple Delete', 'Edit', 'shift+backspace shift+delete', '=', '=', 'x'], ['dup', 'Duplicate', 'Edit', 'alt+d', 'ctrl+shift+/', 'ctrl+d'],
  ['selAll', 'Select All', 'Edit', 'ctrl+a'], ['desel', 'Deselect All', 'Edit', 'ctrl+shift+a escape'], ['pick', 'Select what is at the playhead (again: the next one)', 'Edit', 'shift+v', 'd', 'c'],
  ['insert', 'Insert', 'Edit', 'f9', ', f9', 'w', 'v'], ['overwrite', 'Overwrite', 'Edit', 'f10', '. f10', 'd', 'b'], ['replace', 'Replace', 'Edit', 'f11'], ['ontop', 'Place on Top', 'Edit', 'f12', '=', 'q'], ['append', 'Append at End', 'Edit', 'shift+f12', '=', 'e'], ['fitfill', 'Fit to Fill', 'Edit', 'shift+f11'],
  // Trim
  ['select', 'Selection Mode', 'Trim', 'a v', 'v', 'a'], ['trim', 'Trim Edit Mode', 'Trim', 't', 'b', 't', 'u'], ['dyn', 'Dynamic Trim Mode', 'Trim', 'w', 'shift+t', 'shift+w'], ['razor', 'Blade Edit Mode', 'Trim', 'b c', 'c', 'b', ''],
  ['trimL', 'Trim Start to Playhead', 'Trim', 'ctrl+shift+[ shift+[ q', 'q', 'alt+['], ['trimR', 'Trim End to Playhead', 'Trim', 'ctrl+shift+] shift+]', 'w', 'alt+]'], ['extend', 'Extend Edit', 'Trim', 'e', '=', 'shift+x', 'f8'],
  ['nudgeL', 'Nudge one frame left', 'Trim', ', alt+arrowleft', 'alt+arrowleft', ','], ['nudgeR', 'Nudge one frame right', 'Trim', '. alt+arrowright', 'alt+arrowright', '.'], ['nudgeLL', 'Fast nudge left', 'Trim', 'shift+, alt+shift+arrowleft', 'alt+shift+arrowleft', 'shift+,'], ['nudgeRR', 'Fast nudge right', 'Trim', 'shift+. alt+shift+arrowright', 'alt+shift+arrowright', 'shift+.'],
  ['roll', 'Roll tool', 'Trim', 'shift+n', 'n'], ['slip', 'Slip tool', 'Trim', 'y'], ['slide', 'Slide tool', 'Trim', 'u', '=', '=', 'shift+u'], ['stretch', 'Rate stretch tool', 'Trim', 'g', 'r'], ['track', 'Track forward tool', 'Trim', 'shift+f', 'a'], ['hand', 'Hand tool', 'Trim', 'h', '=', '=', ''], ['zoom', 'Zoom tool', 'Trim', 'z', '=', '=', ''],
  // Timeline
  ['addTr', 'Add Transition', 'Timeline', 'ctrl+t alt+shift+t', 'ctrl+d', 'ctrl+t', 'ctrl+alt+\\'], ['addTrV', 'Add Video Only Transition', 'Timeline', 'alt+t'], ['addTrA', 'Add Audio Only Transition', 'Timeline', 'shift+t', 'ctrl+shift+d', '=', 'ctrl+shift+t'],
  ['split', 'Split Clip', 'Timeline', 'ctrl+\\ s', 'ctrl+k', 'ctrl+b', 'h'], ['splitAll', 'Split every track', 'Timeline', 'shift+s', 'ctrl+shift+k', 'ctrl+shift+b'], ['join', 'Join Clips', 'Timeline', 'alt+\\'], ['enable', 'Enable / Disable Clip', 'Timeline', 'd', 'shift+e', 'v', 'shift+d'],
  ['snap', 'Snapping', 'Timeline', 'n', 's', 'n', 'ctrl+shift+n'], ['gaps', 'Close the gaps on this track', 'Timeline', 'shift+g'], ['swapL', 'Swap with the clip before', 'Timeline', 'ctrl+shift+,'], ['swapR', 'Swap with the clip after', 'Timeline', 'ctrl+shift+.'], ['text', 'Add text', 'Timeline', 'ctrl+alt+t', 't', 'ctrl+alt+t'],
  // Clip
  ['retime', 'Retime Controls', 'Clip', 'ctrl+r', '', 'ctrl+r'], ['speed', 'Change Clip Speed', 'Clip', 'r', 'ctrl+r', 'ctrl+alt+r'], ['freeze', 'Freeze Frame', 'Clip', 'shift+r', '=', 'alt+f'], ['clipDur', 'Change Clip Duration', 'Clip', 'ctrl+d', 'ctrl+alt+d', 'ctrl+alt+d'], ['linkClips', 'Link Clips', 'Clip', 'ctrl+alt+l', 'ctrl+shift+l'], ['compound', 'New Compound Clip', 'Clip', 'alt+g', '=', 'alt+g'],
  // Mark
  ['markIn', 'Mark In', 'Mark', 'i', '=', '=', 'i e'], ['markOut', 'Mark Out', 'Mark', 'o', '=', '=', 'o r'], ['markClip', 'Mark Clip', 'Mark', 'x', '=', '=', 't'], ['markSel', 'Mark Selection', 'Mark', 'shift+a', '/'], ['clrIn', 'Clear In', 'Mark', 'alt+i', 'ctrl+shift+i', '=', 'd'], ['clrOut', 'Clear Out', 'Mark', 'alt+o', 'ctrl+shift+o', '=', 'f'], ['clrIO', 'Clear In and Out', 'Mark', 'alt+x', 'ctrl+shift+x', '=', 'g'],
  ['mark', 'Add Marker', 'Mark', 'm'], ['markMod', 'Add Marker and Modify', 'Mark', 'ctrl+m', 'shift+alt+m', 'alt+m'], ['markDel', 'Delete Marker', 'Mark', 'alt+m', 'ctrl+alt+m', 'ctrl+m'], ['markN', 'Next Marker', 'Mark', 'shift+m shift+arrowdown'], ['markP', 'Previous Marker', 'Mark', 'ctrl+shift+m shift+arrowup'], ['subclip', 'Create SubClip', 'Mark', 'alt+b'], ['goIn', 'Go to In', 'Mark', 'shift+i'], ['goOut', 'Go to Out', 'Mark', 'shift+o'], ['goTime', 'Go to a timecode', 'Mark', '='],
  // View
  ['full', 'Full Screen Viewer', 'View', 'ctrl+f', 'ctrl+`', 'ctrl+shift+f'], ['enhanced', 'Enhanced Viewer', 'View', 'alt+f', '=', 'alt+shift+v'], ['cinema', 'Cinema Viewer', 'View', 'ctrl+p'], ['overlay', 'Enable Viewer Overlay', 'View', 'shift+`'], ['compare', 'Before / after', 'View', '\\'], ['bypass', 'Bypass Color Grades & Effects', 'View', 'shift+d', 'shift+alt+d'], ['toolbox', 'All tools', 'View', 'f2'], ['zoomIn', 'Timeline zoom in', 'View', 'ctrl+='], ['zoomOut', 'Timeline zoom out', 'View', 'ctrl+-'], ['zoomFit', 'Timeline zoom to fit', 'View', 'shift+z'],
  // Color
  ['nSer', 'Add Serial', 'Color', 'alt+s'], ['nPar', 'Add Parallel', 'Color', 'alt+p'], ['nLay', 'Add Layer', 'Color', 'alt+l'], ['nOut', 'Add Outside', 'Color', 'alt+o', 'alt+o', 'alt+o', 'alt+o'], ['autoColor', 'Auto Color', 'Color', 'alt+a'], ['still', 'Grab Still', 'Color', 'ctrl+alt+g'], ['lightbox', 'Lightbox', 'Color', 'alt+shift+f'],
  // Workspace
  ['pgMedia', 'Media page', 'Workspace', 'shift+2'], ['pgCut', 'Cut page', 'Workspace', 'shift+3'], ['pgEdit', 'Edit page', 'Workspace', 'shift+4'], ['pgFusion', 'Effects page', 'Workspace', 'shift+5'], ['pgColor', 'Color page', 'Workspace', 'shift+6'], ['pgFair', 'Audio page', 'Workspace', 'shift+7'], ['pgDel', 'Deliver page', 'Workspace', 'shift+8'], ['console', 'Console', 'Workspace', 'ctrl+alt+j'], ['palette', 'Command Palette', 'Workspace', 'ctrl+k ctrl+shift+p', 'ctrl+shift+p'], ['macro', 'Record or stop a macro', 'Workspace', ''],
]
export const KEY_ACTIONS = R.map(([id, label, group]) => [id, label, group] as [string, string, string])
/** Keys that belong to one page only: on that page they win over the same key elsewhere. */
export const PAGE_KEYS: Record<string, string> = { nSer: 'color', nPar: 'color', nLay: 'color', nOut: 'color', autoColor: 'color', still: 'color', lightbox: 'color' }
export type KeyMap = Record<string, string[]>
export const PRESETS: [string, string][] = [['default', 'Default'], ['premiere', 'Premiere Pro'], ['fcp', 'Final Cut Pro'], ['avid', 'Avid'], ['classic', 'Fulato Studio Classic']]
const CLASSIC: Record<string, string> = { select: 'v', razor: 'c', roll: 'n', track: 'a', stretch: 'r', text: 't', trimL: 'q', trimR: 'w', dyn: 'shift+w', split: 's', pick: 'd', dup: 'ctrl+d', trim: '', snap: '', enable: '', speed: '', clipDur: '', addTrA: '', freeze: '', attrs: '', markSel: '' }
const cut = (s?: string) => (s || '').split(' ').filter(Boolean)
/** The keys of a preset. What a preset sets itself wins; the same key is taken away from the actions that only had it by default. */
export function presetKeys(name: string): KeyMap {
  const col = { premiere: PR, fcp: FC, avid: AV }[name as 'fcp'] ?? D, out: KeyMap = {}, own = new Map<string, string>()
  for (const r of R) { const x = name === 'classic' ? CLASSIC[r[0]] : col ? (r as any)[3 + col] : undefined; if (x !== undefined && x !== '=' || (r[0] === 'goTime' && x === '=')) { out[r[0]] = cut(x); for (const k of out[r[0]]) own.set((PAGE_KEYS[r[0]] || '') + k, r[0]) } }
  for (const r of R) if (!out[r[0]]) out[r[0]] = cut(r[3]).filter((k) => !own.has((PAGE_KEYS[r[0]] || '') + k))
  return out
}
export function loadKeys(): KeyMap {
  const base = presetKeys(pref('keyset') || 'default')
  try { return { ...base, ...JSON.parse(pref('keys') || '{}') } } catch { return base }
}
export function saveKeys(m: KeyMap, set = pref('keyset') || 'default') {  // only the changed ones are kept, so new defaults still arrive
  const base = presetKeys(set)
  void setPrefs({ keyset: set, keys: JSON.stringify(Object.fromEntries(Object.entries(m).filter(([id, k]) => JSON.stringify(k) !== JSON.stringify(base[id])))) })
}
const CODES: Record<string, string> = { BracketLeft: '[', BracketRight: ']', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', Backquote: '`', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'" }
/** "ctrl+shift+m", "space", "ctrl+shift+[": the same text for the same key press on any keyboard layout. */
export function comboOf(e: KeyboardEvent | React.KeyboardEvent) {
  let k = e.key === ' ' || e.key === 'Spacebar' ? 'space' : e.key.toLowerCase()
  const code = (e as KeyboardEvent).code || ''
  if (e.key === '?') return '?'
  if (CODES[code]) k = CODES[code]
  else if (/^(Digit|Numpad)\d$/.test(code)) k = code.slice(-1)
  else if (/^Key[A-Z]$/.test(code) && !/^[a-z]$/.test(k)) k = code.slice(3).toLowerCase()  // Alt changes the letter on some keyboards
  return `${e.ctrlKey || e.metaKey ? 'ctrl+' : ''}${e.altKey ? 'alt+' : ''}${e.shiftKey ? 'shift+' : ''}${k}`
}
export const MAC = typeof navigator !== 'undefined' && /mac/i.test((navigator as any).userAgentData?.platform || navigator.platform || '')
const NAMES: Record<string, string> = { arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', space: 'Space', escape: 'Esc', delete: 'Del', backspace: 'Backspace', home: 'Home', end: 'End', pageup: 'PgUp', pagedown: 'PgDn', enter: 'Enter', tab: 'Tab', ctrl: MAC ? 'Cmd' : 'Ctrl', alt: 'Alt', shift: 'Shift' }
export const keyLabel = (c: string) => c.replace(/\+\+$/, '+plus').split('+').map((x) => NAMES[x] || (x === 'plus' ? '+' : x.length === 1 ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1))).join('+')
/** The actions a key press can mean, those of the open page first. */
export const actionsFor = (m: KeyMap, combo: string, page: string) => R.map((r) => r[0]).filter((id) => m[id]?.includes(combo) && (!PAGE_KEYS[id] || PAGE_KEYS[id] === page)).sort((a, b) => +!!PAGE_KEYS[b] - +!!PAGE_KEYS[a])
