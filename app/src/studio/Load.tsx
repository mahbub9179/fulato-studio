import './load.css'

/** The work of the video card and the processor during an export, as the computer itself reports it. */
export type Use = { card?: string; gpu?: number; enc?: number; cpu?: number }

export function Load({ use }: { use?: Use }) {
  if (!use || use.cpu === undefined) return null
  const rows: [string, number, string][] = [
    ...(use.gpu !== undefined ? [['Video card', use.gpu, `${use.card}: draws effects, 3D and shaders`] as [string, number, string]] : []),
    ...(use.enc !== undefined ? [['Video encoder', use.enc, `${use.card}: writes the video file`] as [string, number, string]] : []),
    ['Processor', use.cpu, 'Reads the clips, lays out each frame and mixes the sound']]
  return <div className="st-load" title="Everything that runs on this computer now, measured every two seconds">
    {rows.map(([name, v, tip]) => <div key={name} title={tip}><span>{name}</span><i><b style={{ width: `${Math.min(100, v)}%` }} /></i><em>{v}%</em></div>)}
    {use.card && <p>{use.card}</p>}
  </div>
}

/** One line for the finished export. */
export const busiest = (u?: Use) => (u?.cpu === undefined ? '' : `At its busiest: ${[...(u.gpu !== undefined ? [`video card ${u.gpu}%`] : []), ...(u.enc !== undefined ? [`video encoder ${u.enc}%`] : []), `processor ${u.cpu}%`].join(', ')}`)
