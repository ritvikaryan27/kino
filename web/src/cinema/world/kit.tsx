// Small building blocks shared by the street, lobby and hall: palette, cached materials, boxes, panels, canvas textures.
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

export const C = {
  night: '#141033',
  night2: '#231B4F',
  plum: '#3A2560',
  plumDark: '#2C1C4A',
  carpet: '#5A2A5E',
  bulb: '#FFC56B',
  coral: '#FF6B5A',
  mint: '#4FD6A5',
  wood: '#8A5A3C',
  screen: '#CFE8FF',
  red: '#E85A4F',
  cream: '#F6E7CF',
  seat: '#6B3A8C',
  ink: '#120D26',
  glass: '#9FD8FF',
}

const cache = new Map<string, THREE.MeshStandardMaterial>()
/** shared flat-shaded material; `glow` makes it emissive in its own colour */
export function mat(color: string, glow = 0, opacity = 1): THREE.MeshStandardMaterial {
  const key = `${color}|${glow}|${opacity}`
  let m = cache.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      flatShading: true,
      roughness: 0.85,
      metalness: 0,
      emissive: glow ? new THREE.Color(color) : new THREE.Color(0),
      emissiveIntensity: glow,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
    })
    cache.set(key, m)
  }
  return m
}

export const boxGeo = new THREE.BoxGeometry(1, 1, 1)
export const planeGeo = new THREE.PlaneGeometry(1, 1)
export const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12)
export const sphereGeo = new THREE.IcosahedronGeometry(0.5, 1)

type V3 = [number, number, number]

/** box from a centre position + size */
export function B({ p, s, c, glow = 0, o = 1, r }: { p: V3; s: V3; c: string; glow?: number; o?: number; r?: V3 }) {
  return <mesh geometry={boxGeo} material={mat(c, glow, o)} position={p} scale={s} rotation={r} />
}

/** cylinder from a centre position, radius, height */
export function Cyl({ p, rad, h, c, glow = 0, o = 1 }: { p: V3; rad: number; h: number; c: string; glow?: number; o?: number }) {
  return <mesh geometry={cylGeo} material={mat(c, glow, o)} position={p} scale={[rad * 2, h, rad * 2]} />
}

/** one-sided wall/floor panel. ry rotates the +z normal around Y; use rx = −π/2 for floors, +π/2 for ceilings */
export function Panel({ p, w, h, c, ry = 0, rx = 0 }: { p: V3; w: number; h: number; c: string; ry?: number; rx?: number }) {
  return <mesh geometry={planeGeo} material={mat(c)} position={p} rotation={[rx, ry, 0, 'YXZ']} scale={[w, h, 1]} />
}

/** a CanvasTexture redrawn whenever deps change */
export function useCanvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const tex = useMemo(() => {
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    const ctx = cv.getContext('2d')!
    draw(ctx, w, h)
    const t = new THREE.CanvasTexture(cv)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => () => tex.dispose(), [tex])
  return tex
}

/** draw text centred at (x, y), shrinking the font until it fits maxW */
export function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, weight = 800, family = 'system-ui, -apple-system, Helvetica, Arial, sans-serif') {
  let s = size
  do {
    ctx.font = `${weight} ${s}px ${family}`
    if (ctx.measureText(text).width <= maxW) break
    s -= 2
  } while (s > 10)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

/** a flat textured sign (MeshBasic so it reads as lit) */
export function Sign({ p, w, h, tex, ry = 0, o = 1, brightness = 1 }: { p: V3; w: number; h: number; tex: THREE.Texture; ry?: number; o?: number; brightness?: number }) {
  const m = useMemo(
    () => new THREE.MeshBasicMaterial({ map: tex, transparent: o < 1 || true, opacity: o, toneMapped: false, color: new THREE.Color(brightness, brightness, brightness) }),
    [tex, o, brightness],
  )
  useEffect(() => () => m.dispose(), [m])
  return <mesh geometry={planeGeo} material={m} position={p} rotation={[0, ry, 0]} scale={[w, h, 1]} />
}

/** movie poster artwork (title + room code) */
export function drawPoster(ctx: CanvasRenderingContext2D, w: number, h: number, title: string, sub: string, hue: 'coral' | 'mint') {
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, hue === 'coral' ? '#FF8A5C' : '#3FB8A0')
  g.addColorStop(0.55, hue === 'coral' ? '#8E2E6B' : '#2B3F8C')
  g.addColorStop(1, '#1A1240')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  // big moon + bird silhouette
  ctx.fillStyle = 'rgba(255,230,180,0.85)'
  ctx.beginPath()
  ctx.arc(w * 0.62, h * 0.3, w * 0.22, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1A1240'
  ctx.beginPath()
  ctx.moveTo(w * 0.3, h * 0.36)
  ctx.quadraticCurveTo(w * 0.45, h * 0.28, w * 0.55, h * 0.34)
  ctx.quadraticCurveTo(w * 0.65, h * 0.26, w * 0.78, h * 0.33)
  ctx.quadraticCurveTo(w * 0.62, h * 0.36, w * 0.55, h * 0.4)
  ctx.quadraticCurveTo(w * 0.45, h * 0.35, w * 0.3, h * 0.36)
  ctx.fill()
  ctx.fillStyle = '#FFF4E0'
  const words = title.toUpperCase().split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const wd of words) {
    if ((cur + ' ' + wd).trim().length > 12 && cur) {
      lines.push(cur)
      cur = wd
    } else cur = (cur + ' ' + wd).trim()
  }
  if (cur) lines.push(cur)
  lines.slice(0, 3).forEach((ln, i) => fitText(ctx, ln, w / 2, h * 0.62 + i * h * 0.09, w * 0.86, Math.round(h * 0.08), 900))
  ctx.fillStyle = C.bulb
  fitText(ctx, sub, w / 2, h * 0.92, w * 0.8, Math.round(h * 0.045), 700)
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'
  ctx.lineWidth = 6
  ctx.strokeRect(10, 10, w - 20, h - 20)
}
