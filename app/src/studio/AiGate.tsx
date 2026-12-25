// The door in front of an AI tool: when its model is not on the PC yet, a button downloads it (once, free, checked by SHA-256).
import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, isNative, post } from '../api'
import { Progress } from '../ui'
import { useBus } from './menu/bus'

type ToolSt = { installed: boolean; downloading?: boolean; done?: number; size?: number; error?: string; about: string }
/** Status of the on-device AI tools (models download once, when asked). */
export function useTools() {
  const [st, setSt] = useState<{ separate?: ToolSt; upscale?: ToolSt; remove?: ToolSt; expand?: ToolSt; video?: ToolSt; voices: { id: string; name: string; who?: string }[] } | null>(null)
  const [msg, setMsg] = useState(''), [again, setAgain] = useState(0)
  const busy = !!(st?.separate?.downloading || st?.upscale?.downloading || st?.remove?.downloading || st?.expand?.downloading || st?.video?.downloading)
  useEffect(() => {
    let live = true, timer = 0
    const poll = async () => { try { const s = await api('/api/video/studio/tools'); if (!live) return; setSt(s); if (s.separate?.downloading || s.upscale?.downloading || s.remove?.downloading || s.expand?.downloading || s.video?.downloading) timer = window.setTimeout(poll, 1000) } catch { /* engine offline */ } }
    poll(); return () => { live = false; clearTimeout(timer) }
  }, [busy, again])
  useBus({ voicekeys: () => setAgain((n) => n + 1) })
  const get = async (k: string) => {
    setMsg('')
    try { const r = await post(`/api/video/studio/tools/${k}/install`, {}); if (r?.error) setMsg(r.error); else setSt((x) => ({ ...(x as any), ...r })) } catch (e: any) { setMsg(e?.message || 'Could not start the download.') }
  }
  return { st, msg, get }
}
export function ToolGate({ t, k, get, children }: { t?: ToolSt; k: string; get: (k: string) => void; children: React.ReactNode }) {
  if (!t) return null
  if (t.installed) return <>{children}</>
  const mb = Math.round((t.size || 0) / 1048576)
  return t.downloading ? <Progress title="Downloading AI model" pct={t.size ? ((t.done || 0) / t.size) * 100 : 0} note={`${Math.round((t.done || 0) / 1048576)} of ${mb} MB`} />
    : <><button className="hud-btn justify-center !h-8" onClick={() => get(k)}><Download size={14} />Download free model ({mb} MB)</button>
      <div className="text-[11px] text-[var(--nle-t3)] leading-snug">{t.about}. Runs on {isNative ? 'your PC' : 'this PC'}; nothing is uploaded.</div>
      {t.error && <div className="text-[11px] text-rose-300">{t.error}</div>}</>
}
/** Several tools on one page behind one status check: `gate('remove', …)` shows the tool, or its download button. */
export function AiDoor({ children }: { children: (gate: (k: 'remove' | 'upscale' | 'expand', tool: React.ReactNode) => React.ReactNode) => React.ReactNode }) {
  const { st, msg, get } = useTools()
  return <>{children((k, tool) => <ToolGate t={st?.[k]} k={k} get={get}>{tool}</ToolGate>)}{msg && <div className="text-[11px] text-rose-300" role="alert">{msg}</div>}</>
}
