// TitleMeta loader: sessionStorage cache + max 4 requests in flight.
import { useEffect, useState, type RefObject } from 'react'
import { api } from '../api'
import type { TitleMeta } from '../../../shared/protocol'

const MAX = 4
let inFlight = 0
const queue: (() => void)[] = []
const pending = new Map<string, Promise<TitleMeta | null>>()

function key(title: string, year?: number, kind?: string) { return `nj_meta:${kind || ''}:${title}:${year || ''}` }

function readCache(k: string): TitleMeta | null | undefined {
  try { const v = sessionStorage.getItem(k); return v == null ? undefined : JSON.parse(v) } catch { return undefined }
}
function writeCache(k: string, v: TitleMeta | null) {
  try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* full or blocked */ }
}

function next() {
  while (inFlight < MAX && queue.length) { inFlight++; queue.shift()!() }
}

export function fetchMeta(title: string, year?: number, kind?: 'movie' | 'show'): Promise<TitleMeta | null> {
  const k = key(title, year, kind)
  const cached = readCache(k)
  if (cached !== undefined) return Promise.resolve(cached)
  const p0 = pending.get(k)
  if (p0) return p0
  const p = new Promise<TitleMeta | null>((resolve) => {
    queue.push(() => {
      const qs = new URLSearchParams({ title, ...(year ? { year: String(year) } : {}), ...(kind ? { kind } : {}) })
      api<TitleMeta>(`/api/meta?${qs}`)
        .then((m) => { writeCache(k, m); resolve(m) })
        .catch(() => resolve(null)) // not cached: retry next visit
        .finally(() => { inFlight--; pending.delete(k); next() })
    })
    next()
  })
  pending.set(k, p)
  return p
}

/** Fetch meta once `ref` scrolls near the viewport (or immediately when no ref). */
export function useMeta(title: string | undefined, year?: number, kind?: 'movie' | 'show', ref?: RefObject<Element | null>): TitleMeta | null {
  const [meta, setMeta] = useState<TitleMeta | null>(() => (title ? readCache(key(title, year, kind)) ?? null : null))
  useEffect(() => {
    if (!title) return
    let alive = true
    const go = () => { fetchMeta(title, year, kind).then((m) => { if (alive) setMeta(m) }) }
    const el = ref?.current
    if (!el || typeof IntersectionObserver === 'undefined') { go(); return () => { alive = false } }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); go() }
    }, { rootMargin: '300px' })
    io.observe(el)
    return () => { alive = false; io.disconnect() }
  }, [title, year, kind, ref])
  return meta
}
