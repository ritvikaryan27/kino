// Host: stream a Chrome tab at up to 1440p60 to friends through LiveKit.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AudioPresets, Room, RoomEvent, Track, supportsAV1, type LocalTrackPublication, type VideoCodec } from 'livekit-client'
import { api, post } from '../api'
import { FaceList } from './FaceBubbles'
import { Icon, Quiet, colorFor, getToken, initials, randomId, useRoomVersion } from './lk'
import './live.css'

type PresetId = 'movie' | 'max' | 'saver'
const PRESETS: Record<PresetId, { label: string; sub: string; w: number; h: number; fps: number; bps: number }> = {
  movie: { label: 'Movie', sub: '1080p60', w: 1920, h: 1080, fps: 60, bps: 8_000_000 },
  max: { label: 'Max', sub: '1440p60', w: 2560, h: 1440, fps: 60, bps: 12_000_000 },
  saver: { label: 'Data saver', sub: '720p30', w: 1280, h: 720, fps: 30, bps: 2_500_000 },
}

interface Stats { w: number; h: number; fps: number; mbps: number; codec: string }

export default function LiveSharePage() {
  const [host, setHost] = useState<boolean | null>(null)
  useEffect(() => { api<{ host: boolean }>('/api/auth').then((r) => setHost(!!r.host)).catch(() => setHost(false)) }, [])

  if (host === null) return <main className="nj-live-page"><p className="nj-muted">Checking sign-in...</p></main>
  if (!host) {
    return (
      <main className="nj-live-page">
        <section className="nj-card nj-narrow">
          <h1>Live Share</h1>
          <p className="nj-muted">Only the host can start a Live Share.</p>
          <Link className="nj-btn nj-btn-primary" to="/host">Sign in as host</Link>
        </section>
      </main>
    )
  }
  return <Sharer />
}

function Sharer() {
  const [preset, setPreset] = useState<PresetId>('movie')
  const [room, setRoom] = useState<Room | null>(null)
  const [code, setCode] = useState('')
  const [phase, setPhase] = useState<'idle' | 'starting' | 'live'>('idle')
  const [error, setError] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [spark, setSpark] = useState<number[]>([])
  const [hasAudio, setHasAudio] = useState(false)
  const [copied, setCopied] = useState(false)
  const streamRef = useRef<MediaStream | null>(null)
  const videoPub = useRef<LocalTrackPublication | null>(null)
  const previewRef = useRef<HTMLVideoElement>(null)
  useRoomVersion(room)

  const stop = async () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    videoPub.current = null
    const r = room
    setRoom(null); setPhase('idle'); setStats(null); setSpark([])
    if (r) await r.disconnect().catch(() => {})
  }
  const stopRef = useRef(stop)
  stopRef.current = stop
  useEffect(() => () => { void stopRef.current() }, [])

  const start = async () => {
    setError('')
    setPhase('starting')
    const q = PRESETS[preset]
    let stream: MediaStream
    try {
      // Ask for the tab first, while we still have the click's user activation.
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps, max: q.fps } },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
      } as DisplayMediaStreamOptions)
    } catch (e) {
      setPhase('idle')
      if ((e as Error)?.name !== 'NotAllowedError') setError('Could not start screen capture in this browser.')
      return
    }
    streamRef.current = stream
    const vt = stream.getVideoTracks()[0]
    const at = stream.getAudioTracks()[0]
    vt.contentHint = 'motion'
    vt.addEventListener('ended', () => { void stopRef.current() }) // Chrome's own "Stop sharing" bar
    setHasAudio(!!at)
    if (previewRef.current) previewRef.current.srcObject = new MediaStream([vt])

    const r = new Room({ adaptiveStream: false, dynacast: false })
    try {
      const { code: c } = await post<{ code: string }>('/api/livekit/live', {})
      const { url, token } = await getToken('/api/livekit/live-token', { code: c, identity: randomId('host'), name: 'Host' })
      await r.connect(url, token)
      const enc = { maxBitrate: q.bps, maxFramerate: q.fps }
      const codec: VideoCodec = supportsAV1() ? 'av1' : 'vp9'
      videoPub.current = await r.localParticipant.publishTrack(vt, {
        source: Track.Source.ScreenShare,
        name: 'screen',
        videoCodec: codec,
        backupCodec: { codec: 'h264', encoding: enc },
        videoEncoding: enc,
        screenShareEncoding: enc,
        simulcast: false,
        degradationPreference: 'maintain-framerate',
      })
      if (at) {
        await r.localParticipant.publishTrack(at, {
          source: Track.Source.ScreenShareAudio,
          name: 'screen-audio',
          dtx: false,
          red: false,
          forceStereo: true,
          audioPreset: AudioPresets.musicHighQualityStereo,
        })
      }
      r.on(RoomEvent.Disconnected, () => { void stopRef.current() })
      setCode(c)
      setRoom(r)
      setPhase('live')
    } catch (e) {
      console.warn('[nightjar] live share failed:', e)
      stream.getTracks().forEach((t) => t.stop())
      void r.disconnect()
      streamRef.current = null
      setPhase('idle')
      setError((e as { status?: number })?.status === 503 ? 'LiveKit is not configured on the server yet.' : 'Could not connect to the stream server. Try again.')
    }
  }

  // Re-apply capture constraints + encoder limits when the preset changes mid-stream.
  useEffect(() => {
    const vt = streamRef.current?.getVideoTracks()[0]
    if (!vt || phase !== 'live') return
    const q = PRESETS[preset]
    vt.applyConstraints({ width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps, max: q.fps } }).catch((e) => console.warn('constraints', e))
    const sender = videoPub.current?.track?.sender
    if (sender) {
      const p = sender.getParameters()
      p.encodings?.forEach((en) => { en.maxBitrate = q.bps; en.maxFramerate = q.fps })
      p.degradationPreference = 'maintain-framerate'
      sender.setParameters(p).catch((e) => console.warn('encodings', e))
    }
  }, [preset, phase])

  // Stats HUD from the sender's outbound-rtp, once a second.
  useEffect(() => {
    if (phase !== 'live') return
    let last: { bytes: number; t: number } | null = null
    const id = setInterval(async () => {
      const rep = await videoPub.current?.track?.getRTCStatsReport().catch(() => undefined)
      if (!rep) return
      let w = 0, h = 0, fps = 0, bytes = 0, t = 0, codecId = ''
      rep.forEach((s) => {
        if (s.type === 'outbound-rtp' && s.kind === 'video') {
          bytes += s.bytesSent || 0
          t = s.timestamp
          if ((s.frameWidth || 0) >= w) { w = s.frameWidth || 0; h = s.frameHeight || 0; fps = s.framesPerSecond || 0; codecId = s.codecId || codecId }
        }
      })
      const mime = codecId ? (rep.get(codecId)?.mimeType as string | undefined) : undefined
      const mbps = last && t > last.t ? ((bytes - last.bytes) * 8) / ((t - last.t) / 1000) / 1e6 : 0
      last = { bytes, t }
      setStats({ w, h, fps: Math.round(fps), mbps, codec: (mime || '').replace(/^video\//, '').toUpperCase() })
      setSpark((s) => [...s.slice(-39), mbps])
    }, 1000)
    return () => clearInterval(id)
  }, [phase])

  const link = code ? `${location.origin}${import.meta.env.BASE_URL}live/${code}` : ''
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* ignore */ }
  }
  const viewers = room ? [...room.remoteParticipants.values()] : []
  const q = PRESETS[preset]
  const need = q.bps / 1e6
  const live = phase === 'live'

  return (
    <main className="nj-live-page">
      <section className="nj-card nj-live-status" aria-label="Sharing status">
        <h1>Live Share</h1>
        {live ? <span className="nj-live-badge"><span aria-hidden="true" />LIVE</span> : <span className="nj-muted">Not sharing</span>}
        {live && stats && (
          <span className="nj-muted nj-tabnum">{stats.w}×{stats.h} · {stats.fps} fps · {stats.mbps.toFixed(1)} Mbps{stats.codec ? ` · ${stats.codec}` : ''}</span>
        )}
        {live ? (
          <button type="button" className="nj-btn nj-btn-outline nj-push" onClick={() => void stop()}>{Icon.stop}Stop sharing</button>
        ) : (
          <button type="button" className="nj-btn nj-btn-primary nj-push" disabled={phase === 'starting'} onClick={() => void start()}>
            {Icon.screen}{phase === 'starting' ? 'Starting...' : 'Start Live Share'}
          </button>
        )}
      </section>
      {error && <p className="nj-error" role="alert">{error}</p>}

      <div className="nj-live-grid">
        <section className="nj-live-main" aria-labelledby="preview-h">
          <div className="nj-row-between">
            <h2 id="preview-h">What your friends see</h2>
            <span className="nj-muted nj-small">Preview is muted on your side</span>
          </div>
          <div className="nj-live-preview">
            <video ref={previewRef} muted playsInline autoPlay hidden={!live && phase !== 'starting'} />
            {!live && phase !== 'starting' && (
              <div className="nj-live-empty">
                <p><strong>Share a Chrome tab to send its sound.</strong> Pick the tab with the movie and tick "Also share tab audio".</p>
                <p className="nj-muted nj-small">Sites with DRM (Netflix, Prime Video and similar) show black when shared. That is the site, not Nightjar.</p>
              </div>
            )}
            {live && <span className="nj-chip nj-chip-r nj-tabnum">{stats && stats.h ? `${stats.h}p${stats.fps}` : q.sub}</span>}
            {live && !hasAudio && <span className="nj-chip nj-chip-l">No tab sound: re-share a Chrome tab with audio</span>}
          </div>
          <div className="nj-live-controls">
            <span id="nj-quality" className="nj-muted nj-small">Quality</span>
            <div role="group" aria-labelledby="nj-quality" className="nj-seg">
              {(Object.keys(PRESETS) as PresetId[]).map((id) => (
                <button key={id} type="button" aria-pressed={preset === id} onClick={() => setPreset(id)}>
                  <strong>{PRESETS[id].label}</strong> <span>· {PRESETS[id].sub}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <aside className="nj-live-side" aria-label="Connection and viewers">
          <section className="nj-card" aria-labelledby="up-h">
            <h2 id="up-h">Upload</h2>
            <p>
              Sending <strong className="nj-tabnum">{stats ? stats.mbps.toFixed(1) : '0.0'} Mbps</strong>
              {live && stats && spark.length > 3 && (stats.mbps >= need * 0.6
                ? <> · <span className="nj-ok">OK</span></>
                : <> · <span className="nj-warn">low, try Data saver</span></>)}
            </p>
            <Sparkline data={spark} need={need} />
            <div className="nj-row-between nj-muted nj-small"><span>Last 40 s</span><span>Dashed line: target {need} Mbps</span></div>
          </section>

          <section className="nj-card" aria-labelledby="view-h">
            <h2 id="view-h">{viewers.length} watching</h2>
            <div className="nj-viewers">
              {viewers.map((v) => (
                <span key={v.identity} role="img" aria-label={v.name || v.identity} title={v.name || v.identity} className="nj-viewer" style={{ background: colorFor(v.identity) }}>{initials(v.name || v.identity)}</span>
              ))}
              {!viewers.length && <span className="nj-muted nj-small">{live ? 'Nobody yet. Send the link.' : 'Start sharing to get a link.'}</span>}
            </div>
          </section>

          {live && (
            <section className="nj-card" aria-labelledby="link-h">
              <h2 id="link-h">Room {code}</h2>
              <p className="nj-muted nj-small">Friends who open this link see the stream right away.</p>
              <div className="nj-copy">
                <code>{link}</code>
                <button type="button" className="nj-btn nj-btn-ghost" onClick={() => void copy()} aria-label="Copy link">{Icon.copy}{copied ? 'Copied' : 'Copy'}</button>
              </div>
            </section>
          )}
        </aside>
      </div>

      {room && live && (
        <Quiet label="live faces">
          <div className="nj-live-faces"><FaceList room={room} localColor="#7C6CF0" compact label="Friends on the call" /></div>
        </Quiet>
      )}
    </main>
  )
}

function Sparkline({ data, need }: { data: number[]; need: number }) {
  const max = Math.max(need * 1.4, ...data, 1)
  const bw = 6
  const y = (v: number) => 48 - (v / max) * 46
  return (
    <svg viewBox="0 0 240 48" width="100%" height="56" preserveAspectRatio="none" role="img" aria-label={`Upload over the last ${data.length} seconds`}>
      {data.map((v, i) => <rect key={i} x={240 - (data.length - i) * bw} y={y(v)} width={bw - 2} height={48 - y(v)} fill="var(--mint)" />)}
      <line x1="0" x2="240" y1={y(need)} y2={y(need)} stroke="var(--text)" strokeWidth="1" strokeDasharray="3 3" opacity="0.6" />
    </svg>
  )
}
