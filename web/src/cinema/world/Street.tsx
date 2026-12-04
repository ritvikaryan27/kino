// The night street + NIGHTJAR facade: marquee with chasing bulbs, letterboard, coral neon, posters, sliding glass doors.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { B, C, Cyl, Panel, Sign, drawPoster, fitText, mat, planeGeo, sphereGeo, useCanvasTex } from './kit'

const FACADE_H = 8
const DOOR_W = 3
const DOOR_H = 3

/** bulbs around the marquee front face */
function useBulbPositions() {
  return useMemo(() => {
    const pts: [number, number, number][] = []
    const z = 7.86
    for (let x = -3.8; x <= 3.81; x += 0.32) {
      pts.push([x, 4.72, z])
    }
    for (let y = 4.4; y >= 3.6; y -= 0.32) pts.push([3.8, y, z])
    for (let x = 3.8; x >= -3.81; x -= 0.32) pts.push([x, 3.48, z])
    for (let y = 3.8; y <= 4.5; y += 0.32) pts.push([-3.8, y, z])
    return pts
  }, [])
}

function MarqueeBulbs() {
  const pts = useBulbPositions()
  const ref = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.IcosahedronGeometry(0.07, 0), [])
  const material = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  const on = useMemo(() => new THREE.Color(C.bulb).multiplyScalar(1.6), [])
  const off = useMemo(() => new THREE.Color('#7a4a22'), [])
  const last = useRef(-1)
  useFrame(({ clock }) => {
    const im = ref.current
    if (!im) return
    const step = Math.floor(clock.elapsedTime * 8)
    if (step === last.current) return
    last.current = step
    if (!im.userData.placed) {
      const m = new THREE.Matrix4()
      pts.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2])))
      im.instanceMatrix.needsUpdate = true
      im.userData.placed = true
    }
    pts.forEach((_, i) => im.setColorAt(i, (i + step) % 3 === 0 ? off : on))
    if (im.instanceColor) im.instanceColor.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[geo, material, pts.length]} frustumCulled={false} />
}

function Neon() {
  const tex = useCanvasTex(1024, 220, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    ctx.shadowColor = C.coral
    ctx.shadowBlur = 30
    ctx.strokeStyle = '#FFD1C8'
    ctx.lineWidth = 6
    ctx.font = `900 150px system-ui, -apple-system, Helvetica, Arial, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = C.coral
    ctx.fillText('NIGHTJAR', w / 2, h / 2 + 6)
    ctx.shadowBlur = 0
    ctx.strokeText('NIGHTJAR', w / 2, h / 2 + 6)
  }, [])
  const material = useMemo(() => new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }), [tex])
  const light = useRef<THREE.PointLight>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    // mostly steady, with an occasional stutter
    const flick = Math.sin(t * 0.9) > 0.96 ? (Math.sin(t * 60) > 0 ? 0.35 : 1) : 1
    material.color.setScalar(1.3 * flick)
    if (light.current) light.current.intensity = 6 * flick
  })
  return (
    <group position={[0, 6.15, 6.33]}>
      <B p={[0, 0, -0.08]} s={[7.6, 1.5, 0.1]} c={C.ink} />
      <mesh geometry={planeGeo} material={material} scale={[7.2, 1.55, 1]} />
      <pointLight ref={light} color={C.coral} position={[0, 0, 1.2]} intensity={6} distance={9} decay={1.2} />
    </group>
  )
}

function Doors({ open }: { open: boolean }) {
  const l = useRef<THREE.Group>(null)
  const r = useRef<THREE.Group>(null)
  const k = useRef(0)
  useFrame((_, dt) => {
    k.current = THREE.MathUtils.damp(k.current, open ? 1 : 0, 5, dt)
    const off = k.current * (DOOR_W / 2 - 0.1)
    if (l.current) l.current.position.x = -DOOR_W / 4 - off
    if (r.current) r.current.position.x = DOOR_W / 4 + off
  })
  const panel = (
    <>
      <B p={[0, DOOR_H / 2, 0]} s={[DOOR_W / 2 - 0.04, DOOR_H - 0.1, 0.05]} c={C.glass} o={0.28} />
      <B p={[0, DOOR_H / 2, 0]} s={[DOOR_W / 2 - 0.04, 0.12, 0.07]} c={C.wood} />
      <B p={[0, 0.06, 0]} s={[DOOR_W / 2 - 0.04, 0.12, 0.07]} c={C.wood} />
      <B p={[0, DOOR_H - 0.08, 0]} s={[DOOR_W / 2 - 0.04, 0.1, 0.07]} c={C.wood} />
    </>
  )
  return (
    <group position={[0, 0, 5.92]}>
      <group ref={l}>{panel}<B p={[0.6, 1.25, 0.06]} s={[0.05, 0.5, 0.05]} c={C.bulb} glow={0.6} /></group>
      <group ref={r}>{panel}<B p={[-0.6, 1.25, 0.06]} s={[0.05, 0.5, 0.05]} c={C.bulb} glow={0.6} /></group>
      {/* frame */}
      <B p={[-DOOR_W / 2 - 0.1, DOOR_H / 2, 0.05]} s={[0.2, DOOR_H + 0.1, 0.4]} c={C.coral} />
      <B p={[DOOR_W / 2 + 0.1, DOOR_H / 2, 0.05]} s={[0.2, DOOR_H + 0.1, 0.4]} c={C.coral} />
      <B p={[0, DOOR_H + 0.1, 0.05]} s={[DOOR_W + 0.4, 0.2, 0.4]} c={C.coral} />
    </group>
  )
}

function StreetLamp({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <Cyl p={[0, 2.2, 0]} rad={0.07} h={4.4} c={C.ink} />
      <Cyl p={[0, 0.15, 0]} rad={0.18} h={0.3} c={C.ink} />
      <B p={[x < 0 ? 0.35 : -0.35, 4.4, 0]} s={[0.8, 0.08, 0.08]} c={C.ink} />
      <mesh geometry={sphereGeo} material={mat(C.bulb, 2)} position={[x < 0 ? 0.7 : -0.7, 4.25, 0]} scale={0.32} />
      <mesh position={[x < 0 ? 0.7 : -0.7, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.2, 24]} />
        <meshBasicMaterial color={C.bulb} transparent opacity={0.08} depthWrite={false} />
      </mesh>
    </group>
  )
}

function Skyline({ low }: { low: boolean }) {
  const winTex = useCanvasTex(128, 256, (ctx, w, h) => {
    ctx.fillStyle = C.night2
    ctx.fillRect(0, 0, w, h)
    for (let y = 8; y < h - 8; y += 20)
      for (let x = 8; x < w - 8; x += 20) {
        const r = Math.random()
        ctx.fillStyle = r > 0.78 ? C.bulb : r > 0.7 ? '#8FB4FF' : '#2E2660'
        ctx.fillRect(x, y, 10, 12)
      }
  }, [])
  const m = useMemo(() => {
    winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping
    return new THREE.MeshBasicMaterial({ map: winTex, color: '#aaa' })
  }, [winTex])
  const blocks: [number, number, number, number, number][] = [
    // x, z, w, d, h
    [-20, -2, 8, 8, 14], [-17, -18, 6, 10, 20], [-24, -32, 10, 8, 11], [-16, 4, 6, 4, 7],
    [20, -4, 8, 10, 17], [18, -20, 6, 8, 12], [25, -34, 10, 10, 22], [16, 4, 6, 4, 9],
    [-6, -44, 12, 6, 18], [8, -46, 10, 6, 13],
  ]
  return (
    <group>
      {blocks.slice(0, low ? 7 : blocks.length).map(([x, z, w, d, h], i) => (
        <mesh key={i} position={[x, h / 2, z]} scale={[w, h, d]} material={m}>
          <boxGeometry args={[1, 1, 1]} />
        </mesh>
      ))}
    </group>
  )
}

export function Street({ movieTitle, roomCode, open, low }: { movieTitle: string; roomCode: string; open: boolean; low: boolean }) {
  const title = movieTitle || 'Tonight'
  const board = useCanvasTex(1024, 150, (ctx, w, h) => {
    ctx.fillStyle = '#FFF4E0'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#d8c7a8'
    for (let y = 8; y < h; y += 46) ctx.fillRect(0, y, w, 3)
    ctx.fillStyle = C.ink
    fitText(ctx, title.toUpperCase(), w / 2, h * 0.38, w * 0.94, 70, 900)
    ctx.fillStyle = C.coral
    fitText(ctx, `TONIGHT  ·  ROOM ${roomCode || '----'}`, w / 2, h * 0.8, w * 0.9, 34, 800)
  }, [title, roomCode])
  const posterA = useCanvasTex(256, 384, (ctx, w, h) => drawPoster(ctx, w, h, title, `ROOM ${roomCode}`, 'coral'), [title, roomCode])
  const posterB = useCanvasTex(256, 384, (ctx, w, h) => drawPoster(ctx, w, h, 'Coming soon', 'NIGHTJAR', 'mint'), [])

  const halfGap = DOOR_W / 2
  return (
    <group>
      {/* ground: pavement + curb + road */}
      <Panel p={[0, 0, 10]} w={60} h={8} c="#3B3566" rx={-Math.PI / 2} />
      <B p={[0, 0.06, 14.1]} s={[60, 0.12, 0.25]} c="#5A5290" />
      <Panel p={[0, -0.01, 24]} w={80} h={20} c="#1C173C" rx={-Math.PI / 2} />
      {Array.from({ length: 12 }, (_, i) => (
        <B key={i} p={[-27.5 + i * 5, 0.0, 19]} s={[2.2, 0.01, 0.18]} c={C.bulb} glow={0.2} />
      ))}
      {/* pavement tiles lines */}
      {Array.from({ length: 10 }, (_, i) => (
        <B key={'t' + i} p={[-22.5 + i * 5, 0.005, 10]} s={[0.05, 0.01, 8]} c="#4A4378" />
      ))}
      <Panel p={[0, -0.02, -10]} w={80} h={60} c="#18133A" rx={-Math.PI / 2} />

      {/* facade (outside face of the lobby front wall, z = 6) */}
      <Panel p={[(-11 - halfGap) / 2, FACADE_H / 2, 6.01]} w={11 - halfGap} h={FACADE_H} c={C.plum} />
      <Panel p={[(11 + halfGap) / 2, FACADE_H / 2, 6.01]} w={11 - halfGap} h={FACADE_H} c={C.plum} />
      <Panel p={[0, (FACADE_H + DOOR_H) / 2, 6.01]} w={DOOR_W} h={FACADE_H - DOOR_H} c={C.plum} />
      {/* building outer side walls + roof cap */}
      <Panel p={[-11.01, FACADE_H / 2, -2]} w={16} h={FACADE_H} c={C.plumDark} ry={-Math.PI / 2} />
      <Panel p={[11.01, FACADE_H / 2, -2]} w={16} h={FACADE_H} c={C.plumDark} ry={Math.PI / 2} />
      <B p={[0, FACADE_H + 0.15, 6.15]} s={[22.6, 0.3, 0.6]} c={C.plumDark} />
      <B p={[0, 0.2, 6.15]} s={[22.4, 0.4, 0.3]} c={C.plumDark} />
      {/* pilasters */}
      {[-10.8, -7.5, 7.5, 10.8].map((x) => (
        <B key={x} p={[x, FACADE_H / 2, 6.12]} s={[0.4, FACADE_H, 0.25]} c={C.plumDark} />
      ))}

      {/* marquee box */}
      <B p={[0, 4.1, 7.05]} s={[8.2, 1.5, 1.6]} c={C.plumDark} />
      <B p={[0, 4.92, 7.05]} s={[8.4, 0.14, 1.75]} c={C.coral} />
      <B p={[0, 3.3, 7.05]} s={[8.4, 0.12, 1.75]} c={C.coral} />
      <Sign p={[0, 4.1, 7.86]} w={7.2} h={1.05} tex={board} />
      <MarqueeBulbs />
      <pointLight color={C.bulb} position={[0, 2.8, 8.4]} intensity={18} distance={12} decay={1.3} />
      {/* warm pool under the marquee */}
      <mesh position={[0, 0.02, 8.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[4, 32]} />
        <meshBasicMaterial color={C.bulb} transparent opacity={0.12} depthWrite={false} />
      </mesh>

      <Neon />

      {/* posters in frames */}
      {[
        [-5.2, posterA],
        [5.2, posterB],
      ].map(([x, t], i) => (
        <group key={i} position={[x as number, 2.1, 6.06]}>
          <B p={[0, 0, 0]} s={[1.9, 2.7, 0.12]} c={C.bulb} glow={0.25} />
          <Sign p={[0, 0, 0.07]} w={1.7} h={2.5} tex={t as THREE.Texture} />
        </group>
      ))}

      <Doors open={open} />
      {/* doormat */}
      <B p={[0, 0.01, 6.9]} s={[3, 0.02, 1.2]} c={C.coral} />

      <StreetLamp x={-9} z={13.4} />
      <StreetLamp x={9} z={13.4} />
      {!low && (
        <>
          <pointLight color={C.bulb} position={[-8.3, 4, 13.4]} intensity={8} distance={9} decay={1.4} />
          <pointLight color={C.bulb} position={[8.3, 4, 13.4]} intensity={8} distance={9} decay={1.4} />
        </>
      )}
      {/* bench + bin + planters on the pavement */}
      <group position={[-7.5, 0, 8.3]}>
        <B p={[0, 0.45, 0]} s={[2, 0.1, 0.5]} c={C.wood} />
        <B p={[0, 0.8, -0.22]} s={[2, 0.4, 0.08]} c={C.wood} />
        <B p={[-0.85, 0.22, 0]} s={[0.1, 0.44, 0.45]} c={C.ink} />
        <B p={[0.85, 0.22, 0]} s={[0.1, 0.44, 0.45]} c={C.ink} />
      </group>
      {[-3.6, 3.6].map((x) => (
        <group key={x} position={[x, 0, 6.7]}>
          <B p={[0, 0.3, 0]} s={[0.8, 0.6, 0.6]} c={C.wood} />
          <mesh geometry={sphereGeo} material={mat('#2E8A5E')} position={[0, 0.85, 0]} scale={[0.8, 0.7, 0.6]} />
        </group>
      ))}

      <Skyline low={low} />
      {/* moon */}
      <mesh position={[18, 22, -60]}>
        <circleGeometry args={[3, 32]} />
        <meshBasicMaterial color="#FFE9C2" toneMapped={false} fog={false} />
      </mesh>
    </group>
  )
}
