/** Every font that can be used: the built-in ones, the ones added in the Font Manager and the ones of this PC. */
import { useEffect } from 'react'
import { FONTS, STUDIO_FONTS, loadFonts, useFonts } from '../fonts'
import { tr } from './menu/i18n'
export function FontPick({ v, set, className, label = 'Font' }: { v: string; set: (v: string) => void; className?: string; label?: string }) {
  const f = useFonts(); useEffect(() => { void loadFonts() }, []); const own = [...new Set(f.mine.map((x) => x.family))], pc = f.pc.filter((x) => !own.includes(x) && !STUDIO_FONTS.includes(x))
  return <select aria-label={tr(label)} className={className} value={v} onChange={(e) => set(e.target.value)}>{FONTS.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}<optgroup label={tr('Studio fonts')}>{STUDIO_FONTS.map((x) => <option key={x} style={{ fontFamily: `"${x}"` }}>{x}</option>)}</optgroup>{own.length > 0 && <optgroup label={tr('My fonts')}>{own.map((x) => <option key={x}>{x}</option>)}</optgroup>}{pc.length > 0 && <optgroup label={tr('Fonts of this PC')}>{pc.map((x) => <option key={x}>{x}</option>)}</optgroup>}{v && !FONTS.some(([k]) => k === v) && !STUDIO_FONTS.includes(v) && !own.includes(v) && !pc.includes(v) && <option value={v}>{v}</option>}</select>
}
