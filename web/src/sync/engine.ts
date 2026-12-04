// Lane C — the sync engine. Pure decisions only (no DOM), so vitest can pin the behaviour down.
import { SYNC } from '../../../shared/protocol'

/** While the room is paused we only correct the frame when it is visibly off. */
export const PAUSED_SEEK_S = 0.25
/** A hard seek takes time to land; aim this far ahead when playing so we arrive on target. */
export const SEEK_LEAD_S = 0.1
/** Hysteresis: a nudge starts at IGNORE_S and is only released once drift is under this fraction of it. */
export const RELEASE_FRACTION = 0.5
/** Sidecar audio further than this from the video (seconds) is snapped back. */
export const AV_SNAP_S = 0.08
/** below this the sidecar is considered on the lips */
export const AV_NUDGE_S = 0.02

/** -1 = running slow to fall back, +1 = running fast to catch up, 0 = normal speed */
export type Nudge = -1 | 0 | 1

export interface SyncInput {
  /** element.currentTime (s) */
  current: number
  /** targetPos(playback, serverNow) (s) */
  target: number
  /** false while the room is paused or held for a countdown */
  playing: boolean
  /** nudge returned by the previous decision */
  nudge: Nudge
  /** room playback rate (default 1) */
  baseRate?: number
  /** measured seek latency (s); defaults to SEEK_LEAD_S */
  seekLeadS?: number
}

export type SyncAction =
  | { kind: 'none'; rate: number }
  | { kind: 'rate'; rate: number }
  | { kind: 'seek'; to: number; rate: number }

export interface SyncDecision {
  action: SyncAction
  /** carry into the next call */
  nudge: Nudge
  /** current − target (s); + = ahead of the room */
  driftS: number
}

export function decide(i: SyncInput): SyncDecision {
  const base = i.baseRate ?? 1
  const driftS = i.current - i.target
  const abs = Math.abs(driftS)

  if (!i.playing) {
    if (abs > PAUSED_SEEK_S) return { action: { kind: 'seek', to: Math.max(0, i.target), rate: base }, nudge: 0, driftS }
    return { action: { kind: 'none', rate: base }, nudge: 0, driftS }
  }

  if (abs >= SYNC.SEEK_S) {
    const lead = (i.seekLeadS ?? SEEK_LEAD_S) * base
    return { action: { kind: 'seek', to: Math.max(0, i.target + lead), rate: base }, nudge: 0, driftS }
  }

  // ahead of the room → slow down (-1); behind → speed up (+1)
  const want: Nudge = driftS > 0 ? -1 : 1
  let nudge = i.nudge
  if (nudge !== 0) {
    // release once well inside the dead band, or the moment we cross the target
    if (abs < SYNC.IGNORE_S * RELEASE_FRACTION || nudge !== want) nudge = 0
  }
  if (nudge === 0 && abs >= SYNC.IGNORE_S) nudge = want

  if (nudge === 0) return { action: { kind: 'none', rate: base }, nudge, driftS }
  return { action: { kind: 'rate', rate: base * (1 + nudge * SYNC.NUDGE) }, nudge, driftS }
}

// ---------- sidecar audio ----------

export interface SlaveInput {
  videoTime: number
  audioTime: number
  videoRate: number
  audioRate: number
  /** true when the picture is not advancing (paused, seeking or starved) */
  videoPaused: boolean
  audioPaused: boolean
}

export interface SlaveAction {
  /** set audio.currentTime to this, or null to leave it */
  seekTo: number | null
  /** set audio.playbackRate to this, or null to leave it */
  rate: number | null
  play: boolean
  pause: boolean
}

/** The audio file is a slave of the VIDEO clock: the picture is what people's eyes are locked to. */
export function slaveAudio(i: SlaveInput): SlaveAction {
  const d = i.videoTime - i.audioTime // + = audio is behind the picture
  const off = Math.abs(d)
  // small steady offsets (20–80 ms) are pulled in with a gentle 2% rate nudge instead of a seek
  const want = off > AV_NUDGE_S && off <= AV_SNAP_S && !i.videoPaused
    ? i.videoRate * (1 + Math.sign(d) * 0.02)
    : i.videoRate
  return {
    seekTo: off > AV_SNAP_S ? i.videoTime : null,
    rate: Math.abs(i.audioRate - want) > 1e-6 ? want : null,
    play: !i.videoPaused && i.audioPaused,
    pause: i.videoPaused && !i.audioPaused,
  }
}

/** Buffered seconds ahead of `t`, given TimeRanges-like [start, end] pairs. */
export function bufferedAhead(ranges: ArrayLike<readonly [number, number]>, t: number): number {
  for (let k = 0; k < ranges.length; k++) {
    const [s, e] = ranges[k]
    if (t >= s - 0.05 && t <= e) return Math.max(0, e - t)
  }
  return 0
}

/** Buffer health for the Waiting screen: seconds ahead out of 5, as 0–100. */
export function bufferPct(aheadS: number): number {
  return Math.max(0, Math.min(100, Math.round((aheadS / 5) * 100)))
}
