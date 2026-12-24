import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Btn, Row, Win } from './Win'
import { tr } from './i18n'

/** Asks for a name in a window of the editor. Gives null when it is closed. `empty` lets an empty name through. */
export function askName(title: string, was = '', { empty = false, max = 40, yes = 'Save' } = {}): Promise<string | null> {
  return new Promise((done) => {
    const root = createRoot(document.createElement('div')), end = (v: string | null) => { root.unmount(); done(v) }
    root.render(<Ask title={title} was={was} empty={empty} max={max} yes={yes} end={end} />)
  })
}
function Ask({ title, was, empty, max, yes, end }: { title: string; was: string; empty: boolean; max: number; yes: string; end: (v: string | null) => void }) {
  const [v, setV] = useState(was), ok = empty || !!v.trim(), go = () => { if (ok) end(v.trim().slice(0, max)) }
  return <Win title={title} close={() => end(null)} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={() => end(null)} /><Btn l={yes} main off={!ok} on={go} /></>}>
    <Row l="Name"><input type="text" aria-label={tr('Name')} maxLength={max} value={v} onChange={(e) => setV(e.target.value)} /></Row></Win>
}
