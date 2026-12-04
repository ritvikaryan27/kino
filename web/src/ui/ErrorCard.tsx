import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconAlert, IconClock, IconCloudOff, IconUsers, IconWave, Logo } from './icons'
import './ui.css'

export type ErrorKind = 'expired' | 'full' | 'cantplay' | 'offline' | 'generic'

const ICONS: Record<ErrorKind, ReactNode> = {
  expired: <IconClock size={22} />,
  full: <IconUsers size={22} />,
  cantplay: <IconWave size={22} />,
  offline: <IconCloudOff size={22} />,
  generic: <IconAlert size={22} />,
}

export interface ErrorCardProps {
  kind?: ErrorKind
  /** small line above the title, e.g. "Opening an old link" */
  context?: string
  title: string
  body?: ReactNode
  /** buttons / links */
  children?: ReactNode
  /** use h1 when the card is the whole page */
  asPage?: boolean
}

export default function ErrorCard({ kind = 'generic', context, title, body, children, asPage }: ErrorCardProps) {
  const H = asPage ? 'h1' : 'h2'
  return (
    <section className="nj-err" role={asPage ? undefined : 'alert'}>
      <div className="nj-err-kicker">
        <span className={`nj-err-icon${kind === 'offline' || kind === 'cantplay' ? ' amber' : ''}`} aria-hidden="true">{ICONS[kind]}</span>
        {context && <span>{context}</span>}
      </div>
      <H className="nj-display">{title}</H>
      {body && <p>{body}</p>}
      {children && <div className="nj-err-actions">{children}</div>}
    </section>
  )
}

/** Full-page frame for an ErrorCard: logo header + centred card. */
export function ErrorPage(props: ErrorCardProps) {
  return (
    <div className="nj-page">
      <header className="nj-topbar">
        <div className="nj-wrap nj-topbar-in" style={{ maxWidth: 1120 }}>
          <Link to="/" className="nj-logo" aria-label="Nightjar home"><Logo /><span>Nightjar</span></Link>
        </div>
      </header>
      <main className="nj-center"><div className="g-fade" style={{ width: '100%', display: 'flex', justifyContent: 'center' }}><ErrorCard asPage {...props} /></div></main>
    </div>
  )
}
