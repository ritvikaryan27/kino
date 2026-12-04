// Small face bubbles beside the movie (LiveKit room "nj-<roomCode>").
// Never blocks the movie: any failure (not configured, network, permissions) → render nothing + console.warn.
import { useEffect, useState } from 'react'
import { Room, RoomEvent, Track, type Participant, type RemoteParticipant } from 'livekit-client'
import { Icon, Quiet, TrackAudio, TrackVideo, colorFor, getToken, initials, useRoomVersion } from './lk'
import { usePlayerRoom } from '../sync/playerContext'
import { langShort } from '../player/lang'
import './live.css'

export interface FaceBubblesProps { roomCode: string; identity: string; name: string; color: string; compact?: boolean; publishCamera?: boolean }

const MAX = 8
const TOPIC = 'nj-face'

export default function FaceBubbles(props: FaceBubblesProps) {
  return (
    <Quiet label="face bubbles">
      <FaceBubblesInner {...props} />
    </Quiet>
  )
}

function FaceBubblesInner({ roomCode, identity, name, color, compact, publishCamera }: FaceBubblesProps) {
  const [room, setRoom] = useState<Room | null>(null)

  useEffect(() => {
    if (!roomCode || !identity) return
    let cancelled = false
    const r = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: { width: 320, height: 240, frameRate: 24 } },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      publishDefaults: { simulcast: false, videoEncoding: { maxBitrate: 350_000, maxFramerate: 24 }, dtx: true, red: true },
    })
    ;(async () => {
      try {
        const { url, token } = await getToken('/api/livekit/token', { room: `nj-${roomCode}`, identity, name })
        if (cancelled) return
        await r.connect(url, token)
        if (cancelled) { void r.disconnect(); return }
        setRoom(r)
        await r.localParticipant.setMicrophoneEnabled(true).catch((e) => console.warn('[nightjar] mic unavailable:', e))
        if (publishCamera !== false) {
          await r.localParticipant.setCameraEnabled(true).catch((e) => console.warn('[nightjar] camera unavailable:', e))
        }
      } catch (e) {
        if (!cancelled) { console.warn('[nightjar] face bubbles unavailable:', e); setRoom(null) }
      }
    })()
    return () => { cancelled = true; void r.disconnect() }
  }, [roomCode, identity, name, publishCamera])

  if (!room) return null
  return <FaceList room={room} localColor={color} compact={compact} />
}

/** Bubbles for every participant's camera (not screen shares) + hidden audio for their mics. Reused by Live Share. */
export function FaceList({ room, localColor, compact, label = 'People in the room', exclude }: {
  room: Room; localColor: string; compact?: boolean; label?: string; exclude?: (p: Participant) => boolean
}) {
  useRoomVersion(room)
  // inside the watch room SyncPlayer shares the room state: language chips + "on a break"
  const { state: roomState } = usePlayerRoom()
  const [colors, setColors] = useState<Record<string, string>>({})

  // Share our colour with everyone (and with each newcomer).
  useEffect(() => {
    const payload = new TextEncoder().encode(JSON.stringify({ color: localColor }))
    const send = () => { room.localParticipant.publishData(payload, { reliable: true, topic: TOPIC }).catch(() => {}) }
    const onData = (data: Uint8Array, p?: RemoteParticipant, _k?: unknown, topic?: string) => {
      if (topic !== TOPIC || !p) return
      try {
        const c = JSON.parse(new TextDecoder().decode(data)).color
        if (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c)) setColors((m) => ({ ...m, [p.identity]: c }))
      } catch { /* ignore */ }
    }
    send()
    room.on(RoomEvent.ParticipantConnected, send)
    room.on(RoomEvent.DataReceived, onData)
    return () => { room.off(RoomEvent.ParticipantConnected, send); room.off(RoomEvent.DataReceived, onData) }
  }, [room, localColor])

  const [busy, setBusy] = useState(false)
  const lp = room.localParticipant
  const toggle = async (kind: 'cam' | 'mic') => {
    if (busy) return
    setBusy(true)
    try {
      if (kind === 'cam') await lp.setCameraEnabled(!lp.isCameraEnabled)
      else await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled)
    } catch (e) { console.warn('[nightjar] toggle failed:', e) }
    setBusy(false)
  }

  const remotes = [...room.remoteParticipants.values()].filter((p) => !exclude?.(p))
  remotes.sort((a, b) => (a.joinedAt?.getTime() ?? 0) - (b.joinedAt?.getTime() ?? 0))
  const people: Participant[] = [lp, ...remotes]
  const shown = people.slice(0, MAX)
  const extra = people.length - shown.length

  const audio = [...room.remoteParticipants.values()].flatMap((p) => {
    const t = p.getTrackPublication(Track.Source.Microphone)?.track
    return t ? [<TrackAudio key={p.identity} track={t} />] : []
  })

  return (
    <>
      <ul className={`nj-faces${compact ? ' is-compact' : ''}`} aria-label={label}>
        {shown.map((p) => {
          const local = p === lp
          const color = local ? localColor : colors[p.identity] || colorFor(p.identity)
          const pub = p.getTrackPublication(Track.Source.Camera)
          const cam = pub && !pub.isMuted && pub.track ? pub.track : null
          const micOn = p.isMicrophoneEnabled
          const speaking = p.isSpeaking && micOn
          const who = p.name || p.identity
          const member = roomState?.members.find((m) => m.id === p.identity)
          const lang = member?.online ? langShort(member.lang) : ''
          const away = !!roomState?.break && roomState.break.by === p.identity
          const desc = `${who}${local ? ' (you)' : ''}, ${away ? 'on a break' : speaking ? 'speaking' : micOn ? 'mic on' : 'mic off'}${lang ? `, listening in ${lang}` : ''}`
          return (
            <li key={p.identity} className={`nj-face${speaking ? ' is-speaking' : ''}${local ? ' is-self' : ''}${away ? ' is-away' : ''}`}>
              <span className="nj-face-disc" role="img" aria-label={desc} title={who} style={{ background: color }}>
                {cam ? <TrackVideo track={cam} mirror={local} /> : <span className="nj-face-initial">{initials(who)}</span>}
              </span>
              {away && <span className="nj-face-brb" aria-hidden="true">BRB</span>}
              {lang && <span className="nj-face-lang" aria-hidden="true">{lang}</span>}
              {roomState && <span className="nj-face-name" aria-hidden="true">{local ? 'You' : who}</span>}
              {!micOn && <span className="nj-face-badge" aria-hidden="true">{Icon.micOff}</span>}
              {local && (
                <span className="nj-face-ctrls">
                  <button type="button" disabled={busy} aria-pressed={lp.isCameraEnabled} aria-label={lp.isCameraEnabled ? 'Turn camera off' : 'Turn camera on'} onClick={() => void toggle('cam')}>
                    {lp.isCameraEnabled ? Icon.cam : Icon.camOff}
                  </button>
                  <button type="button" disabled={busy} aria-pressed={lp.isMicrophoneEnabled} aria-label={lp.isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'} onClick={() => void toggle('mic')}>
                    {lp.isMicrophoneEnabled ? Icon.mic : Icon.micOff}
                  </button>
                </span>
              )}
            </li>
          )
        })}
        {extra > 0 && <li className="nj-face nj-face-more" aria-label={`${extra} more`}><span className="nj-face-disc">+{extra}</span></li>}
        {!room.canPlaybackAudio && (
          <li className="nj-face nj-face-sound">
            <button type="button" className="nj-face-disc" aria-label="Turn on voices" onClick={() => void room.startAudio()}>{Icon.sound}</button>
          </li>
        )}
      </ul>
      <div hidden>{audio}</div>
    </>
  )
}
