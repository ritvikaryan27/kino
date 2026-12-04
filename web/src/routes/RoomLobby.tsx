import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Member } from '../../../shared/protocol'
import type { RoomConn } from '../sync/useRoom'
import CamPreview from '../live/CamPreview'
import QR from '../ui/QR'
import { backdropWord, duotone, fmtDur } from '../ui/format'
import { IconCheck, IconLink, IconPlay, IconShare, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

const C = 2 * Math.PI * 23

function MemberRow({ m, you }: { m: Member; you: boolean }) {
  const state = !m.online ? 'joining' : m.buffering ? 'buffering' : m.ready ? 'ready' : 'joining'
  const pct = state === 'ready' ? 100 : state === 'buffering' ? Math.max(4, Math.min(100, m.bufferPct || 0)) : 0
  const ring = state === 'ready' ? 'var(--mint)' : 'var(--amber)'
  return (
    <li className="nj-member">
      <div style={{ position: 'relative', width: 52, height: 52, flex: 'none' }}>
        <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
          <circle cx="26" cy="26" r="23" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
          <circle cx="26" cy="26" r="23" fill="none" stroke={ring} strokeWidth="3" strokeDasharray={`${(pct / 100) * C} ${C}`} strokeLinecap="round" transform="rotate(-90 26 26)" />
        </svg>
        <span className="nj-avatar" style={{ position: 'absolute', left: 7, top: 7, width: 38, height: 38, background: m.color, fontSize: 16 }}>{(m.name[0] || '?').toUpperCase()}</span>
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <p style={{ margin: 0, fontWeight: 600, fontSize: 16 }}>
          {m.name} <span className="nj-muted" style={{ fontWeight: 500, fontSize: 13 }}>{[m.role === 'host' ? 'host' : '', you ? 'you' : ''].filter(Boolean).join(' · ')}</span>
        </p>
        <p style={{ margin: '2px 0 0', fontSize: 13, color: state === 'ready' ? 'var(--mint)' : state === 'buffering' ? 'var(--amber)' : 'var(--muted)' }}>
          {state === 'ready' ? 'Ready' : state === 'buffering' ? `Loading · ${Math.round(m.bufferPct || 0)}%` : 'Joining…'}
        </p>
      </div>
      {state === 'ready' && <span style={{ color: 'var(--mint)' }} aria-hidden="true"><IconCheck /></span>}
    </li>
  )
}

export default function RoomLobby({ room, code, identity }: { room: RoomConn; code: string; identity: { name: string; color: string } }) {
  const st = room.state!
  const me = st.members.find((m) => m.id === room.you)
  const isHost = me?.role === 'host'
  const host = st.members.find((m) => m.role === 'host')
  const media = st.media
  const title = media?.title || 'Tonight\'s movie'
  const d = duotone(title)
  const link = `${location.origin}/r/${code}`
  const [copied, setCopied] = useState(false)
  const notReady = st.members.filter((m) => m.online && !m.ready)

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* clipboard blocked */ }
  }
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: `Watch ${title} on Nightjar`, url: link }) } catch { /* cancelled */ } }
    else copy()
  }

  return (
    <div className="nj-page">
      <header className="nj-topbar">
        <div className="nj-wrap nj-topbar-in" style={{ gap: 16 }}>
          <Link to={isHost ? '/host/library' : '/'} aria-label={isHost ? 'Nightjar library' : 'Nightjar home'} className="nj-logo"><Logo /></Link>
          <span aria-hidden="true" style={{ width: 1, height: 24, background: 'rgba(255,255,255,0.12)' }} />
          <h1 className="nj-lobby-h1">
            <span className="nj-muted">Room</span>
            <span className="nj-display" style={{ fontWeight: 800, fontSize: 20, letterSpacing: '0.04em' }}>{code}</span>
            {media && <><span className="nj-muted">·</span><span style={{ fontWeight: 600 }}>{media.title}{media.year ? ` (${media.year})` : ''}</span></>}
          </h1>
          <div className="nj-spacer" />
          <span className="nj-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14 }}><span className="nj-dot amber" />Waiting to start</span>
          <button type="button" className="nj-ghost" onClick={copy}>
            {copied ? <IconCheck size={16} /> : <IconLink size={16} />} {copied ? 'Copied' : 'Copy link'}
          </button>
          <button type="button" className="nj-ghost" aria-label="Share room" onClick={share} style={{ width: 44, padding: 0 }}><IconShare /></button>
        </div>
      </header>

      <main className="nj-wrap nj-lobby">
        <div className="nj-lobby-main">
          <section aria-label="Now loading" className="nj-lobby-card" style={{ background: d.bg }}>
            <div aria-hidden="true" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: '55%', background: d.deep }} />
            <span aria-hidden="true" className="nj-lobby-word" style={{ color: d.deep, filter: 'brightness(1.15)' }}>{backdropWord(title)}</span>
            <div style={{ position: 'relative', minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: d.fg, opacity: 0.8 }}>Tonight's movie</p>
              <h2 className="nj-lobby-title" style={{ color: d.fg }}>{title}</h2>
              <p style={{ margin: '12px 0 0', fontSize: 15, fontWeight: 500, color: d.fg, opacity: 0.9 }}>
                {[media?.year, fmtDur(media?.durationSec), 'Original quality from HL Cloud', media?.subsLabel ? `${media.subsLabel} subtitles` : ''].filter(Boolean).join(' · ')}
              </p>
            </div>
            <figure className="nj-lobby-cam">
              <CamPreview name={me?.name || identity.name} color={me?.color || identity.color} size={132} />
            </figure>
          </section>

          <section className="nj-card" aria-labelledby="set-h">
            <h2 id="set-h" className="nj-sr">Room settings</h2>
            <fieldset className="nj-fieldset" style={{ maxWidth: 420 }}>
              <legend className="nj-label">Who can play, pause and skip</legend>
              <div className="nj-seg">
                <label>
                  <input type="radio" name="controls" checked={st.controls === 'everyone'} disabled={!isHost} onChange={() => room.send({ t: 'controls', mode: 'everyone' })} />
                  <span>Everyone</span>
                </label>
                <label>
                  <input type="radio" name="controls" checked={st.controls === 'host'} disabled={!isHost} onChange={() => room.send({ t: 'controls', mode: 'host' })} />
                  <span>Host only</span>
                </label>
              </div>
              {!isHost && <p className="nj-muted" style={{ margin: '8px 0 0', fontSize: 13 }}>The host picks this.</p>}
            </fieldset>

            {isHost ? (
              <button type="button" className="nj-btn nj-start" onClick={() => room.send({ t: 'start' })} disabled={!media}>
                <span className="big"><IconPlay size={26} /> Start movie</span>
                <span className="small">3-second countdown for everyone</span>
              </button>
            ) : (
              <div className="nj-wait" role="status">
                <span className="nj-spin" aria-hidden="true" style={{ width: 22, height: 22 }} />
                Waiting for {host?.name || 'the host'} to start
              </div>
            )}
          </section>
        </div>

        <aside className="nj-lobby-side">
          <section className="nj-card" aria-labelledby="ppl-h">
            <h2 id="ppl-h" className="nj-h2" style={{ margin: 0 }}>In the room <span className="nj-muted">· {st.members.filter((m) => m.online).length}/8</span></h2>
            <ul className="nj-members">
              {st.members.map((m) => <MemberRow key={m.id} m={m} you={m.id === room.you} />)}
            </ul>
            {isHost && notReady.length > 0 && (
              <p className="nj-muted" style={{ margin: '14px 0 0', fontSize: 13 }}>
                Start now and {notReady.map((m) => m.name).join(', ')} catch{notReady.length === 1 ? 'es' : ''} up in the countdown, or wait a moment.
              </p>
            )}
          </section>
          <section className="nj-card nj-qr-card" aria-labelledby="qr-h">
            <QR text={link} label={`QR code for room ${code}`} />
            <div style={{ minWidth: 0, flex: '1 1 140px' }}>
              <h2 id="qr-h" className="nj-h2" style={{ margin: 0, fontSize: 18 }}>Scan to join on a phone</h2>
              <p className="nj-muted" style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.45 }}>Opens /r/{code}. Faces and chat work on phones too.</p>
            </div>
          </section>
        </aside>
      </main>
    </div>
  )
}
