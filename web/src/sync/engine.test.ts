import { describe, expect, it } from 'vitest'
import { SYNC, targetPos } from '../../../shared/protocol'
import { AV_SNAP_S, PAUSED_SEEK_S, SEEK_LEAD_S, bufferPct, bufferedAhead, decide, slaveAudio } from './engine'
import type { Nudge } from './engine'
import { bestSample, sampleFromPong } from './clock'

describe('decide (playing)', () => {
  it('leaves playback alone inside the dead band', () => {
    for (const d of [0, 0.01, -0.02, 0.039, -0.039]) {
      const r = decide({ current: 100 + d, target: 100, playing: true, nudge: 0 })
      expect(r.action).toEqual({ kind: 'none', rate: 1 })
      expect(r.nudge).toBe(0)
    }
  })

  it('speeds up when behind and slows down when ahead', () => {
    const behind = decide({ current: 99.8, target: 100, playing: true, nudge: 0 })
    expect(behind.action).toEqual({ kind: 'rate', rate: 1 + SYNC.NUDGE })
    expect(behind.nudge).toBe(1)
    expect(behind.driftS).toBeCloseTo(-0.2)
    const ahead = decide({ current: 100.2, target: 100, playing: true, nudge: 0 })
    expect(ahead.action).toEqual({ kind: 'rate', rate: 1 - SYNC.NUDGE })
    expect(ahead.nudge).toBe(-1)
  })

  it('starts nudging exactly at IGNORE_S and seeks exactly at SEEK_S', () => {
    expect(decide({ current: SYNC.IGNORE_S, target: 0, playing: true, nudge: 0 }).action.kind).toBe('rate')
    expect(decide({ current: SYNC.SEEK_S - 0.001, target: 0, playing: true, nudge: 0 }).action.kind).toBe('rate')
    expect(decide({ current: SYNC.SEEK_S, target: 0, playing: true, nudge: 0 }).action.kind).toBe('seek')
  })

  it('hard-seeks slightly ahead of the target when far off, in either direction', () => {
    const r = decide({ current: 10, target: 100, playing: true, nudge: 1 })
    expect(r.action).toEqual({ kind: 'seek', to: 100 + SEEK_LEAD_S, rate: 1 })
    expect(r.nudge).toBe(0)
    const back = decide({ current: 200, target: 100, playing: true, nudge: 0 })
    expect(back.action).toEqual({ kind: 'seek', to: 100 + SEEK_LEAD_S, rate: 1 })
  })

  it('uses the measured seek latency when given', () => {
    const r = decide({ current: 10, target: 100, playing: true, nudge: 0, seekLeadS: 0.8 })
    expect(r.action).toEqual({ kind: 'seek', to: 100.8, rate: 1 })
  })

  it('keeps nudging inside the dead band until well inside it (no flapping)', () => {
    // 30 ms behind: would be ignored from rest, but an active catch-up carries on
    expect(decide({ current: 99.97, target: 100, playing: true, nudge: 0 }).action.kind).toBe('none')
    const cont = decide({ current: 99.97, target: 100, playing: true, nudge: 1 })
    expect(cont.action).toEqual({ kind: 'rate', rate: 1 + SYNC.NUDGE })
    // 10 ms behind: released
    const rel = decide({ current: 99.99, target: 100, playing: true, nudge: 1 })
    expect(rel.action).toEqual({ kind: 'none', rate: 1 })
    expect(rel.nudge).toBe(0)
  })

  it('drops the nudge the moment it crosses the target', () => {
    const r = decide({ current: 100.03, target: 100, playing: true, nudge: 1 })
    expect(r.action).toEqual({ kind: 'none', rate: 1 })
    expect(r.nudge).toBe(0)
  })

  it('flips direction on a large overshoot instead of running the wrong way', () => {
    const r = decide({ current: 100.2, target: 100, playing: true, nudge: 1 })
    expect(r.action).toEqual({ kind: 'rate', rate: 1 - SYNC.NUDGE })
    expect(r.nudge).toBe(-1)
  })

  it('scales the nudge by the room rate', () => {
    const r = decide({ current: 99.8, target: 100, playing: true, nudge: 0, baseRate: 1.5 })
    expect(r.action).toEqual({ kind: 'rate', rate: 1.5 * (1 + SYNC.NUDGE) })
  })

  it('converges from 300 ms behind without a seek, then holds rate 1 inside ±80 ms', () => {
    const TICK = 0.25
    const pb = { paused: false, pos: 50, at: 0, rate: 1 }
    let now = 0
    let current = 49.7
    let nudge: Nudge = 0
    let rate = 1
    const rates: number[] = []
    for (let n = 0; n < 200; n++) {
      const r = decide({ current, target: targetPos(pb, now), playing: true, nudge })
      expect(r.action.kind).not.toBe('seek')
      nudge = r.nudge
      rate = r.action.rate
      rates.push(rate)
      current += TICK * rate
      now += TICK * 1000
    }
    expect(Math.abs(current - targetPos(pb, now))).toBeLessThan(SYNC.IGNORE_S)
    expect(rate).toBe(1)
    // one catch-up phase, then steady: the rate changes exactly once (fast → normal)
    const changes = rates.filter((x, k) => k > 0 && x !== rates[k - 1]).length
    expect(changes).toBe(1)
    // 300 ms at 4% → about 7 s
    expect(rates.filter((x) => x !== 1).length).toBeLessThanOrEqual(32)
  })
})

describe('decide (paused / held)', () => {
  it('holds still when close to the room position', () => {
    const r = decide({ current: 100.2, target: 100, playing: false, nudge: 1 })
    expect(r.action).toEqual({ kind: 'none', rate: 1 })
    expect(r.nudge).toBe(0)
  })
  it('seeks exactly to the room position when off by more than 0.25 s', () => {
    const r = decide({ current: 100 + PAUSED_SEEK_S + 0.01, target: 100, playing: false, nudge: 0 })
    expect(r.action).toEqual({ kind: 'seek', to: 100, rate: 1 })
  })
  it('never seeks before zero', () => {
    const r = decide({ current: 5, target: -1, playing: false, nudge: 0 })
    expect(r.action).toEqual({ kind: 'seek', to: 0, rate: 1 })
  })
})

describe('slaveAudio', () => {
  const base = { videoTime: 60, audioTime: 60, videoRate: 1, audioRate: 1, videoPaused: false, audioPaused: false }
  it('does nothing when aligned', () => {
    expect(slaveAudio(base)).toEqual({ seekTo: null, rate: null, play: false, pause: false })
  })
  it('snaps audio to the video when more than 80 ms apart', () => {
    expect(slaveAudio({ ...base, audioTime: 60 + AV_SNAP_S + 0.01 }).seekTo).toBe(60)
    expect(slaveAudio({ ...base, audioTime: 60 - 0.3 }).seekTo).toBe(60)
    expect(slaveAudio({ ...base, audioTime: 60.05 }).seekTo).toBeNull()
  })
  it('copies the video rate (so rate nudges keep lips in sync)', () => {
    expect(slaveAudio({ ...base, videoRate: 1.04 }).rate).toBe(1.04)
    expect(slaveAudio({ ...base, videoRate: 1.04, audioRate: 1.04 }).rate).toBeNull()
  })
  it('follows play and pause', () => {
    expect(slaveAudio({ ...base, audioPaused: true }).play).toBe(true)
    expect(slaveAudio({ ...base, videoPaused: true }).pause).toBe(true)
    const both = slaveAudio({ ...base, videoPaused: true, audioPaused: true })
    expect(both.play).toBe(false)
    expect(both.pause).toBe(false)
  })
})

describe('buffer helpers', () => {
  it('measures seconds buffered ahead of the playhead', () => {
    expect(bufferedAhead([[0, 10], [30, 50]], 4)).toBe(6)
    expect(bufferedAhead([[0, 10], [30, 50]], 20)).toBe(0)
    expect(bufferedAhead([[0, 10], [30, 50]], 30)).toBe(20)
    expect(bufferedAhead([], 3)).toBe(0)
  })
  it('maps 0–5 s ahead onto 0–100', () => {
    expect(bufferPct(0)).toBe(0)
    expect(bufferPct(2.5)).toBe(50)
    expect(bufferPct(12)).toBe(100)
  })
})

describe('clock', () => {
  it('offset = s − (c + rtt/2)', () => {
    // local clock 1000 ms behind the server, 40 ms round trip
    const s = sampleFromPong(5000, 6020, 5040)
    expect(s.rtt).toBe(40)
    expect(s.offset).toBe(1000)
  })
  it('trusts the lowest round trip', () => {
    const best = bestSample([{ rtt: 90, offset: 1030 }, { rtt: 22, offset: 1001 }, { rtt: 300, offset: 900 }])
    expect(best).toEqual({ rtt: 22, offset: 1001 })
    expect(bestSample([])).toBeNull()
  })
})
