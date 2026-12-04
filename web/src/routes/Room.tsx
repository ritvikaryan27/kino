import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, api, loadIdentity, saveIdentity } from '../api'
import type { Phase } from '../../../shared/protocol'
import { useRoom } from '../sync/useRoom'
import { ErrorPage } from '../ui/ErrorCard'
import { Logo } from '../ui/icons'
import RoomJoin from './RoomJoin'
import RoomLobby from './RoomLobby'
import RoomWatch from './RoomWatch'
import RoomRecap from './RoomRecap'
import '../ui/ui.css'
import './routes.css'

export interface RoomInfo {
  exists: boolean
  title?: string
  year?: number
  phase?: Phase
  /** count or list, depending on the Worker */
  members?: number | unknown[]
  expiresAt?: number
}

export function memberCount(m: RoomInfo['members']): number {
  return typeof m === 'number' ? m : Array.isArray(m) ? m.length : 0
}

export default function Room() {
  const { code: raw = '' } = useParams()
  const code = raw.toUpperCase()
  const [info, setInfo] = useState<RoomInfo | null>(null)
  const [missing, setMissing] = useState(false)
  const [identity, setIdentity] = useState(() => loadIdentity())
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    let alive = true
    api<RoomInfo>(`/api/rooms/${encodeURIComponent(code)}`)
      .then((r) => { if (!alive) return; if (r && r.exists === false) setMissing(true); else setInfo(r) })
      .catch((e) => { if (alive && e instanceof ApiError && e.status === 404) setMissing(true) /* other errors: let the socket decide */ })
    return () => { alive = false }
  }, [code])

  const room = useRoom(code, identity && !missing ? identity : null)

  useEffect(() => {
    if (room.state || !identity) return
    const t = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(t)
  }, [room.state, identity])

  useEffect(() => {
    const t = room.state?.media?.title || info?.title
    document.title = t ? `${t} · Nightjar` : `Room ${code} · Nightjar`
    return () => { document.title = 'Nightjar — movie night, in sync' }
  }, [room.state?.media?.title, info?.title, code])

  if (missing || room.error === 'expired') {
    return (
      <ErrorPage kind="expired" context="Opening a room link" title="This link has expired" body={`Room ${code} doesn't exist any more. Room links last 12 hours — ask the host for a new one.`}>
        <Link to="/" className="nj-btn">Back to start</Link>
      </ErrorPage>
    )
  }
  if (room.error === 'full') {
    return (
      <ErrorPage kind="full" context="Joining a room" title="This room is full" body="Rooms hold 8 people. Ask the host to make space, then try again.">
        <button type="button" className="nj-btn" onClick={() => location.reload()}>Try again</button>
        <Link to="/" className="nj-ghost">Back to start</Link>
      </ErrorPage>
    )
  }

  if (!identity) {
    return <RoomJoin code={code} info={info} onJoin={(id) => { saveIdentity(id); setIdentity(id) }} />
  }

  if (room.error && room.error !== 'expired' && room.error !== 'full' && !room.state) {
    return (
      <ErrorPage kind="generic" context="Joining a room" title="Couldn't join this room" body={room.error === 'forbidden' ? "You don't have access to this room." : 'Something went wrong connecting to the room.'}>
        <button type="button" className="nj-btn" onClick={() => location.reload()}>Try again</button>
        <Link to="/" className="nj-ghost">Back to start</Link>
      </ErrorPage>
    )
  }

  if (!room.state) {
    return (
      <div className="nj-page">
        <header className="nj-wrap" style={{ height: 64, display: 'flex', alignItems: 'center' }}>
          <Link to="/" className="nj-logo" aria-label="Nightjar home"><Logo /><span>Nightjar</span></Link>
        </header>
        <main className="nj-center" style={{ flexDirection: 'column', gap: 18, textAlign: 'center' }} aria-busy="true">
          <div className="nj-spin" aria-hidden="true" />
          <p role="status" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
            Joining {info?.title ? <>{info.title}</> : <>room <span className="nj-mono">{code}</span></>}…
          </p>
          {slow && <p className="nj-muted" style={{ margin: 0 }}>Still connecting. Check your connection — we'll keep trying.</p>}
          <button type="button" className="nj-link" onClick={() => { try { localStorage.removeItem('nj_identity') } catch { /* ignore */ } setIdentity(null) }}>
            Change name or colour
          </button>
        </main>
      </div>
    )
  }

  const phase = room.state.phase
  if (phase === 'ended') return <RoomRecap room={room} code={code} />
  if (phase === 'countdown' || phase === 'playing') return <RoomWatch room={room} code={code} identity={identity} />
  return <RoomLobby room={room} code={code} identity={identity} />
}
