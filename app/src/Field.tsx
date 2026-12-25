/** One value of a scene, with the control that fits its kind. */
export type Value = { id: string; type: string; label?: string; value: any; min?: number; max?: number; step?: number; options?: ({ value: string; label?: string } | string)[] }
export const nice = (s: string) => s.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase())

export function Field({ v, now, set }: { v: Value; now: any; set: (x: any) => void }) {
  const label = v.label || nice(v.id), long = v.type === 'string' && (String(now ?? '').includes('\n') || String(now ?? '').length > 60)
  if (v.type === 'boolean') return <label className="ca-switch"><input type="checkbox" checked={!!now} onChange={(e) => set(e.target.checked)} />{label}</label>
  return <label className="sc-field"><span>{label}</span>
    {v.type === 'enum' ? <select className="field" value={String(now ?? '')} onChange={(e) => set(e.target.value)}>{(v.options || []).map((o) => typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label || o.value}</option>)}</select>
      : v.type === 'color' ? <span className="sc-color"><input type="color" value={/^#[0-9a-f]{6}$/i.test(String(now)) ? now : '#888888'} onChange={(e) => set(e.target.value)} /><input className="field" value={String(now ?? '')} onChange={(e) => set(e.target.value)} /></span>
        : v.type === 'number' ? <input className="field" type="number" value={now ?? ''} min={v.min} max={v.max} step={v.step ?? 'any'} onChange={(e) => e.target.value !== '' && set(Number(e.target.value))} />
          : long ? <textarea className="field" rows={Math.min(9, String(now).split('\n').length + 1)} value={String(now ?? '')} onChange={(e) => set(e.target.value)} /> : <input className="field" value={String(now ?? '')} onChange={(e) => set(e.target.value)} />}</label>
}
