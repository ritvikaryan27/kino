import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { LibraryItem } from '../../../shared/protocol'
import { duotone, fmtBytes, parseFileName } from './format'
import { useMeta } from './meta'
import './ui.css'

/** Typographic duotone poster, used whenever there is no image. */
export function DuoPoster({ title, sub, children, size = 'card' }: { title: string; sub?: string; children?: React.ReactNode; size?: 'card' | 'sm' }) {
  const d = duotone(title)
  const fs = size === 'sm' ? 15 : title.length > 26 ? 19 : title.length > 16 ? 26 : title.length > 10 ? 30 : 34
  const shape: React.CSSProperties =
    d.shape === 'ring'
      ? { top: 44, right: -36, width: 140, height: 140, borderRadius: 999, border: `18px solid ${d.fg}` }
      : d.shape === 'circle'
        ? { top: 40, left: '50%', width: 120, height: 120, marginLeft: -60, borderRadius: 999, background: d.fg }
        : { top: 56, left: 16, right: 16, height: 6, background: d.fg, boxShadow: `0 14px 0 ${d.fg}, 0 28px 0 ${d.fg}, 0 42px 0 ${d.fg}, 0 56px 0 ${d.fg}` }
  return (
    <div className="nj-poster" style={{ background: d.bg, color: d.fg, ...(size === 'sm' ? { padding: 8 } : null) }}>
      {size === 'card' && <span aria-hidden="true" style={{ position: 'absolute', opacity: d.shape === 'ring' ? 0.16 : 0.14, ...shape }} />}
      {children}
      <span className="nj-poster-title" style={{ fontSize: fs }}>{title}</span>
      {sub && <span className="nj-poster-year">{sub}</span>}
    </div>
  )
}

export function StatusPill({ status }: { status: LibraryItem['status'] }) {
  const ready = status === 'ready'
  return (
    <span className="nj-pill">
      <span className={`nj-dot ${ready ? 'mint' : status === 'prep' ? 'amber' : 'muted'}`} style={{ width: 7, height: 7 }} />
      {ready ? 'Ready' : status === 'prep' ? 'Needs prep' : 'Checking'}
    </span>
  )
}

export function itemSub(it: LibraryItem): string {
  if (it.kind === 'show') return it.season ? `S${String(it.season).padStart(2, '0')}` : it.episodes ? `${it.episodes.length} episodes` : 'Show'
  return it.year ? String(it.year) : ''
}

export function itemMeta(it: LibraryItem): string {
  const f = parseFileName(it.name, it.quality)
  if (it.kind === 'show') return ['Show', it.episodes ? `${it.episodes.length} episodes` : '', fmtBytes(it.size)].filter(Boolean).join(' · ')
  return ['Movie', f.codec, fmtBytes(it.size)].filter(Boolean).join(' · ')
}

export default function PosterCard({ item }: { item: LibraryItem }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const meta = useMeta(item.title, item.year, item.kind, ref)
  const [imgOk, setImgOk] = useState(true)
  const is4k = parseFileName(item.name, item.quality).is4k
  const top = (
    <div className="nj-poster-top">
      <StatusPill status={item.status} />
      {is4k && <span className="nj-k">4K</span>}
    </div>
  )
  const label = `${item.title}${item.year ? ` (${item.year})` : ''}, ${item.status === 'ready' ? 'ready' : item.status === 'prep' ? 'needs prep' : 'checking'}`
  return (
    <Link ref={ref} to={`/host/title/${encodeURIComponent(item.id)}`} className="nj-pcard" aria-label={label}>
      {meta?.poster && imgOk ? (
        <div className="nj-poster has-img" style={{ background: duotone(item.title).bg }}>
          <img src={meta.poster} alt="" loading="lazy" decoding="async" onError={() => setImgOk(false)} />
          {top}
        </div>
      ) : (
        <DuoPoster title={item.title} sub={itemSub(item)}>{top}</DuoPoster>
      )}
      <p className="nj-pmeta">{itemMeta(item)}</p>
    </Link>
  )
}
