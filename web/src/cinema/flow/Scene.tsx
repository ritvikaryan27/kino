// Everything inside the <Canvas>: lights, click-catcher floor, me, friends, camera rig, the world.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { Vector3 } from 'three'
import type { Group } from 'three'
import type { Member, Reaction } from '../../../../shared/protocol'
import type { LobbyPos } from '../../sync/useRoom'
import type { CinemaWorldProps } from '../contract'
import CinemaWorld from '../world/CinemaWorld'
import { LAYOUT } from '../world/layout'
import { Emoji } from '../../emoji'
import Character from './Character'
import type { AnimState } from './Character'
import { lookFor } from './looks'
import type { Look } from './looks'
import { facing } from './nav'
import type { P } from './nav'

export interface Me {
  x: number
  z: number
  ry: number
  path: P[]
  /** face this way once the path ends (e.g. a seat) */
  endRy: number | null
  anim: AnimState
  /** sit after arriving */
  sitOnArrive: boolean
}

export type CamMode = 'pick' | 'follow' | 'seated' | 'fly'

const SPEED = 3.4

function MeAvatar({ me, look, color, snack, name, onArrive, onStep }: {
  me: React.MutableRefObject<Me>
  look: Look
  color: string
  snack: Member['snack'] | null
  name: string
  onArrive: () => void
  onStep: (moving: boolean) => void
}) {
  const g = useRef<Group>(null)
  const anim = useRef<AnimState>(me.current.anim)
  useFrame((_, dt) => {
    const m = me.current
    anim.current = m.anim
    const d = Math.min(dt, 0.05)
    if (m.path.length) {
      const t = m.path[0]
      const dx = t.x - m.x
      const dz = t.z - m.z
      const l = Math.hypot(dx, dz)
      const step = SPEED * d
      m.anim.moving = true
      m.anim.sit = Math.max(0, m.anim.sit - d * 3)
      const want = facing(dx, dz)
      let diff = want - m.ry
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      m.ry += diff * Math.min(1, d * 12)
      if (l <= step) {
        m.x = t.x
        m.z = t.z
        m.path.shift()
        if (!m.path.length) {
          m.anim.moving = false
          onStep(false)
          onArrive()
        }
      } else {
        m.x += (dx / l) * step
        m.z += (dz / l) * step
        onStep(true)
      }
    } else {
      m.anim.moving = false
      if (m.endRy !== null) {
        let diff = m.endRy - m.ry
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        m.ry += diff * Math.min(1, d * 8)
      }
      if (m.sitOnArrive) m.anim.sit = Math.min(1, m.anim.sit + d * 2.5)
    }
    if (g.current) {
      g.current.position.set(m.x, 0, m.z)
      g.current.rotation.y = m.ry
    }
  })
  return (
    <group ref={g}>
      <Character look={look} color={color} snack={snack} anim={anim} />
      <Tag name={name} color={color} you />
    </group>
  )
}

function Tag({ name, color, you, bubble }: { name: string; color: string; you?: boolean; bubble?: string | null }) {
  return (
    <Html position={[0, 2.05, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
      <div className="njf-tag-wrap">
        {bubble && <div className="njf-bubble" key={bubble}><Emoji id={bubble.split('#')[0]} size={30} animate /></div>}
        <div className="njf-tag" style={{ ['--c' as string]: color }}>
          <i />{name}{you ? ' · you' : ''}
        </div>
      </div>
    </Html>
  )
}

function Remote({ m, positions, bubble }: { m: Member; positions: Map<string, LobbyPos>; bubble: string | null }) {
  const g = useRef<Group>(null)
  const anim = useRef<AnimState>({ moving: false, sit: 0 })
  const cur = useRef<{ x: number; z: number; ry: number } | null>(null)
  const look = useMemo(() => lookFor(m.avatar), [m.avatar])
  useFrame((_, dt) => {
    const p = positions.get(m.id)
    if (!g.current) return
    if (!p) { g.current.visible = false; return }
    g.current.visible = true
    const d = Math.min(dt, 0.05)
    if (!cur.current) cur.current = { x: p.x, z: p.z, ry: p.ry }
    const c = cur.current
    const k = Math.min(1, d * 8)
    const far = Math.hypot(p.x - c.x, p.z - c.z)
    if (far > 6) { c.x = p.x; c.z = p.z } else { c.x += (p.x - c.x) * k; c.z += (p.z - c.z) * k }
    let diff = p.ry - c.ry
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    c.ry += diff * k
    anim.current.moving = p.moving || far > 0.15
    const seat = m.seat ? LAYOUT.seats[m.seat] : null
    const seated = !!seat && Math.hypot(seat.x - c.x, seat.z - c.z) < 0.35 && !p.moving
    anim.current.sit += ((seated ? 1 : 0) - anim.current.sit) * Math.min(1, d * 3)
    g.current.position.set(c.x, 0, c.z)
    g.current.rotation.y = c.ry
  })
  return (
    <group ref={g} visible={false}>
      <Character look={look} color={m.color} snack={m.snack ?? null} anim={anim} />
      <Tag name={m.name} color={m.color} bubble={bubble} />
    </group>
  )
}

const tmpPos = new Vector3()
const tmpLook = new Vector3()

function CameraRig({ me, mode }: { me: React.MutableRefObject<Me>; mode: CamMode }) {
  const { camera } = useThree()
  const look = useRef(new Vector3(LAYOUT.spawn.x, 1, LAYOUT.spawn.z))
  const flyFrom = useRef<{ p: Vector3; l: Vector3; t0: number } | null>(null)
  useEffect(() => { if (mode !== 'fly') flyFrom.current = null }, [mode])
  useFrame((state, dt) => {
    const m = me.current
    const d = Math.min(dt, 0.05)
    const S = LAYOUT.screen
    if (mode === 'fly') {
      if (!flyFrom.current) flyFrom.current = { p: camera.position.clone(), l: look.current.clone(), t0: state.clock.elapsedTime }
      const t = Math.min(1, (state.clock.elapsedTime - flyFrom.current.t0) / 1.8)
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
      tmpPos.set(S.x, S.y, S.z + 0.4)
      tmpPos.lerpVectors(flyFrom.current.p, tmpPos, e)
      tmpLook.set(S.x, S.y, S.z - 1)
      tmpLook.lerpVectors(flyFrom.current.l, tmpLook, Math.min(1, e * 1.6))
      camera.position.copy(tmpPos)
      look.current.copy(tmpLook)
      camera.lookAt(look.current)
      return
    }
    if (mode === 'pick') {
      const fx = -Math.sin(m.ry)
      const fz = -Math.cos(m.ry)
      tmpPos.set(m.x + fx * 3.6 + 0.6, 1.5, m.z + fz * 3.6)
      tmpLook.set(m.x + 0.9, 1.0, m.z)
    } else if (mode === 'seated') {
      tmpPos.set(m.x * 0.6, 3.2, m.z + 4.2)
      tmpLook.set(S.x, S.y - 0.5, S.z)
    } else {
      tmpPos.set(m.x, 7.2, m.z + 7.6)
      tmpLook.set(m.x, 1, m.z - 0.6)
    }
    const k = Math.min(1, d * (mode === 'follow' ? 4 : 2.2))
    camera.position.lerp(tmpPos, k)
    look.current.lerp(tmpLook, k)
    camera.lookAt(look.current)
  })
  return null
}

export default function Scene(p: {
  me: React.MutableRefObject<Me>
  look: Look
  color: string
  name: string
  snack: Member['snack'] | null
  others: Member[]
  positions: Map<string, LobbyPos>
  reactions: Reaction[]
  mode: CamMode
  world: CinemaWorldProps
  walkEnabled: boolean
  onFloor: (pt: P) => void
  onArrive: () => void
  onStep: (moving: boolean) => void
  showMe: boolean
}) {
  // emoji bubbles: newest reaction per member in the last 3 s
  const bubbles = useMemo(() => {
    const out: Record<string, string> = {}
    for (let i = p.reactions.length - 1, n = 0; i >= 0 && n < 30; i--, n++) {
      const r = p.reactions[i]
      if (out[r.by] || r.kind === 'gif') continue
      // reactions carry server time; we only use them as triggers, so keep the most recent few per member
      out[r.by] = `${r.kind}#${r.at}`
    }
    return out
  }, [p.reactions])
  const down = useRef<{ x: number; y: number } | null>(null)
  return (
    <>
      <hemisphereLight args={['#cfc4ff', '#2a1f3a', 0.9]} />
      <directionalLight position={[6, 12, 8]} intensity={1.1} />
      <CinemaWorld {...p.world} />
      {/* invisible click-catcher floor */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.001, 0]}
        onPointerDown={(e) => { down.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } }}
        onPointerUp={(e) => {
          const s = down.current
          down.current = null
          if (!p.walkEnabled || !s) return
          if (Math.hypot(e.nativeEvent.clientX - s.x, e.nativeEvent.clientY - s.y) > 8) return
          e.stopPropagation()
          p.onFloor({ x: e.point.x, z: e.point.z })
        }}
      >
        <planeGeometry args={[200, 200]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {p.showMe && (
        <MeAvatar me={p.me} look={p.look} color={p.color} snack={p.snack} name={p.name} onArrive={p.onArrive} onStep={p.onStep} />
      )}
      {p.others.map((m) => (
        <Remote key={m.id} m={m} positions={p.positions} bubble={recent(bubbles[m.id])} />
      ))}
      <CameraRig me={p.me} mode={p.mode} />
    </>
  )
}

/** only show a bubble if the reaction is fresh (server ms vs local ms ~ close enough for 4 s) */
function recent(b: string | undefined): string | null {
  if (!b) return null
  const at = Number(b.split('#')[1])
  return Math.abs(Date.now() - at) < 4000 ? b : null
}
