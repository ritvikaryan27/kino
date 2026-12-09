import { describe, expect, it } from 'vitest'
import { LAYOUT } from '../world/layout'
import { dist, leaveSeatPath, planPath, seatPath, zoneAt } from './nav'

const open = () => true

describe('cinema navigation', () => {
  it('every checkpoint is inside a walkable zone', () => {
    for (const p of [LAYOUT.spawn, LAYOUT.lobbyEntry, LAYOUT.cashier, LAYOUT.snacks, LAYOUT.hallDoor, LAYOUT.hallEntry]) {
      expect(zoneAt(LAYOUT, p)).not.toBeNull()
    }
  })

  it('walking from the street reaches the box office exactly', () => {
    const { path, blocked } = planPath(LAYOUT, LAYOUT.spawn, LAYOUT.cashier, open)
    expect(blocked).toBeNull()
    expect(dist(path[path.length - 1], LAYOUT.cashier)).toBeLessThan(1e-6)
  })

  it('a closed hall door stops you in front of it and says so', () => {
    const { path, blocked } = planPath(LAYOUT, LAYOUT.cashier, LAYOUT.hallEntry, (a, b) => a !== 'hall' && b !== 'hall')
    expect(blocked).toEqual({ from: 'lobby', to: 'hall' })
    expect(zoneAt(LAYOUT, path[path.length - 1])).toBe('lobby')
  })

  it('standing up from a seat steps out of the row and back to the aisle, staying in the hall', () => {
    const seat = Object.values(LAYOUT.seats)[3]
    const out = leaveSeatPath(LAYOUT, seat)
    expect(out).toHaveLength(2)
    expect(out[0].x).toBe(seat.x)
    expect(out[0].z).toBeCloseTo(seat.z - 0.7)
    for (const p of out) expect(zoneAt(LAYOUT, p)).toBe('hall')
    // and walking back in uses the same walkway
    const back = seatPath(LAYOUT, out[1], seat)
    expect(dist(back[back.length - 1], seat)).toBeLessThan(1e-6)
  })
})
