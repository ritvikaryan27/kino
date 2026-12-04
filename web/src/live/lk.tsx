// Shared LiveKit helpers for lane E: tokens, track elements, icons, identity bits.
import { Component, useEffect, useReducer, useRef, type ReactNode } from 'react'
import { RoomEvent, type Room, type Track } from 'livekit-client'
import { post } from '../api'
import type { LiveKitTokenRes } from '../../../shared/protocol'

export const PALETTE = ['#7C6CF0', '#3FA7D6', '#E879A6', '#D4A72C', '#4FD6A5', '#FF8A7D', '#A99CF5', '#F29BC0']

export function colorFor(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return PALETTE[Math.abs(h) % PALETTE.length]
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0][0]).toUpperCase()
}

export function randomId(prefix = 'u'): string {
  const b = crypto.getRandomValues(new Uint8Array(6))
  return prefix + '-' + Array.from(b, (n) => n.toString(36).padStart(2, '0')).join('').slice(0, 10)
}

export const getToken = (path: string, body: Record<string, unknown>) => post<LiveKitTokenRes>(path, body)

/** Re-render whenever the room's participants / tracks / speakers change. */
export function useRoomVersion(room: Room | null): number {
  const [v, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!room) return
    const evs = [
      RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ActiveSpeakersChanged,
      RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
      RoomEvent.ParticipantNameChanged, RoomEvent.AudioPlaybackStatusChanged, RoomEvent.ConnectionStateChanged,
    ] as const
    const on = () => bump()
    evs.forEach((e) => room.on(e, on))
    return () => { evs.forEach((e) => room.off(e, on)) }
  }, [room])
  return v
}

export function TrackVideo({ track, className, mirror }: { track: Track; className?: string; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    track.attach(el)
    return () => { track.detach(el) }
  }, [track])
  return <video ref={ref} className={className} muted playsInline autoPlay style={mirror ? { transform: 'scaleX(-1)' } : undefined} />
}

export function TrackAudio({ track }: { track: Track }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    track.attach(el)
    return () => { track.detach(el) }
  }, [track])
  return <audio ref={ref} autoPlay />
}

/** Renders nothing (and warns) if anything below throws, so a call failure never takes the page down. */
export class Quiet extends Component<{ children: ReactNode; label: string }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(e: unknown) { console.warn(`[nightjar] ${this.props.label} disabled:`, e) }
  render() { return this.state.broken ? null : this.props.children }
}

const svg = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{d}</svg>
)
export const Icon = {
  mic: svg(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>),
  micOff: svg(<><path d="M3 3l18 18" /><path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 10V6a3 3 0 0 0-5.7-1.3" /><path d="M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3" /></>),
  cam: svg(<><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3z" /></>),
  camOff: svg(<><path d="M3 3l18 18" /><path d="M10.5 6H14a2 2 0 0 1 2 2v3.5l5-3.5v10M16 16v0a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2" /></>),
  full: svg(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />),
  copy: svg(<><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>),
  stop: svg(<rect x="6" y="6" width="12" height="12" rx="2" />),
  play: svg(<path d="M7 4l13 8-13 8z" />),
  screen: svg(<><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></>),
  sound: svg(<><path d="M4 10v4h4l5 4V6L8 10z" /><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" /></>),
}
