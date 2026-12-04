// Sounds for the 3D walk-in: ambience loops by place, footsteps synced to the walk, doors, cashier, scan, sit, fly.
import { useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { LobbyPos } from '../sync/useRoom'
import { LAYOUT } from '../cinema/world/layout'
import { zoneAt } from '../cinema/flow/nav'
import * as sfx from './engine'
import type { ClipName } from './engine'

const STRIDE = 1.15 // metres per footstep (walk speed 3.4 m/s ≈ the Character's walk-cycle bounce)
const STEPS: Record<'pave' | 'carpet', ClipName[]> = {
  pave: ['step_pave_0', 'step_pave_1', 'step_pave_2'],
  carpet: ['step_carpet_0', 'step_carpet_1', 'step_carpet_2'],
}
const CINEMA_CLIPS: ClipName[] = [...STEPS.pave, ...STEPS.carpet, 'ding', 'tick', 'fwip', 'scan', 'pop', 'crinkle', 'tap', 'thump', 'start', 'open', 'confirm']

interface Pos { x: number; z: number }
export interface CinemaSoundInput {
  me: MutableRefObject<Pos>
  stage: string
  lobbyOpen: boolean
  hallOpen: boolean
  scan: boolean
  positions: Map<string, LobbyPos>
  /** ids of the friends currently drawn in the world */
  others: string[]
}

let lastStep = -1
function step(surface: 'pave' | 'carpet', volume: number, pan: number) {
  const list = STEPS[surface]
  let i = Math.floor(Math.random() * list.length)
  if (i === lastStep) i = (i + 1) % list.length
  lastStep = i
  sfx.play(list[i], { volume, pan, vary: 0.05 })
}

export function useCinemaSound({ me, stage, lobbyOpen, hallOpen, scan, positions, others }: CinemaSoundInput) {
  const live = useRef({ stage, others, positions })
  live.current = { stage, others, positions }

  useEffect(() => { sfx.preload(CINEMA_CLIPS) }, [])

  // ambience + footsteps, every frame
  useEffect(() => {
    let raf = 0
    let last: Pos | null = null
    let acc = 0
    let foot = 1
    let tick = 0
    const friends = new Map<string, { x: number; z: number; acc: number }>()
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const { stage: st, others: ids, positions: pos } = live.current
      if (st === 'pick') return
      const m = me.current
      // my footsteps: one per stride, alternating left/right, pavement outside, carpet inside
      if (last) {
        const d = Math.hypot(m.x - last.x, m.z - last.z)
        if (d > 0.0005 && d < 1) {
          acc += d
          if (acc >= STRIDE) {
            acc -= STRIDE
            foot = -foot
            const z = zoneAt(LAYOUT, m)
            step(z === 'street' || !z ? 'pave' : 'carpet', z === 'street' ? 0.2 : 0.26, foot * 0.12)
          }
        } else if (d === 0) acc = STRIDE * 0.6 // the first step lands soon after starting
      }
      last = { x: m.x, z: m.z }
      // friends' footsteps, quietly, by distance
      for (const id of ids) {
        const p = pos.get(id)
        if (!p) continue
        const f = friends.get(id) ?? { x: p.x, z: p.z, acc: 0 }
        const d = Math.hypot(p.x - f.x, p.z - f.z)
        f.x += (p.x - f.x) * 0.15
        f.z += (p.z - f.z) * 0.15
        if (d > 0.02 && d < 6) {
          f.acc += d * 0.15
          if (f.acc >= STRIDE) {
            f.acc = 0
            const s = sfx.spatial(m.x, m.z, f.x, f.z, 14)
            const z = zoneAt(LAYOUT, f)
            if (s.volume > 0.25 && z === zoneAt(LAYOUT, m)) step(z === 'street' ? 'pave' : 'carpet', 0.12 * s.volume, s.pan)
          }
        }
        friends.set(id, f)
      }
      // loop levels, a few times a second
      if (++tick % 12) return
      const zone = zoneAt(LAYOUT, m)
      const toFacade = Math.max(0, m.z - 6) // metres outside the doors
      const seatedish = st === 'seated' || st === 'toSeat' || st === 'fly'
      sfx.setLoopVolume('street', zone === 'street' ? 0.35 : zone === 'lobby' ? Math.max(0.03, 0.12 - (6 - m.z) * 0.012) : 0.0, 1.2)
      sfx.setLoopVolume('murmur', zone === 'lobby' ? 0.2 : zone === 'street' ? (toFacade < 4 ? 0.07 : 0.03) : seatedish ? 0.015 : 0.05, 1.2)
      const pop = sfx.spatial(m.x, m.z, LAYOUT.snacks.x - 2, LAYOUT.snacks.z, 13)
      sfx.setLoopVolume('popcornMachine', zone === 'lobby' ? 0.03 + 0.35 * pop.volume : 0, 0.6)
      sfx.setLoopVolume('projector', st === 'fly' ? 0.22 : zone === 'hall' ? (seatedish ? 0.08 : 0.04) : 0, st === 'fly' ? 0.8 : 1.5)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [me])

  // loops run while the walk-in is on screen; they fade out when we leave (the movie starts)
  useEffect(() => {
    if (stage === 'pick') return
    sfx.setBus('amb', 1, 0.5)
    sfx.loop('street', 0.35)
    sfx.loop('murmur', 0.05)
    sfx.loop('popcornMachine', 0)
    sfx.loop('projector', 0)
  }, [stage === 'pick']) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => sfx.stopAllLoops(1.5), [])

  // doors slide open (positioned)
  useEffect(() => {
    if (!lobbyOpen) return
    const d = LAYOUT.doors[0].at
    const s = sfx.spatial(me.current.x, me.current.z, d.x, d.z, 18)
    sfx.play('door', { volume: 0.25 + 0.5 * s.volume, pan: s.pan })
  }, [lobbyOpen, me])
  useEffect(() => {
    if (!hallOpen) return
    const d = LAYOUT.hallDoor
    const s = sfx.spatial(me.current.x, me.current.z, d.x, d.z, 18)
    sfx.play('door', { volume: 0.25 + 0.5 * s.volume, pan: s.pan, rate: 0.9 })
  }, [hallOpen, me])
  useEffect(() => { if (scan) sfx.play('scan', { volume: 0.35 }) }, [scan])

  // stage moments
  const prev = useRef(stage)
  useEffect(() => {
    const was = prev.current
    prev.current = stage
    if (was === stage) return
    if (was === 'pick') sfx.play('confirm', { volume: 0.45 })
    if (stage === 'ticket') sfx.play('ding', { volume: 0.45 })
    if (stage === 'seatmap') sfx.play('open', { volume: 0.4 })
    if (stage === 'seated') {
      sfx.play('thump', { volume: 0.45, delay: 0.35 })
      if (was === 'toSeat') sfx.play('hush', { volume: 0.5, delay: 0.6 })
    }
    if (stage === 'fly') {
      sfx.setLoopVolume('projector', 0.22, 0.8)
      sfx.play('whoosh', { volume: 0.55, rate: 0.55, vary: 0, delay: 0.2 })
      sfx.setBus('amb', 0, 2.2)
    }
  }, [stage])
}
