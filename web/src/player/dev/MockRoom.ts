// Dev harness: a fake RoomConn driven by timers, so the player can be built and looked at
// without the Room Durable Object. Not used by the app; mount it from a throwaway entry:
//
//   const room = useMockRoom({ videoUrl: 'https://…/sample.mp4' })
//   <SyncPlayer room={room} />
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SYNC, targetPos } from '../../../../shared/protocol'
import type { ClientMsg, GifRef, Media, Member, Reaction, ReactionKind, RoomEvent, RoomState } from '../../../../shared/protocol'
import type { RoomConn } from '../../sync/useRoom'

export interface MockOptions {
  videoUrl: string
  audioUrl?: string
  subsUrl?: string
  title?: string
  durationSec?: number
  /** this browser's clock is pretended to be this far behind the server (ms) */
  clockOffsetMs?: number
  /** friends react, stall and leave on their own */
  lively?: boolean
  /** 'host' lets you control; 'guest' with host-only controls shows the locked state */
  role?: 'host' | 'guest'
  /** per-person audio tracks (v2) */
  audios?: Media['audios']
  /** your snack (popcorn shows the throw button) */
  snack?: Member['snack']
  /** friends also send GIF + popcorn reactions */
  gifs?: GifRef[]
}

const FRIENDS: Pick<Member, 'id' | 'name' | 'color'>[] = [
  { id: 'm-rahul', name: 'Rahul', color: '#3FA7D6' },
  { id: 'm-aman', name: 'Aman', color: '#E879A6' },
  { id: 'm-priya', name: 'Priya', color: '#D4A72C' },
]
const KINDS: ReactionKind[] = ['nj_lol', 'fire_scene', 'nj_scream', 'nj_heart', 'plot_twist', 'chefs_kiss', 'laugh']
const YOU = 'm-you'

export function useMockRoom(opts: MockOptions): RoomConn {
  const offset = opts.clockOffsetMs ?? 12
  const serverNow = useCallback(() => Date.now() + offset, [offset])
  const media: Media = useMemo(() => ({
    fileId: 'mock-file', title: opts.title ?? 'Big Buck Bunny', year: 2008, durationSec: opts.durationSec,
    videoUrl: opts.videoUrl, audioUrl: opts.audioUrl, subsUrl: opts.subsUrl, subsLabel: opts.subsUrl ? 'English' : undefined, audios: opts.audios,
  }), [opts.title, opts.durationSec, opts.videoUrl, opts.audioUrl, opts.subsUrl, opts.audios])

  const [state, setState] = useState<RoomState>(() => {
    const now = Date.now() + offset
    const member = (m: Pick<Member, 'id' | 'name' | 'color'>, role: Member['role']): Member =>
      ({ ...m, role, ready: true, buffering: false, bufferPct: 100, driftMs: 0, online: true })
    const youHost = (opts.role ?? 'host') === 'host'
    return {
      code: 'MOCK', createdAt: now, expiresAt: now + SYNC.ROOM_TTL_MS, controls: youHost ? 'everyone' : 'host', phase: 'lobby',
      media, playback: { paused: true, pos: 0, at: now, rate: 1 }, waitingFor: [],
      members: [
        { ...member({ id: YOU, name: 'Sid', color: '#7C6CF0' }, youHost ? 'host' : 'guest'), snack: opts.snack, lang: 'eng' },
        ...FRIENDS.map((f, k) => ({ ...member(f, !youHost && k === 0 ? 'host' : 'guest'), lang: k === 0 ? 'hin' : 'eng' })),
      ],
    }
  })
  const [events, setEvents] = useState<RoomEvent[]>([])
  const [reactions, setReactions] = useState<Reaction[]>([])
  const stateRef = useRef(state)
  stateRef.current = state
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => { timers.current.delete(t); fn() }, ms)
    timers.current.add(t)
  }, [])
  const pushEvent = useCallback((ev: Omit<RoomEvent, 'at'>) => setEvents((e) => [...e, { ...ev, at: serverNow() }].slice(-20)), [serverNow])
  const posNow = useCallback(() => targetPos(stateRef.current.playback, serverNow()), [serverNow])

  useEffect(() => { setState((s) => ({ ...s, media })) }, [media])
  useEffect(() => { const ts = timers.current; return () => ts.forEach(clearTimeout) }, [])

  const send = useCallback((m: ClientMsg) => {
    const now = serverNow()
    const by = { by: YOU, name: 'Sid' }
    switch (m.t) {
      case 'play':
        setState((s) => ({ ...s, phase: 'playing', waitingFor: [], playback: { ...s.playback, paused: false, pos: m.pos, at: now } }))
        pushEvent({ kind: 'play', pos: m.pos, ...by })
        break
      case 'pause':
        setState((s) => ({ ...s, waitingFor: [], playback: { ...s.playback, paused: true, pos: m.pos, at: now } }))
        pushEvent({ kind: 'pause', pos: m.pos, ...by })
        break
      case 'seek':
        setState((s) => ({ ...s, playback: { ...s.playback, pos: m.pos, at: now } }))
        pushEvent({ kind: 'seek', pos: m.pos, ...by })
        break
      case 'start':
        setState((s) => ({ ...s, phase: 'countdown', countdownEndsAt: now + SYNC.COUNTDOWN_MS, playback: { ...s.playback, paused: false, at: now + SYNC.COUNTDOWN_MS } }))
        pushEvent({ kind: 'start', ...by })
        later(() => setState((s) => (s.phase === 'countdown' ? { ...s, phase: 'playing', countdownEndsAt: undefined } : s)), SYNC.COUNTDOWN_MS)
        break
      case 'react':
        setReactions((r) => [...r, { kind: m.kind, gif: m.gif, pos: posNow(), at: now, ...by }])
        break
      case 'lang':
        setState((s) => ({ ...s, members: s.members.map((x) => (x.id === YOU ? { ...x, lang: m.lang } : x)) }))
        pushEvent({ kind: 'lang', detail: m.lang, ...by })
        break
      case 'break': {
        const pos = posNow()
        setState((s) => ({ ...s, break: { by: YOU, name: 'Sid', until: now + m.minutes * 60_000 }, playback: { ...s.playback, paused: true, pos, at: now } }))
        pushEvent({ kind: 'break', detail: String(m.minutes), ...by })
        break
      }
      case 'breakExtend':
        setState((s) => (s.break ? { ...s, break: { ...s.break, until: s.break.until + m.minutes * 60_000 } } : s))
        pushEvent({ kind: 'break', detail: `+${m.minutes}`, ...by })
        break
      case 'breakEnd':
        setState((s) => ({ ...s, break: null, playback: { ...s.playback, paused: false, at: now + 3000 } }))
        pushEvent({ kind: 'breakEnd', ...by })
        break
      case 'drift':
        setState((s) => ({ ...s, members: s.members.map((x) => (x.id === YOU ? { ...x, driftMs: m.ms } : x)) }))
        break
      case 'buffering':
        setState((s) => ({ ...s, members: s.members.map((x) => (x.id === YOU ? { ...x, buffering: m.on, bufferPct: m.pct } : x)) }))
        break
      case 'ready':
        setState((s) => ({ ...s, members: s.members.map((x) => (x.id === YOU ? { ...x, ready: m.ready } : x)) }))
        break
      case 'skipWait':
        setState((s) => {
          const waitingFor = s.waitingFor.filter((id) => id !== m.memberId)
          const resume = s.waitingFor.length > 0 && waitingFor.length === 0
          return { ...s, waitingFor, playback: resume ? { ...s.playback, paused: false, at: now } : s.playback }
        })
        break
      case 'controls':
        setState((s) => ({ ...s, controls: m.mode }))
        break
      case 'end':
        setState((s) => ({ ...s, phase: 'ended', playback: { ...s.playback, paused: true, pos: posNow(), at: now } }))
        break
      default:
        break
    }
  }, [serverNow, pushEvent, posNow, later])

  // friends: jittery drift, the odd reaction, and Aman's wifi giving up now and then
  useEffect(() => {
    if (opts.lively === false) return
    const drift = setInterval(() => {
      setState((s) => ({ ...s, members: s.members.map((x) => (x.id === YOU ? x : { ...x, driftMs: Math.round((Math.random() - 0.5) * 60) })) }))
    }, 2000)
    const react = setInterval(() => {
      const s = stateRef.current
      if (s.playback.paused) return
      const f = FRIENDS[Math.floor(Math.random() * FRIENDS.length)]
      const roll = Math.random()
      const gif = opts.gifs?.length && roll < 0.2 ? opts.gifs[Math.floor(Math.random() * opts.gifs.length)] : undefined
      const kind = gif ? 'gif' : roll < 0.32 ? 'popcorn' : KINDS[Math.floor(Math.random() * KINDS.length)]
      setReactions((r) => [...r, { by: f.id, name: f.name, kind, gif, pos: posNow(), at: serverNow() }])
    }, 4500)
    const stall = setInterval(() => {
      const s = stateRef.current
      if (s.playback.paused || s.waitingFor.length) return
      const pos = posNow()
      const who = FRIENDS[1]
      setState((x) => ({
        ...x, waitingFor: [who.id], playback: { ...x.playback, paused: true, pos, at: serverNow() },
        members: x.members.map((mm) => (mm.id === who.id ? { ...mm, buffering: true, bufferPct: 0 } : mm)),
      }))
      pushEvent({ kind: 'wait', names: [who.name], pos })
      for (let k = 1; k <= 10; k++) {
        later(() => setState((x) => (x.waitingFor.includes(who.id) ? { ...x, members: x.members.map((mm) => (mm.id === who.id ? { ...mm, bufferPct: k * 10 } : mm)) } : x)), k * 600)
      }
      later(() => {
        if (!stateRef.current.waitingFor.includes(who.id)) return
        setState((x) => ({
          ...x, waitingFor: [], playback: { ...x.playback, paused: false, at: serverNow() },
          members: x.members.map((mm) => (mm.id === who.id ? { ...mm, buffering: false, bufferPct: 100 } : mm)),
        }))
        pushEvent({ kind: 'resume' })
      }, 6400)
    }, 25_000)
    return () => { clearInterval(drift); clearInterval(react); clearInterval(stall) }
  }, [opts.lively, opts.gifs, posNow, serverNow, pushEvent, later])

  // dev: let the harness start a friend's break (window.njMockBreak('m-aman', 2))
  useEffect(() => {
    const w = window as unknown as { njMockBreak?: (id: string, min: number) => void }
    w.njMockBreak = (id, min) => {
      const f = FRIENDS.find((x) => x.id === id) ?? FRIENDS[1]
      const now = serverNow()
      setState((s) => ({ ...s, break: { by: f.id, name: f.name, until: now + min * 60_000 }, playback: { ...s.playback, paused: true, pos: targetPos(s.playback, now), at: now } }))
      pushEvent({ kind: 'break', by: f.id, name: f.name, detail: String(min) })
    }
    const r = window as unknown as { njMockReact?: (kind: string, gif?: GifRef) => void }
    r.njMockReact = (kind, gif) => setReactions((x) => [...x, { by: FRIENDS[0].id, name: FRIENDS[0].name, kind, gif, pos: posNow(), at: serverNow() }])
    return () => { delete w.njMockBreak; delete r.njMockReact }
  }, [serverNow, pushEvent, posNow])

  return useMemo(() => ({
    connected: true, error: null, you: YOU, state, chat: [], reactions, events, send, serverNow, clockOffsetMs: offset, positions: new Map(), rttMs: 38,
  }), [state, reactions, events, send, serverNow, offset])
}
