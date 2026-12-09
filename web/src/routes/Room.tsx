// /r/:code — v2 room page. ONE useRoom connection for the whole page:
//   intro (3D cinema walk-in, default) → lobby2d (Liquid Glass lobby, "Skip") → player (glass player) → ended (After Credits).
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, api, loadSavedIdentity, saveIdentity, type SavedIdentity } from '../api'
import type { Phase } from '../../../shared/protocol'
import { useRoom, type RoomConn } from '../sync/useRoom'
// the 3D walk-in (three.js) is loaded only when a room needs it
const CinemaIntro = lazy(() => import('../cinema/CinemaIntro'))
import type { Identity } from '../cinema/contract'
import SyncPlayer from '../player/SyncPlayer'
import FaceBubbles from '../live/FaceBubbles'
import DemoFaces from '../live/DemoFaces'
import { PlayerRoomContext } from '../sync/playerContext'
import ChatPanel from '../chat/ChatPanel'
import AfterCredits from '../wrapped/AfterCredits'
import { ErrorPage } from '../ui/ErrorCard'
import { IconStop, Logo } from '../ui/icons'
import RoomJoin from './RoomJoin'
import RoomLobby2D from './RoomLobby2D'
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

type View = 'intro' | 'lobby2d' | 'player'

export function useNarrow(q = '(max-width: 700px)'): boolean {
  const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => {
    const mq = matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}

export default function Room() {
  const { code: raw = '' } = useParams()
  const code = raw.toUpperCase()
  const [info, setInfo] = useState<RoomInfo | null>(null)
  const [missing, setMissing] = useState(false)
  const [authHost, setAuthHost] = useState(false)
  const [identity, setIdentity] = useState<SavedIdentity | null>(() => loadSavedIdentity())
  const [view, setView] = useState<View>('intro')
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    let alive = true
    api<RoomInfo>(`/api/rooms/${encodeURIComponent(code)}`)
      .then((r) => { if (!alive) return; if (r && r.exists === false) setMissing(true); else setInfo(r) })
      .catch((e) => { if (alive && e instanceof ApiError && e.status === 404) setMissing(true) /* other errors: let the socket decide */ })
    api<{ host: boolean }>('/api/auth').then((r) => { if (alive) setAuthHost(!!r.host) }).catch(() => {})
    return () => { alive = false }
  }, [code])

  const room = useRoom(code, identity && !missing ? identity : null)
  const st = room.state
  const me = st?.members.find((m) => m.id === room.you)
  const isHost = me ? me.role === 'host' : authHost
  const phase = st?.phase

  // Tell the room which 3D character we picked (hello in v1 sync doesn't carry it).
  const sentAvatar = useRef<string | null>(null)
  useEffect(() => {
    if (!room.connected || !room.you || !identity?.avatar || !me) return
    if (me.avatar === identity.avatar || sentAvatar.current === `${room.you}:${identity.avatar}`) return
    sentAvatar.current = `${room.you}:${identity.avatar}`
    room.send({ t: 'avatar', avatar: identity.avatar })
  }, [room.connected, room.you, me, identity?.avatar, room])

  // The 2D lobby hands over to the player as soon as the countdown starts.
  useEffect(() => {
    if (view === 'lobby2d' && (phase === 'countdown' || phase === 'playing')) setView('player')
  }, [view, phase])

  useEffect(() => {
    if (st || !identity || view === 'intro') return
    const t = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(t)
  }, [st, identity, view])

  useEffect(() => {
    const t = st?.media?.title || info?.title
    document.title = t ? `${t} · Kino` : `Room ${code} · Kino`
    return () => { document.title = 'Kino — movie night, in sync' }
  }, [st?.media?.title, info?.title, code])

  const pickIdentity = (id: Identity | { name: string; color: string; avatar?: string }) => {
    const v: SavedIdentity = { name: id.name, color: id.color, avatar: id.avatar || 'a1' }
    saveIdentity(v)
    setIdentity(v)
  }

  if (missing || room.error === 'expired') {
    // demo build: rooms live in the host's browser, so "not found" usually means the host's Kino is closed
    if (import.meta.env.VITE_DEMO === '1') {
      return (
        <ErrorPage kind="expired" context="Opening a room link" title="Can't reach this room" body={`Room ${code} only runs while the host has Kino open. Ask the host to open Kino, then try again. Room links last 12 hours.`}>
          <button type="button" className="nj-btn" onClick={() => location.reload()}>Try again</button>
          <Link to="/" className="nj-btn">Back to start</Link>
        </ErrorPage>
      )
    }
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
  if (room.error && !st && identity) {
    return (
      <ErrorPage kind="generic" context="Joining a room" title="Couldn't join this room" body={room.error === 'forbidden' ? "You don't have access to this room." : 'Something went wrong connecting to the room.'}>
        <button type="button" className="nj-btn" onClick={() => location.reload()}>Try again</button>
        <Link to="/" className="nj-ghost">Back to start</Link>
      </ErrorPage>
    )
  }

  // After the credits: ratings + Wrapped, inside a glass page.
  if (phase === 'ended') {
    return (
      <div className="nj-page tint-warm">
        <RoomBar code={code} title={st?.media?.title} isHost={isHost} />
        <main className="nj-wrap g-enter" style={{ paddingTop: 24, paddingBottom: 48, flex: 1 }}>
          <AfterCredits room={room} isHost={isHost} />
        </main>
      </div>
    )
  }

  if (view === 'intro') {
    return (
      <Suspense fallback={<div className="nj-page tint-night" style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh' }}><p className="nj-muted">Opening the cinema doors…</p></div>}>
      <CinemaIntro
        code={code}
        title={st?.media?.title || info?.title || ''}
        identity={identity}
        onIdentity={pickIdentity}
        room={room}
        isHost={isHost}
        onSkip={() => setView('lobby2d')}
        onEnterPlayer={() => setView('player')}
      />
      </Suspense>
    )
  }

  // 2D path without a saved identity: the glass name + colour card.
  if (!identity) {
    return <RoomJoin code={code} info={info} onJoin={pickIdentity} />
  }

  if (!st) {
    return (
      <div className="nj-page tint-night">
        <RoomBar code={code} title={info?.title} isHost={isHost} />
        <main className="nj-center" aria-busy="true">
          <section className="glass dark g-fade" style={{ padding: '36px 40px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, textAlign: 'center', maxWidth: 460 }}>
            <div className="nj-spin" aria-hidden="true" />
            <p role="status" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
              Joining {info?.title ? <>{info.title}</> : <>room <span className="nj-mono">{code}</span></>}…
            </p>
            {slow && <p className="nj-muted" style={{ margin: 0 }}>Still connecting. Check your connection — we'll keep trying.</p>}
            <button type="button" className="g-btn" onClick={() => { try { localStorage.removeItem('nj_identity') } catch { /* ignore */ } setIdentity(null) }}>
              Change name or colour
            </button>
          </section>
        </main>
      </div>
    )
  }

  if (view === 'player' || phase === 'countdown' || phase === 'playing') {
    return <RoomPlayer room={room} code={code} identity={identity} isHost={isHost} />
  }

  return <RoomLobby2D room={room} code={code} identity={identity} isHost={isHost} onEnter3D={() => setView('intro')} />
}

/** Slim glass capsule used above the player / after-credits / loading. */
function RoomBar({ code, title, isHost, children }: { code: string; title?: string; isHost: boolean; children?: React.ReactNode }) {
  return (
    <header className="nj-topbar nj-roombar">
      <div className="nj-wrap nj-topbar-in">
        <Link to={isHost ? '/host/library' : '/'} className="nj-logo" aria-label={isHost ? 'Kino library' : 'Kino home'}><Logo size={32} /></Link>
        <p className="nj-roombar-title">
          <span className="g-pill" style={{ letterSpacing: '0.12em' }}>{code}</span>
          {title && <span className="nj-ellipsis">{title}</span>}
        </p>
        <div className="nj-spacer" />
        {children}
      </div>
    </header>
  )
}

function RoomPlayer({ room, code, identity, isHost }: { room: RoomConn; code: string; identity: SavedIdentity; isHost: boolean }) {
  const st = room.state!
  const narrow = useNarrow()
  const [chatOpen, setChatOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const me = st.members.find((m) => m.id === room.you)
  const name = me?.name || identity.name
  const color = me?.color || identity.color
  const watching = st.members.filter((m) => m.online).length

  // unread = messages from others newer than the last time chat was visible
  const latest = room.chat.length ? room.chat[room.chat.length - 1].at : 0
  const [seenAt, setSeenAt] = useState(latest)
  const visible = chatOpen || narrow
  useEffect(() => { if (visible) setSeenAt(latest) }, [visible, latest])
  const unread = useMemo(() => room.chat.filter((m) => m.at > seenAt && m.by !== room.you).length, [room.chat, seenAt, room.you])

  useEffect(() => { if (!confirmEnd) return; const t = setTimeout(() => setConfirmEnd(false), 5000); return () => clearTimeout(t) }, [confirmEnd])

  const faces = room.you ? (
    <PlayerRoomContext.Provider value={{ state: room.state, you: room.you }}>
      {import.meta.env.VITE_DEMO === '1'
        ? <DemoFaces roomCode={code} identity={room.you} name={name} color={color} compact={narrow} />
        : <FaceBubbles roomCode={code} identity={room.you} name={name} color={color} compact={narrow} />}
    </PlayerRoomContext.Provider>
  ) : null

  return (
    <div className="nj-page tint-night tint-dim nj-watch g-enter">
      <RoomBar code={code} title={st.media?.title} isHost={isHost}>
        <span className="nj-muted nj-watch-count" style={{ fontSize: 13 }}>{watching} watching</span>
        {isHost && (
          confirmEnd ? (
            <>
              <span style={{ fontSize: 13 }}>End for everyone?</span>
              <button type="button" className="g-btn" onClick={() => room.send({ t: 'end' })}>Yes, end</button>
              <button type="button" className="g-btn" onClick={() => setConfirmEnd(false)}>Keep watching</button>
            </>
          ) : (
            <button type="button" className="g-btn" onClick={() => setConfirmEnd(true)}><IconStop size={14} /> End movie</button>
          )
        )}
      </RoomBar>

      {narrow ? (
        <div className="nj-watch-stack">
          <div className="nj-watch-player"><SyncPlayer room={room} unreadChat={0} /></div>
          {faces && <div className="nj-watch-faces glass">{faces}</div>}
          <div className="nj-watch-chat">
            <ChatPanel room={room} open onClose={() => {}} variant="phone" />
          </div>
        </div>
      ) : (
        <div className="nj-watch-player">
          <SyncPlayer room={room} onToggleChat={() => setChatOpen((o) => !o)} unreadChat={unread}>
            {faces}
            <ChatPanel room={room} open={chatOpen} onClose={() => setChatOpen(false)} variant="drawer" />
          </SyncPlayer>
        </div>
      )}
    </div>
  )
}
