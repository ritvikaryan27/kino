// Liquid Glass 2D lobby (Direction A, RALobby mockup). Shown when the 3D cinema is skipped / unavailable.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Member } from '../../../shared/protocol'
import type { RoomConn } from '../sync/useRoom'
import type { SavedIdentity } from '../api'
import { AVATARS } from '../cinema/contract'
import QR from '../ui/QR'
import { backdropWord, duotone, fmtDur } from '../ui/format'
import { IconCheck, IconLink, IconPlay, IconShare, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

function inkFor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#14101E'
  const n = parseInt(m[1], 16)
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return l > 0.55 ? '#14101E' : '#fff'
}

function MemberRow({ m, you }: { m: Member; you: boolean }) {
  const state = m.buffering ? 'buffering' : m.ready ? 'ready' : 'joining'
  const pct = Math.max(4, Math.min(100, m.bufferPct || 0))
  const avatar = AVATARS.find((a) => a.id === m.avatar)
  const letter = (m.name[0] || '?').toUpperCase()
  return (
    <li className="nj-lm">
      {state === 'buffering' ? (
        <span aria-hidden="true" className="nj-lm-av" style={{ background: `conic-gradient(var(--amber) 0 ${pct}%, rgba(255,255,255,0.16) ${pct}% 100%)` }}>
          <span style={{ width: 32, height: 32, borderRadius: '50%', background: '#3A2E1A', color: '#FFD08A', display: 'grid', placeItems: 'center', fontSize: 14 }}>{letter}</span>
        </span>
      ) : state === 'joining' ? (
        <span aria-hidden="true" className="nj-lm-av" style={{ border: `1.5px dashed ${m.color}`, background: 'rgba(255,255,255,0.06)', color: m.color }}>{letter}</span>
      ) : (
        <span aria-hidden="true" className="nj-lm-av" style={{ background: m.color, color: inkFor(m.color) }}>{letter}</span>
      )}
      <span className="nj-lm-name">
        <span className="nj-ellipsis">{m.name}</span>
        {m.role === 'host' && <span className="nj-lm-tag">HOST</span>}
        {you && <span className="nj-lm-tag">YOU</span>}
        {(avatar || m.seat) && (
          <span className="nj-lm-sub">{[avatar?.label, m.seat ? `Seat ${m.seat}` : ''].filter(Boolean).join(' · ')}</span>
        )}
      </span>
      {state === 'ready' ? (
        <span className="nj-lm-state" style={{ color: '#7FF0C6' }}>
          <span aria-hidden="true" className="nj-lm-tick"><IconCheck size={12} /></span>Ready
        </span>
      ) : state === 'buffering' ? (
        <span className="nj-lm-state" style={{ color: '#FFC870', fontWeight: 600 }}>Buffering {Math.round(m.bufferPct || 0)}%</span>
      ) : (
        <span className="nj-lm-state">Joining<span className="nj-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></span>
      )}
    </li>
  )
}

export default function RoomLobby2D({ room, code, identity, isHost, onEnter3D }: {
  room: RoomConn; code: string; identity: SavedIdentity; isHost: boolean; onEnter3D: () => void
}) {
  const st = room.state!
  const me = st.members.find((m) => m.id === room.you)
  const host = st.members.find((m) => m.role === 'host')
  const media = st.media
  const title = media?.title || "Tonight's movie"
  const d = duotone(title)
  const words = backdropWord(title)
  const link = `${location.origin}${import.meta.env.BASE_URL}r/${code}`
  const [copied, setCopied] = useState<'link' | 'code' | null>(null)
  const notReady = st.members.filter((m) => m.online && !m.ready)
  const online = st.members.filter((m) => m.online).length
  const audios = media?.audios || []
  const myLang = me?.lang || audios[0]?.lang

  const copy = async (what: 'link' | 'code') => {
    try { await navigator.clipboard.writeText(what === 'link' ? link : code); setCopied(what); setTimeout(() => setCopied(null), 1800) } catch { /* clipboard blocked */ }
  }
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: `Watch ${title} on Kino`, url: link }) } catch { /* cancelled */ } }
    else copy('link')
  }

  return (
    <div className="nj-page tint-emerald">
      <header className="nj-topbar">
        <div className="nj-wrap nj-topbar-in" style={{ maxWidth: 1320 }}>
          <Link to={isHost ? '/host/library' : '/'} className="nj-logo" aria-label={isHost ? 'Back to library' : 'Kino home'}><Logo /><span>Kino</span></Link>
          {isHost && (
            <nav aria-label="Breadcrumb" className="nj-crumbs">
              <Link to="/host/library">Library</Link><span aria-hidden="true">›</span><span aria-current="page">Room lobby</span>
            </nav>
          )}
          <div className="nj-spacer" />
          <div className="nj-codecap">
            <span className="k">CODE</span>
            <span className="v">{code}</span>
            <button type="button" className="g-btn round" style={{ width: 34, minHeight: 34, height: 34 }} aria-label="Copy room code" onClick={() => copy('code')}>
              {copied === 'code' ? <IconCheck size={14} /> : <IconLink size={14} />}
            </button>
          </div>
          <button type="button" className="g-btn" onClick={onEnter3D}>Enter the 3D cinema</button>
        </div>
      </header>

      <main className="nj-l2">
        <section aria-labelledby="stage-h" className="glass nj-l2-stage g-fade" style={{ borderRadius: 36 }}>
          <div className="nj-l2-kick">
            <span className="g-pill coral"><span className="g-glow" />Lobby · waiting to start</span>
            <span className="nj-muted" style={{ fontSize: 14 }}>Room {code}</span>
          </div>
          <h1 id="stage-h" className="nj-l2-h1">{title}{media?.year ? <span> ({media.year})</span> : null}</h1>
          <p className="nj-l2-meta">{[fmtDur(media?.durationSec), 'Original file from HL Cloud', media?.subsLabel ? `${media.subsLabel} subtitles` : ''].filter(Boolean).join(' · ')}</p>

          <div className="nj-l2-row">
            <div role="img" aria-label={`Poster: ${title}`} className="nj-l2-poster" style={{ background: d.bg, color: d.fg }}>
              <div className="ring" style={{ borderColor: d.fg }} />
              <div className="ring2" style={{ borderColor: d.fg }} />
              <div className="kick">{media?.year || 'TONIGHT'}</div>
              <div className="words">
                <div className="w">{words}</div>
                <div className="rule" style={{ background: d.fg }} />
                <div className="foot"><span>{media?.year || ''}</span><span>ROOM {code}</span></div>
              </div>
            </div>

            <div className="nj-l2-side">
              <div className="nj-l2-cam">
                <span aria-hidden="true" style={{ width: 64, height: 64, borderRadius: 999, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 24, color: '#0d0b14', background: me?.color || identity.color }}>{(me?.name || identity.name || '?').trim().charAt(0).toUpperCase()}</span>
                <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>You · {me?.name || identity.name}</div>
                  <div style={{ marginTop: 4, fontSize: 13, color: 'rgba(255,255,255,0.78)' }}>Your camera and mic turn on in your bubble when the movie starts.</div>
                </div>
              </div>

              <div className="g-well nj-l2-settings">
                <div className="nj-l2-set">
                  <span id="ctrl-l" style={{ fontSize: 14, fontWeight: 600 }}>Who can pause and seek</span>
                  <div className="nj-seg" role="radiogroup" aria-labelledby="ctrl-l">
                    <label>
                      <input type="radio" name="controls" checked={st.controls === 'everyone'} disabled={!isHost} onChange={() => room.send({ t: 'controls', mode: 'everyone' })} />
                      <span>Everyone</span>
                    </label>
                    <label>
                      <input type="radio" name="controls" checked={st.controls === 'host'} disabled={!isHost} onChange={() => room.send({ t: 'controls', mode: 'host' })} />
                      <span>Host only</span>
                    </label>
                  </div>
                </div>
                {audios.length > 0 && (
                  <>
                    <div className="nj-l2-hr" />
                    <div className="nj-l2-set">
                      <label htmlFor="aud" style={{ fontSize: 14, fontWeight: 600 }}>Your audio</label>
                      <span className="nj-select">
                        <select id="aud" value={myLang} onChange={(e) => room.send({ t: 'lang', lang: e.target.value })}>
                          {audios.map((a) => <option key={a.lang} value={a.lang}>{a.label}</option>)}
                        </select>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                      </span>
                    </div>
                  </>
                )}
                {!isHost && <p className="nj-muted" style={{ margin: 0, fontSize: 13 }}>The host picks who controls playback.</p>}
              </div>

              <div style={{ flex: '1 1 auto' }} />
              {isHost ? (
                <div>
                  <button type="button" className="g-primary nj-l2-start" aria-describedby="start-note" onClick={() => room.send({ t: 'start' })} disabled={!media}>
                    <span aria-hidden="true" className="ic"><IconPlay size={20} /></span>
                    Start movie
                  </button>
                  <p id="start-note" className="nj-l2-note">
                    3-second countdown for everyone
                    {notReady.length > 0 && <> · {notReady.map((m) => m.name).join(', ')} will catch up while buffering</>}
                  </p>
                </div>
              ) : (
                <div className="nj-wait" role="status">
                  <span className="nj-spin" aria-hidden="true" style={{ width: 22, height: 22 }} />
                  Waiting for {host?.name || 'the host'} to start
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="nj-l2-right">
          <section aria-labelledby="room-h" className="glass g-fade" style={{ padding: '20px 22px' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <h2 id="room-h" className="nj-l2-h2">In the room</h2>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'rgba(255,255,255,0.82)' }}>{online}/8</span>
            </div>
            <ul className="nj-lms">
              {st.members.filter((m) => m.online).map((m) => <MemberRow key={m.id} m={m} you={m.id === room.you} />)}
            </ul>
          </section>

          <section aria-labelledby="qr-h" className="glass g-fade nj-l2-qr">
            <QR text={link} label={`QR code for room ${code}`} />
            <div style={{ minWidth: 0, flex: '1 1 150px' }}>
              <h2 id="qr-h" className="nj-l2-h2" style={{ fontSize: 18 }}>Scan to join on a phone</h2>
              <p className="nj-muted" style={{ margin: '6px 0 12px', fontSize: 14, lineHeight: 1.45 }}>Opens /r/{code}. Faces and chat work on phones too.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="g-btn" onClick={() => copy('link')}>
                  {copied === 'link' ? <IconCheck size={16} /> : <IconLink size={16} />} {copied === 'link' ? 'Copied' : 'Copy link'}
                </button>
                <button type="button" className="g-btn round" aria-label="Share room" onClick={share}><IconShare /></button>
              </div>
            </div>
          </section>

          <button type="button" className="glass nj-l2-3d g-fade" onClick={onEnter3D}>
            <span className="ic" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-5 9 5v6l-9 5-9-5z" /><path d="M3 9l9 5 9-5" /><path d="M12 14v6" /></svg>
            </span>
            <span style={{ flex: 1, textAlign: 'left' }}>
              <span style={{ display: 'block', fontWeight: 600, fontSize: 16 }}>Enter the 3D cinema</span>
              <span style={{ display: 'block', fontSize: 13, color: 'rgba(255,255,255,0.75)', marginTop: 2 }}>Walk in, grab snacks, pick a seat</span>
            </span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </main>
    </div>
  )
}
