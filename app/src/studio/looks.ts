/** The color looks a person saved: a grade (settings and color nodes) with a name. They belong to the person, so every project has them. */
import { useEffect, useState } from 'react'
import { freshIds, type Graph } from '../gfx/graph'
import type { Grade } from '../grade'
import { dropShelf, renameShelf, shelf, shelfUrl, toShelf } from './shelf'

export type Look = { id: string; name: string; look: Grade; gfx?: Graph }
export const LOOK_END = '.fulato-look.json'
const OLD = 'fulato.gradePresets' // where the presets of the inspector were kept before 1.2: only in this browser
let all: Look[] | null = null
const subs = new Set<() => void>()
const put = (l: Look[]) => { all = l; subs.forEach((f) => f()) }
/** What changes on a clip or overlay that gets a look. Its blur stays, and its nodes too when the look has none. */
export const withLook = (x: { look?: Grade; gfx?: Graph }, l: Look) => ({ look: { ...l.look, effects: x.look?.effects } as Grade, ...(l.gfx ? { gfx: freshIds(JSON.parse(JSON.stringify(l.gfx))) as Graph } : {}) })
export const lookFile = (l: { name: string; look?: Grade; gfx?: Graph }) => new Blob([JSON.stringify({ fulato_look: 1, name: l.name, look: l.look || {}, ...(l.gfx?.n.length ? { gfx: l.gfx } : {}) }, null, 1)], { type: 'application/json' })

let line: Promise<unknown> = Promise.resolve()
const later = <T,>(f: () => Promise<T>): Promise<T> => { const r = line.then(f, f); line = r.catch(() => {}); return r }
const load = async () => {
  const got: Look[] = []
  for (const i of await shelf('look')) {
    const was = all?.find((x) => x.id === i.id)
    try { got.push(was ? { ...was, name: i.name } : { look: {}, ...(await (await fetch(shelfUrl('look', i.id))).json()), id: i.id, name: i.name }) } catch { /* one that can't be read is left out */ }
  }
  put(got)
}
const bring = async () => {
  let old: { name: string; g: Grade }[] = []
  try { old = JSON.parse(localStorage.getItem(OLD) || '[]') } catch { /* nothing readable */ }
  if (!old.length) return
  for (const o of [...old].reverse()) try {
    await toShelf('look', lookFile({ name: o.name, look: o.g }), o.name + LOOK_END)
    old = old.filter((x) => x !== o); if (old.length) localStorage.setItem(OLD, JSON.stringify(old)); else localStorage.removeItem(OLD)
  } catch { /* stays where it is and is tried again next time */ }
}
export const loadLooks = () => later(async () => { await bring(); await load() })
export function useLooks(): Look[] | null {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); loadLooks().catch(() => { if (!all) put([]) }); return () => { subs.delete(f) } }, [])
  return all
}
export const saveLook = (name: string, look?: Grade, gfx?: Graph) => later(async () => { const it = await toShelf('look', lookFile({ name, look, gfx }), name + LOOK_END); await load(); return it })
export const importLook = (f: File) => later(async () => {
  const d = await f.text().then(JSON.parse).catch(() => null)
  if (!d?.fulato_look) throw new Error(`This is not a Fulato look. Choose a file that ends in ${LOOK_END}.`)
  const it = await toShelf('look', f, f.name); await load(); return it
})
export const dropLook = (id: string) => later(async () => { await dropShelf('look', id); await load() })
export const renameLook = (id: string, name: string) => later(async () => { await renameShelf('look', id, { name }); await load() })
