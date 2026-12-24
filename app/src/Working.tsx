import { motion } from 'framer-motion'
import { Check } from 'lucide-react'

/** The live "something is being made" visual used across Video Studio: a spinning light ring, a sound-wave,
 *  the step list and a shimmering progress bar. `pct` < 0 means "no number yet". */
export function Working({ title, step, pct = -1, steps = [], at = 0, children, compact = false }: {
  title: string; step?: string; pct?: number; steps?: string[]; at?: number; children?: React.ReactNode; compact?: boolean
}) {
  return (
    <div className="vs-ring">
      <div className={`bg-[#070d18] ${compact ? 'p-3.5' : 'p-5 sm:p-6'}`}>
        <div className="flex items-center gap-3.5">
          <Wave />
          <div className="min-w-0 flex-1">
            <div className={`text-white font-medium ${compact ? 'text-sm' : ''}`}>{title}</div>
            {step && <div className="text-xs text-slate-400 truncate mt-0.5">{step}</div>}
          </div>
          {pct >= 0 && <div className="text-lg font-semibold tabular-nums text-cyan-200">{Math.round(pct)}%</div>}
        </div>
        <div className={`${compact ? 'mt-3' : 'mt-5'} h-1.5 rounded-full bg-white/[.07] overflow-hidden`}>
          <motion.div className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-400 vs-bar"
            animate={{ width: pct >= 0 ? `${Math.max(3, pct)}%` : `${Math.max(8, Math.min(92, (at / Math.max(steps.length, 1)) * 100 + 12))}%` }}
            transition={{ type: 'spring', stiffness: 60, damping: 18 }} />
        </div>
        {steps.length > 0 && (
          <div className={`grid gap-2 ${compact ? 'mt-3' : 'mt-5'}`} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0,1fr))` }}>
            {steps.map((s, i) => {
              const done = at > i + 1, now = at === i + 1
              return (
                <div key={s} className="flex items-center gap-2 min-w-0">
                  <span className={`grid place-items-center w-5 h-5 rounded-full text-[10px] shrink-0 transition ${done ? 'bg-cyan-400 text-black' : now ? 'ring-2 ring-cyan-400 text-cyan-200' : 'ring-1 ring-white/15 text-slate-600'}`}
                    style={now ? { animation: 'vs-glow 1.4s ease-in-out infinite' } : undefined}>
                    {done ? <Check size={12} strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={`text-[11px] truncate ${done || now ? 'text-slate-200' : 'text-slate-600'}`}>{s}</span>
                </div>
              )
            })}
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

/** Animated sound-wave mark. */
export function Wave({ size = 40 }: { size?: number }) {
  return (
    <div className="shrink-0 grid place-items-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 ring-1 ring-cyan-300/20"
      style={{ width: size, height: size }}>
      <div className="flex items-end gap-[3px]" style={{ height: size * 0.45 }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="w-[3px] h-full rounded-full bg-gradient-to-t from-cyan-400 to-violet-300 origin-bottom"
            style={{ animation: `vs-eq ${0.7 + (i % 3) * 0.18}s ease-in-out ${i * 0.11}s infinite` }} />
        ))}
      </div>
    </div>
  )
}

/** Scanning light over a picture while it is being analysed. */
export function Scan({ label }: { label?: string }) {
  return (
    <div className="absolute inset-0 pointer-events-none z-[50] overflow-hidden">
      <div className="absolute inset-0 vs-grid" style={{ animation: 'vs-glow 2s ease-in-out infinite' }} />
      <div className="vs-scan" />
      {label && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 text-[11px] text-cyan-100 bg-black/60 backdrop-blur px-2.5 py-1 rounded-full whitespace-nowrap">{label}</div>}
    </div>
  )
}
