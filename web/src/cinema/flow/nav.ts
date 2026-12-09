// Click-to-walk navigation confined to LAYOUT.zones, crossing zones only through LAYOUT.doors.
import type { CinemaLayout, Vec, ZoneId } from '../contract'

export interface P { x: number; z: number }

export function inPoly(p: P, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if ((zi > p.z) !== (zj > p.z) && p.x < ((xj - xi) * (p.z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

export function zoneAt(L: CinemaLayout, p: P): ZoneId | null {
  for (const z of L.zones) if (inPoly(p, z.polygon)) return z.id
  return null
}

function centroid(poly: [number, number][]): P {
  let x = 0
  let z = 0
  for (const [a, b] of poly) { x += a; z += b }
  return { x: x / poly.length, z: z / poly.length }
}

function toward(a: P, b: P, d: number): P {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const l = Math.hypot(dx, dz) || 1
  return { x: a.x + (dx / l) * d, z: a.z + (dz / l) * d }
}

/** nearest point of the polygon's interior (shrunk by `pad`) — used to clamp clicks just outside a zone */
export function clampInto(p: P, poly: [number, number][], pad = 0.4): P {
  if (inPoly(p, poly)) return p
  let best = p
  let bd = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j]
    const [bx, bz] = poly[i]
    const ex = bx - ax
    const ez = bz - az
    const t = Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.z - az) * ez) / (ex * ex + ez * ez || 1)))
    const q = { x: ax + ex * t, z: az + ez * t }
    const d = Math.hypot(q.x - p.x, q.z - p.z)
    if (d < bd) { bd = d; best = q }
  }
  return toward(best, centroid(poly), pad)
}

/** door waypoints for crossing from zone a to zone b (just before, in, just after) */
function doorPts(L: CinemaLayout, a: ZoneId, b: ZoneId): P[] | null {
  const d = L.doors.find((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a))
  if (!d) return null
  const za = L.zones.find((z) => z.id === a)
  const zb = L.zones.find((z) => z.id === b)
  if (!za || !zb) return null
  return [toward(d.at, centroid(za.polygon), 1), { x: d.at.x, z: d.at.z }, toward(d.at, centroid(zb.polygon), 1)]
}

/**
 * Waypoints from `from` to `to`. `allowed(a,b)` says whether a door may be crossed right now.
 * Returns { path, blockedAt } — when a door is closed the path stops in front of it.
 */
export function planPath(
  L: CinemaLayout,
  from: P,
  to: P,
  allowed: (a: ZoneId, b: ZoneId) => boolean,
): { path: P[]; blocked: { from: ZoneId; to: ZoneId } | null } {
  const za = zoneAt(L, from) ?? L.zones[0].id
  let zb = zoneAt(L, to)
  let target = to
  if (!zb) {
    // clicked outside every zone: clamp into the zone we're in
    const poly = L.zones.find((z) => z.id === za)!.polygon
    target = clampInto(to, poly)
    zb = za
  }
  if (za === zb) return { path: [target], blocked: null }
  // BFS over the zone graph
  const prev = new Map<ZoneId, ZoneId>()
  const q: ZoneId[] = [za]
  const seen = new Set<ZoneId>([za])
  while (q.length) {
    const z = q.shift()!
    if (z === zb) break
    for (const d of L.doors) {
      const n = d.from === z ? d.to : d.to === z ? d.from : null
      if (n && !seen.has(n)) { seen.add(n); prev.set(n, z); q.push(n) }
    }
  }
  if (!seen.has(zb)) return { path: [], blocked: null }
  const chain: ZoneId[] = [zb]
  while (chain[0] !== za) chain.unshift(prev.get(chain[0])!)
  const path: P[] = []
  for (let i = 0; i < chain.length - 1; i++) {
    const pts = doorPts(L, chain[i], chain[i + 1])
    if (!pts) return { path, blocked: null }
    if (!allowed(chain[i], chain[i + 1])) {
      path.push(pts[0])
      return { path, blocked: { from: chain[i], to: chain[i + 1] } }
    }
    path.push(...pts)
  }
  path.push(target)
  return { path, blocked: null }
}

/** ry so the character faces the direction (dx, dz); ry = 0 faces −z */
export const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz)

export const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z)

/** path to a seat: down the centre aisle, along the front of the row, then into the seat */
export function seatPath(L: CinemaLayout, from: P, seat: Vec): P[] {
  const hall = L.zones.find((z) => z.id === 'hall')
  if (!hall) return [seat]
  const xs = hall.polygon.map((p) => p[0])
  const side = (Math.min(...xs) + Math.max(...xs)) / 2
  const rowZ = seat.z - 0.7
  return [{ x: side, z: from.z }, { x: side, z: rowZ }, { x: seat.x, z: rowZ }, { x: seat.x, z: seat.z }]
}

/** standing up from a seat: step out to the walkway in front of the row, then along it to the centre aisle */
export function leaveSeatPath(L: CinemaLayout, from: P): P[] {
  const hall = L.zones.find((z) => z.id === 'hall')
  if (!hall) return []
  const xs = hall.polygon.map((p) => p[0])
  const aisle = (Math.min(...xs) + Math.max(...xs)) / 2
  const rowZ = from.z - 0.7
  return [{ x: from.x, z: rowZ }, { x: aisle, z: rowZ }]
}
