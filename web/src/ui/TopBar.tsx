import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { PrepJob } from '../../../shared/protocol'
import { IconLogout, IconSearch, Logo } from './icons'
import './ui.css'

/** Count of prep jobs queued/running, refreshed every 15 s. */
function usePrepCount(): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    const load = () => api<{ jobs: PrepJob[] }>('/api/prep')
      .then((r) => { if (alive) setN((r.jobs || []).filter((j) => j.state === 'running' || j.state === 'queued').length) })
      .catch(() => {})
    load()
    const t = setInterval(load, 15000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return n
}

export async function signOut() {
  try { await fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' }) } catch { /* offline: still leave */ }
}

export interface TopBarProps {
  /** controlled search (Library). Without it, Enter jumps to the library with ?q= */
  search?: string
  onSearch?: (q: string) => void
  /** override the prep count (PrepQueue knows it already) */
  prepCount?: number
}

export default function TopBar({ search, onSearch, prepCount }: TopBarProps) {
  const loc = useLocation()
  const nav = useNavigate()
  const polled = usePrepCount()
  const count = prepCount ?? polled
  const inputRef = useRef<HTMLInputElement>(null)
  const [local, setLocal] = useState('')
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); inputRef.current?.focus(); inputRef.current?.select() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const tab = (to: string, label: string, extra?: React.ReactNode) => {
    const current = to === '/host/library' ? loc.pathname.startsWith('/host/library') || loc.pathname.startsWith('/host/title') : loc.pathname.startsWith(to)
    return (
      <Link to={to} className="nj-tab" aria-current={current ? 'page' : undefined}>{label}{extra}</Link>
    )
  }

  return (
    <header className="nj-topbar">
      <div className="nj-wrap nj-topbar-in">
        <Link to="/host/library" className="nj-logo"><Logo /><span>Nightjar</span></Link>
        <nav aria-label="Host" className="nj-tabs">
          {tab('/host/library', 'Library')}
          {tab('/host/plan', 'Plan')}
          {tab('/host/live', 'Live Share')}
          {tab('/host/prep', 'Prep', count > 0 ? <span className="nj-count" aria-label={`${count} running`}>{count}</span> : null)}
        </nav>
        <div className="nj-spacer" />
        <form
          className="nj-search"
          role="search"
          onSubmit={(e) => { e.preventDefault(); if (!onSearch) nav(`/host/library?q=${encodeURIComponent(local)}`) }}
        >
          <label htmlFor="nj-search" className="nj-sr">Search HL Cloud</label>
          <IconSearch />
          <input
            id="nj-search"
            ref={inputRef}
            type="search"
            placeholder="Search HL Cloud"
            autoComplete="off"
            value={onSearch ? search ?? '' : local}
            onChange={(e) => (onSearch ? onSearch(e.target.value) : setLocal(e.target.value))}
            onKeyDown={(e) => { if (e.key === 'Escape') { (onSearch ?? setLocal)(''); e.currentTarget.blur() } }}
          />
          <kbd aria-hidden="true">&#8984;K</kbd>
        </form>
        <div className="nj-acct">
          <button type="button" className="nj-acct-btn" aria-label="Host account" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>H</button>
          {menu && (
            <div className="glass dark nj-acct-menu" role="menu">
              <button type="button" role="menuitem" className="g-btn" onClick={async () => { await signOut(); nav('/') }}>
                <IconLogout size={16} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
