// Owned by the 3D world lane. Every number here matches the geometry in CinemaWorld / Street / Lobby / Hall.
// Units: metres, y-up, ground y = 0. ry = 0 faces −z (towards the hall screen).
//
// Areas along −z:
//   street  z  6 … 14   (facade wall at z = 6, glass doors at x = 0, 3 m wide)
//   lobby   z −10 … 6   x −11 … 11 (snack counter on the left, box office on the right)
//   hall    z −31 … −10 x −9 … 9   (screen at z = −33 behind a stage, out of bounds)
// The hall floor is TIERED: use floorY(x, z) for a character's height (seats: floorY(seat.x, seat.z)).
import type { CinemaLayout, Vec } from '../contract'
import { SEAT_ROWS, SEATS_PER_ROW } from '../contract'

/** seat x positions: 5 seats either side of a 2.4 m centre aisle */
export const SEAT_X: number[] = Array.from({ length: SEATS_PER_ROW }, (_, k) => {
  const half = SEATS_PER_ROW / 2
  return k < half ? -1.2 - (half - 1 - k) * 1.1 : 1.2 + (k - half) * 1.1
})
/** row z positions, A (front, nearest the screen) … E (back) */
export const ROW_Z: number[] = SEAT_ROWS.map((_, r) => -26 + r * 2)
/** each row sits this much higher than the one in front */
export const ROW_RISE = 0.18
/** hall entry ramp: floor goes from 0 at z = RAMP_Z0 up to the back-row height at z = RAMP_Z1 */
export const RAMP_Z0 = -12
export const RAMP_Z1 = -17

const seats: Record<string, Vec> = {}
SEAT_ROWS.forEach((row, r) => {
  for (let i = 1; i <= SEATS_PER_ROW; i++) {
    seats[`${row}${i}`] = { x: SEAT_X[i - 1], z: ROW_Z[r], ry: 0 }
  }
})

/** height of the walkable floor at (x, z). 0 everywhere except the tiered hall. */
export function floorY(_x: number, z: number): number {
  if (z > -10) return 0 // lobby / street
  const top = (SEAT_ROWS.length - 1) * ROW_RISE
  if (z >= RAMP_Z0) return 0
  if (z >= RAMP_Z1) return (top * (RAMP_Z0 - z)) / (RAMP_Z0 - RAMP_Z1)
  for (let r = SEAT_ROWS.length - 1; r >= 0; r--) {
    if (z >= ROW_Z[r] - 1) return r * ROW_RISE
  }
  return 0
}

export const LAYOUT: CinemaLayout = {
  spawn: { x: -6, z: 12, ry: Math.PI },
  lobbyEntry: { x: 0, z: 4, ry: 0 },
  cashier: { x: 7, z: -2, ry: -Math.PI / 2 },
  snacks: { x: -7, z: -2, ry: Math.PI / 2 },
  hallDoor: { x: 0, z: -9, ry: 0 },
  hallEntry: { x: 0, z: -13, ry: 0 },
  seats,
  screen: { x: 0, y: 4, z: -33, w: 14, h: 6 },
  zones: [
    { id: 'street', polygon: [[-10, 6], [10, 6], [10, 14], [-10, 14]] },
    {
      id: 'lobby',
      // notches keep walkers out of the snack counter (left) and the box office (right)
      polygon: [
        [-11, -10], [11, -10], [11, -4.2], [7.6, -4.2], [7.6, 0.2], [11, 0.2], [11, 6],
        [-11, 6], [-11, 1.2], [-7.6, 1.2], [-7.6, -5.2], [-11, -5.2],
      ],
    },
    { id: 'hall', polygon: [[-9, -31], [9, -31], [9, -10], [-9, -10]] },
  ],
  doors: [
    { from: 'street', to: 'lobby', at: { x: 0, z: 6 }, width: 3 },
    { from: 'lobby', to: 'hall', at: { x: 0, z: -10 }, width: 2.5 },
  ],
}
