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
    item.kind === 'show' ? itemSub(item) : '',
    meta?.runtimeMin ? fmtDur(meta.runtimeMin * 60) : '',
    meta?.scores?.imdb ? `IMDb ${meta.scores.imdb}` : '',
    meta?.scores?.rt ? `RT ${meta.scores.rt}` : '',
    [f.resolution, f.codec].filter(Boolean).join(' '),
  ].filter(Boolean).join(' · ')
  const langs = item.audioTracks || []
  const to = `/host/title/${encodeURIComponent(item.id)}`
  return (
    <section className="glass nj-lhero g-fade" aria-labelledby="hero-title" style={{ borderRadius: 36 }}>
      <Link to={to} className="nj-lhero-poster" aria-label={`Poster: ${item.title}`} style={{ background: d.bg, color: d.fg }}>
        {meta?.poster ? <img src={meta.poster} alt="" /> : (
          <>
            <span aria-hidden="true" className="ring" style={{ borderColor: d.fg }} />
            <span aria-hidden="true" className="w">{backdropWord(item.title)}</span>
            <span aria-hidden="true" className="y">{item.year || ''}</span>
          </>
        )}
      </Link>
      <div className="nj-lhero-text">
        <p className="nj-lhero-kick"><span>Last added · {timeAgo(item.modified)}</span><span aria-hidden="true">·</span><span>{item.kind === 'show' ? 'Show' : 'Movie'}</span></p>
        <h1 id="hero-title">{item.title} {item.year ? <span>({item.year})</span> : null}</h1>
        {line && <p className="nj-lhero-line">{line}</p>}
        <div className="nj-lhero-pills">
          <span className={`g-pill ${ready ? 'mint' : 'amber'}`}><span className="g-glow" />{ready ? 'Ready' : 'Needs prep'}</span>
          {langs.slice(0, 4).map((a) => <span key={a.lang} className="g-pill">{a.label}</span>)}
          {langs.length > 4 && <span className="g-pill">+{langs.length - 4} more</span>}
          {item.subs && item.subs.length > 0 && <span className="g-pill">Subtitles {item.subs.map((x) => x.label).slice(0, 2).join(', ')}</span>}
        </div>
        {meta?.synopsis && <p className="nj-lhero-syn">{meta.synopsis}</p>}
        <div className="nj-hero-actions">
          <Link to={to} className="g-primary"><IconPlay /> {ready ? 'Start a room' : 'Make it playable'}</Link>
          <Link to={to} className="g-btn" style={{ minHeight: 52, padding: '0 22px' }}>Details</Link>
        </div>
      </div>
      <aside aria-label="File" className="g-well nj-lhero-file">
        <div className="k">From HL Cloud</div>
        <div className="n">{item.name}</div>
        <dl>
          <dt>Size</dt><dd>{fmtBytes(item.size)}</dd>
          {langs.length > 0 && <><dt>Audio</dt><dd>{langs.length} language{langs.length === 1 ? '' : 's'}</dd></>}
          <dt>Streams</dt><dd>Original, untouched</dd>
        </dl>
      </aside>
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

  const readyTonight = useMemo(() => (items || []).filter((i) => i.status === 'ready').sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 10), [items])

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
      {label}<span className="nj-chip-n">{counts[f]}</span>
    </button>
  )

  return (
    <div className="nj-page tint-emerald">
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

            {!q && filter === 'all' && readyTonight.length > 1 && (
              <section aria-labelledby="ready-h" className="nj-ready">
                <div className="nj-sec-head">
                  <h2 id="ready-h" className="nj-sec-h2">Ready tonight</h2>
                  <span className="nj-muted" style={{ fontSize: 14 }}>Plays now, no prep needed</span>
                  <div className="nj-spacer" />
                  <button type="button" className="nj-link" style={{ minHeight: 0 }} onClick={() => setFilter('ready')}>See all</button>
                </div>
                <ul className="nj-ready-row">
                  {readyTonight.map((it) => <li key={it.id}><PosterCard item={it} /></li>)}
                </ul>
              </section>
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

            <div className="nj-sec-head" style={{ marginTop: 28 }}>
              <h2 className="nj-sec-h2">{q ? `Results for "${q}"` : 'Everything'}</h2>
              {items && <span className="nj-muted" style={{ fontSize: 14 }}>{shown.length} title{shown.length === 1 ? '' : 's'} on HL Cloud</span>}
            </div>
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
