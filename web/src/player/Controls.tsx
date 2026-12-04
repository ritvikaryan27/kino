import { useRef, useState } from 'react'
import type { PointerEvent as RPointerEvent, ReactNode } from 'react'
import { Emoji } from '../emoji'
import { fmtTime } from './format'
import { AudioIcon, Back10Icon, BreakIcon, CcIcon, ChatIcon, FullscreenIcon, Fwd10Icon, PauseIcon, PlayIcon, PopcornIcon, SmileIcon, VolumeIcon } from './icons'

export type SyncStatus = 'sync' | 'syncing' | 'offline'
export type PopKind = 'react' | 'audio' | 'break' | null

export interface ScrubMarker { pct: number; h: number; emoji?: string }

export interface ControlsProps {
  /** theatre/idle: the capsule shrinks and turns see-through */
  hidden: boolean
  cur: number
  dur: number
  /** absolute media time (s) the buffer reaches */
  bufferedEnd: number
  markers: ScrubMarker[]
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
  /** overrides the sync pill text (e.g. "Paused · Aman away") */
  statusText?: string
  driftMs: number
  statsOpen: boolean
  onStats: () => void
  onToggleChat?: () => void
  unreadChat: number
  fullscreen: boolean
  onFullscreen: () => void
  /** which popover is open (rendered by the player above the capsule) */
  pop: PopKind
  onPop: (p: PopKind) => void
  /** per-person audio: short label ('EN') when >1 language exists */
  audioLabel?: string
  breakActive: boolean
  /** breaks only work while the film is playing (room phase 'playing') */
  breakAvailable: boolean
  breakLeft?: string
  popcorn: boolean
  onPopcorn: () => void
  /** popover content, anchored inside the capsule */
  children?: ReactNode
}

export default function Controls(p: ControlsProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [scrub, setScrub] = useState<number | null>(null)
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
  const toggle = (k: Exclude<PopKind, null>) => p.onPop(p.pop === k ? null : k)

  return (
    <div className="nj-controls nj-glass" role="toolbar" aria-label="Player controls" data-hidden={p.hidden || undefined} inert={p.hidden || undefined}>
      <span aria-hidden="true" className="nj-spec" />
      {p.children}
      <button className="nj-gbtn nj-gbtn-main" type="button" aria-label={p.playing ? 'Pause' : 'Play'} disabled={locked} title={lockTitle} onClick={p.onPlayPause}>
        {p.playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
      </button>
      <button className="nj-gbtn nj-skip" type="button" aria-label="Back 10 seconds" disabled={locked} title={lockTitle} onClick={() => p.onSeekBy(-10)}><Back10Icon /></button>
      <button className="nj-gbtn nj-skip" type="button" aria-label="Forward 10 seconds" disabled={locked} title={lockTitle} onClick={() => p.onSeekBy(10)}><Fwd10Icon /></button>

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
        <span aria-hidden="true" className="nj-track" />
        <span aria-hidden="true" className="nj-track nj-track-buf" style={{ width: `${bufPct}%` }} />
        <span aria-hidden="true" className="nj-track nj-track-fill" style={{ width: `${pct}%` }} />
        {p.markers.map((m) => (
          <span key={m.pct} aria-hidden="true" className="nj-marker" style={{ left: `${m.pct}%` }}>
            {m.emoji && <span className="nj-marker-ej"><Emoji id={m.emoji} size={16} /></span>}
          </span>
        ))}
        <span aria-hidden="true" className="nj-thumb" style={{ left: `${pct}%` }} />
      </div>
      <span className="nj-time nj-time-end">{fmtTime(p.dur, long)}</span>

      <button className="nj-syncpill" type="button" data-status={p.statusText ? 'note' : p.status} aria-pressed={p.statsOpen} aria-label={(p.statusText ?? pillLabel(p.status, p.driftMs)) + '. Show stats'} onClick={p.onStats}>
        <span aria-hidden="true" className="nj-syncpill-dot" />
        {p.statusText ? <span className="nj-syncpill-txt">{p.statusText}</span> : (
          <>
            {p.status === 'sync' && <>In sync <span className="nj-syncpill-ms">±{Math.abs(Math.round(p.driftMs))} ms</span></>}
            {p.status === 'syncing' && <>Syncing…</>}
            {p.status === 'offline' && <>Reconnecting…</>}
          </>
        )}
      </button>

      {p.audioLabel && (
        <button className="nj-gbtn nj-gbtn-wide nj-opt" type="button" aria-label={`Audio language: ${p.audioLabel}`} aria-haspopup="dialog" aria-expanded={p.pop === 'audio'} onClick={() => toggle('audio')}>
          <AudioIcon size={18} /><span className="nj-gbtn-tag" aria-hidden="true">{p.audioLabel}</span>
        </button>
      )}
      {(p.breakAvailable || p.breakActive) && <button
        className="nj-gbtn nj-gbtn-wide nj-opt" type="button" data-on={p.breakActive || undefined}
        aria-label={p.breakActive ? `Break, active${p.breakLeft ? `: ${p.breakLeft} left` : ''}` : 'Break'} aria-haspopup="dialog" aria-expanded={p.pop === 'break'}
        onClick={() => toggle('break')}
      >
        <BreakIcon size={16} /><span className="nj-gbtn-tag">{p.breakActive && p.breakLeft ? p.breakLeft : 'Break'}</span>
      </button>}
      {p.popcorn && (
        <button className="nj-gbtn nj-opt" type="button" aria-label="Throw popcorn at the screen" title="Throw popcorn" onClick={p.onPopcorn}><PopcornIcon /></button>
      )}
      <div className="nj-vol">
        <button className="nj-gbtn" type="button" aria-label={p.muted ? 'Unmute movie' : 'Mute movie'} aria-pressed={p.muted} onClick={p.onMute}><VolumeIcon level={volLevel} /></button>
        <input className="nj-vol-range" type="range" min={0} max={100} value={p.muted ? 0 : p.volume} aria-label="Movie volume" onChange={(e) => p.onVolume(Number(e.target.value))} />
      </div>
      {p.hasSubs && (
        <button className="nj-gbtn nj-opt" type="button" aria-label="Subtitles" aria-pressed={p.ccOn} data-on={p.ccOn || undefined} onClick={p.onCc}><CcIcon /></button>
      )}
      <button className="nj-gbtn" type="button" aria-label="Reactions" aria-haspopup="dialog" aria-expanded={p.pop === 'react'} onClick={() => toggle('react')}><SmileIcon /></button>
      {p.onToggleChat && (
        <button className="nj-gbtn" type="button" aria-label={chatLabel} onClick={p.onToggleChat}>
          <ChatIcon />
          {p.unreadChat > 0 && <span aria-hidden="true" className="nj-badge">{p.unreadChat > 99 ? '99+' : p.unreadChat}</span>}
        </button>
      )}
      <button className="nj-gbtn" type="button" aria-label={p.fullscreen ? 'Exit full screen' : 'Full screen'} onClick={p.onFullscreen}><FullscreenIcon on={p.fullscreen} /></button>
    </div>
  )
}

function pillLabel(status: SyncStatus, driftMs: number): string {
  if (status === 'sync') return `In sync, within ${Math.abs(Math.round(driftMs))} milliseconds`
  if (status === 'syncing') return 'Syncing'
  return 'Reconnecting'
}
