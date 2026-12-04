// Viewer for a host's Live Share: full-bleed screen track + tab audio + small faces.
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Room, RoomEvent, Track, type RemoteTrack, type RemoteTrackPublication, type RemoteParticipant } from 'livekit-client'
import { loadIdentity, saveIdentity } from '../api'
import { FaceList } from './FaceBubbles'
import { Icon, PALETTE, Quiet, getToken, randomId } from './lk'
import './live.css'

function viewerId(): string {
  try {
    const k = 'nj_live_id'
    const v = sessionStorage.getItem(k) || randomId('v')
    sessionStorage.setItem(k, v)
    return v
  } catch { return randomId('v') }
}

export default function LiveViewer() {
  const { code = '' } = useParams()
  const [me, setMe] = useState(loadIdentity())
  const [draft, setDraft] = useState('')
  if (!me?.name) {
    return (
      <main className="nj-live-page">
        <form
          className="nj-card nj-narrow"
          onSubmit={(e) => {
            e.preventDefault()
            const name = draft.trim().slice(0, 40)
            if (!name) return
            const v = { name, color: me?.color || PALETTE[Math.floor(Math.random() * PALETTE.length)] }
            saveIdentity(v)
            setMe(v)
          }}
        >
          <h1>Join the live stream</h1>
          <p className="nj-muted">Room {code.toUpperCase()}</p>
          <label htmlFor="nj-live-name" className="nj-small nj-muted">Your name</label>
          <input id="nj-live-name" className="nj-input" autoFocus maxLength={40} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Priya" />
          <button type="submit" className="nj-btn nj-btn-primary" disabled={!draft.trim()}>Join</button>
        </form>
      </main>
    )
  }
  return <Viewer code={code.toUpperCase()} name={me.name} color={me.color} />
}

function Viewer({ code, name, color }: { code: string; name: string; color: string }) {
  const stageRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const [room, setRoom] = useState<Room | null>(null)
  const [state, setState] = useState<'connecting' | 'waiting' | 'playing' | 'error'>('connecting')
  const [errMsg, setErrMsg] = useState('')
  const [blocked, setBlocked] = useState(false)
  const [screen, setScreen] = useState<RemoteTrack | null>(null)
  const [quality, setQuality] = useState('')

  useEffect(() => {
    let cancelled = false
    const r = new Room({ adaptiveStream: false, dynacast: true })
    const sync = () => {
      let vid: RemoteTrack | null = null
      let aud: RemoteTrack | null = null
      r.remoteParticipants.forEach((p) => {
        p.trackPublications.forEach((pub) => {
          if (pub.source === Track.Source.ScreenShare && pub.track) vid = pub.track
          if (pub.source === Track.Source.ScreenShareAudio && pub.track) aud = pub.track
        })
      })
      setScreen(vid)
      if (aud && audioRef.current) (aud as RemoteTrack).attach(audioRef.current)
      setState(vid ? 'playing' : 'waiting')
      if (!r.canPlaybackAudio) setBlocked(true)
    }
    const onSub = (_t: RemoteTrack, _p: RemoteTrackPublication, _pp: RemoteParticipant) => sync()
    r.on(RoomEvent.TrackSubscribed, onSub)
      .on(RoomEvent.TrackUnsubscribed, onSub)
      .on(RoomEvent.ParticipantDisconnected, sync)
      .on(RoomEvent.AudioPlaybackStatusChanged, () => setBlocked(!r.canPlaybackAudio))
      .on(RoomEvent.Disconnected, () => { if (!cancelled) { setState('error'); setErrMsg('Disconnected from the stream.') } })
    ;(async () => {
      try {
        const { url, token } = await getToken('/api/livekit/live-token', { code, identity: viewerId(), name })
        if (cancelled) return
        await r.connect(url, token)
        if (cancelled) { void r.disconnect(); return }
        setRoom(r)
        sync()
      } catch (e) {
        if (cancelled) return
        console.warn('[nightjar] live viewer failed:', e)
        const st = (e as { status?: number })?.status
        setErrMsg(st === 400 ? 'That Live Share link is not valid.' : st === 503 ? 'Live Share is not set up yet.' : 'Could not reach the stream. Check your connection and reload.')
        setState('error')
      }
    })()
    return () => { cancelled = true; void r.disconnect() }
  }, [code, name])

  // Attach the screen track; detect autoplay blocking.
  useEffect(() => {
    const el = videoRef.current
    if (!screen || !el) return
    screen.attach(el)
    el.play().catch(() => setBlocked(true))
    return () => { screen.detach(el) }
  }, [screen])

  // Received quality pill.
  useEffect(() => {
    if (!screen) { setQuality(''); return }
    const id = setInterval(async () => {
      const rep = await screen.getRTCStatsReport().catch(() => undefined)
      rep?.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'video' && s.frameHeight) setQuality(`${s.frameHeight}p${Math.round(s.framesPerSecond || 0)}`)
      })
    }, 2000)
    return () => clearInterval(id)
  }, [screen])

  const unblock = async () => {
    try { await room?.startAudio() } catch { /* ignore */ }
    try { await videoRef.current?.play() } catch { /* ignore */ }
    try { await audioRef.current?.play() } catch { /* ignore */ }
    setBlocked(false)
  }
  const fullscreen = () => {
    const el = stageRef.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else el.requestFullscreen?.().catch(() => videoRef.current?.requestFullscreen?.())
  }
  return (
    <div className="nj-viewer-stage" ref={stageRef}>
      <video ref={videoRef} className="nj-viewer-video" playsInline autoPlay muted={false} />
      <audio ref={audioRef} autoPlay />
      {state !== 'playing' && (
        <div className="nj-viewer-msg" role="status">
          {state === 'connecting' && <p>Connecting to {code}...</p>}
          {state === 'waiting' && <p>Waiting for the host to start sharing.</p>}
          {state === 'error' && <p>{errMsg}</p>}
        </div>
      )}
      {blocked && state !== 'error' && (
        <button type="button" className="nj-viewer-tap" onClick={() => void unblock()}>
          <span className="nj-viewer-tap-icon">{Icon.play}</span>Tap to start
        </button>
      )}
      <div className="nj-viewer-bar">
        {quality && <span className="nj-chip nj-tabnum" aria-label={`Receiving ${quality}`}>{quality}</span>}
        <button type="button" className="nj-icon-btn" aria-label="Full screen" onClick={fullscreen}>{Icon.full}</button>
      </div>
      {room && (
        <Quiet label="live faces">
          <div className="nj-viewer-faces"><FaceList room={room} localColor={color} compact label="Friends watching" /></div>
        </Quiet>
      )}
    </div>
  )
}
