import { useRef, useState } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import type { ReactionKind } from '../../../shared/protocol'
import { fmtTime } from './format'
import { Back10Icon, CcIcon, ChatIcon, FullscreenIcon, Fwd10Icon, PauseIcon, PlayIcon, REACTIONS, ReactionIcon, VolumeIcon } from './icons'

export type SyncStatus = 'sync' | 'syncing' | 'offline'

export interface ControlsProps {
  hidden: boolean
  cur: number
  dur: number
  /** absolute media time (s) the buffer reaches */
  bufferedEnd: number
  markers: { pct: number; h: number }[]
  playing: boolean
  canControl: boolean
  onPlayPause: () => void
  onSeekBy: (delta: number) => void
  onSeekTo: (pos: number) => void
  volume: number
  muted: boolean
  onVolume: (v: number) => void
  onMute: () => void
  hasSubs: boolean
  ccOn: boolean
  onCc: () => void
  status: SyncStatus
  driftMs: number
  statsOpen: boolean
  onStats: () => void
  onReact: (k: ReactionKind) => void
  onToggleChat?: () => void
  unreadChat: number
  fullscreen: boolean
  onFullscreen: () => void
}

export default function Controls(p: ControlsProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [scrub, setScrub] = useState<number | null>(null)
  const [reactOpen, setReactOpen] = useState(false)
  const long = p.dur >= 3600
  const shown = scrub ?? p.cur
  const pct = p.dur > 0 ? Math.min(100, Math.max(0, (shown / p.dur) * 100)) : 0
  const bufPct = p.dur > 0 ? Math.min(100, Math.max(0, (p.bufferedEnd / p.dur) * 100)) : 0
  const locked = !p.canControl
  const lockTitle = locked ? 'Only the host can control the movie' : undefined

  const posFrom = (e: RPointerEvent) => {
    const el = trackRef.current
    if (!el || p.dur <= 0) return 0
    const r = el.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))) * p.dur
  }
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (locked || p.dur <= 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setScrub(posFrom(e))
  }
  const onMove = (e: RPointerEvent<HTMLDivElement>) => { if (scrub !== null) setScrub(posFrom(e)) }
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    if (scrub === null) return
    const pos = posFrom(e)
    setScrub(null)
    p.onSeekTo(pos)
  }
  const volLevel: 0 | 1 | 2 = p.muted || p.volume === 0 ? 0 : p.volume < 50 ? 1 : 2
  const chatLabel = p.unreadChat > 0 ? `Chat, ${p.unreadChat} unread` : 'Chat'

  return (
    <div className="nj-controls" data-hidden={p.hidden || undefined} inert={p.hidden || undefined}>
      <div className="nj-scrub-row">
        <span className="nj-time">{fmtTime(shown, long)}</span>
        <div
          ref={trackRef}
          className="nj-scrub"
          role="slider"
          tabIndex={0}
          aria-label="Seek"
          aria-disabled={locked || undefined}
          aria-valuemin={0}
          aria-valuemax={Math.round(p.dur)}
          aria-valuenow={Math.round(shown)}
          aria-valuetext={`${fmtTime(shown, long)} of ${fmtTime(p.dur, long)}`}
          title={lockTitle}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => setScrub(null)}
        >
          {p.markers.map((m) => (
            <span key={m.pct} aria-hidden="true" className="nj-marker" style={{ left: `${m.pct}%`, height: m.h }} />
          ))}
          <span aria-hidden="true" className="nj-track" />
          <span aria-hidden="true" className="nj-track nj-track-buf" style={{ width: `${bufPct}%` }} />
          <span aria-hidden="true" className="nj-track nj-track-fill" style={{ width: `${pct}%` }} />
          <span aria-hidden="true" className="nj-thumb" style={{ left: `${pct}%` }} />
        </div>
        <span className="nj-time nj-time-end">{fmtTime(p.dur, long)}</span>
      </div>

      <div className="nj-btn-row">
        <button className="nj-ib" type="button" aria-label={p.playing ? 'Pause' : 'Play'} disabled={locked} title={lockTitle} onClick={p.onPlayPause}>
          {p.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button className="nj-ib nj-skip" type="button" aria-label="Back 10 seconds" disabled={locked} title={lockTitle} onClick={() => p.onSeekBy(-10)}><Back10Icon /></button>
        <button className="nj-ib nj-skip" type="button" aria-label="Forward 10 seconds" disabled={locked} title={lockTitle} onClick={() => p.onSeekBy(10)}><Fwd10Icon /></button>
        <div className="nj-vol">
          <button className="nj-ib" type="button" aria-label={p.muted ? 'Unmute movie' : 'Mute movie'} aria-pressed={p.muted} onClick={p.onMute}><VolumeIcon level={volLevel} /></button>
          <input className="nj-vol-range" type="range" min={0} max={100} value={p.muted ? 0 : p.volume} aria-label="Movie volume" onChange={(e) => p.onVolume(Number(e.target.value))} />
        </div>
        {p.hasSubs && (
          <button className="nj-ib" type="button" aria-label="Subtitles" aria-pressed={p.ccOn} data-on={p.ccOn || undefined} onClick={p.onCc}><CcIcon /></button>
        )}

        <button className="nj-pill" type="button" data-status={p.status} aria-pressed={p.statsOpen} aria-label={pillLabel(p.status, p.driftMs) + '. Show stats'} onClick={p.onStats}>
          <span aria-hidden="true" className="nj-pill-dot" />
          {p.status === 'sync' && <>In sync <span className="nj-mono">±{Math.abs(Math.round(p.driftMs))} ms</span></>}
          {p.status === 'syncing' && <>Syncing…</>}
          {p.status === 'offline' && <>Reconnecting…</>}
        </button>

        <div className="nj-spacer" />

        <div className="nj-reacts" role="group" aria-label="Send a reaction">
          {REACTIONS.map((r) => (
            <button key={r.kind} className="nj-ib" type="button" aria-label={`React: ${r.label}`} onClick={() => p.onReact(r.kind)}><ReactionIcon kind={r.kind} /></button>
          ))}
        </div>
        <div className="nj-react-more">
          <button className="nj-ib" type="button" aria-label="Send a reaction" aria-expanded={reactOpen} onClick={() => setReactOpen((o) => !o)}><ReactionIcon kind="heart" /></button>
          {reactOpen && (
            <div className="nj-react-pop" role="group" aria-label="Reactions">
              {REACTIONS.map((r) => (
                <button key={r.kind} className="nj-ib" type="button" aria-label={`React: ${r.label}`} onClick={() => { p.onReact(r.kind); setReactOpen(false) }}><ReactionIcon kind={r.kind} /></button>
              ))}
            </div>
          )}
        </div>

        {p.onToggleChat && (
          <button className="nj-ib nj-chat-btn" type="button" aria-label={chatLabel} onClick={p.onToggleChat}>
            <ChatIcon />
            {p.unreadChat > 0 && <span aria-hidden="true" className="nj-badge">{p.unreadChat > 99 ? '99+' : p.unreadChat}</span>}
          </button>
        )}
        <button className="nj-ib" type="button" aria-label={p.fullscreen ? 'Exit full screen' : 'Full screen'} onClick={p.onFullscreen}><FullscreenIcon on={p.fullscreen} /></button>
      </div>
    </div>
  )
}

function pillLabel(status: SyncStatus, driftMs: number): string {
  if (status === 'sync') return `In sync, within ${Math.abs(Math.round(driftMs))} milliseconds`
  if (status === 'syncing') return 'Syncing'
  return 'Reconnecting'
}
