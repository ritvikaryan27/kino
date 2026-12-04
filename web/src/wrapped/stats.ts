// Nightjar Wrapped: numbers computed from what the room already knows (pure; tested).
import type { Member, Rating, Reaction, RoomState } from '../../../shared/protocol'

export const LAUGH_KINDS = ['nj_lol', 'laugh']
export const FUNNY_WINDOW_S = 120

export interface Wrapped {
  durationSec: number
  /** how far the room actually got (s) */
  watchedSec: number
  totalReactions: number
  funniest: { atSec: number; count: number } | null
  topReactor: { id: string; name: string; color: string; count: number; favKind: string } | null
  topGif: { title: string; count: number } | null
  /** reactions per bucket across the film */
  spark: number[]
  members: Pick<Member, 'id' | 'name' | 'color'>[]
}

export function funniestMoment(reactions: Reaction[], windowS = FUNNY_WINDOW_S): { atSec: number; count: number } | null {
  const pos = reactions.filter((r) => LAUGH_KINDS.includes(r.kind)).map((r) => r.pos).sort((a, b) => a - b)
  if (!pos.length) return null
  let best = { atSec: pos[0]!, count: 0 }
  let j = 0
  for (let i = 0; i < pos.length; i++) {
    while (pos[i]! - pos[j]! > windowS) j++
    const n = i - j + 1
    if (n > best.count) best = { atSec: pos[j]!, count: n }
  }
  return best
}

function topBy<T>(items: T[], key: (t: T) => string | undefined): { key: string; count: number; items: T[] } | null {
  const m = new Map<string, T[]>()
  for (const it of items) {
    const k = key(it)
    if (!k) continue
    const arr = m.get(k)
    if (arr) arr.push(it)
    else m.set(k, [it])
  }
  let best: { key: string; count: number; items: T[] } | null = null
  for (const [k, arr] of m) if (!best || arr.length > best.count) best = { key: k, count: arr.length, items: arr }
  return best
}

export function sparkline(reactions: Reaction[], durationSec: number, buckets = 48): number[] {
  const out = new Array<number>(buckets).fill(0)
  if (durationSec <= 0) return out
  for (const r of reactions) {
    const b = Math.min(buckets - 1, Math.max(0, Math.floor((r.pos / durationSec) * buckets)))
    out[b]! += 1
  }
  return out
}

export function computeWrapped(state: RoomState | null, reactions: Reaction[]): Wrapped {
  const maxPos = reactions.reduce((m, r) => Math.max(m, r.pos), 0)
  const durationSec = state?.media?.durationSec || Math.max(maxPos, state?.playback.pos || 0)
  const members = (state?.members || []).map(({ id, name, color }) => ({ id, name, color }))
  const top = topBy(reactions, (r) => r.by)
  let topReactor: Wrapped['topReactor'] = null
  if (top) {
    const fav = topBy(top.items, (r) => r.kind)!
    const m = members.find((x) => x.id === top.key)
    topReactor = { id: top.key, name: m?.name || top.items[0]!.name, color: m?.color || '#B8A6D9', count: top.count, favKind: fav.key }
  }
  const gif = topBy(reactions.filter((r) => r.kind === 'gif' && r.gif), (r) => r.gif!.title || r.gif!.id)
  const watchedSec = Math.max(maxPos, state?.playback.pos || 0)
  return {
    durationSec,
    watchedSec: Math.min(watchedSec, durationSec || watchedSec),
    totalReactions: reactions.length,
    funniest: funniestMoment(reactions),
    topReactor,
    topGif: gif ? { title: gif.key, count: gif.count } : null,
    spark: sparkline(reactions, durationSec),
    members,
  }
}

export interface GroupScore {
  avg: number | null
  list: { id: string; name: string; color: string; stars: number }[]
}

export function groupScore(state: RoomState | null): GroupScore {
  const ratings: Record<string, Rating> = state?.ratings || {}
  const list = Object.entries(ratings).map(([id, r]) => {
    const m = state?.members.find((x) => x.id === id)
    return { id, name: m?.name || 'Friend', color: m?.color || '#B8A6D9', stars: r.stars }
  })
  const avg = list.length ? Math.round((list.reduce((s, x) => s + x.stars, 0) / list.length) * 10) / 10 : null
  return { avg, list }
}

/** SVG path for the sparkline in a w×h box */
export function sparkPath(values: number[], w: number, h: number): { line: string; area: string } {
  if (!values.length) return { line: '', area: '' }
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? w / (values.length - 1) : w
  const pts = values.map((v, i) => [i * step, h - 2 - (v / max) * (h - 4)] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  return { line, area: `${line} L${w} ${h} L0 ${h} Z` }
}
