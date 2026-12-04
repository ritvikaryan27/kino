import { useState } from 'react'
import CamPreview from '../live/CamPreview'
import { SWATCHES } from '../ui/rooms'
import { IconArrowRight, IconCheck, IconHeadphones, Logo } from '../ui/icons'
import type { RoomInfo } from './Room'
import { memberCount } from './Room'
import '../ui/ui.css'
import './routes.css'

export default function RoomJoin({ code, info, onJoin }: { code: string; info: RoomInfo | null; onJoin: (id: { name: string; color: string }) => void }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(SWATCHES[0].color)
  const n = memberCount(info?.members)
  const trimmed = name.trim().slice(0, 24)

  return (
    <div className="nj-page tint-warm">
      <header className="nj-topbar">
        <div className="nj-wrap nj-topbar-in" style={{ maxWidth: 960, justifyContent: 'space-between' }}>
        <span className="nj-logo"><Logo /><span>Nightjar</span></span>
        <span className="nj-muted" style={{ fontSize: 15 }}>Room <span className="nj-display" style={{ color: 'var(--text)', fontWeight: 800, letterSpacing: '0.04em' }}>{code}</span></span>
        </div>
      </header>
      <main className="nj-center" style={{ alignItems: 'flex-start' }}>
        <section className="nj-card nj-join" aria-labelledby="nj-join-title">
          <h1 id="nj-join-title" className="nj-join-h1">
            {info?.title ? <>You're joining {info.title}{info.year ? <span> ({info.year})</span> : null}</> : <>You're joining room {code}</>}
          </h1>
          {n > 0 && <p className="nj-muted" style={{ margin: '8px 0 0', fontSize: 15 }}>{n} {n === 1 ? 'person is' : 'people are'} already in the room</p>}

          <form
            className="nj-join-grid"
            onSubmit={(e) => { e.preventDefault(); if (trimmed) onJoin({ name: trimmed, color }) }}
          >
            <div className="nj-join-left">
              <div>
                <label htmlFor="nj-name" className="nj-label">Your name</label>
                <input id="nj-name" className="nj-input" type="text" autoComplete="nickname" maxLength={24} placeholder="What friends call you" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              </div>
              <fieldset className="nj-fieldset">
                <legend className="nj-label">Your colour</legend>
                <div className="nj-swatches">
                  {SWATCHES.map((s) => (
                    <button
                      key={s.color}
                      type="button"
                      className="nj-swatch"
                      style={{ background: s.color }}
                      aria-label={s.name + (color === s.color ? ', selected' : '')}
                      aria-pressed={color === s.color}
                      onClick={() => setColor(s.color)}
                    >
                      {color === s.color && <IconCheck size={18} />}
                    </button>
                  ))}
                </div>
                <p className="nj-muted" style={{ margin: '8px 0 0', fontSize: 13 }}>Your bubble and chat name use this colour.</p>
              </fieldset>
              <p className="nj-hint"><IconHeadphones size={20} /> Use headphones so the movie doesn't echo</p>
            </div>
            <div className="nj-join-right">
              <span className="nj-label">Camera preview</span>
              <div className="nj-cam-box">
                <CamPreview name={trimmed || 'You'} color={color} size={220} />
              </div>
              <p className="nj-muted" style={{ margin: 0, fontSize: 13 }}>Only friends in this room see you.</p>
            </div>
            <div className="nj-join-foot">
              <button type="submit" className="nj-btn lg" disabled={!trimmed} style={{ minWidth: 240 }}>
                Join room <IconArrowRight size={20} />
              </button>
              <p className="nj-muted" style={{ margin: 0, fontSize: 14 }}>Joining as a guest · nothing to install</p>
            </div>
          </form>
        </section>
      </main>
    </div>
  )
}
