// STUB values — the world lane owns this file and will tune every number to the real models.
// Keep the export name and the CinemaLayout shape.
import type { CinemaLayout, Vec } from '../contract'
import { SEAT_ROWS, SEATS_PER_ROW } from '../contract'

const seats: Record<string, Vec> = {}
SEAT_ROWS.forEach((row, r) => {
  for (let i = 1; i <= SEATS_PER_ROW; i++) {
    seats[`${row}${i}`] = { x: -6.75 + (i - 1) * 1.5, z: -26 + r * 2, ry: 0 }
  }
})

export const LAYOUT: CinemaLayout = {
  spawn: { x: -6, z: 12, ry: Math.PI },
  lobbyEntry: { x: 0, z: 4, ry: 0 },
  cashier: { x: 7, z: -2, ry: -Math.PI / 2 },
  snacks: { x: -7, z: -2, ry: Math.PI / 2 },
  hallDoor: { x: 0, z: -9, ry: 0 },
  hallEntry: { x: 0, z: -14, ry: 0 },
  seats,
  screen: { x: 0, y: 4, z: -33, w: 14, h: 6 },
  zones: [
    { id: 'street', polygon: [[-10, 6], [10, 6], [10, 14], [-10, 14]] },
    { id: 'lobby', polygon: [[-11, -10], [11, -10], [11, 6], [-11, 6]] },
    { id: 'hall', polygon: [[-9, -30], [9, -30], [9, -10], [-9, -10]] },
  ],
  doors: [
    { from: 'street', to: 'lobby', at: { x: 0, z: 6 }, width: 3 },
    { from: 'lobby', to: 'hall', at: { x: 0, z: -10 }, width: 2.5 },
  ],
}
