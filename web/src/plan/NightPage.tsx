// /n/:id — the public invite: countdown, vote for the movie, RSVP, add to calendar, join the room when it's time.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, loadIdentity, post, saveIdentity } from '../api'
import { Emoji } from '../emoji'
import { Blobs, colorFor, Face, Faces, fmtWhen, PlainPoster, ranked, votersByFile, type NightView } from './common'

const POLL_MS = 10_000
const JOIN_WINDOW_MS = 30 * 60_000

type Rsvp = 'in' | 'maybe' | 'no'

function findKey<T>(rec: Record<string, T>, name: string): string | undefined {
  const l = name.toLowerCase()
  return Object.keys(rec).find((k) => k.toLowerCase() === l)
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export default function NightPage() {
  const { id = '' } = useParams()
  const [night, setNight] = useState<NightView | null>(null)
  const [missing, setMissing] = useState(false)
  const [name, setName] = useState<string>(() => loadIdentity()?.name || '')
  const [draft, setDraft] = useState('')
  const [askName, setAskName] = useState(false)
  const pendingRef = useRef<null | ((n: string) => void)>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const now = useNow()

  const load = useCallback(async () => {
    try {
      setNight(await api<NightView>(`/api/nights/${encodeURIComponent(id)}`))
      setMissing(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setMissing(true)
    }
  }, [id])

  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => { if (night) document.title = `${night.title} · Nightjar` }, [night])

  const myVoteKey = night && name ? findKey(night.votes, name) : undefined
  const myVotes = (night && myVoteKey ? night.votes[myVoteKey] : undefined) || []
  const myRsvpKey = night && name ? findKey(night.rsvps, name) : undefined
  const myRsvp = night && myRsvpKey ? night.rsvps[myRsvpKey] : undefined

  /** run `fn` once we know the visitor's name */
  function withName(fn: (n: string) => void) {
    if (name) { fn(name); return }
    pendingRef.current = fn
    setAskName(true)
  }

  function submitName(e: React.FormEvent) {
    e.preventDefault()
    const n = draft.replace(/\s+/g, ' ').trim().slice(0, 24)
    if (!n) return
    const prev = loadIdentity()
    saveIdentity({ name: n, color: prev?.color || colorFor(n) })
    setName(n)
    setAskName(false)
    const fn = pendingRef.current
    pendingRef.current = null
    fn?.(n)
  }

  async function sendVote(who: string, fileIds: string[]) {
    setErr(null)
    setBusy(true)
    try { setNight(await post<NightView>(`/api/nights/${id}/vote`, { name: who, fileIds })) } catch (e) { setErr(e instanceof Error ? e.message : 'Vote failed') } finally { setBusy(false) }
  }
  function toggleVote(fileId: string) {
    if (!night) return
    withName((who) => {
      const key = findKey(night.votes, who)
      const mine = (key ? night.votes[key] : []) || []
      let next = mine.includes(fileId) ? mine.filter((f) => f !== fileId) : [...mine, fileId]
      if (next.length > night.maxVotes) next = next.slice(next.length - night.maxVotes) // swap out the oldest pick
      sendVote(who, next)
    })
  }
  function rsvp(status: Rsvp) {
    withName(async (who) => {
      setErr(null)
      try { setNight(await post<NightView>(`/api/nights/${id}/rsvp`, { name: who, status })) } catch (e) { setErr(e instanceof Error ? e.message : 'RSVP failed') }
    })
  }

  if (missing) {
    return (
      <div className="lg-page"><Blobs />
        <div className="lg-wrap" style={{ maxWidth: 520, paddingTop: '18vh' }}>
          <div className="lg-glass lg-pad lg-stack">
            <h1 className="lg-h2">This movie night isn't around</h1>
            <p className="lg-muted">The link may be old, or the host deleted it. Ask them for a fresh one.</p>
            <Link className="lg-btn" to="/">Go to Nightjar</Link>
          </div>
        </div>
      </div>
    )
  }
  if (!night) return <div className="lg-page"><Blobs /><div className="lg-wrap"><p className="lg-muted">Loading…</p></div></div>

  const left = Math.max(0, night.startsAt - now)
  const parts = [
    [Math.floor(left / 86400_000), 'DAYS'],
    [Math.floor((left % 86400_000) / 3600_000), 'HOURS'],
    [Math.floor((left % 3600_000) / 60_000), 'MINUTES'],
    [Math.floor((left % 60_000) / 1000), 'SEC'],
  ] as const
  const started = left === 0
  const canJoin = !!night.roomCode && now >= night.startsAt - JOIN_WINDOW_MS
  const voters = votersByFile(night)
  const max = Math.max(1, ...Object.values(night.tally))
  const totalVoters = Object.keys(night.votes).length
  const ins = Object.entries(night.rsvps).filter(([, s]) => s === 'in').map(([k]) => k)
  const maybes = Object.entries(night.rsvps).filter(([, s]) => s === 'maybe').map(([k]) => k)
  const leadC = night.candidates.find((c) => c.fileId === night.leader)
  const votesLeft = night.maxVotes - myVotes.length

  return (
    <div className="lg-page"><Blobs />
      <div className="lg-wrap" style={{ maxWidth: 980 }}>
        <header className="lg-top">
          <Link to="/" className="lg-brand"><Emoji id="moon_owl" size={26} /> Nightjar</Link>
          <span className="lg-spacer" />
          {name && <span className="lg-row lg-small lg-muted"><Face name={name} size={26} /> {name} <button type="button" className="lg-btn" style={{ minHeight: 32, padding: '0 12px', fontSize: 13 }} onClick={() => { setDraft(name); pendingRef.current = null; setAskName(true) }}>Change</button></span>}
        </header>

        <div className="lg-grid2">
          <div className="lg-stack">
            <section className="lg-glass lg-pad lg-stack">
              <div className="lg-row lg-small lg-muted"><Face name={night.host} size={26} /> Hosted by {night.host}</div>
              <div>
                <p className="lg-label" style={{ color: 'var(--lg-coral)' }}>You're invited</p>
                <h1 className="lg-h1">{night.title}</h1>
                <p className="lg-muted" style={{ margin: '8px 0 0' }}>{fmtWhen(night.startsAt, { tz: true })}{night.roomCode ? ` · Room ${night.roomCode}` : ''}</p>
              </div>
              {started ? (
                <p className="lg-h2" style={{ color: 'var(--lg-mint)' }}>It's movie time.</p>
              ) : (
                <div className="lg-count" role="timer" aria-label="Time until the movie starts">
                  {parts.map(([v, l]) => (
                    <div key={l} className="lg-glass"><b>{String(v).padStart(2, '0')}</b><span>{l}</span></div>
                  ))}
                </div>
              )}
              {canJoin ? (
                <Link className="lg-btn lg-primary lg-big lg-block" to={`/r/${night.roomCode}`}>Join the room</Link>
              ) : night.roomCode ? (
                <p className="lg-small lg-muted" style={{ margin: 0 }}>The room opens {fmtWhen(night.startsAt - JOIN_WINDOW_MS)}.</p>
              ) : null}
            </section>

            <section className="lg-glass lg-pad lg-stack" aria-label="RSVP">
              <h2 className="lg-h2">Are you coming?</h2>
              <div className="lg-seg" role="group" aria-label="RSVP">
                {([['in', "I'm in"], ['maybe', 'Maybe'], ['no', "Can't"]] as const).map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={myRsvp === v} onClick={() => rsvp(v)}>{l}</button>
                ))}
              </div>
              {(ins.length > 0 || maybes.length > 0) && (
                <div className="lg-row">
                  <Faces names={ins} />
                  <span className="lg-small lg-muted">
                    {ins.length ? `${ins.length} in` : ''}{ins.length && maybes.length ? ' · ' : ''}{maybes.length ? `${maybes.join(', ')} said maybe` : ''}
                  </span>
                </div>
              )}
              <a className="lg-btn" href={`/api/nights/${night.id}/ics`} download>Add to calendar</a>
            </section>
          </div>

          <section className="lg-glass lg-pad lg-stack" aria-label="Vote for the movie">
            <div className="lg-row" style={{ justifyContent: 'space-between' }}>
              <h2 className="lg-h2">Vote for the movie</h2>
              {night.closed ? <span className="lg-pill">Votes closed</span> : <span className="lg-pill live">Live</span>}
            </div>
            <p className="lg-small lg-muted" style={{ margin: 0 }}>
              {night.closed
                ? `Voting closed${leadC ? ` · ${leadC.title} won` : ''}`
                : `Pick up to ${night.maxVotes} · ${totalVoters} ${totalVoters === 1 ? 'friend has' : 'friends have'} voted${name ? ` · you have ${votesLeft} ${votesLeft === 1 ? 'vote' : 'votes'} left` : ''} · closes ${fmtWhen(night.votesCloseAt)}`}
            </p>
            {ranked(night).map(({ c, votes }, i) => {
              const mine = myVotes.includes(c.fileId)
              const lead = i === 0 && votes > 0
              return (
                <div key={c.fileId} className={`lg-vote${lead ? ' lead' : ''}`}>
                  <PlainPoster title={c.title} year={c.year} />
                  <div style={{ minWidth: 0 }}>
                    <div className="lg-row" style={{ gap: 6 }}>
                      {lead && <span className="lg-pill" style={{ color: 'var(--lg-coral)' }}>Leading</span>}
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</strong>
                    </div>
                    <div className="lg-small lg-muted" style={{ margin: '2px 0 6px' }}>{c.year ? `${c.year} · ` : ''}{c.status === 'prep' ? 'Will be prepped before the night' : 'Ready · plays now'}</div>
                    <div className={`lg-bar${lead ? '' : ' alt'}`}><i style={{ width: `${(votes / max) * 100}%` }} /></div>
                    <div className="lg-row lg-small" style={{ marginTop: 6 }}>
                      <span>{votes} {votes === 1 ? 'vote' : 'votes'}</span>
                      {voters[c.fileId]!.length > 0 ? <Faces names={voters[c.fileId]!} size={22} /> : <span className="lg-muted">Be first</span>}
                    </div>
                  </div>
                  <button type="button" className={`lg-btn${mine ? ' lg-primary' : ''}`} disabled={night.closed || busy} aria-pressed={mine} onClick={() => toggleVote(c.fileId)}>
                    {mine ? 'Voted' : 'Vote'}
                  </button>
                </div>
              )
            })}
            {err && <p className="lg-err" role="alert">{err}</p>}
          </section>
        </div>
      </div>

      {askName && (
        <div role="dialog" aria-modal="true" aria-label="Your name" style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(5,4,10,.55)', padding: 16, zIndex: 10 }} onClick={(e) => { if (e.target === e.currentTarget) setAskName(false) }}>
          <form className="lg-glass lg-pad lg-stack" style={{ width: 'min(420px, 100%)' }} onSubmit={submitName}>
            <h2 className="lg-h2">What should we call you?</h2>
            <p className="lg-small lg-muted" style={{ margin: 0 }}>Friends see this next to your vote. Saved on this device.</p>
            <input className="lg-input" autoFocus maxLength={24} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Your name" aria-label="Your name" />
            <button type="submit" className="lg-btn lg-primary lg-block" disabled={!draft.trim()}>Continue</button>
          </form>
        </div>
      )}
    </div>
  )
}
