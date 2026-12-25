/** What the rest of the editor needs of the AI tools before their panel is loaded. */
/** AI tools whose models are too big for a phone. */
export const PC_AI = ['remove', 'expand', 'video', 'upscale', 'separate']
/** A tool asked for from elsewhere (the clip's Enhance tab): the AI Tools panel opens it. */
let want = ''
export const openAiTool = (k: string) => { want = k; window.dispatchEvent(new CustomEvent('nle-ai-open', { detail: k })) }
export const takeWant = () => { const k = want; want = ''; return k }
export function Switch({ on, set, label, note, disabled }: { on: boolean; set: (v: boolean) => void; label: string; note?: string; disabled?: boolean }) {
  return (
    <div className={`flex items-start gap-3 ${disabled ? 'opacity-50' : ''}`}>
      <div className="flex-1 min-w-0"><div className="text-[12.5px] text-[var(--nle-t1)]">{label}</div>{note && <div className="text-[11px] text-[var(--nle-t3)] leading-snug mt-0.5">{note}</div>}</div>
      <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="nle-switch shrink-0" onClick={() => set(!on)}><span /></button>
    </div>
  )
}
