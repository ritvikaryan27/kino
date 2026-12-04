import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { duotone, parseRoomCode } from '../ui/format'
import { IconArrowRight, IconChat, IconClock, IconFile, IconLock, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

const WALL = [
  ['Casino Royale', '2006'], ['The Matrix', '1999'], ['Frankenstein', '2025'], ['Skyfall', '2012'], ['Moana', '2026'],
  ['Coherence', '2013'], ['Jason Bourne', '2016'], ['Goblet of Fire', '2005'], ['Evil Dead Burn', '2026'], ['Soulm8te', '2026'],
  ['Game of Thrones', '8 seasons'], ['Panchayat', 'S05'], ['Animals', '2026'],
]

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
      <div className="nj-wall" aria-hidden="true">
        {Array.from({ length: 32 }, (_, i) => {
          const [t, y] = WALL[(i * 5) % WALL.length]
          const d = duotone(t)
          return (
            <div key={i} style={{ background: d.bg, color: d.fg }}>
              <span>{t}</span>
              <small>{y}</small>
            </div>
          )
        })}
      </div>
      <div className="nj-wall-veil" aria-hidden="true" />

      <div className="nj-wrap" style={{ position: 'relative' }}>
        <header className="nj-land-head">
          <Link to="/" className="nj-logo"><Logo size={30} /><span style={{ fontSize: 22 }}>Nightjar</span></Link>
          <Link to={host ? '/host/library' : '/host'} className="nj-ghost" style={{ background: 'rgba(26,22,38,0.7)', padding: '0 20px' }}>
            <IconLock size={16} /> {host ? 'Open library' : 'Host sign in'}
          </Link>
        </header>

        <main className="nj-land-main">
          <p className="nj-land-pill"><span className="nj-dot mint" />Friends only · nothing to install</p>
          <h1 className="nj-land-h1">Movie night, in sync.</h1>
          <p className="nj-land-sub">Original quality. Everyone on the same frame.</p>

          <form className="nj-land-form" onSubmit={go}>
            <label htmlFor="room-code">Room code</label>
            <div className="nj-land-field">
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
              <button type="submit" className="nj-btn" disabled={!parseRoomCode(code)}>
                Join <IconArrowRight size={20} />
              </button>
            </div>
            <p>Got a link from a friend? Open it and you land straight in the room.</p>
          </form>

          <ul className="nj-land-feats">
            <li><span style={{ color: 'var(--coral-text)' }}><IconFile size={22} /></span>Original file, no re-compression</li>
            <li><span style={{ color: 'var(--mint)' }}><IconClock size={22} /></span>Within 80 ms of each other</li>
            <li><span style={{ color: 'var(--amber)' }}><IconChat size={22} /></span>Faces and chat beside the movie</li>
          </ul>
        </main>
      </div>
    </div>
  )
}
