// Glass GIF picker: GIPHY search through our worker proxy (/api/gifs), chips, masonry grid.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { GifRef, GifSearchRes } from '../../../shared/protocol'
import './gif.css'

export interface GifPickerProps { roomCode: string; onPick: (g: GifRef) => void; initialQuery?: string }

const CHIPS: { label: string; q: string }[] = [
  { label: 'Trending', q: '' },
  { label: 'Shocked', q: 'shocked' },
  { label: 'LOL', q: 'lol' },
  { label: 'Crying', q: 'crying' },
  { label: 'Hype', q: 'hype' },
]

type Page = { gifs: GifRef[]; next?: string }
/** in-memory cache per query (+offset), lives for the tab */
const cache = new Map<string, Page>()
class GifError extends Error {
  status: number
  constructor(status: number, msg: string) { super(msg); this.status = status }
}

async function searchGifs(roomCode: string, q: string, offset = 0, signal?: AbortSignal): Promise<Page> {
  const key = `${q.toLowerCase()}|${offset}`
  const hit = cache.get(key)
  if (hit) return hit
  const u = `/api/gifs?q=${encodeURIComponent(q)}&room=${encodeURIComponent(roomCode)}&limit=24&offset=${offset}`
  const r = await fetch(u, { signal, credentials: 'same-origin' })
  if (!r.ok) {
    const b = (await r.json().catch(() => ({}))) as { error?: string }
    throw new GifError(r.status, b.error || `HTTP ${r.status}`)
  }
  const body = (await r.json()) as GifSearchRes
  const page = { gifs: body.gifs || [], next: body.next }
  cache.set(key, page)
  return page
}

function useInView<T extends Element>(rootMargin = '200px') {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); setVisible(true); return }
    const io = new IntersectionObserver(([e]) => {
      setVisible(e.isIntersecting)
      if (e.isIntersecting) setSeen(true)
    }, { rootMargin })
    io.observe(el)
    return () => io.disconnect()
  }, [rootMargin])
  return { ref, seen, visible }
}

/** a looping GIF tile (mp4/webp) */
export function GifView({ gif, width }: { gif: GifRef; width: number }) {
  const { ref, seen, visible } = useInView<HTMLDivElement>()
  const vid = useRef<HTMLVideoElement>(null)
  const isMp4 = /\.mp4(\?|$)/i.test(gif.url)
  useEffect(() => {
    const v = vid.current
    if (!v) return
    if (visible) v.play().catch(() => {})
    else v.pause()
  }, [visible, seen])
  return (
    <div ref={ref} className="nj-gifview" style={{ width, aspectRatio: `${gif.w} / ${gif.h}` }}>
      {seen && (isMp4 ? (
        <video ref={vid} src={gif.url} muted loop playsInline autoPlay preload="metadata" aria-label={gif.title || 'GIF'} />
      ) : (
        <img src={gif.url} alt={gif.title || 'GIF'} loading="lazy" decoding="async" />
      ))}
    </div>
  )
}

function IconSearch() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
    </svg>
  )
}
function IconX() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

export default function GifPicker({ roomCode, onPick, initialQuery = '' }: GifPickerProps) {
  const [input, setInput] = useState(initialQuery)
  const [q, setQ] = useState(initialQuery.trim())
  const [gifs, setGifs] = useState<GifRef[]>([])
  const [next, setNext] = useState<string | undefined>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ status: number; msg: string } | null>(null)
  const [width, setWidth] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)

  // debounce typing → query
  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 350)
    return () => clearTimeout(t)
  }, [input])

  useEffect(() => {
    const ac = new AbortController()
    setLoading(true)
    setError(null)
    searchGifs(roomCode, q, 0, ac.signal)
      .then((p) => { setGifs(p.gifs); setNext(p.next) })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return
        setGifs([]); setNext(undefined)
        setError(e instanceof GifError ? { status: e.status, msg: e.message } : { status: 0, msg: 'Network error' })
      })
      .finally(() => { if (!ac.signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [roomCode, q])

  const more = () => {
    if (!next || loading) return
    setLoading(true)
    searchGifs(roomCode, q, Number(next))
      .then((p) => { setGifs((g) => [...g, ...p.gifs.filter((x) => !g.some((y) => y.id === x.id))]); setNext(p.next) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useLayoutEffect(() => {
    const el = gridRef.current
    if (!el) return
    setWidth(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const GAP = 8
  const cols = width && width < 300 ? 2 : 3
  const colW = width ? Math.floor((width - GAP * (cols - 1)) / cols) : 0
  const columns = useMemo(() => {
    const out: GifRef[][] = Array.from({ length: cols }, () => [])
    const hts = new Array(cols).fill(0)
    for (const g of gifs) {
      let i = 0
      for (let c = 1; c < cols; c++) if (hts[c] < hts[i]) i = c
      out[i].push(g)
      hts[i] += g.h / g.w + 0.05
    }
    return out
  }, [gifs, cols])

  // arrow keys move between tiles (left/right across columns, up/down within)
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    const c = Number(t.dataset.col), r = Number(t.dataset.row)
    if (Number.isNaN(c)) return
    let nc = c, nr = r
    if (e.key === 'ArrowDown') nr++
    else if (e.key === 'ArrowUp') nr--
    else if (e.key === 'ArrowRight') nc++
    else if (e.key === 'ArrowLeft') nc--
    else return
    e.preventDefault()
    nc = Math.max(0, Math.min(cols - 1, nc))
    const col = columns[nc] || []
    nr = Math.max(0, Math.min(col.length - 1, nr))
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-col="${nc}"][data-row="${nr}"]`)?.focus()
  }

  const activeChip = CHIPS.find((c) => c.q === q.toLowerCase())
  const unconfigured = error?.status === 503

  return (
    <div className="nj-gifp" onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation() }}>
      <div className="nj-gifp-search">
        <label htmlFor="nj-gif-search" className="nj-gif-sr">Search GIFs</label>
        <span className="nj-gifp-mag"><IconSearch /></span>
        <input
          id="nj-gif-search"
          type="search"
          placeholder="Search GIPHY"
          autoComplete="off"
          maxLength={50}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); setQ(input.trim()) }
            if (e.key === 'ArrowDown') { e.preventDefault(); gridRef.current?.querySelector<HTMLButtonElement>('button')?.focus() }
          }}
        />
        {input && (
          <button type="button" className="nj-gifp-clear" aria-label="Clear search" onClick={() => { setInput(''); setQ('') }}><IconX /></button>
        )}
      </div>
      <div className="nj-gifp-chips" role="group" aria-label="GIF categories">
        {CHIPS.map((c) => (
          <button
            key={c.label}
            type="button"
            aria-pressed={activeChip === c}
            className={`nj-gifp-chip${activeChip === c ? ' on' : ''}`}
            onClick={() => { setInput(c.q); setQ(c.q) }}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="nj-gifp-scroll">
        <div
          ref={gridRef}
          className="nj-gifp-grid"
          role="group"
          aria-label={q ? `GIF results for ${q}` : 'Trending GIFs'}
          aria-busy={loading}
          onKeyDown={onGridKey}
        >
          {error ? (
            <div className="nj-gifp-msg" role="status">
              {unconfigured ? (
                <><strong>GIFs aren't set up yet</strong><span>The host still needs to add a GIPHY key.</span></>
              ) : error.status === 429 ? (
                <><strong>Easy there</strong><span>Too many searches. Try again in a minute.</span></>
              ) : error.status === 403 ? (
                <><strong>Join the room first</strong><span>GIF search works inside a live room.</span></>
              ) : (
                <><strong>Couldn't load GIFs</strong><span>{error.msg}</span></>
              )}
            </div>
          ) : !loading && gifs.length === 0 ? (
            <div className="nj-gifp-msg" role="status"><strong>No GIFs for “{q}”</strong><span>Try another word.</span></div>
          ) : colW > 0 ? (
            columns.map((col, ci) => (
              <div key={ci} className="nj-gifp-col" style={{ width: colW }}>
                {col.map((g, ri) => (
                  <button
                    key={g.id}
                    type="button"
                    className="nj-gifp-tile"
                    data-col={ci}
                    data-row={ri}
                    aria-label={`GIF: ${g.title || 'untitled'}`}
                    onClick={() => onPick(g)}
                  >
                    <GifView gif={g} width={colW} />
                    <span aria-hidden="true" className="nj-gif-badge">GIF</span>
                  </button>
                ))}
              </div>
            ))
          ) : null}
          {loading && gifs.length === 0 && !error && (
            <div className="nj-gifp-msg" role="status"><span className="nj-gifp-spin" aria-hidden="true" />Loading GIFs…</div>
          )}
        </div>
        {next && !error && gifs.length > 0 && (
          <button type="button" className="nj-gifp-more" onClick={more} disabled={loading}>{loading ? 'Loading…' : 'More GIFs'}</button>
        )}
      </div>
      <div className="nj-gifp-foot">Powered by GIPHY</div>
    </div>
  )
}
