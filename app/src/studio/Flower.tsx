import './flower.css'

export type Mood = 'dance' | 'think' | 'glad'
const PETALS = ['#7eecd8', '#2ccdb2', '#38b6f6', '#4184f6', '#6c6ef5']

/** The flower of the studio. It dances while something is being made, sways while the AI thinks and jumps when it is done.
 *  With `pct` a ring around it fills up. */
export function Flower({ mood = 'dance', size = 34, pct }: { mood?: Mood; size?: number; pct?: number | null }) {
  const ring = typeof pct === 'number'
  return <span className="fl" data-mood={mood} data-ring={ring} style={{ width: size, height: size }} aria-hidden="true">
    {ring && <svg className="fl-ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" /><circle cx="20" cy="20" r="18" pathLength={100} strokeDasharray={`${Math.max(2, Math.min(100, pct))} 100`} /></svg>}
    <span className="fl-body"><svg viewBox="-92 -92 184 184">
      {PETALS.map((c, i) => <g key={c} transform={`rotate(${i * 72})`}><ellipse className={`fl-p${i}`} cy="-45" rx="28" ry="44" fill={c} /></g>)}
      <circle r="31" fill="#fff" /><g fill="#14152b"><ellipse className="fl-eye" cx="-11" cy="-3" rx="5" ry="7.6" /><ellipse className="fl-eye" cx="11" cy="-3" rx="5" ry="7.6" /></g>
      <path d="M-6 10Q0 16 6 10" fill="none" stroke="#14152b" strokeWidth="3" strokeLinecap="round" /></svg></span></span>
}
