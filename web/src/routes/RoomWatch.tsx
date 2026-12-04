import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { RoomConn } from '../sync/useRoom'
import SyncPlayer from '../player/SyncPlayer'
import FaceBubbles from '../live/FaceBubbles'
import ChatDrawer from '../ui/ChatDrawer'
import { IconStop, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

function useNarrow(q = '(max-width: 700px)'): boolean {
  const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => {
    const mq = matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}

export default function RoomWatch({ room, code, identity }: { room: RoomConn; code: string; identity: { name: string; color: string } }) {
  const st = room.state!
  const narrow = useNarrow()
  const [chatOpen, setChatOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const me = st.members.find((m) => m.id === room.you)
  const isHost = me?.role === 'host'
  const name = me?.name || identity.name
  const color = me?.color || identity.color
  const watching = st.members.filter((m) => m.online).length

  // unread = messages from others newer than the last time chat was visible
  const latest = room.chat.length ? room.chat[room.chat.length - 1].at : 0
  const [seenAt, setSeenAt] = useState(latest)
  const visible = chatOpen || narrow
  useEffect(() => { if (visible) setSeenAt(latest) }, [visible, latest])
  const unread = useMemo(() => room.chat.filter((m) => m.at > seenAt && m.by !== room.you).length, [room.chat, seenAt, room.you])

  const send = (text: string) => room.send({ t: 'chat', text })

  useEffect(() => { if (!confirmEnd) return; const t = setTimeout(() => setConfirmEnd(false), 5000); return () => clearTimeout(t) }, [confirmEnd])

  const faces = room.you ? <FaceBubbles roomCode={code} identity={room.you} name={name} color={color} compact={narrow} /> : null
  const chat = (
    <ChatDrawer
      code={code}
      messages={room.chat}
      events={room.events}
      you={room.you}
      watching={watching}
      onSend={send}
      onClose={narrow ? undefined : () => setChatOpen(false)}
      variant={narrow ? 'inline' : 'overlay'}
    />
  )

  return (
    <div className="nj-watch">
      <header className="nj-watch-bar">
        <Link to={isHost ? '/host/library' : '/'} className="nj-logo" aria-label={isHost ? 'Nightjar library' : 'Nightjar home'}><Logo size={22} /></Link>
        <p className="nj-watch-title">
          <span className="nj-mono">{code}</span>
          {st.media && <><span className="nj-muted"> · </span><span>{st.media.title}</span></>}
        </p>
        <div className="nj-spacer" />
        <span className="nj-muted" style={{ fontSize: 13 }}>{watching} watching</span>
        {isHost && (
          confirmEnd ? (
            <>
              <span style={{ fontSize: 13 }}>End for everyone?</span>
              <button type="button" className="nj-ghost sm" onClick={() => room.send({ t: 'end' })}>Yes, end</button>
              <button type="button" className="nj-ghost sm" onClick={() => setConfirmEnd(false)}>Keep watching</button>
            </>
          ) : (
            <button type="button" className="nj-ghost sm" onClick={() => setConfirmEnd(true)}><IconStop size={14} /> End movie</button>
          )
        )}
      </header>

      {narrow ? (
        <div className="nj-watch-stack">
          <div className="nj-watch-player"><SyncPlayer room={room} unreadChat={0} /></div>
          {faces && <div className="nj-watch-faces">{faces}</div>}
          {chat}
        </div>
      ) : (
        <div className="nj-watch-player">
          <SyncPlayer room={room} onToggleChat={() => setChatOpen((o) => !o)} unreadChat={unread}>
            {faces}
            {chatOpen && chat}
          </SyncPlayer>
        </div>
      )}
    </div>
  )
}
