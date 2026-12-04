// /host/plan — plan a movie night: date + time, 2–6 movies to vote on, then share the /n/:id invite link.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, ApiError, post } from '../api'
import { createRoom } from '../ui/rooms'
import { Emoji } from '../emoji'
import type { LibraryItem, NightCandidate } from '../../../shared/protocol'
import { Blobs, copyText, Faces, fmtWhen, MetaPoster, nightUrl, ranked, votersByFile, type NightView } from './common'

const MAX_CANDS = 6

function nextDays(n: number): Date[] {
  const out: Date[] = []
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  for (let i = 0; i < n; i++) out.push(new Date(d.getTime() + i * 86400_000))
  return out
}

function roomReq(item: LibraryItem | undefined, c: NightCandidate) {
  return {
    fileId: c.fileId,
    title: c.title,
    ...(c.year ? { year: c.year } : {}),
    ...(item?.audioId ? { audioId: item.audioId } : {}),
    ...(item?.audioTracks?.length ? { audioTracks: item.audioTracks } : {}),
    ...(item?.subs?.[0] ? { subsId: item.subs[0].id, subsLabel: item.subs[0].label } : {}),
  }
}

export default function PlannerPage() {
  const nav = useNavigate()
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [lib, setLib] = useState<LibraryItem[] | null>(null)
  const [libErr, setLibErr] = useState<string | null>(null)
  const [nights, setNights] = useState<NightView[]>([])

  const days = useMemo(() => nextDays(7), [])
  const [dayIdx, setDayIdx] = useState(() => {
    // the next Friday whose 9:30 PM is still ahead, else tomorrow
    const fri = days.findIndex((d) => d.getDay() === 5 && d.getTime() + 21.5 * 3600_000 > Date.now())
    return fri >= 0 ? fri : 1
  })
  const [time, setTime] = useState('21:30')
  const [title, setTitle] = useState('')
  const [maxVotes, setMaxVotes] = useState(2)
  const [closeBefore, setCloseBefore] = useState(0) // minutes before start
  const [picked, setPicked] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [made, setMade] = useState<NightView | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    api<{ host: boolean }>('/api/auth').then((r) => setAuthed(r.host)).catch(() => setAuthed(false))
  }, [])

  const loadNights = useCallback(() => {
    api<NightView[]>('/api/nights').then(setNights).catch(() => {})
  }, [])

  useEffect(() => {
    if (!authed) return
    api<LibraryItem[]>('/api/library').then(setLib).catch((e) => setLibErr(e instanceof Error ? e.message : 'Could not load the library'))
    loadNights()
    const t = setInterval(loadNights, 15_000)
    return () => clearInterval(t)
  }, [authed, loadNights])

  const movies = useMemo(() => (lib || []).filter((i) => i.kind === 'movie'), [lib])
  const byId = useMemo(() => new Map(movies.map((m) => [m.id, m])), [movies])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const list = s ? movies.filter((m) => m.title.toLowerCase().includes(s) || String(m.year || '').includes(s)) : movies
    // picked ones first so they stay visible
    return [...list.filter((m) => picked.includes(m.id)), ...list.filter((m) => !picked.includes(m.id))].slice(0, 48)
  }, [movies, q, picked])

  const startsAt = useMemo(() => {
    const [h, m] = time.split(':').map(Number)
    const d = new Date(days[dayIdx]!)
    d.setHours(h || 0, m || 0, 0, 0)
    return d.getTime()
  }, [days, dayIdx, time])

  const toggle = (id: string) => {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_CANDS ? p : [...p, id]))
  }

  async function create() {
    setErr(null)
    if (picked.length < 2) { setErr('Pick at least 2 movies to vote on.'); return }
    if (startsAt < Date.now() - 5 * 60_000) { setErr('That time has already passed.'); return }
    setBusy(true)
    try {
      const candidates: NightCandidate[] = picked.map((id) => {
        const m = byId.get(id)!
        return { fileId: m.id, title: m.title, ...(m.year ? { year: m.year } : {}), status: m.status }
      })
      const n = await post<NightView>('/api/nights', {
        ...(title.trim() ? { title: title.trim() } : {}),
        startsAt,
        votesCloseAt: startsAt - closeBefore * 60_000,
        maxVotes: Math.min(maxVotes, picked.length),
        candidates,
      })
      setMade(n)
      setPicked([])
      setTitle('')
      loadNights()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create the night')
    } finally {
      setBusy(false)
    }
  }

  async function copy(id: string) {
    if (await copyText(nightUrl(id))) { setCopied(id); setTimeout(() => setCopied(null), 1800) }
  }
  async function share(n: NightView) {
    const url = nightUrl(n.id)
    const data = { title: n.title, text: `${n.title} — vote for the movie and RSVP`, url }
    try {
      if (navigator.share) await navigator.share(data)
      else await copy(n.id)
    } catch { /* cancelled */ }
  }
  async function openRoom(n: NightView) {
    setErr(null)
    try {
      if (n.roomCode) { nav(`/r/${n.roomCode}`); return }
      const lead = n.candidates.find((c) => c.fileId === n.leader) || n.candidates[0]!
      const code = await createRoom(roomReq(byId.get(lead.fileId), lead))
      await post(`/api/nights/${n.id}/room`, { code })
      nav(`/r/${code}`)
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not open the room')
    }
  }
  async function remove(n: NightView) {
    if (!confirm(`Delete "${n.title}"? The invite link stops working.`)) return
    try { await api(`/api/nights/${n.id}`, { method: 'DELETE' }); loadNights(); if (made?.id === n.id) setMade(null) } catch { /* ignore */ }
  }

  if (authed === null) return <div className="lg-page"><Blobs /></div>
  if (!authed) {
    return (
      <div className="lg-page"><Blobs />
        <div className="lg-wrap" style={{ maxWidth: 520, paddingTop: '18vh' }}>
          <div className="lg-glass lg-pad lg-stack">
            <h1 className="lg-h2">Hosts only</h1>
            <p className="lg-muted">Sign in with the host PIN to plan a movie night.</p>
            <Link className="lg-btn lg-primary" to="/host">Sign in</Link>
          </div>
        </div>
      </div>
    )
  }

  const upcoming = nights.filter((n) => n.startsAt + 3 * 3600_000 > Date.now())
  const past = nights.filter((n) => n.startsAt + 3 * 3600_000 <= Date.now())

  return (
    <div className="lg-page"><Blobs />
      <div className="lg-wrap">
        <header className="lg-top">
          <Link to="/host/library" className="lg-brand"><Emoji id="moon_owl" size={26} /> Nightjar</Link>
          <span className="lg-spacer" />
          <Link to="/host/library" className="lg-btn">Library</Link>
        </header>

        <div style={{ marginBottom: 22 }}>
          <h1 className="lg-h1">Plan a movie night</h1>
          <p className="lg-muted" style={{ margin: '8px 0 0' }}>Pick a time and a few films. Friends vote and RSVP from one link.</p>
        </div>

        <div className="lg-grid2">
          <section className="lg-glass lg-pad lg-stack" aria-label="When">
            <div>
              <p className="lg-label">Date</p>
              <div className="lg-row" role="group" aria-label="Date">
                {days.map((d, i) => (
                  <button key={i} type="button" className="lg-chip" aria-pressed={i === dayIdx} onClick={() => setDayIdx(i)}>
                    {i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })}
                    <small>{d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="lg-row" style={{ gap: 16, alignItems: 'flex-end' }}>
              <label style={{ flex: '1 1 140px' }}>
                <p className="lg-label">Start time</p>
                <input className="lg-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
              <label style={{ flex: '2 1 220px' }}>
                <p className="lg-label">Name</p>
                <input className="lg-input" maxLength={80} value={title} placeholder={`${days[dayIdx]!.toLocaleDateString('en-US', { weekday: 'long' })} movie night`} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </div>
            <p className="lg-small lg-muted" style={{ margin: 0 }}>{fmtWhen(startsAt, { tz: true })} · friends see it in their own time zone</p>
            <div className="lg-row" style={{ gap: 20 }}>
              <div>
                <p className="lg-label">Votes each</p>
                <div className="lg-seg" role="group" aria-label="Votes per person">
                  {[1, 2, 3].map((v) => <button key={v} type="button" aria-pressed={maxVotes === v} onClick={() => setMaxVotes(v)}>{v}</button>)}
                </div>
              </div>
              <div>
                <p className="lg-label">Voting closes</p>
                <div className="lg-seg" role="group" aria-label="Voting closes">
                  {[[0, 'At start'], [60, '1 h before'], [120, '2 h before']].map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={closeBefore === v} onClick={() => setCloseBefore(v as number)}>{l}</button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="lg-glass lg-pad lg-stack" aria-label="Movies">
            <div className="lg-row" style={{ justifyContent: 'space-between' }}>
              <h2 className="lg-h2">Movies to vote on</h2>
              <span className="lg-pill" style={{ color: picked.length >= 2 ? 'var(--lg-mint)' : undefined }}>{picked.length} / {MAX_CANDS}</span>
            </div>
            <input className="lg-input" type="search" placeholder="Search the library" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the library" />
            {libErr && <p className="lg-err">{libErr}</p>}
            {!lib && !libErr && <p className="lg-muted">Loading the library…</p>}
            <div className="lg-cands" style={{ maxHeight: 520, overflowY: 'auto', padding: 4 }}>
              {shown.map((m) => {
                const on = picked.includes(m.id)
                return (
                  <button key={m.id} type="button" className="lg-cand" aria-pressed={on} onClick={() => toggle(m.id)} disabled={!on && picked.length >= MAX_CANDS} aria-label={`${m.title}${m.year ? ` (${m.year})` : ''}`}>
                    <MetaPoster title={m.title} year={m.year} />
                    {on && <span className="lg-tick" aria-hidden="true">{picked.indexOf(m.id) + 1}</span>}
                    <div className="lg-cap">{m.title}</div>
                    <span className={`lg-pill ${m.status}`}>{m.status === 'ready' ? 'Ready' : m.status === 'prep' ? 'Will be prepped' : 'Unknown'}{m.year ? ` · ${m.year}` : ''}</span>
                  </button>
                )
              })}
            </div>
            {err && <p className="lg-err" role="alert">{err}</p>}
            <button type="button" className="lg-btn lg-primary lg-big lg-block" disabled={busy || picked.length < 2} onClick={create}>
              {busy ? 'Creating…' : 'Create & get invite link'}
            </button>
          </section>
        </div>

        {made && (
          <section className="lg-glass lg-pad lg-stack" style={{ marginTop: 20 }} aria-live="polite">
            <h2 className="lg-h2">Invite link ready</h2>
            <p className="lg-muted" style={{ margin: 0 }}>{made.title} · {fmtWhen(made.startsAt)} · drop this in the group chat.</p>
            <div className="lg-link">
              <code>{nightUrl(made.id)}</code>
              <button type="button" className="lg-btn" onClick={() => copy(made.id)}>{copied === made.id ? 'Copied' : 'Copy'}</button>
              <button type="button" className="lg-btn lg-primary" onClick={() => share(made)}>Share</button>
            </div>
            <div className="lg-row">
              <Link className="lg-btn" to={`/n/${made.id}`}>See the invite page</Link>
              <button type="button" className="lg-btn" onClick={() => openRoom(made)}>Open room for this night</button>
            </div>
          </section>
        )}

        <section style={{ marginTop: 28 }} aria-label="Upcoming nights">
          <h2 className="lg-h2" style={{ marginBottom: 14 }}>Upcoming nights</h2>
          {upcoming.length === 0 && <p className="lg-muted">Nothing planned yet.</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
            {[...upcoming, ...past].map((n) => <NightCard key={n.id} n={n} past={past.includes(n)} copied={copied === n.id} onCopy={() => copy(n.id)} onShare={() => share(n)} onRoom={() => openRoom(n)} onDelete={() => remove(n)} />)}
          </div>
        </section>
      </div>
    </div>
  )
}

function NightCard({ n, past, copied, onCopy, onShare, onRoom, onDelete }: { n: NightView; past: boolean; copied: boolean; onCopy: () => void; onShare: () => void; onRoom: () => void; onDelete: () => void }) {
  const voters = votersByFile(n)
  const total = Object.keys(n.votes).length
  const max = Math.max(1, ...Object.values(n.tally))
  const ins = Object.entries(n.rsvps).filter(([, s]) => s === 'in').map(([k]) => k)
  const maybes = Object.values(n.rsvps).filter((s) => s === 'maybe').length
  return (
    <article className="lg-glass lg-pad lg-stack" style={{ opacity: past ? 0.65 : 1 }}>
      <div>
        <div className="lg-row" style={{ justifyContent: 'space-between' }}>
          <h3 className="lg-h2" style={{ fontSize: 19 }}>{n.title}</h3>
          {n.closed ? <span className="lg-pill">Votes closed</span> : <span className="lg-pill live">Voting</span>}
        </div>
        <p className="lg-small lg-muted" style={{ margin: '4px 0 0' }}>{fmtWhen(n.startsAt)} · {total} voted · {ins.length} in{maybes ? ` · ${maybes} maybe` : ''}{n.roomCode ? ` · Room ${n.roomCode}` : ''}</p>
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        {ranked(n).map(({ c, votes }, i) => (
          <div key={c.fileId}>
            <div className="lg-row lg-small" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontWeight: i === 0 && votes ? 700 : 500 }}>{c.title}{c.status === 'prep' ? ' · prep' : ''}</span>
              <span className="lg-muted">{votes}</span>
            </div>
            <div className={`lg-bar ${i === 0 && votes ? '' : 'alt'}`}><i style={{ width: `${(votes / max) * 100}%` }} /></div>
            {voters[c.fileId]!.length > 0 && <div style={{ marginTop: 6 }}><Faces names={voters[c.fileId]!} size={22} /></div>}
          </div>
        ))}
      </div>
      <div className="lg-row">
        <button type="button" className="lg-btn" onClick={onCopy}>{copied ? 'Copied' : 'Copy link'}</button>
        <button type="button" className="lg-btn" onClick={onShare}>Share</button>
        {!past && <button type="button" className="lg-btn lg-primary" onClick={onRoom}>{n.roomCode ? 'Go to room' : 'Open room'}</button>}
        <button type="button" className="lg-btn" onClick={onDelete} aria-label={`Delete ${n.title}`}>Delete</button>
      </div>
    </article>
  )
}
