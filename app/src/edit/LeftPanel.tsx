/** The panel on the left with its tabs. */
import { Music, Type, Sparkles, Captions, Blend, Smile, Wand2, SlidersHorizontal, Film, Layers, Code2, Table2, Clapperboard } from 'lucide-react'
import { useEffect } from 'react'
import { creatorTab, CREATOR_TABS, QuickLook, QuickSound } from '../studio/Creator'
import type { LTab } from './model'
import { LIB_TABS, TextPane } from './library'
import { StickersPane } from './packs'
import type { SmartTools as ST } from './SmartTools'
import { later } from '../later'
import { Templates, FxPane, EffectsPane, TransitionsPane } from './effects'
import { MediaBin } from './MediaBin'
import type { LeftProps } from './AiTools'
import { LayersPane } from './Layers'
import { useScenes } from '../studio/scenes'
import type CodeTabType from '../studio/CodeTab'
import type VarsType from '../studio/Variables'
import type RendersType from '../studio/Renders'

const SmartTools = later<React.ComponentProps<typeof ST>>(() => import('./SmartTools'), 'SmartTools'), AiPane = later<LeftProps>(() => import('./AiTools'), 'AiPane')
const Variables = later<React.ComponentProps<typeof VarsType>>(() => import('../studio/Variables'), 'default'), Renders = later<React.ComponentProps<typeof RendersType>>(() => import('../studio/Renders'), 'default')
const CodeTab = later<React.ComponentProps<typeof CodeTabType>>(() => import('../studio/CodeTab'), 'default')

export const RAIL: [LTab, string, React.ReactNode][] = [
  ['media', 'Media', <Film size={19} key="m" />],
  ['layers', 'Layers', <Layers size={19} key="y" />], ['code', 'Code', <Code2 size={19} key="d" />],
  ['vars', 'Variables', <Table2 size={19} key="v" />], ['renders', 'Renders', <Clapperboard size={19} key="n" />],
  ['audio', 'Audio', <Music size={19} key="a" />], ['text', 'Text', <Type size={19} key="t" />],
  ['captions', 'Captions', <Captions size={19} key="c" />], ['effects', 'Effects', <Sparkles size={19} key="e" />], ['trans', 'Transitions', <Blend size={19} key="r" />],
  ['filters', 'Filters', <SlidersHorizontal size={19} key="f" />], ['stickers', 'Stickers', <Smile size={19} key="s" />], ['cutout', 'AI Tools', <Wand2 size={19} key="x" />],
]
/** What both modes have. */
const BOTH = RAIL.filter(([k]) => ['layers', 'code', 'vars', 'renders'].includes(k))
/** The ones that are of use now: code and variables need a scene. */
export const useBoth = (tab: LTab) => { const scenes = useScenes().length > 0; return BOTH.filter(([k]) => k !== 'vars' && k !== 'code' || scenes || tab === k) }
export function LeftPanel(props: LeftProps & { bare?: boolean; save: () => Promise<void> }) {
  const { tab, setTab } = props
  useEffect(() => { if (props.ai?.status === 'running' && tab !== 'captions' && tab !== 'cutout') setTab(props.ai?.tool === 'captions' ? 'captions' : 'cutout') }, [props.ai?.status])
  const active = tab === 'templates' ? 'filters' : tab === 'smart' ? 'cutout' : tab
  const both = useBoth(tab), wide = tab === 'code' || tab === 'vars' ? 'w-[430px] xl:w-[560px] cd-aside' : 'w-[300px] xl:w-[340px]'
  const extra = tab === 'layers' ? <LayersPane p={props.p} media={props.media} sel={props.sel} setSel={props.setSel} at={props.at} seek={props.seek} commit={props.commit} /> : tab === 'code' ? <CodeTab pid={props.pid || ''} p={props.p} commit={props.commit} sel={props.sel} setSel={props.setSel} seek={props.seek} at={props.at} />
    : tab === 'vars' ? <Variables pid={props.pid || ''} p={props.p} media={props.media} setMedia={props.setMedia!} save={props.save} show={setTab} /> : tab === 'renders' ? <Renders pid={props.pid || ''} setMedia={props.setMedia!} save={props.save} /> : null
  if (props.creator) {
    const on = creatorTab(tab), q = { p: props.p, media: props.media, sel: props.sel, at: props.at, setP: props.setP, commit: props.commit }
    return <div data-library className={props.bare ? 'flex-1 min-h-0 flex' : 'flex gap-2 shrink-0 min-h-0'}>
      {!props.bare && <nav className="nle-rail nle-panel w-[80px] shrink-0 flex flex-col py-1.5 gap-0.5" aria-label="Creator Mode">
        {CREATOR_TABS.map(([k, l, ic, to]) => <button key={k} aria-current={!extra && on === k ? 'page' : undefined} onClick={() => setTab(to)}>{ic}<span>{l}</span></button>)}
        {both.map(([k, l, ic]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{ic}<span>{l}</span></button>)}</nav>}
      <aside className={`flex flex-col min-h-0 overflow-hidden ${props.bare ? 'flex-1 w-full' : `nle-panel ${wide} shrink-0`}`} aria-label={extra ? BOTH.find(([k]) => k === tab)![1] : CREATOR_TABS.find(([k]) => k === on)![1]}>
        {extra ? <div className="nle-lp-body flex-1 min-h-0 overflow-y-auto scroll-thin p-3">{extra}</div> : <>
        {on === 'text' && <div className="cr-seg p-2.5 pb-0"><button className="nle-seg" aria-pressed={tab !== 'captions'} onClick={() => setTab('text')}>Titles</button><button className="nle-seg" aria-pressed={tab === 'captions'} onClick={() => setTab('captions')}>Captions</button></div>}
        <div className={`nle-lp-body flex-1 min-h-0 ${on === 'media' || (on === 'text' && tab !== 'captions') ? 'flex' : 'overflow-y-auto scroll-thin'}`}>
          {on === 'media' ? <MediaBin {...props} onNest={undefined} onMulticam={undefined} /> : on === 'sound' ? <QuickSound {...q} library={<MediaBin key="audio" {...props} only="audio" />} />
            : on === 'look' ? <QuickLook {...q} busy={props.busy} onAuto={props.onAuto} /> : tab === 'captions' ? <div className="flex min-h-full"><SmartTools {...props} part="captions" /></div> : <TextPane p={props.p} commit={props.commit} at={props.at} setSel={props.setSel} />}
        </div></>}</aside></div>
  }
  const title = tab === 'smart' || tab === 'cutout' ? 'AI Tools' : tab === 'templates' ? 'Templates' : RAIL.find(([k]) => k === tab)?.[1]
  return (
    <div data-library className={props.bare ? 'flex-1 min-h-0 flex' : 'flex gap-2 shrink-0 min-h-0'}>
      {!props.bare && <nav className="nle-rail nle-panel w-[80px] shrink-0 flex flex-col py-1.5 gap-0.5 overflow-y-auto scroll-thin" aria-label="Assets">
        {RAIL.map(([k, l, ic]) => (
          <button key={k} aria-current={active === k ? 'page' : undefined} onClick={() => setTab(k)} title={l}>{ic}<span>{l}</span></button>))}
      </nav>}
      <aside className={`flex flex-col min-h-0 overflow-hidden ${props.bare ? 'flex-1 w-full' : `nle-panel ${wide} shrink-0`}`} aria-label={title}>
        <div className={`nle-lp-body flex-1 min-h-0 ${LIB_TABS.includes(tab) ? 'flex' : 'overflow-y-auto scroll-thin p-3'}`}>
          {extra || (tab === 'media' ? <MediaBin {...props} />
            : tab === 'audio' ? <MediaBin key="audio" {...props} only="audio" />
              : tab === 'captions' ? <SmartTools {...props} part="captions" />
                : tab === 'trans' ? <TransitionsPane p={props.p} sel={props.sel} commit={props.commit} setPeek={props.setPeek} />
                  : tab === 'templates' ? <Templates p={props.p} commit={props.commit} />
                    : tab === 'filters' ? <EffectsPane p={props.p} sel={props.sel} commit={props.commit} openTemplates={() => setTab('templates')} setPeek={props.setPeek} />
                      : tab === 'effects' ? <FxPane p={props.p} sel={props.sel} commit={props.commit} setPeek={props.setPeek} at={props.at} setSel={props.setSel} media={props.media} onCut={props.onCut} />
                        : tab === 'text' ? <TextPane p={props.p} commit={props.commit} at={props.at} setSel={props.setSel} />
                          : tab === 'stickers' ? <StickersPane p={props.p} commit={props.commit} at={props.at} setSel={props.setSel} media={props.media} onOverlay={props.onOverlay} setMedia={props.setMedia} />
                            : <AiPane {...props} />)}
        </div>
      </aside>
    </div>
  )
}
