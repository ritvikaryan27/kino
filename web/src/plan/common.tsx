// Shared bits for the planner, the invite page and Wrapped.
import { useRef } from 'react'
import { useMeta } from '../ui/meta'
import type { Night } from '../../../shared/protocol'
import './glass.css'

/** what GET /api/nights/:id returns */
export interface NightView extends Night {
  tally: Record<string, number>
  leader: string
  closed: boolean
}

export function Blobs() {
  return <div className="lg-blobs" aria-hidden="true"><span /><span /><span /></div>
}

const FACE_COLORS = ['#B8A6D9', '#7CC4F2', '#FF8FA3', '#FFC75F', '#A6E37C', '#E3A6F0', '#4FD6A5', '#FFB547']
export function colorFor(name: string): string {
  let h = 0
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return FACE_COLORS[h % FACE_COLORS.length]!
}

export function Face({ name, color, size = 30, title }: { name: string; color?: string; size?: number; title?: string }) {
  return (
    <span className="lg-face" title={title ?? name} style={{ width: size, height: size, background: color || colorFor(name), fontSize: Math.round(size * 0.42) }}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  )
}

export function Faces({ names, size = 28, max = 6 }: { names: string[]; size?: number; max?: number }) {
  const shown = names.slice(0, max)
  return (
    <span className="lg-faces" aria-label={names.join(', ')}>
      {shown.map((n) => <Face key={n} name={n} size={size} />)}
      {names.length > max && <span className="lg-face" style={{ width: size, height: size, background: 'rgba(255,255,255,.8)', fontSize: Math.round(size * 0.36) }}>+{names.length - max}</span>}
    </span>
  )
}

/** title-only poster (public pages can't call the host-only meta API) */
export function PlainPoster({ title, year }: { title: string; year?: number }) {
  return (
    <div className="lg-poster" aria-hidden="true">
      <div className="lg-poster-t">{title}{year ? <div style={{ fontSize: 11, opacity: 0.8, marginTop: 4 }}>{year}</div> : null}</div>
    </div>
  )
}

/** poster with real artwork from /api/meta (host only) */
export function MetaPoster({ title, year }: { title: string; year?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const meta = useMeta(title, year, 'movie', ref)
  return (
    <div className="lg-poster" ref={ref} aria-hidden="true">
      {meta?.poster ? <img src={meta.poster} alt="" loading="lazy" /> : <div className="lg-poster-t">{title}</div>}
    </div>
  )
}

const TZ = 'Asia/Kolkata'
export function fmtWhen(ms: number, opts: { tz?: boolean } = {}): string {
  const d = new Date(ms)
  const day = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone
  return `${day} · ${time}${opts.tz ? (local === TZ || local === 'Asia/Calcutta' ? ' IST' : ` (${local.split('/').pop()?.replace('_', ' ')})`) : ''}`
}

export function fmtDur(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

export function nightUrl(id: string): string {
  return `${location.origin}${import.meta.env.BASE_URL}n/${id}`
}

/** voters per candidate from a night's votes */
export function votersByFile(n: Night): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const c of n.candidates) out[c.fileId] = []
  for (const [name, ids] of Object.entries(n.votes)) for (const id of ids) out[id]?.push(name)
  return out
}

/** candidates sorted by votes (leader first; ties keep the host's order) */
export function ranked(n: NightView) {
  return n.candidates
    .map((c, i) => ({ c, i, votes: n.tally[c.fileId] ?? 0 }))
    .sort((a, b) => b.votes - a.votes || a.i - b.i)
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}
