// Sounds for the glass player. During the film only short, quiet cues play (the fx bus is ducked);
// the walk-in ambience fades out as soon as the player mounts.
import { useEffect, useRef } from 'react'
import type { RoomEvent } from '../../../shared/protocol'
import * as sfx from './engine'

export interface PlayerSoundInput {
  you: string | null
  events: RoomEvent[]
  countdown: number | null
  playing: boolean
  breakActive: boolean
  pop: string | null
  unreadChat: number
}

export function usePlayerSound({ you, events, countdown, playing, breakActive, pop, unreadChat }: PlayerSoundInput) {
  useEffect(() => {
    sfx.preload(['pop', 'boing', 'squeak', 'chime', 'thunk', 'count', 'go', 'break_start', 'break_end', 'blip', 'join', 'leave', 'open', 'close'])
    sfx.stopAllLoops(2)
    return () => sfx.setBus('fx', 1, 0.3)
  }, [])

  // the film plays → every effect sits well under it
  useEffect(() => { sfx.setBus('fx', playing ? 0.55 : 1, 0.6) }, [playing])

  // 3 · 2 · 1 ticks, then a "go" chime
  const prevCount = useRef<number | null>(null)
  useEffect(() => {
    const was = prevCount.current
    prevCount.current = countdown
    if (countdown !== null && countdown !== was && countdown <= 5) sfx.play('count', { volume: 0.5, rate: 1 + Math.max(0, 3 - countdown) * 0.06, vary: 0 })
    else if (countdown === null && was !== null) sfx.play('go', { volume: 0.45 })
  }, [countdown])

  const prevBreak = useRef(breakActive)
  useEffect(() => {
    if (breakActive === prevBreak.current) return
    prevBreak.current = breakActive
    sfx.play(breakActive ? 'break_start' : 'break_end', { volume: 0.45 })
  }, [breakActive])

  // friends joining / leaving (never replays history on mount)
  const seenEv = useRef<RoomEvent | null | undefined>(undefined)
  useEffect(() => {
    const last = events[events.length - 1] ?? null
    if (seenEv.current === undefined) { seenEv.current = last; return }
    if (!last || last === seenEv.current) return
    seenEv.current = last
    if (last.by && last.by === you) return
    if (last.kind === 'join') sfx.play('join', { volume: 0.3 })
    else if (last.kind === 'leave') sfx.play('leave', { volume: 0.3, rate: 0.85 })
  }, [events, you])

  // a friend's chat message while the chat isn't showing
  const prevUnread = useRef(unreadChat)
  const lastBlip = useRef(0)
  useEffect(() => {
    const was = prevUnread.current
    prevUnread.current = unreadChat
    if (unreadChat <= was) return
    const now = performance.now()
    if (now - lastBlip.current < 1500) return
    lastBlip.current = now
    sfx.play('blip', { volume: 0.35 })
  }, [unreadChat])

  // reaction tray open / close
  const prevPop = useRef(pop)
  useEffect(() => {
    const was = prevPop.current
    prevPop.current = pop
    if (pop === 'react' && was !== 'react') sfx.play('open', { volume: 0.3 })
    else if (was === 'react' && pop !== 'react') sfx.play('close', { volume: 0.25 })
  }, [pop])
}
