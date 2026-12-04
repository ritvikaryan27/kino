import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { parseRoomCode } from '../ui/format'
import { IconArrowRight, IconChat, IconClock, IconFile, IconLock, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

export default function Landing() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const [host, setHost] = useState(false)

  useEffect(() => {
    api<{ host: boolean }>('/api/auth').then((r) => setHost(!!r.host)).catch(() => {})
  }, [])

  const go = (e: React.FormEvent) => {
    e.preventDefault()
    const c = parseRoomCode(code)
    if (c) nav(`/r/${c}`)
  }

  return (
    <div className="nj-page nj-landing">
      <div className="nj-beams" aria-hidden="true" />
      <div className="nj-land-wrap">
        <nav aria-label="Primary" className="glass cap nj-land-nav">
          <Link to="/" className="nj-logo"><Logo /><span style={{ fontSize: 21 }}>Nightjar</span></Link>
          <Link to={host ? '/host/library' : '/host'} className="g-btn">
            <IconLock size={16} /> {host ? 'Open library' : 'Host sign in'}
          </Link>
        </nav>

        <main className="nj-land-main">
          <section aria-labelledby="hero-h" className="glass xl nj-land-hero">
            <p className="g-pill"><span className="g-glow" style={{ color: 'var(--mint)' }} />Private screenings for your people</p>
            <h1 id="hero-h" className="nj-land-h1">Movie night, in&nbsp;sync.</h1>
            <p className="nj-land-sub">Original quality. Everyone on the same frame.</p>

            <form className="nj-land-form" onSubmit={go}>
              <label htmlFor="room-code">Room code</label>
              <div className="nj-land-field">
                <div className="nj-land-input">
                  <IconKey />
                  <input
                    id="room-code"
                    type="text"
                    placeholder="FRIDAY-OWL"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={code}
                    onChange={(e) => setCode(e.target.value.includes('/') ? parseRoomCode(e.target.value) : e.target.value.toUpperCase())}
                  />
                </div>
                <button type="submit" className="g-primary nj-land-join" disabled={!parseRoomCode(code)}>
                  Join <IconArrowRight size={18} />
                </button>
              </div>
              <p>Got a link instead? It opens straight into the room.</p>
            </form>
          </section>

          <ul className="nj-land-feats">
            <li className="glass cap"><span style={{ color: '#FFB3AA' }}><IconFile size={17} /></span>Original file, no re-compression</li>
            <li className="glass cap"><span style={{ color: 'var(--mint)' }}><IconClock size={17} /></span>Within 80 ms of each other</li>
            <li className="glass cap"><span style={{ color: 'var(--amber)' }}><IconChat size={17} /></span>Faces, emoji and GIFs beside the movie</li>
          </ul>
        </main>

        <footer className="nj-land-foot">
          <span>Hosts sign in with a PIN</span><span aria-hidden="true">·</span>
          <span>Friends only need the code</span><span aria-hidden="true">·</span>
          <span>Up to 8 people per room</span>
        </footer>
      </div>
    </div>
  )
}

function IconKey() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="15" r="4" /><path d="M11 12l9-9" /><path d="M17 6l2 2" /><path d="M15 8l2 2" />
    </svg>
  )
}
