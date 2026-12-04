// The lobby: patterned carpet, snack counter (popcorn machine, soda fountain, candy jars), box office, lightboxes, Hall 1 doors.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { B, C, Cyl, Panel, Sign, drawPoster, fitText, mat, sphereGeo, useCanvasTex } from './kit'

const H = 5 // lobby ceiling
const X0 = -11
const X1 = 11
const Z0 = -10
const Z1 = 6

function Carpet() {
  const tex = useCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = C.carpet
    ctx.fillRect(0, 0, w, h)
    // diamonds + dots, classic cinema carpet
    ctx.fillStyle = '#6E3570'
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const cx = x * 128 + 64
        const cy = y * 128 + 64
        ctx.beginPath()
        ctx.moveTo(cx, cy - 40)
        ctx.lineTo(cx + 40, cy)
        ctx.lineTo(cx, cy + 40)
        ctx.lineTo(cx - 40, cy)
        ctx.fill()
      }
    ctx.fillStyle = C.bulb
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) ctx.fillRect(x * 64 + 30, y * 64 + 30, 4, 4)
    ctx.fillStyle = C.coral
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) ctx.fillRect(x * 128 + 60, y * 128 + 60, 8, 8)
  }, [])
  const m = useMemo(() => {
    const t = tex.clone()
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(11, 8)
    t.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1 })
  }, [tex])
  return (
    <mesh position={[0, 0.003, (Z0 + Z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} material={m}>
      <planeGeometry args={[X1 - X0, Z1 - Z0]} />
    </mesh>
  )
}

function Popcorn() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const N = 26
  const seeds = useMemo(() => Array.from({ length: N }, () => [Math.random() - 0.5, Math.random() - 0.5, Math.random() * 3, 0.6 + Math.random() * 0.8]), [])
  const geo = useMemo(() => new THREE.IcosahedronGeometry(0.045, 0), [])
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  useFrame(({ clock }) => {
    const im = ref.current
    if (!im) return
    const t = clock.elapsedTime
    seeds.forEach(([sx, sz, ph, sp], i) => {
      const k = ((t * sp + ph) % 1.6) / 1.6 // 0..1 hop
      const y = 0.08 + Math.sin(k * Math.PI) * 0.42
      im.setMatrixAt(i, m4.makeTranslation(sx * 0.6, y, sz * 0.45))
    })
    im.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[geo, mat(C.cream), N]} frustumCulled={false} />
}

function PopcornMachine() {
  const stripes = useCanvasTex(128, 64, (ctx, w, h) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? C.cream : C.red
      ctx.fillRect((i * w) / 8, 0, w / 8 + 1, h)
    }
  }, [])
  const sm = useMemo(() => new THREE.MeshStandardMaterial({ map: stripes, flatShading: true, roughness: 0.7 }), [stripes])
  return (
    <group>
      {/* cart base */}
      <mesh material={sm} position={[0, 0.35, 0]} scale={[0.9, 0.5, 1.2]}>
        <boxGeometry />
      </mesh>
      {/* glass hood */}
      <B p={[0, 1.0, 0]} s={[0.85, 0.8, 1.15]} c="#FFF6D6" o={0.22} />
      <B p={[0, 0.62, 0]} s={[0.86, 0.06, 1.16]} c={C.cream} glow={0.2} />
      {/* heaped popcorn */}
      <mesh geometry={sphereGeo} material={mat(C.cream, 0.1)} position={[0, 0.66, 0]} scale={[0.72, 0.25, 1]} />
      <group position={[0, 0.62, 0]}>
        <Popcorn />
      </group>
      {/* roof */}
      <mesh material={sm} position={[0, 1.5, 0]} scale={[1, 0.2, 1.3]}>
        <boxGeometry />
      </mesh>
      <B p={[0, 1.7, 0]} s={[0.6, 0.2, 0.8]} c={C.red} />
      <pointLight color={C.bulb} position={[0, 1.15, 0]} intensity={2} distance={2.5} decay={1.5} />
    </group>
  )
}

function SodaFountain() {
  return (
    <group>
      <B p={[0, 0.5, 0]} s={[0.6, 1, 1]} c="#2B3F8C" />
      <B p={[0.31, 0.75, 0]} s={[0.02, 0.35, 0.85]} c={C.screen} glow={0.4} />
      {[C.coral, C.mint, C.bulb].map((c, i) => (
        <group key={c} position={[0.35, 0.35, -0.3 + i * 0.3]}>
          <B p={[0, 0, 0]} s={[0.12, 0.1, 0.12]} c={c} glow={0.5} />
        </group>
      ))}
      {/* cups */}
      {[0, 1, 2].map((i) => (
        <Cyl key={i} p={[0.1, 1.08 + i * 0.12, 0.38]} rad={0.09} h={0.14} c={i % 2 ? C.cream : C.red} />
      ))}
    </group>
  )
}

function CandyJars() {
  const fills = [C.coral, C.mint, C.bulb, '#B98CFF']
  return (
    <group>
      {fills.map((c, i) => (
        <group key={c} position={[0, 0, -0.6 + i * 0.4]}>
          <Cyl p={[0, 0.22, 0]} rad={0.15} h={0.44} c="#E8F6FF" o={0.3} />
          <Cyl p={[0, 0.15, 0]} rad={0.13} h={0.28} c={c} />
          <Cyl p={[0, 0.47, 0]} rad={0.1} h={0.06} c={C.coral} />
        </group>
      ))}
    </group>
  )
}

function SnackCounter() {
  const menu = useCanvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = C.ink
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = C.bulb
    ctx.lineWidth = 8
    ctx.strokeRect(8, 8, w - 16, h - 16)
    ctx.fillStyle = C.bulb
    fitText(ctx, 'SNACKS', w / 2, 52, w - 60, 56, 900)
    ctx.fillStyle = C.cream
    ;['POPCORN', 'SODA', 'NACHOS', 'CANDY'].forEach((s, i) => {
      ctx.textAlign = 'left'
      ctx.font = '700 30px system-ui, sans-serif'
      ctx.fillText(s, 40 + (i % 2) * 240, 130 + Math.floor(i / 2) * 60)
      ctx.fillStyle = C.mint
      ctx.fillText('★', 190 + (i % 2) * 240, 130 + Math.floor(i / 2) * 60)
      ctx.fillStyle = C.cream
    })
  }, [])
  return (
    <group>
      {/* counter body x −9.2…−7.8, z −5…1, front faces +x */}
      <B p={[-8.5, 0.55, -2]} s={[1.4, 1.1, 6]} c={C.wood} />
      <B p={[-8.45, 1.13, -2]} s={[1.6, 0.08, 6.2]} c={C.cream} />
      <B p={[-7.78, 0.55, -2]} s={[0.04, 0.3, 6]} c={C.coral} glow={0.35} />
      <group position={[-8.7, 1.17, -3.6]}>
        <PopcornMachine />
      </group>
      <group position={[-8.9, 1.17, -1.4]}>
        <SodaFountain />
      </group>
      <group position={[-8.3, 1.17, 0.2]}>
        <CandyJars />
      </group>
      {/* back shelf + menu */}
      <B p={[-10.8, 1.7, -2]} s={[0.4, 0.08, 5.6]} c={C.wood} />
      {[-4, -3, -2, -1, 0].map((z, i) => (
        <B key={z} p={[-10.8, 1.9, z]} s={[0.25, 0.3, 0.3]} c={[C.red, C.mint, C.bulb, C.coral, '#B98CFF'][i]} />
      ))}
      <Sign p={[-10.97, 3.3, -2]} w={4} h={2} tex={menu} ry={Math.PI / 2} />
      <pointLight color={C.bulb} position={[-8, 3.6, -2]} intensity={6} distance={7} decay={1.4} />
    </group>
  )
}

function BoxOffice() {
  const sign = useCanvasTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = C.coral
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#FFF4E0'
    fitText(ctx, 'BOX OFFICE', w / 2, h / 2 + 4, w - 40, 76, 900)
  }, [])
  const screen = useCanvasTex(128, 96, (ctx, w, h) => {
    ctx.fillStyle = '#0E3B33'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = C.mint
    fitText(ctx, 'TICKETS', w / 2, h * 0.35, w - 12, 24, 900)
    fitText(ctx, 'TAP ▸', w / 2, h * 0.72, w - 12, 20, 700)
  }, [])
  return (
    <group>
      {/* counter body x 7.8…9.2, z −4…0, front faces −x */}
      <B p={[8.5, 0.55, -2]} s={[1.4, 1.1, 4]} c={C.wood} />
      <B p={[8.45, 1.13, -2]} s={[1.6, 0.08, 4.2]} c={C.cream} />
      <B p={[7.78, 0.55, -2]} s={[0.04, 0.3, 4]} c={C.mint} glow={0.35} />
      {/* glass partition */}
      <B p={[8.9, 1.75, -2]} s={[0.04, 1.1, 4]} c={C.glass} o={0.2} />
      <B p={[8.9, 2.33, -2]} s={[0.1, 0.08, 4.1]} c={C.wood} />
      {/* ticket machine on the counter, screen facing −x */}
      <group position={[8.3, 1.17, -2]}>
        <B p={[0, 0.3, 0]} s={[0.45, 0.6, 0.5]} c="#2B3F8C" />
        <Sign p={[-0.235, 0.38, 0]} w={0.38} h={0.28} tex={screen} ry={-Math.PI / 2} />
        <B p={[-0.23, 0.1, 0]} s={[0.04, 0.03, 0.3]} c={C.ink} />
        {/* ticket poking out */}
        <B p={[-0.3, 0.1, 0]} s={[0.14, 0.01, 0.22]} c={C.bulb} glow={0.4} />
      </group>
      {/* cashier: friendly capsule person behind the counter */}
      <group position={[10.1, 0, -2]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh position={[0, 1.05, 0]} material={mat(C.coral)}>
          <capsuleGeometry args={[0.32, 0.7, 4, 10]} />
        </mesh>
        <mesh geometry={sphereGeo} material={mat('#F2C29B')} position={[0, 1.85, 0]} scale={0.48} />
        <B p={[0, 2.08, 0]} s={[0.5, 0.12, 0.5]} c={C.ink} />
        <B p={[0, 2.03, 0.22]} s={[0.5, 0.04, 0.25]} c={C.ink} />
        <mesh geometry={sphereGeo} material={mat(C.ink)} position={[-0.1, 1.88, 0.22]} scale={0.06} />
        <mesh geometry={sphereGeo} material={mat(C.ink)} position={[0.1, 1.88, 0.22]} scale={0.06} />
      </group>
      <Sign p={[10.97, 3.4, -2]} w={3.2} h={0.8} tex={sign} ry={-Math.PI / 2} />
      <pointLight color={C.cream} position={[8.3, 3.4, -2]} intensity={6} distance={7} decay={1.4} />
    </group>
  )
}

function Plant({ p }: { p: [number, number, number] }) {
  return (
    <group position={p}>
      <Cyl p={[0, 0.3, 0]} rad={0.3} h={0.6} c={C.coral} />
      <mesh geometry={sphereGeo} material={mat('#2E8A5E')} position={[0, 1.0, 0]} scale={[0.7, 0.9, 0.7]} />
      <mesh geometry={sphereGeo} material={mat('#3FA56F')} position={[0.15, 1.45, 0.05]} scale={[0.45, 0.6, 0.45]} />
    </group>
  )
}

function Bench({ p, ry = 0 }: { p: [number, number, number]; ry?: number }) {
  return (
    <group position={p} rotation={[0, ry, 0]}>
      <B p={[0, 0.45, 0]} s={[2, 0.12, 0.55]} c={C.coral} />
      <B p={[-0.85, 0.2, 0]} s={[0.1, 0.4, 0.45]} c={C.wood} />
      <B p={[0.85, 0.2, 0]} s={[0.1, 0.4, 0.45]} c={C.wood} />
    </group>
  )
}

export function Lobby({ movieTitle, roomCode, low }: { movieTitle: string; roomCode: string; low: boolean }) {
  const title = movieTitle || 'Tonight'
  const poster1 = useCanvasTex(256, 384, (ctx, w, h) => drawPoster(ctx, w, h, title, `NOW · ROOM ${roomCode}`, 'coral'), [title, roomCode])
  const poster2 = useCanvasTex(256, 384, (ctx, w, h) => drawPoster(ctx, w, h, 'Midnight double feature', 'COMING SOON', 'mint'), [])
  const hallSign = useCanvasTex(256, 96, (ctx, w, h) => {
    ctx.fillStyle = C.ink
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = C.bulb
    fitText(ctx, 'HALL 1', w / 2, h / 2 + 3, w - 30, 64, 900)
  }, [])
  const gap = 1.25
  return (
    <group>
      <Carpet />
      {/* inside walls (one-sided, facing in) */}
      <Panel p={[(X0 - gap) / 2, H / 2, Z0]} w={-X0 - gap} h={H} c={C.plum} />
      <Panel p={[(X1 + gap) / 2, H / 2, Z0]} w={X1 - gap} h={H} c={C.plum} />
      <Panel p={[0, (H + 2.8) / 2, Z0]} w={gap * 2} h={H - 2.8} c={C.plum} />
      <Panel p={[X0, H / 2, (Z0 + Z1) / 2]} w={Z1 - Z0} h={H} c={C.plumDark} ry={Math.PI / 2} />
      <Panel p={[X1, H / 2, (Z0 + Z1) / 2]} w={Z1 - Z0} h={H} c={C.plumDark} ry={-Math.PI / 2} />
      <Panel p={[(X0 - 1.5) / 2, H / 2, Z1]} w={-X0 - 1.5} h={H} c={C.plumDark} ry={Math.PI} />
      <Panel p={[(X1 + 1.5) / 2, H / 2, Z1]} w={X1 - 1.5} h={H} c={C.plumDark} ry={Math.PI} />
      <Panel p={[0, (H + 3) / 2, Z1]} w={3} h={H - 3} c={C.plumDark} ry={Math.PI} />
      {/* ceiling: faces down only, so a camera above sees straight in */}
      <Panel p={[0, H, (Z0 + Z1) / 2]} w={X1 - X0} h={Z1 - Z0} c={C.night2} rx={Math.PI / 2} />
      {/* skirting + wainscot stripe */}
      <B p={[0, 0.08, Z0 + 0.03]} s={[22, 0.16, 0.06]} c={C.wood} />
      <B p={[X0 + 0.03, 0.08, -2]} s={[0.06, 0.16, 16]} c={C.wood} />
      <B p={[X1 - 0.03, 0.08, -2]} s={[0.06, 0.16, 16]} c={C.wood} />
      <B p={[0, 1.2, Z0 + 0.02]} s={[22, 0.06, 0.04]} c={C.coral} glow={0.2} />
      {/* ceiling light strips */}
      {[-6, 0, 6].map((x) => (
        <B key={x} p={[x, H - 0.05, -2]} s={[0.25, 0.06, 12]} c={C.bulb} glow={1.2} />
      ))}

      {/* entrance mat */}
      <B p={[0, 0.01, 4.6]} s={[3.2, 0.02, 2]} c={C.coral} />

      <SnackCounter />
      <BoxOffice />

      {/* poster lightboxes on the back wall */}
      {[
        [-5.5, poster1],
        [5.5, poster2],
      ].map(([x, t], i) => (
        <group key={i} position={[x as number, 2.4, Z0 + 0.08]}>
          <B p={[0, 0, 0]} s={[2, 2.9, 0.14]} c={C.bulb} glow={0.6} />
          <Sign p={[0, 0, 0.08]} w={1.8} h={2.7} tex={t as THREE.Texture} />
        </group>
      ))}

      {/* hall 1 door surround (lobby side) */}
      <B p={[-gap - 0.15, 1.45, Z0 + 0.1]} s={[0.3, 2.9, 0.3]} c={C.coral} />
      <B p={[gap + 0.15, 1.45, Z0 + 0.1]} s={[0.3, 2.9, 0.3]} c={C.coral} />
      <B p={[0, 2.95, Z0 + 0.1]} s={[gap * 2 + 0.6, 0.2, 0.3]} c={C.coral} />
      <Sign p={[0, 3.55, Z0 + 0.04]} w={1.6} h={0.6} tex={hallSign} />
      <B p={[0, 4.0, Z0 + 0.15]} s={[0.5, 0.12, 0.3]} c={C.bulb} glow={2} />
      <pointLight color={C.bulb} position={[0, 3.6, Z0 + 1.2]} intensity={5} distance={6} decay={1.4} />
      {/* velvet rope posts */}
      {[-2.4, 2.4].map((x) => (
        <group key={x} position={[x, 0, Z0 + 1.2]}>
          <Cyl p={[0, 0.5, 0]} rad={0.05} h={1} c={C.bulb} glow={0.2} />
          <Cyl p={[0, 0.03, 0]} rad={0.2} h={0.06} c={C.bulb} />
        </group>
      ))}

      <Plant p={[-10.2, 0, -9.2]} />
      <Plant p={[10.2, 0, -9.2]} />
      <Plant p={[-10.2, 0, 5.2]} />
      <Plant p={[10.2, 0, 5.2]} />
      <Bench p={[-5, 0, 5.3]} ry={Math.PI} />
      <Bench p={[5, 0, 5.3]} ry={Math.PI} />

      <pointLight color="#FFE2C0" position={[0, 4.4, -2]} intensity={low ? 22 : 14} distance={16} decay={1.2} />
      {!low && <pointLight color="#FFD7B0" position={[0, 4.2, 3.5]} intensity={8} distance={10} decay={1.3} />}
    </group>
  )
}
