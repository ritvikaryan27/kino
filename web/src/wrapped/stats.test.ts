import { describe, expect, it } from 'vitest'
import type { Reaction, RoomState } from '../../../shared/protocol'
import { computeWrapped, funniestMoment, groupScore, sparkline, sparkPath } from './stats'

const r = (by: string, kind: string, pos: number, gifTitle?: string): Reaction => ({
  by, name: by.toUpperCase(), kind, pos, at: 0,
  ...(gifTitle ? { gif: { id: gifTitle, title: gifTitle, url: '', w: 1, h: 1 } } : {}),
})

const state = (over: Partial<RoomState> = {}): RoomState => ({
  code: 'FRIDAY-OWL', createdAt: 0, expiresAt: 0, controls: 'everyone', phase: 'ended',
  media: { fileId: 'f', title: 'Casino Royale', videoUrl: '', durationSec: 8640 },
  playback: { paused: true, pos: 8640, at: 0, rate: 1 }, waitingFor: [],
  members: [
    { id: 'sid', name: 'Sid', color: '#fff', role: 'host', ready: true, buffering: false, bufferPct: 0, driftMs: 0, online: true },
    { id: 'rahul', name: 'Rahul', color: '#3FA7D6', role: 'guest', ready: true, buffering: false, bufferPct: 0, driftMs: 0, online: true },
  ],
  ...over,
})

describe('wrapped', () => {
  it('finds the 2-minute window with the most laughs', () => {
    const rs = [r('a', 'nj_lol', 10), r('a', 'nj_lol', 500), r('b', 'laugh', 560), r('b', 'nj_lol', 610), r('a', 'nj_scream', 600), r('a', 'nj_lol', 700)]
    expect(funniestMoment(rs)).toEqual({ atSec: 500, count: 3 })
    expect(funniestMoment([r('a', 'fire', 1)])).toBeNull()
  })
  it('top reactor, favourite kind, top gif', () => {
    const rs = [r('rahul', 'nj_heart', 1), r('rahul', 'gif', 2, 'CALLED IT'), r('rahul', 'nj_heart', 3), r('sid', 'gif', 4, 'CALLED IT'), r('sid', 'gif', 5, 'nope')]
    const w = computeWrapped(state(), rs)
    expect(w.totalReactions).toBe(5)
    expect(w.durationSec).toBe(8640)
    expect(w.topReactor).toMatchObject({ id: 'rahul', name: 'Rahul', count: 3, favKind: 'nj_heart' })
    expect(w.topGif).toEqual({ title: 'CALLED IT', count: 2 })
    expect(w.members.map((m) => m.name)).toEqual(['Sid', 'Rahul'])
  })
  it('empty room is safe', () => {
    const w = computeWrapped(null, [])
    expect(w.topReactor).toBeNull()
    expect(w.funniest).toBeNull()
    expect(w.spark.every((v) => v === 0)).toBe(true)
  })
  it('sparkline buckets by position', () => {
    expect(sparkline([r('a', 'x', 0), r('a', 'x', 99), r('a', 'x', 50)], 100, 4)).toEqual([1, 0, 1, 1])
    expect(sparkPath([0, 1], 10, 10).line).toBe('M0.0 8.0 L10.0 2.0')
  })
  it('group score averages to one decimal', () => {
    const g = groupScore(state({ ratings: { sid: { stars: 4, tags: [], at: 0 }, rahul: { stars: 4.5, tags: [], at: 0 }, ghost: { stars: 5, tags: [], at: 0 } } }))
    expect(g.avg).toBe(4.5)
    expect(g.list.map((x) => x.name)).toEqual(['Sid', 'Rahul', 'Friend'])
    expect(groupScore(state()).avg).toBeNull()
  })
})
