/** The About window: the studio at the top, and the person who makes it below. */
import { useEffect, useRef } from 'react'
import { ArrowRight, Code2, Globe } from 'lucide-react'
import { APP_VERSION } from '../updater'
import { Btn, Win } from './menu/Win'
import { tr } from './menu/i18n'
import { MAKER, SITE, SOURCE } from './maker'
import './about.css'

const Out = ({ to, cls, children }: { to: string; cls: string; children: React.ReactNode }) => <a className={cls} href={to} target="_blank" rel="noopener noreferrer">{children}</a>

export function About({ arg, close }: { arg?: any; close: () => void }) {
  const me = useRef<HTMLElement>(null)
  useEffect(() => { if (arg === 'maker') me.current?.scrollIntoView({ block: 'start' }) }, [arg])
  return <Win title="About Fulato Studio" close={close} size="is-l" foot={<Btn l="Close" on={close} />}>
    <section className="ab-app">
      <img src="./logo.svg" alt="" width={76} height={76} draggable={false} />
      <div><h2>Fulato Studio</h2><small>{tr('Version')} {APP_VERSION} · {tr('Open source, MIT license')}</small>
        <p>{tr('A free video editor that works on your own PC. No account, no watermark, no upload.')}</p></div>
      <nav><Out to={SITE} cls="fm-btn"><Globe size={14} />fulato.com</Out><Out to={SOURCE} cls="fm-btn"><Code2 size={14} />{tr('Source code')}</Out></nav>
    </section>
    <section className="ab-me" ref={me} aria-labelledby="ab-name">
      <div className="ab-pic"><img src={MAKER.photo} alt={MAKER.name} width={384} height={384} draggable={false} />
        <div><small>{tr("Hello, I'm")}</small><h3 id="ab-name">{MAKER.name}</h3><span>{tr(MAKER.role)}</span></div></div>
      <div className="ab-does"><small>{tr('What I do')}</small>
        <p className="ab-big">{MAKER.headline.map((w) => <span key={w}>{tr(w)} </span>)}</p>
        <ol>{MAKER.does.map(([a, b]) => <li key={a}><b>{tr(a)}</b><span>{tr(b)}</span></li>)}</ol>
        <Out to={MAKER.hire} cls="fm-btn is-main ab-hire">{tr('Hire me')}<ArrowRight size={15} /></Out></div>
    </section>
  </Win>
}
