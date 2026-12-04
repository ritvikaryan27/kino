// Hall 1: big glowing screen, tiered floor, 5 × 10 instanced seats (taken seats glow), dim-able lights, sliding doors.
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SEAT_ROWS } from '../contract'
import { B, C, Panel, boxGeo, fitText, mat, planeGeo, useCanvasTex } from './kit'
import { LAYOUT, RAMP_Z0, RAMP_Z1, ROW_RISE, ROW_Z, floorY } from './layout'

const X0 = -9
const X1 = 9
const Z0 = -34
const Z1 = -10
const H = 9
const GAP = 1.25

const seatIds = Object.keys(LAYOUT.seats)

function Seats({ seatTaken, pulse }: { seatTaken: Record<string, string>; pulse: boolean }) {
  const cushion = useRef<THREE.InstancedMesh>(null)
  const back = useRef<THREE.InstancedMesh>(null)
  const arms = useRef<THREE.InstancedMesh>(null)
  const glow = useRef<THREE.InstancedMesh>(null)
  const cushionMat = useMemo(() => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.8, emissive: new THREE.Color(C.coral), emissiveIntensity: 0 }), [])
  const backMat = useMemo(() => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.8 }), [])
  const glowMat = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [])
  const glowGeo = useMemo(() => new THREE.CircleGeometry(0.6, 20).rotateX(-Math.PI / 2), [])

  // place once
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    seatIds.forEach((id, i) => {
      const v = LAYOUT.seats[id]
      const y = floorY(v.x, v.z)
      // cushion at the sitting spot; back on +z side so a seated character faces −z
      cushion.current!.setMatrixAt(i, m.compose(p.set(v.x, y + 0.42, v.z), q, s.set(0.86, 0.16, 0.7)))
      back.current!.setMatrixAt(i, m.compose(p.set(v.x, y + 0.82, v.z + 0.4), q, s.set(0.9, 0.9, 0.16)))
      arms.current!.setMatrixAt(i, m.compose(p.set(v.x, y + 0.3, v.z + 0.05), q, s.set(1.06, 0.6, 0.62)))
      glow.current!.setMatrixAt(i, m.compose(p.set(v.x, y + 0.02, v.z), q, s.set(1, 1, 1)))
    })
    for (const r of [cushion, back, arms, glow]) {
      r.current!.instanceMatrix.needsUpdate = true
      r.current!.computeBoundingSphere()
    }
  }, [])

  // colours from seatTaken
  useLayoutEffect(() => {
    const free = new THREE.Color('#7E4AA3')
    const freeBack = new THREE.Color(C.seat)
    const col = new THREE.Color()
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    seatIds.forEach((id, i) => {
      const taken = seatTaken[id]
      cushion.current!.setColorAt(i, taken ? col.set(taken) : free)
      // the back is what a camera behind the rows sees: tint it too
      back.current!.setColorAt(i, taken ? col.set(taken).lerp(freeBack, 0.35) : freeBack)
      glow.current!.setColorAt(i, taken ? col.set(taken) : free)
      const v = LAYOUT.seats[id]
      glow.current!.setMatrixAt(i, m.compose(p.set(v.x, floorY(v.x, v.z) + 0.03, v.z + 0.1), q, s.setScalar(taken ? 1.15 : 0.0001)))
    })
    cushion.current!.instanceColor!.needsUpdate = true
    back.current!.instanceColor!.needsUpdate = true
    glow.current!.instanceColor!.needsUpdate = true
    glow.current!.instanceMatrix.needsUpdate = true
  }, [seatTaken])

  useFrame(({ clock }) => {
    cushionMat.emissiveIntensity = pulse ? 0.25 + 0.25 * Math.sin(clock.elapsedTime * 4) : 0
    glowMat.opacity = 0.45 + 0.15 * Math.sin(clock.elapsedTime * 2.5)
  })

  const n = seatIds.length
  return (
    <group>
      <instancedMesh ref={cushion} args={[boxGeo, cushionMat, n]} />
      <instancedMesh ref={back} args={[boxGeo, backMat, n]} />
      <instancedMesh ref={arms} args={[boxGeo, mat(C.plumDark), n]} />
      <instancedMesh ref={glow} args={[glowGeo, glowMat, n]} />
    </group>
  )
}

function Floor() {
  const top = (SEAT_ROWS.length - 1) * ROW_RISE
  const rampLen = Math.hypot(RAMP_Z0 - RAMP_Z1, top)
  const rampAng = Math.atan2(top, RAMP_Z0 - RAMP_Z1)
  return (
    <group>
      <Panel p={[0, 0.003, (Z0 + Z1) / 2]} w={X1 - X0} h={Z1 - Z0} c="#3A1E46" rx={-Math.PI / 2} />
      {/* tiers: row r platform spans z ∈ [ROW_Z[r] − 1, next) at height r·ROW_RISE */}
      {ROW_Z.map((z, r) => {
        if (r === 0) return null
        const zFront = z - 1
        const zBack = r === ROW_Z.length - 1 ? RAMP_Z1 : z + 1
        const h = r * ROW_RISE
        return (
          <group key={r}>
            <B p={[0, h / 2, (zFront + zBack) / 2]} s={[X1 - X0, h, zBack - zFront]} c={C.carpet} />
            <B p={[0, h - 0.01, zFront + 0.03]} s={[X1 - X0, 0.03, 0.06]} c={C.bulb} glow={0.5} />
          </group>
        )
      })}
      {/* entry ramp from the door (z = −12, y 0) up to the back row level (z = −17) */}
      <group position={[0, top / 2, (RAMP_Z0 + RAMP_Z1) / 2]} rotation={[rampAng, 0, 0]}>
        <B p={[0, -0.05, 0]} s={[X1 - X0, 0.1, rampLen]} c={C.carpet} />
      </group>
      {/* aisle step lights */}
      {ROW_Z.map((z, r) => (
        <group key={'s' + r}>
          <B p={[-0.95, r * ROW_RISE + 0.03, z - 0.9]} s={[0.12, 0.05, 0.12]} c={C.mint} glow={1.5} />
          <B p={[0.95, r * ROW_RISE + 0.03, z - 0.9]} s={[0.12, 0.05, 0.12]} c={C.mint} glow={1.5} />
        </group>
      ))}
      {/* stage under the screen (out of bounds) */}
      <B p={[0, 0.3, (Z0 - 31) / 2]} s={[X1 - X0, 0.6, -31 - Z0]} c={C.plumDark} />
      <B p={[0, 0.61, -31.02]} s={[X1 - X0, 0.04, 0.06]} c={C.bulb} glow={0.6} />
    </group>
  )
}

function Screen({ movieTitle, roomCode, dim }: { movieTitle: string; roomCode: string; dim: React.RefObject<number> }) {
  const { x, y, z, w, h } = LAYOUT.screen
  const tex = useCanvasTex(1024, 440, (ctx, cw, ch) => {
    const g = ctx.createRadialGradient(cw / 2, ch / 2, 40, cw / 2, ch / 2, cw * 0.65)
    g.addColorStop(0, '#F2FAFF')
    g.addColorStop(1, C.screen)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, cw, ch)
    ctx.fillStyle = '#2B3F8C'
    fitText(ctx, (movieTitle || 'Tonight').toUpperCase(), cw / 2, ch * 0.44, cw * 0.86, 96, 900)
    ctx.fillStyle = '#5A6FB0'
    fitText(ctx, `NIGHTJAR · ROOM ${roomCode || '----'}`, cw / 2, ch * 0.66, cw * 0.8, 34, 700)
  }, [movieTitle, roomCode])
  const m = useMemo(() => new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), [tex])
  const light = useRef<THREE.PointLight>(null)
  useFrame(() => {
    const d = dim.current ?? 0
    m.color.setScalar(0.85 + 0.35 * d)
    if (light.current) light.current.intensity = 6 + 14 * d
  })
  return (
    <group>
      <B p={[x, y, z - 0.12]} s={[w + 0.6, h + 0.6, 0.15]} c={C.ink} />
      <mesh geometry={planeGeo} material={m} position={[x, y, z]} scale={[w, h, 1]} />
      <pointLight ref={light} color={C.screen} position={[x, y - 0.5, z + 4]} intensity={8} distance={24} decay={1.1} />
      {/* curtains */}
      {[-1, 1].map((sd) => (
        <group key={sd} position={[sd * (w / 2 + 0.9), H / 2 - 0.2, z + 0.3]}>
          {Array.from({ length: 4 }, (_, i) => (
            <B key={i} p={[sd * (i * 0.32 - 0.5), 0, (i % 2) * 0.12]} s={[0.36, H - 0.4, 0.2]} c={i % 2 ? '#8E2E4B' : '#A8354F'} />
          ))}
        </group>
      ))}
      <B p={[0, y + h / 2 + 0.7, z + 0.35]} s={[w + 3.6, 0.7, 0.3]} c="#A8354F" />
    </group>
  )
}

function HallDoors({ open }: { open: boolean }) {
  const l = useRef<THREE.Group>(null)
  const r = useRef<THREE.Group>(null)
  const k = useRef(0)
  useFrame((_, dt) => {
    k.current = THREE.MathUtils.damp(k.current, open ? 1 : 0, 5, dt)
    const off = k.current * (GAP - 0.05)
    if (l.current) l.current.position.x = -GAP / 2 - off
    if (r.current) r.current.position.x = GAP / 2 + off
  })
  const panel = (
    <>
      <B p={[0, 1.4, 0]} s={[GAP - 0.04, 2.8, 0.08]} c="#4B2A78" />
      <mesh position={[0, 1.9, 0.05]} material={mat(C.bulb, 0.8)}>
        <circleGeometry args={[0.16, 16]} />
      </mesh>
      <mesh position={[0, 1.9, -0.05]} rotation={[0, Math.PI, 0]} material={mat(C.bulb, 0.8)}>
        <circleGeometry args={[0.16, 16]} />
      </mesh>
      <B p={[0, 1.1, 0]} s={[0.4, 0.06, 0.12]} c={C.bulb} />
    </>
  )
  return (
    <group position={[0, 0, Z1 - 0.12]}>
      <group ref={l}>{panel}</group>
      <group ref={r}>{panel}</group>
    </group>
  )
}

export function Hall({ movieTitle, roomCode, seatTaken, hallDim, open, pulseSeats, low }: {
  movieTitle: string
  roomCode: string
  seatTaken: Record<string, string>
  hallDim: number
  open: boolean
  pulseSeats: boolean
  low: boolean
}) {
  const dim = useRef(hallDim)
  const lights = useRef<THREE.PointLight[]>([])
  const sconce = useMemo(() => new THREE.MeshStandardMaterial({ color: C.bulb, emissive: new THREE.Color(C.bulb), emissiveIntensity: 1.5, flatShading: true }), [])
  useFrame((_, dt) => {
    dim.current = THREE.MathUtils.damp(dim.current, hallDim, 2.2, dt)
    const k = 1 - dim.current
    lights.current.forEach((l) => l && (l.intensity = (l.userData.base as number) * (0.05 + 0.95 * k)))
    sconce.emissiveIntensity = 0.15 + 1.4 * k
  })
  const lightSpots: [number, number, number, number][] = low
    ? [[0, 7.5, -20, 26]]
    : [[0, 7.5, -15, 14], [0, 7.5, -24, 14], [-6, 6, -20, 6], [6, 6, -20, 6]]
  return (
    <group>
      <Floor />
      {/* walls (one-sided, facing in) */}
      <Panel p={[X0, H / 2, (Z0 + Z1) / 2]} w={Z1 - Z0} h={H} c={C.plumDark} ry={Math.PI / 2} />
      <Panel p={[X1, H / 2, (Z0 + Z1) / 2]} w={Z1 - Z0} h={H} c={C.plumDark} ry={-Math.PI / 2} />
      <Panel p={[0, H / 2, Z0]} w={X1 - X0} h={H} c={C.ink} />
      <Panel p={[(X0 - GAP) / 2, H / 2, Z1]} w={-X0 - GAP} h={H} c={C.plum} ry={Math.PI} />
      <Panel p={[(X1 + GAP) / 2, H / 2, Z1]} w={X1 - GAP} h={H} c={C.plum} ry={Math.PI} />
      <Panel p={[0, (H + 2.8) / 2, Z1]} w={GAP * 2} h={H - 2.8} c={C.plum} ry={Math.PI} />
      <Panel p={[0, H, (Z0 + Z1) / 2]} w={X1 - X0} h={Z1 - Z0} c={C.night} rx={Math.PI / 2} />
      {/* outside of the hall box, seen from the street */}
      <Panel p={[X0 - 0.01, (H + 0.5) / 2, (Z0 + Z1) / 2]} w={Z1 - Z0} h={H + 0.5} c={C.plumDark} ry={-Math.PI / 2} />
      <Panel p={[X1 + 0.01, (H + 0.5) / 2, (Z0 + Z1) / 2]} w={Z1 - Z0} h={H + 0.5} c={C.plumDark} ry={Math.PI / 2} />
      {/* wall acoustic panels + sconces */}
      {[-14, -19, -24, -29].map((z) => (
        <group key={z}>
          <B p={[X0 + 0.05, 3.6, z]} s={[0.1, 4, 2.6]} c={C.plum} />
          <B p={[X1 - 0.05, 3.6, z]} s={[0.1, 4, 2.6]} c={C.plum} />
          <mesh geometry={boxGeo} material={sconce} position={[X0 + 0.12, 6, z]} scale={[0.15, 0.4, 0.5]} />
          <mesh geometry={boxGeo} material={sconce} position={[X1 - 0.12, 6, z]} scale={[0.15, 0.4, 0.5]} />
        </group>
      ))}
      {/* exit sign + door frame inside */}
      <B p={[-GAP - 0.15, 1.45, Z1 - 0.1]} s={[0.3, 2.9, 0.3]} c={C.coral} />
      <B p={[GAP + 0.15, 1.45, Z1 - 0.1]} s={[0.3, 2.9, 0.3]} c={C.coral} />
      <B p={[0, 2.95, Z1 - 0.1]} s={[GAP * 2 + 0.6, 0.2, 0.3]} c={C.coral} />
      <B p={[0, 3.4, Z1 - 0.06]} s={[1, 0.35, 0.06]} c={C.mint} glow={1.5} />
      {/* projector window */}
      <B p={[0, 6.8, Z1 - 0.04]} s={[1.2, 0.6, 0.06]} c={C.screen} glow={1.2} />

      <HallDoors open={open} />
      <Seats seatTaken={seatTaken} pulse={pulseSeats} />
      <Screen movieTitle={movieTitle} roomCode={roomCode} dim={dim} />
      {lightSpots.map(([x, y, z, base], i) => (
        <pointLight
          key={i}
          ref={(l) => {
            if (l) {
              l.userData.base = base
              lights.current[i] = l
            }
          }}
          color="#FFD9B5"
          position={[x, y, z]}
          intensity={base}
          distance={18}
          decay={1.2}
        />
      ))}
    </group>
  )
}
