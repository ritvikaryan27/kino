import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError, api } from '../api'
import type { LibraryItem } from '../../../shared/protocol'
import TopBar from '../ui/TopBar'
import PosterCard, { itemSub } from '../ui/PosterCard'
import ErrorCard from '../ui/ErrorCard'
import { backdropWord, duotone, fmtBytes, fmtDur, parseFileName, timeAgo } from '../ui/format'
import { useMeta } from '../ui/meta'
import { IconChevron, IconPlay, IconRefresh } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

type Filter = 'all' | 'movie' | 'show' | 'ready' | 'prep'
type Sort = 'recent' | 'az' | 'size'

function Hero({ item }: { item: LibraryItem }) {
  const d = duotone(item.title)
  const meta = useMeta(item.title, item.year, item.kind)
  const f = parseFileName(item.name, item.quality)
  const ready = item.status === 'ready'
  const line = [
    item.kind === 'show' ? itemSub(item) : item.year,
    meta?.runtimeMin ? fmtDur(meta.runtimeMin * 60) : '',
    meta?.scores?.imdb ? `IMDb ${meta.scores.imdb}` : '',
    fmtBytes(item.size),
    [f.codec, f.bit10 ? '10-bit' : ''].filter(Boolean).join(' '),
  ].filter(Boolean).join(' · ')
  return (
    <section className="nj-hero" aria-labelledby="hero-title" style={{ background: d.bg }}>
      <div className="nj-hero-text">
        <p style={{ color: d.fg, opacity: 0.85 }}>
          <span>Last added · {timeAgo(item.modified)}</span>
          <span className="nj-pill" style={{ color: ready ? 'var(--mint)' : 'var(--amber)' }}>
            <span className={`nj-dot ${ready ? 'mint' : 'amber'}`} style={{ width: 7, height: 7 }} />{ready ? 'Ready' : 'Needs prep'}
          </span>
        </p>
        <h1 id="hero-title" style={{ color: d.fg }}>
          {item.title} {item.year ? <span>({item.year})</span> : null}
        </h1>
        <p className="nj-hero-line" style={{ color: d.fg }}>{line}</p>
        <div className="nj-hero-actions">
          <Link to={`/host/title/${encodeURIComponent(item.id)}`} className="nj-btn">
            <IconPlay /> {ready ? 'Start a room' : 'Make it playable'}
          </Link>
          <Link to={`/host/title/${encodeURIComponent(item.id)}`} className="nj-ghost" style={{ background: 'transparent', borderColor: 'rgba(238,246,230,0.3)', color: d.fg, minHeight: 48 }}>Details</Link>
        </div>
      </div>
      <div className="nj-hero-art" aria-hidden="true">
        {meta?.poster ? (
          <img src={meta.poster} alt="" />
        ) : (
          <>
            <div style={{ position: 'absolute', right: -40, top: '50%', width: 360, height: 360, marginTop: -180, borderRadius: 999, background: d.deep }} />
            <div style={{ position: 'absolute', right: 110, top: '50%', width: 170, height: 170, marginTop: -85, borderRadius: 999, background: d.fg }} />
            <div style={{ position: 'absolute', right: 150, top: '50%', width: 90, height: 90, marginTop: -45, borderRadius: 999, background: d.bg }} />
          </>
        )}
        <span className="nj-hero-word" style={{ color: d.deep }}>{backdropWord(item.title)}</span>
      </div>
    </section>
  )
}

export default function Library() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>(() => (['all', 'movie', 'show', 'ready', 'prep'].includes(params.get('f') || '') ? params.get('f') as Filter : 'all'))
  const [sort, setSort] = useState<Sort>('recent')
  const q = params.get('q') || ''

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError('')
    try {
      const r = await api<LibraryItem[]>(`/api/library${refresh ? '?refresh=1' : ''}`)
      setItems(Array.isArray(r) ? r : [])
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { nav('/host', { replace: true }); return }
      setError(e instanceof Error ? e.message : 'unknown')
    } finally {
      setLoading(false)
    }
  }, [nav])

  useEffect(() => { load() }, [load])

  // Auto-retry every 10 s while HL Cloud is unreachable
  const [nextTry, setNextTry] = useState(10)
  useEffect(() => {
    if (!error) return
    setNextTry(10)
    const t = setInterval(() => setNextTry((n) => {
      if (n <= 1) { load(); return 10 }
      return n - 1
    }), 1000)
    return () => clearInterval(t)
  }, [error, load])

  const newest = useMemo(() => (items || []).slice().sort((a, b) => b.modified.localeCompare(a.modified))[0], [items])

  const counts = useMemo(() => {
    const all = items || []
    return {
      all: all.length,
      movie: all.filter((i) => i.kind === 'movie').length,
      show: all.filter((i) => i.kind === 'show').length,
      ready: all.filter((i) => i.status === 'ready').length,
      prep: all.filter((i) => i.status === 'prep').length,
    }
  }, [items])

  const shown = useMemo(() => {
    let list = (items || []).slice()
    if (filter === 'movie' || filter === 'show') list = list.filter((i) => i.kind === filter)
    if (filter === 'ready' || filter === 'prep') list = list.filter((i) => i.status === filter)
    const needle = q.trim().toLowerCase()
    if (needle) list = list.filter((i) => `${i.title} ${i.year || ''} ${i.name}`.toLowerCase().includes(needle))
    if (sort === 'recent') list.sort((a, b) => b.modified.localeCompare(a.modified))
    if (sort === 'az') list.sort((a, b) => a.title.localeCompare(b.title))
    if (sort === 'size') list.sort((a, b) => b.size - a.size)
    return list
  }, [items, filter, sort, q])

  const chip = (f: Filter, label: string, dot?: 'mint' | 'amber') => (
    <button type="button" className="nj-chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
      {dot && <span className={`nj-dot ${dot}`} />}
      {label}{filter === f ? ` · ${counts[f]}` : ''}
    </button>
  )

  return (
    <div className="nj-page">
      <TopBar search={q} onSearch={(v) => setParams(v ? { q: v } : {}, { replace: true })} />
      <main className="nj-wrap" style={{ paddingTop: 24, paddingBottom: 48 }}>
        {error && !items ? (
          <div className="nj-center">
            <ErrorCard kind="offline" context="Loading the library" title="Can't reach HL Cloud" body="The movie drive isn't answering. We'll retry every 10 seconds.">
              <button type="button" className="nj-btn" onClick={() => load()}>Retry now</button>
              <span className="nj-muted" role="status" style={{ fontSize: 14 }}>Next try in {nextTry} s</span>
            </ErrorCard>
          </div>
        ) : (
          <>
            {newest && !q && <Hero item={newest} />}
            {error && items && (
              <p className="nj-inline-err" role="alert">Couldn't refresh from HL Cloud. Showing the last list. <button type="button" className="nj-link" onClick={() => load(true)}>Retry</button></p>
            )}

            <div className="nj-lib-tools">
              <div role="group" aria-label="Filter titles" className="nj-chips">
                {chip('all', 'All')}
                {chip('movie', 'Movies')}
                {chip('show', 'Shows')}
                {chip('ready', 'Ready', 'mint')}
                {chip('prep', 'Needs prep', 'amber')}
              </div>
              <div className="nj-spacer" />
              <button type="button" className="nj-icon-btn" aria-label="Refresh from HL Cloud" onClick={() => load(true)} disabled={loading}>
                <IconRefresh />
              </button>
              <label htmlFor="sort" className="nj-muted" style={{ fontSize: 14, fontWeight: 500 }}>Sort</label>
              <div className="nj-select">
                <select id="sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="recent">Recently added</option>
                  <option value="az">Title A–Z</option>
                  <option value="size">File size</option>
                </select>
                <IconChevron />
              </div>
            </div>

            <h2 className="nj-sr">{q ? `Results for ${q}` : 'All titles'}</h2>
            {loading && !items ? (
              <ul className="nj-grid" aria-busy="true" aria-label="Loading titles">
                {Array.from({ length: 12 }, (_, i) => <li key={i}><div className="nj-skel" /></li>)}
              </ul>
            ) : shown.length === 0 ? (
              <div className="nj-empty">
                <h3 className="nj-display">{items && items.length === 0 ? 'HL Cloud is empty' : 'Nothing matches'}</h3>
                <p className="nj-muted">
                  {items && items.length === 0
                    ? 'Add movies to the HL Cloud folder on Drive, then refresh.'
                    : q ? `No titles match "${q}".` : 'Try another filter.'}
                </p>
                {(q || filter !== 'all') && (
                  <button type="button" className="nj-ghost" onClick={() => { setFilter('all'); setParams({}, { replace: true }) }}>Show everything</button>
                )}
              </div>
            ) : (
              <ul className="nj-grid">
                {shown.map((it) => <li key={it.id}><PosterCard item={it} /></li>)}
              </ul>
            )}
          </>
        )}
      </main>
    </div>
  )
}
