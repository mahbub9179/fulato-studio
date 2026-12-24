/** Keyboard Customization: a ready-made set, and any key of any action changed by pressing the new one. */
import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { Pick, Win } from './Win'
import { tr } from './i18n'
import { comboOf, KEY_ACTIONS, keyLabel, PAGE_KEYS, PRESETS, presetKeys, type KeyMap } from './keys'
import { pref } from './prefs'

const same = (a?: string[], b?: string[]) => JSON.stringify(a || []) === JSON.stringify(b || [])
export default function Keys({ map, set, close }: { map: KeyMap; set: (m: KeyMap, preset?: string) => void; close: () => void }) {
  const [q, setQ] = useState(''), [wait, setWait] = useState(''), [note, setNote] = useState(''), kit = (pref('keyset') as string) || 'default', base = presetKeys(kit)
  const name = (id: string) => KEY_ACTIONS.find(([a]) => a === id)![1]
  useEffect(() => {
    if (!wait) return
    const k = (e: KeyboardEvent) => {
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.key === 'Escape') return setWait('')
      const combo = comboOf(e), next: KeyMap = {}; let took = ''
      // keys that only work on one page do not get in the way of the others
      for (const [id] of KEY_ACTIONS) { const had = map[id] || [], clash = id !== wait && had.includes(combo) && (PAGE_KEYS[id] || '') === (PAGE_KEYS[wait] || ''); if (clash) took = id; next[id] = id === wait ? [combo] : clash ? had.filter((x) => x !== combo) : had }
      set(next, kit); setWait(''); setNote(took ? `${keyLabel(combo)}: ${tr('taken from')} "${tr(name(took))}"` : '')
    }
    addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true)
  })
  const w = q.trim().toLowerCase(), hit = (a: (typeof KEY_ACTIONS)[number]) => !w || `${a[1]} ${tr(a[1])} ${(map[a[0]] || []).map(keyLabel).join(' ')}`.toLowerCase().includes(w), groups = [...new Set(KEY_ACTIONS.map((a) => a[2]))]
  const none = !KEY_ACTIONS.some(hit), changed = KEY_ACTIONS.some(([id]) => !same(map[id], base[id]))
  return <Win title="Keyboard Customization" size="is-l" close={close} foot={<><button className="fm-btn" disabled={!changed} onClick={() => { set(base, kit); setNote(tr('All keys are back to the chosen set.')) }}>{tr('Reset All')}</button><span className="flex-1" /><button className="fm-btn is-main" onClick={close}>{tr('Done')}</button></>}>
    <div className="fm-keys-top"><label className="fm-search"><Search size={14} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Find an action or a key')} aria-label={tr('Find an action or a key')} /></label>
      <Pick label="Key set" v={kit} l={PRESETS} set={(v: any) => { set(presetKeys(String(v)), String(v)); setNote('') }} /></div>
    {note && <p className="fm-p" role="status">{note}</p>}{none && <p className="fm-p">{tr('Nothing matches.')}</p>}
    {groups.map((g) => { const l = KEY_ACTIONS.filter((a) => a[2] === g && hit(a)); return l.length ? <section key={g} className="fm-keys"><h4>{tr(g)}</h4>{l.map(([id, label]) => <div key={id}><span>{tr(label)}</span>
      {!same(map[id], base[id]) && <button className="fm-btn" onClick={() => set({ ...map, [id]: base[id] }, kit)}>{tr('Reset')}</button>}
      {!!map[id]?.length && wait !== id && <button className="fm-btn" title={tr('Take the key away')} aria-label={`${tr('Take the key away')}: ${tr(label)}`} onClick={() => set({ ...map, [id]: [] }, kit)}>×</button>}
      <button className="fm-key" data-wait={wait === id || undefined} title={tr('Click, then press the new key (Esc keeps the old one)')} onClick={() => { setWait(wait === id ? '' : id); setNote('') }}>{wait === id ? tr('Press a key…') : map[id]?.length ? map[id].map((k) => <kbd key={k}>{keyLabel(k)}</kbd>) : <small>{tr('None')}</small>}</button></div>)}</section> : null })}
  </Win>
}
