/** The AI tools of the editor: background, repairs, bigger pictures, painting away, new pictures and videos. */
import {
  Eraser, Brush, Expand, Download, AudioLines, Crop, Activity, Palette, CircleCheck, Clapperboard, Wand2, Star, Speech, ZoomIn, ChevronLeft, Zap, Wind,
  ScanFace,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, mediaUrl, post, toast } from '../api'
import { Progress, Seg, Slider } from '../ui'
import { ToolGate, useTools } from '../studio/AiGate'
import { type Clip, type Media, type Project, type Sel, clipLen, TOOLS, type LTab } from './model'
import { phoneOnly, say, here, aspectOf, live } from './files'
import { starts } from './times'
import { type Peek, useFav, CatPanel } from './library'
import { mb } from './packs'
import { SmartTools } from './SmartTools'
import { PC_AI, Switch, takeWant } from './aiopen'
import { isCut } from './effects'
import { MediaBin } from './MediaBin'
import { emit } from '../studio/menu/bus'

export type LeftProps = { creator?: boolean; setP: (p: Project) => void; onAuto: (c: Clip, on: boolean) => void | Promise<void> } & React.ComponentProps<typeof MediaBin> & React.ComponentProps<typeof SmartTools> & { tab: LTab; setTab: (t: LTab) => void; sel: Sel; setSel: (s: Sel) => void; at: number; busy: string; onCut: (c: Clip, on: boolean, main?: boolean) => void | Promise<void>; onAi: (op: AiOp, o?: any) => void; onOpenCut: () => void; setPeek: (p: Peek) => void
  onFix: (op: string) => void; onMatch: (ref: string, all: boolean) => void }
/** AI Tools launcher (left). Per-clip settings for these tools live in the inspector's Cutout tab. */
export type AiOp = 'separate' | 'upscale' | 'speak' | 'remove' | 'expand'
function AiStudio({ busy, onAi, media, only, p, sel, at, setMedia, onAdd }: { busy: string; onAi: (op: AiOp, o?: any) => void; media: Record<string, Media>; only?: string; p?: Project; sel?: Sel; at?: number
  setMedia?: (f: (m: Record<string, Media>) => Record<string, Media>) => void; onAdd?: (mid: string, m: Media) => void }) {
  const { st, msg, get } = useTools()
  const [keep, setKeep] = useState<'voice' | 'music' | 'both'>('voice')
  const [text, setText] = useState('')
  const [voice, setVoice] = useState('auto')
  const [speed, setSpeed] = useState(1)
  const [shape, setShape] = useState('')
  const [hint, setHint] = useState('')
  const hasSound = Object.values(media).some((m) => m.kind !== 'image'), own = st?.voices.find((v) => v.id === voice)?.who
  useEffect(() => { if (st && !st.voices.some((v) => v.id === voice)) setVoice('auto') }, [st, voice])  // its key was taken away
  if (!st) return null
  return (
    <div className="space-y-2">
      {(!only || only === 'separate') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><AudioLines size={15} className="text-[var(--nle-acc-hi)]" />Voice and music apart</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Takes the music out of a talking clip, or the voice out of a song. The selected clip goes quiet and the part you keep goes on its own sound track.</div>
        <ToolGate t={st.separate} k="separate" get={get}>
          <Seg label="What to keep" value={keep} set={(v) => setKeep(v as any)} items={[['voice', 'Keep voice'], ['music', 'Keep music'], ['both', 'Both']]} />
          <button className="hud-btn justify-center !h-8" disabled={!!busy || !hasSound} onClick={() => onAi('separate', { keep })}>Split the selected clip</button>
        </ToolGate>
      </div>}
      {(!only || only === 'upscale') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><ZoomIn size={15} className="text-[var(--nle-acc-hi)]" />Upscale and sharpen</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Makes the selected clip twice as big with sharper detail (up to 4K). Turn it back from Undo or the clip menu.</div>
        <ToolGate t={st.upscale} k="upscale" get={get}>
          <button className="hud-btn justify-center !h-8" disabled={!!busy} onClick={() => onAi('upscale')}>Upscale the selected clip</button>
        </ToolGate>
      </div>}
      {only === 'remove' && p && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Eraser size={15} className="text-[var(--nle-acc-hi)]" />AI remove</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Paint over a thing (a sign, a cable, a person in the back) and it is filled in from what is around it, on every frame of the clip. Works best when the thing stays in one place.</div>
        <ToolGate t={st.remove} k="remove" get={get}>
          <RemovePaint p={p} sel={sel} at={at || 0} media={media} busy={busy} onAi={onAi} />
        </ToolGate>
      </div>}
      {only === 'expand' && p && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Expand size={15} className="text-[var(--nle-acc-hi)]" />AI expand</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Gives the selected clip a new shape: it stays in the middle and AI makes up the space around it, so nothing is cut off. A video keeps moving in the middle; the space around it is made from the frame at the playhead.</div>
        <ToolGate t={st.expand} k="expand" get={get}>
          <Seg label="New shape" value={shape || aspectOf(p)} set={setShape} items={[['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1'], ['4:5', '4:5']]} />
          <input className="field !h-8 !text-[12px] w-full" maxLength={300} placeholder="What should be around it? (optional)" value={hint} onChange={(e) => setHint(e.target.value)} aria-label="What should be around it" />
          <button className="hud-btn justify-center !h-8" disabled={!!busy} onClick={() => onAi('expand', { shape: shape || aspectOf(p), prompt: hint })}>Expand the selected clip</button>
          <div className="text-[11px] text-[var(--nle-t3)] leading-snug">About 30 seconds on {here()}. Works best with a still camera.</div>
        </ToolGate>
      </div>}
      {only === 'video' && p && setMedia && onAdd && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Clapperboard size={15} className="text-[var(--nle-acc-hi)]" />AI video</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Describe a shot and a new video clip is made on {here()} (Wan2.1), then put on the timeline at the playhead. No sound; add music or a voice after.</div>
        <ToolGate t={st.video} k="video" get={get}>
          <AiVideo p={p} setMedia={setMedia} onAdd={onAdd} />
        </ToolGate>
      </div>}
      {(!only || only === 'tts') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Speech size={15} className="text-[var(--nle-acc-hi)]" />Text to speech</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">{phoneOnly() ? "Reads your text aloud with this phone's own voices and puts it at the playhead. For more languages, add voices in the phone's text-to-speech settings." : `Reads your text aloud on ${here()} and puts it at the playhead. The voices speak English, Spanish, French, Italian, Portuguese, Hindi and Bengali.${st.voices.some((v) => v.id === 'clone') ? ' Or copy the voice of the person in the selected clip.' : ''}`}</div>
        {!st.voices.length ? <div className="text-[12px] text-[var(--nle-t2)] leading-snug">This needs the newest Fulato Studio app for Android. Update the app in Settings, then open this again.</div> : <>
        <textarea className="field w-full !min-h-[64px] !text-[12px] !py-1.5" maxLength={2000} placeholder="Type what to say…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to speak" />
        <select className="field !h-8 !text-xs w-full" value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voice">
          {st.voices.filter((v) => !v.who).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          {[...new Set(st.voices.flatMap((v) => v.who || []))].map((w) => <optgroup key={w} label={`${w} (your account)`}>{st.voices.filter((v) => v.who === w).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</optgroup>)}
        </select>
        {!phoneOnly() && (own ? <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Your text is sent to {own}, and your account there pays for it.</div>
          : !st.voices.some((v) => v.who) && <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Have an ElevenLabs or OpenAI account? <button type="button" className="pr-link" onClick={() => emit('open', ['prefs', 'voices'])}>Add its voices</button></div>)}
        {voice === 'clone' && <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Uses the first 12 seconds of the selected clip. Only copy a voice you have the right to use.</div>}
        <Slider label="Speed" value={speed} min={0.6} max={1.6} step={0.05} mul={100} unit="%" onChange={setSpeed} onCommit={() => {}} />
        <button className="hud-btn justify-center !h-8" disabled={!!busy || !text.trim()} onClick={() => onAi('speak', { text, voice, speed })}>Make the voice</button></>}
      </div>}
      {msg && <div className="text-[11px] text-rose-300">{msg}</div>}
    </div>
  )
}
/** AI video jobs started in this window that still need to go on the timeline (kept if the panel closes). */
const vWait = new Set<string>()
type VJob = { id: string; status: 'running' | 'done' | 'error'; step: number; n: number; seconds: number; error?: string; media?: any; prompt?: string }
/** Text to a new video clip (Wan2.1, a few minutes): progress is polled; the clip goes on the timeline when it is ready. */
function AiVideo({ p, setMedia, onAdd }: { p: Project; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void; onAdd: (mid: string, m: Media) => void }) {
  const [text, setText] = useState('')
  const [shape, setShape] = useState(aspectOf(p) === '16:9' ? '16:9' : aspectOf(p) === '1:1' ? '1:1' : '9:16')
  const [secs, setSecs] = useState('3')
  const [job, setJob] = useState<VJob | null>(null)
  const [msg, setMsg] = useState('')
  const add = useRef(onAdd); add.current = onAdd
  useEffect(() => {
    let live = true, timer = 0
    const poll = async () => {
      try {
        const r = await api('/api/video/studio/tools/video'); if (!live) return
        const j: VJob | null = r.job || null; setJob(j)
        if (j?.status === 'running') timer = window.setTimeout(poll, 2000)
        else if (j?.status === 'done' && j.media && vWait.has(j.id)) {
          vWait.delete(j.id)
          const { id, ...m } = j.media; setMedia((y) => ({ ...y, [id]: m })); add.current(id, m as Media); toast('AI video added at the playhead')
        }
      } catch { /* engine offline */ }
    }
    poll(); return () => { live = false; clearTimeout(timer) }
  }, [job?.status === 'running'])
  const go = async () => {
    setMsg('')
    try {
      const r = await post('/api/video/studio/tools/video', { prompt: text, shape, seconds: +secs })
      if (r?.error) return setMsg(r.error)
      vWait.add(r.job.id); setJob(r.job)
    } catch (e: any) { setMsg(e?.message || 'Could not start.') }
  }
  const run = job?.status === 'running'
  const mins = Math.max(1, Math.round((+secs / 3) * 3))
  return <>
    <textarea className="field w-full !min-h-[64px] !text-[12px] !py-1.5" maxLength={500} disabled={run} placeholder="For example: a red fox walking through a snowy forest at sunrise, slow camera move" value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe the video" />
    <Seg label="Shape" value={shape} set={setShape} items={[['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1']]} />
    <Seg label="Length" value={secs} set={setSecs} items={[['2', '2 s'], ['3', '3 s'], ['5', '5 s']]} />
    {run ? <Progress title={job!.step ? 'Making the video' : 'Loading the model'} pct={job!.n ? (job!.step / job!.n) * 100 : 0} note={job!.step ? `Step ${job!.step} of ${job!.n}` : 'About 30 seconds'} />
      : <button className="hud-btn justify-center !h-8" disabled={!text.trim()} onClick={go}>Make the video</button>}
    <div className="text-[11px] text-[var(--nle-t3)] leading-snug">About {mins} min for {secs} s on {here()}. You can keep editing while it works.</div>
    {job?.status === 'error' && <div className="text-[11px] text-rose-300">{job.error}</div>}
    {msg && <div className="text-[11px] text-rose-300">{msg}</div>}
  </>
}
/** Paint over what AI remove should take away, on a still of the clip at the playhead. */
function RemovePaint({ p, sel, at, media, busy, onAi }: { p: Project; sel?: Sel; at: number; media: Record<string, Media>; busy: string; onAi: (op: AiOp, o?: any) => void }) {
  const st = starts(p)
  const c = (sel?.kind === 'clip' ? p.clips.find((y) => y.id === sel.id) : undefined) || p.clips.find((y, k) => at >= st[k] && at < st[k] + clipLen(y))
  const m = c ? media[c.media] : undefined
  const ok = !!c && !!m && m.kind !== 'audio'
  const i = c ? p.clips.indexOf(c) : -1
  const src = ok ? +Math.max(c!.in, Math.min(c!.out - 0.05, c!.in + Math.max(0, at - (st[i] ?? 0)) * c!.speed)).toFixed(1) : 0
  const cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState(28)
  const [erase, setErase] = useState(false)
  const [painted, setPainted] = useState(false)
  const [nat, setNat] = useState<[number, number] | null>(null)
  const last = useRef<[number, number] | null>(null)
  const url = ok ? mediaUrl(`/api/video/studio/tools/still/${c!.media}?t=${m!.kind === 'image' ? 0 : src}`) : ''
  useEffect(() => { const g = cv.current?.getContext('2d'); if (g) g.clearRect(0, 0, cv.current!.width, cv.current!.height); setPainted(false); setNat(null) }, [c?.media])
  const pos = (e: React.PointerEvent): [number, number] => {
    const r = cv.current!.getBoundingClientRect()
    return [(e.clientX - r.left) * (cv.current!.width / r.width), (e.clientY - r.top) * (cv.current!.height / r.height)]
  }
  const dab = (a: [number, number], b: [number, number], press = 1) => {
    const g = cv.current!.getContext('2d')!, k = cv.current!.width / cv.current!.getBoundingClientRect().width
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    g.strokeStyle = '#ff2d55'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(1, size * k * press)
    g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke()
    if (!erase) setPainted(true)
  }
  /** a pen paints thinner when it is pressed less */
  const press = (e: React.PointerEvent) => (e.pointerType === 'pen' ? 0.25 + 0.75 * Math.min(1, e.pressure * 1.3) : 1)
  const clear = () => { const g = cv.current?.getContext('2d'); if (g) g.clearRect(0, 0, cv.current!.width, cv.current!.height); setPainted(false) }
  if (!ok) return <div className="text-[12px] text-[var(--nle-t3)]">Select a video or picture clip on the timeline (or move the playhead onto one).</div>
  return <>
    <div className="relative rounded-md overflow-hidden bg-black select-none" style={{ aspectRatio: nat ? `${nat[0]} / ${nat[1]}` : '16 / 9' }}>
      <img src={url} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        onLoad={(e) => { const im = e.currentTarget; setNat([im.naturalWidth, im.naturalHeight]); if (cv.current && (cv.current.width !== im.naturalWidth || cv.current.height !== im.naturalHeight)) { cv.current.width = im.naturalWidth; cv.current.height = im.naturalHeight; setPainted(false) } }} />
      <canvas ref={cv} aria-label="Paint over what to remove" className="absolute inset-0 w-full h-full opacity-60 cursor-crosshair" style={{ touchAction: 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const q = pos(e); last.current = q; dab(q, q, press(e)) }}
        onPointerMove={(e) => { if (!last.current) return; const q = pos(e); dab(last.current, q, press(e)); last.current = q }}
        onPointerUp={() => { last.current = null }} onPointerCancel={() => { last.current = null }} />
    </div>
    <div className="text-[11px] text-[var(--nle-t3)]">{p.clips.indexOf(c!) + 1}. {m!.name}{m!.kind === 'video' ? ` · frame at ${src.toFixed(1)} s (move the playhead to see another)` : ''}</div>
    <div className="flex gap-1.5">
      <button className="nle-chip flex-1" aria-pressed={!erase} onClick={() => setErase(false)}><Brush size={13} />Paint</button>
      <button className="nle-chip flex-1" aria-pressed={erase} onClick={() => setErase(true)}><Eraser size={13} />Erase</button>
      <button className="nle-chip" onClick={clear} disabled={!painted}>Clear</button>
    </div>
    <Slider label="Brush size" value={size} min={6} max={90} step={1} mul={1} unit=" px" onChange={setSize} onCommit={() => {}} />
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !painted}
      onClick={() => onAi('remove', { mask: cv.current!.toDataURL('image/png'), clip: c!.id })}>Remove from the whole clip</button>
  </>
}
const AI_TOOLS: [string, string, string, React.ReactNode, string][] = [
  ['remove', 'AI remove', 'Paint over a thing to erase it', <Eraser size={20} key="r" />, 'video'],
  ['expand', 'AI expand', 'New shape, AI fills the sides', <Expand size={20} key="x" />, 'video'],
  ['video', 'AI video', 'Describe a shot, get a clip', <Clapperboard size={20} key="v" />, 'video'],
  ['bg', 'Remove background', 'Keep the person, drop the rest', <Wand2 size={20} key="a" />, 'video'],
  ['chroma', 'Chroma key', 'Remove a green or blue screen', <Crop size={20} key="b" />, 'video'],
  ['upscale', 'Upscale', 'Twice the size, sharper detail', <ZoomIn size={20} key="c" />, 'video'],
  ['reframe', 'Auto reframe', 'New shape, subject kept in view', <Crop size={20} key="d" />, 'video'],
  ['beats', 'Cut to the beat', 'Move every cut onto the music', <Activity size={20} key="e" />, 'audio'],
  ['separate', 'Voice and music apart', 'Split a voice from its music', <AudioLines size={20} key="f" />, 'audio'],
  ['clean', 'Clean voice', 'Remove hum, hiss and noise', <AudioLines size={20} key="g" />, 'voice'],
  ['tts', 'Text to speech', 'Read your text aloud', <Speech size={20} key="h" />, 'voice'],
  ['match', 'Color match', 'Same colors as another clip', <Palette size={20} key="i" />, 'video'],
  ['flicker', 'Remove flicker', 'Steady light, no flashing', <Zap size={20} key="j" />, 'video'],
  ['mblur', 'Motion blur', 'Smooth blur on movement', <Wind size={20} key="k" />, 'video'],
  ['retouch', 'Face & body', 'Smooth skin, slim face or body', <ScanFace size={20} key="l" />, 'video'],
]
/** Said on a phone in place of a tool that only a PC can run. */
const NeedsPc = ({ what }: { what: string }) => <div className="rounded-lg border border-[var(--nle-line)] bg-[var(--nle-card)] p-3 text-[12px] text-[var(--nle-t2)] leading-snug">{what} needs Fulato Studio on a PC: it uses an AI model or files that are too big for a phone. Connect your PC in Settings to use it.</div>
/** AI tools as a tile grid by category; a tile opens that tool. */
export function AiPane(props: LeftProps) {
  const [cat, setCat] = useState('all')
  const [open, setOpen] = useState(takeWant)
  useEffect(() => { const f = (e: Event) => { takeWant(); setCat('all'); setOpen((e as CustomEvent).detail) }; window.addEventListener('nle-ai-open', f); return () => window.removeEventListener('nle-ai-open', f) }, [])
  const [fav, star] = useFav('ai')
  const phone = phoneOnly(), TOOLS = AI_TOOLS.filter(([k]) => !phone || !PC_AI.includes(k))
  const shown = TOOLS.filter(([k, , , , c]) => cat === 'all' || (cat === 'fav' ? fav.includes(k) : c === cat))
  const tool = AI_TOOLS.find(([k]) => k === open)
  const running = props.ai?.status === 'running' && props.ai?.tool !== 'captions'
  useEffect(() => { if (running && props.ai?.tool && AI_TOOLS.some(([k]) => k === props.ai!.tool)) setOpen(props.ai.tool) }, [running])
  const cats: [string, React.ReactNode, number?][] = [['all', 'All', TOOLS.length], ['fav', 'Favorites', fav.length], ['video', 'Video'], ['audio', 'Audio'], ['voice', 'Voice']]
  return <CatPanel label="AI tools" cat={cat} setCat={(k) => { setCat(k); setOpen('') }} cats={cats}>
    {tool ? <div className="space-y-2.5">
      <button className="flex items-center gap-1 text-[12px] text-[var(--nle-t2)] hover:text-[var(--nle-t1)]" onClick={() => setOpen('')}><ChevronLeft size={14} />All AI tools</button>
      {phone && PC_AI.includes(open) ? <NeedsPc what={tool[1]} /> : ['bg', 'chroma'].includes(open) ? <AiLauncher onOpen={props.onOpenCut} only={open} />
        : ['upscale', 'separate', 'tts', 'remove', 'expand', 'video'].includes(open) ? <AiStudio busy={props.busy} onAi={props.onAi} media={props.media} only={open} p={props.p} sel={props.sel} at={props.at} setMedia={props.setMedia} onAdd={props.onAdd} />
        : ['match', 'flicker', 'mblur', 'retouch'].includes(open) ? <FixTools only={open} p={props.p} media={props.media} sel={props.sel} at={props.at} busy={props.busy} onFix={props.onFix} onMatch={props.onMatch} />
          : <SmartTools {...props} part="ai" pick={open} />}
    </div> : <>
      <div className="text-[11px] text-[var(--nle-t3)] mb-2">{phone ? 'Everything here runs on this phone. AI remove, AI expand, AI video, upscale, and voice and music apart need Fulato Studio on a PC.' : `Everything runs on ${here()}.`}</div>
      {!shown.length ? <div className="text-[12px] text-[var(--nle-t3)] py-6 text-center">{say('Click', 'Tap')} the ☆ on a tool to keep it here.</div>
        : <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-1.5 gap-y-2">{shown.map(([k, l, note, ic]) => (
          <div key={k} className="nle-lib">
            <button className="nle-lib-art nle-aitile" title={note} onClick={() => setOpen(k)}>{ic}<span>{note}</span></button>
            <button className="nle-lib-star" aria-pressed={fav.includes(k)} title={fav.includes(k) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => star(k)}><Star size={11} fill={fav.includes(k) ? 'currentColor' : 'none'} /></button>
            <div className="nle-lib-name">{l}</div>
          </div>))}</div>}
    </>}
  </CatPanel>
}
/** Color match, remove flicker, motion blur and face retouch, on the selected clip (or the clip under the playhead). */
function FixTools({ only, p, media, sel, at, busy, onFix, onMatch }: {
  only: string; p: Project; media: Record<string, Media>; sel: Sel; at: number; busy: string; onFix: (op: string) => void; onMatch: (ref: string, all: boolean) => void
}) {
  const st = starts(p)
  const c = (sel?.kind === 'clip' ? p.clips.find((y) => y.id === sel.id) : undefined) || p.clips.find((y, k) => at >= st[k] && at < st[k] + clipLen(y))
  const pics = p.clips.filter((y) => ['video', 'image'].includes(media[y.media]?.kind || ''))
  const [ref, setRef] = useState('')
  const [blur, setBlur] = useState<'3' | '5' | '7'>('5')
  const [sm, setSm] = useState(0.5)
  const [br, setBr] = useState(0.3)
  const [where, setWhere] = useState('f')
  const [slim, setSlim] = useState(0)
  const [body, setBody] = useState(0)
  const refC = pics.find((y) => y.id === ref) || pics.find((y) => y.id !== c?.id)
  const name = (y?: Clip) => (y ? `${p.clips.indexOf(y) + 1}. ${media[y.media]?.name || 'Clip'}` : '')
  const fixed = !!c?.orig
  const card = (icon: React.ReactNode, title: string, note: string, body: React.ReactNode) => (
    <div className="fx-progress !gap-2">
      <div className="flex items-center gap-2 font-semibold">{icon}{title}</div>
      <div className="text-[12px] text-[var(--nle-t2)] leading-snug">{note}</div>
      <div className="text-[11px] text-[var(--nle-t3)] truncate" title={name(c)}>{c ? `Clip: ${name(c)}` : 'Select a clip on the timeline (or move the playhead onto one).'}</div>
      {body}
      {fixed && only !== 'match' && <button className="text-[11px] text-[var(--nle-acc-hi)] hover:underline self-start" disabled={!!busy} onClick={() => onFix('off')}>Back to the original clip</button>}
    </div>)
  const ic = 'text-[var(--nle-acc-hi)]'
  if (only === 'match') return card(<Palette size={15} className={ic} />, 'Color match', 'Gives a clip the colors and brightness of another clip, so shots from different cameras fit together. It comes in as a normal grade: change it in Color, or undo it.',
    pics.length < 2 ? <div className="text-[11px] text-[var(--nle-t3)]">Add at least two video or picture clips.</div> : <>
      <label className="text-[11px] text-[var(--nle-t2)]">Look like
        <select className="field !h-8 !text-xs w-full mt-1" value={refC?.id || ''} onChange={(e) => setRef(e.target.value)} aria-label="Reference clip">
          {pics.map((y) => <option key={y.id} value={y.id}>{name(y)}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-1.5">
        <button className="hud-btn justify-center !h-8" disabled={!!busy || !c || !refC || c.id === refC.id} onClick={() => refC && onMatch(refC.id, false)}>This clip</button>
        <button className="hud-btn justify-center !h-8" disabled={!!busy || !refC} onClick={() => refC && onMatch(refC.id, true)}>Every clip</button>
      </div></>)
  if (only === 'flicker') return card(<Zap size={15} className={ic} />, 'Remove flicker', 'Evens out the light from frame to frame: flickering lamps and screens, and time-lapses that pulse. Makes a new copy; the original is kept.',
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !c} onClick={() => onFix('deflicker')}>Remove flicker</button>)
  if (only === 'mblur') return card(<Wind size={15} className={ic} />, 'Motion blur', 'Blends each frame with the ones next to it, so fast movement and quick pans look smooth, like a film camera. Still parts stay sharp.', <>
    <Seg label="Strength" value={blur} set={setBlur} items={[['3', 'Light'], ['5', 'Medium'], ['7', 'Strong']]} />
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !c} onClick={() => onFix(`mblur-${blur}`)}>Add motion blur</button></>)
  const pc = (v: number) => Math.round(v * 100)
  return card(<ScanFace size={15} className={ic} />, 'Face and body retouch', 'Finds faces and people in every frame and smooths skin, brightens faces and can slim the face or body, keeping eyes, hair and edges sharp. Works on videos and pictures; the original is kept.', <>
    <Seg label="Smooth" value={where} set={setWhere} items={[['f', 'Faces'], ['s', 'Face + body'], ['c', 'All skin tones']]} />
    <Slider label="Smooth skin" value={sm} min={0} max={1} step={0.05} unit="%" onChange={setSm} onCommit={() => {}} />
    <Slider label="Brighten face" value={br} min={0} max={1} step={0.05} unit="%" onChange={setBr} onCommit={() => {}} />
    <Slider label="Slim face" value={slim} min={0} max={1} step={0.05} unit="%" onChange={setSlim} onCommit={() => {}} />
    <Slider label="Slim body" value={body} min={0} max={1} step={0.05} unit="%" onChange={setBody} onCommit={() => {}} />
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !c || (!sm && !br && !slim && !body)} onClick={() => onFix(`retouch-${pc(sm)}-${pc(br)}-${where}-${pc(slim)}-${pc(body)}`)}>Retouch</button></>)
}
function AiLauncher({ onOpen, only }: { onOpen: () => void; only?: string }) {
  return (
    <div className="space-y-2">
      {(!only || only === 'bg') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Wand2 size={15} className="text-[var(--nle-acc-hi)]" />Remove background</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Keeps the person or object and makes the rest see-through, on {here()}.</div>
        <ModelCard />
        <button className="hud-btn justify-center !h-8" onClick={onOpen}>{say('Open in inspector', 'Open in Edit')}</button>
      </div>}
      {(!only || only === 'chroma') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Crop size={15} className="text-[var(--nle-acc-hi)]" />Chroma key</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Removes a green or blue screen behind the subject.</div>
        <button className="hud-btn justify-center !h-8" onClick={onOpen}>{say('Open in inspector', 'Open in Edit')}</button>
      </div>}
    </div>
  )
}
type BgModel = { installed: boolean; libs: boolean; gpu: boolean; size_bytes: number; downloading: boolean; done_bytes: number; error: string }
/** Auto remove background: downloads the free on-device model on request, then cuts the clip out. */
function useBgModel() {
  const [st, setSt] = useState<BgModel | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let live = true, timer = 0
    const poll = async () => {
      try { const s: BgModel = await api('/api/video/studio/cutout'); if (!live) return; setSt(s); if (s.downloading) timer = window.setTimeout(poll, 1000) } catch { /* engine offline */ }
    }
    poll(); return () => { live = false; clearTimeout(timer) }
  }, [st?.downloading])
  const get = async () => {
    setMsg('')
    try { const r = await post('/api/video/studio/cutout/install', {}); if (r?.error) setMsg(r.error); else setSt(r) } catch (e: any) { setMsg(e?.message || 'Could not start the download.') }
  }
  return { st, msg, get, mb: Math.round((st?.size_bytes || 177_727_234) / 1048576), ready: !!st?.installed }
}
/** Model status for Remove background: ready, downloading with progress, or a download button. */
function ModelCard() {
  const { st, msg, get, mb, ready } = useBgModel()
  if (!st) return null
  const pct = st.size_bytes ? (st.done_bytes / st.size_bytes) * 100 : 0
  return <>
    {ready ? <div className="flex items-center gap-1.5 text-[12px] text-emerald-300"><CircleCheck size={13} />Model ready on {here()}{st.gpu ? ' · graphics card' : ''}</div>
      : st.downloading ? <Progress title="Downloading AI model" pct={pct} note={`${Math.round(st.done_bytes / 1048576)} of ${mb} MB`} />
        : <button className="hud-btn justify-center !h-8" onClick={get} disabled={!st.libs}><Download size={14} />Download free model ({mb} MB)</button>}
    {(msg || st.error) && <div className="text-[11px] text-rose-300">{msg || st.error}</div>}
    {!st.libs && !ready && <div className="text-[11px] text-[var(--nle-t3)]">The AI libraries it needs are missing on {here()}.</div>}
  </>
}
export function AutoBg({ c, media, busy, onCut }: { c?: Clip; media: Record<string, Media>; busy: string; onCut: (c: Clip, on: boolean, main?: boolean) => void }) {
  const { st, mb, ready } = useBgModel()
  const m = c ? media[c.media] : undefined, on = isCut(m)
  return (
    <div className="space-y-2">
      <Switch on={on} disabled={!ready || !c || (!!busy && !on) || (!on && m?.kind === 'audio')} set={(v) => c && onCut(c, v)} label="Auto remove background"
        note={!ready ? `Free AI model that runs on ${here()} (${phoneOnly() ? 'U²-Netp, Apache-2.0' : 'BiRefNet-lite, MIT'} licence, ${mb} MB). Download it once to use it.`
          : !c ? 'Select a clip on the timeline first.'
            : `Keeps the person or object and makes the rest see-through${phoneOnly() ? '. Every 10 seconds of video take about a minute or more; up to 90 seconds at once' : st?.gpu ? '' : ' (no graphics card found, so this is slow)'}. Your file is not changed.`} />
      {on && c?.orig && !phoneOnly() && <Switch on={/\smain cutout\./i.test(m!.name)} disabled={!ready || !!busy} set={(v) => onCut(c, true, v)} label="Only the main person"
        note="Leaves out other people and things, such as a building behind. It goes by the face." />}
      {!ready && st && <ModelCard />}
    </div>
  )
}
