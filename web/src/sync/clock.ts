// Clock sync maths (NTP-style): pure, so it can be unit-tested.
export interface ClockSample {
  /** round trip (ms) */
  rtt: number
  /** server clock minus local clock (ms) */
  offset: number
}

/** One ping/pong: `c` = local send time, `s` = server time in the pong, `now` = local receive time. */
export function sampleFromPong(c: number, s: number, now: number): ClockSample {
  const rtt = Math.max(0, now - c)
  return { rtt, offset: s - (c + rtt / 2) }
}

/** The lowest round trip is the least-delayed sample, so its offset is the most trustworthy. */
export function bestSample(samples: ClockSample[]): ClockSample | null {
  let best: ClockSample | null = null
  for (const s of samples) if (!best || s.rtt < best.rtt) best = s
  return best
}
