import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, api, post } from '../api'
import type { PrepJob } from '../../../shared/protocol'
import TopBar from '../ui/TopBar'
import ErrorCard from '../ui/ErrorCard'
import { DuoPoster } from '../ui/PosterCard'
import { fmtEta, timeAgo } from '../ui/format'
import { createRoom } from '../ui/rooms'
import { IconCheck, IconLaptop, IconPlay, IconWave } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

interface PrepRes { jobs: PrepJob[]; helper: { online: boolean; lastSeen?: number; host?: string } }

function stateLabel(j: PrepJob, queuePos: number): { text: string; tone: 'amber' | 'mint' | 'muted' | 'coral' } {
  if (j.state === 'running') return { text: 'Making audio', tone: 'amber' }
  if (j.state === 'done') return { text: 'Ready', tone: 'mint' }
  if (j.state === 'failed') return { text: 'Failed', tone: 'coral' }
  return { text: queuePos === 1 ? 'Queued · next' : `Queued · ${queuePos}${queuePos === 2 ? 'nd' : queuePos === 3 ? 'rd' : 'th'}`, tone: 'muted' }
}

export default function PrepQueue() {
  const nav = useNavigate()
  const [data, setData] = useState<PrepRes | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(() => {
    api<PrepRes>('/api/prep')
      .then((r) => { setData({ jobs: r.jobs || [], helper: r.helper || { online: false } }); setError(false) })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) nav('/host', { replace: true })
        else setError(true)
      })
  }, [nav])

  useEffect(() => {
    load()
    const t = setInterval(load, 2000)
    return () => clearInterval(t)
  }, [load])

  const cancel = async (j: PrepJob) => {
    setBusy(j.id); setMsg('')
    try { await post(`/api/prep/${encodeURIComponent(j.id)}/cancel`, {}); load() }
    catch { setMsg(`Couldn't cancel ${j.title}.`) }
    finally { setBusy('') }
  }

  const start = async (j: PrepJob) => {
    setBusy(j.id); setMsg('')
    try {
      const m = /^(.*?)(?:\s*\((\d{4})\))?$/.exec(j.title)
      const code = await createRoom({ fileId: j.fileId, title: m?.[1] || j.title, year: m?.[2] ? Number(m[2]) : undefined, audioId: j.audioId })
      nav(`/r/${code}`)
    } catch { setMsg("Couldn't open a room. Try again in a moment.") }
    finally { setBusy('') }
  }

  const jobs = data?.jobs || []
  const running = jobs.filter((j) => j.state === 'running').length
  const queued = jobs.filter((j) => j.state === 'queued')
  const done = jobs.filter((j) => j.state === 'done').length
  const order = { running: 0, queued: 1, failed: 2, done: 3 } as const
  const sorted = jobs.slice().sort((a, b) => order[a.state] - order[b.state] || (a.state === 'done' ? b.updatedAt - a.updatedAt : a.updatedAt - b.updatedAt))
  const helper = data?.helper

  return (
    <div className="nj-page tint-night">
      <TopBar prepCount={running + queued.length} />
      <main className="nj-wrap" style={{ paddingTop: 28, paddingBottom: 48 }}>
        <div className="nj-pq-head">
          <div>
            <h1 className="nj-pq-h1">Make it playable</h1>
            <p className="nj-muted" style={{ margin: '8px 0 0', fontSize: 17 }}>So every friend's browser can play the original file.</p>
          </div>
          <Link to="/host/library?f=prep" className="nj-btn"><IconPlay /> Add a movie</Link>
        </div>

        <section className="nj-card nj-pq-explain" aria-label="How this works">
          <span className="nj-err-icon amber" aria-hidden="true"><IconWave size={22} /></span>
          <p>Most HL Cloud files carry Dolby or DTS audio that browsers can't play. Nightjar adds an English AAC audio track <span className="nj-muted">(≈150 MB)</span> next to the original file — the video is never touched.</p>
        </section>

        {error && !data ? (
          <div className="nj-center">
            <ErrorCard kind="offline" context="Loading the queue" title="Can't reach Nightjar" body="We'll keep trying every 2 seconds.">
              <button type="button" className="nj-btn" onClick={load}>Retry now</button>
            </ErrorCard>
          </div>
        ) : (
          <div className="nj-pq-cols">
            <section className="nj-card" aria-labelledby="q-h" style={{ flex: '2 1 560px', minWidth: 0 }}>
              <div className="nj-pq-qhead">
                <h2 id="q-h" className="nj-h2" style={{ margin: 0 }}>Queue</h2>
                {data && <span className="nj-muted" style={{ fontSize: 14 }}>{running} working · {queued.length} waiting · {done} ready</span>}
              </div>
              {!data ? (
                <div className="nj-center" style={{ padding: 32 }}><div className="nj-spin" role="status" aria-label="Loading queue" /></div>
              ) : sorted.length === 0 ? (
                <div className="nj-empty" style={{ padding: '32px 0 8px' }}>
                  <h3 className="nj-display">Nothing in the queue</h3>
                  <p className="nj-muted">Pick a title marked Needs prep and press Make it playable.</p>
                  <Link to="/host/library" className="nj-ghost">Open the library</Link>
                </div>
              ) : (
                <ul className="nj-pq-list">
                  {sorted.map((j) => {
                    const pos = j.state === 'queued' ? queued.indexOf(j) + 1 : 0
                    const s = stateLabel(j, pos)
                    const pct = j.state === 'done' ? 100 : Math.max(0, Math.min(100, Math.round(j.pct || 0)))
                    return (
                      <li key={j.id}>
                        <div className="nj-pq-poster"><DuoPoster title={j.title.replace(/\s*\(\d{4}\)$/, '')} size="sm" /></div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="nj-pq-title">
                            <h3>{j.title}</h3>
                            <span className={`nj-pq-state ${s.tone}`}>
                              {j.state === 'done' ? <IconCheck size={14} /> : <span className={`nj-dot ${s.tone === 'coral' ? 'coral' : s.tone}`} aria-hidden="true" />}
                              {s.text}
                            </span>
                          </div>
                          {(j.detail || j.error) && <p className="nj-pq-detail">{j.state === 'failed' ? j.error || j.detail : j.detail}</p>}
                          <div className="nj-pq-prog">
                            <div className={`nj-bar${j.state === 'done' ? ' done' : ''}`} role="progressbar" aria-label={`${j.title} audio`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                              <div style={{ width: `${pct}%` }} />
                            </div>
                            <span className="nj-pq-pct">
                              {j.state === 'running' ? <>{pct}%{j.etaSec != null && <span className="nj-muted"> · {fmtEta(j.etaSec)} left</span>}</>
                                : j.state === 'done' ? <span className="nj-muted">Done {timeAgo(new Date(j.updatedAt).toISOString())}</span>
                                  : j.state === 'failed' ? <span className="nj-muted">Stopped</span>
                                    : <span className="nj-muted">{pos === 1 && !helper?.online ? 'Waiting for the Mac' : 'Waiting'}</span>}
                            </span>
                          </div>
                        </div>
                        {j.state === 'done' ? (
                          <button type="button" className="nj-ghost" disabled={busy === j.id} onClick={() => start(j)}>{busy === j.id ? 'Opening…' : 'Start a room'}</button>
                        ) : j.state === 'failed' ? (
                          <button type="button" className="nj-ghost" disabled={busy === j.id} onClick={() => cancel(j)}>Remove</button>
                        ) : (
                          <button type="button" className="nj-ghost" disabled={busy === j.id} onClick={() => cancel(j)} aria-label={`Cancel ${j.title}`}>Cancel</button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
              <div className="nj-msg" role="alert">{msg}</div>
            </section>

            <aside aria-labelledby="mac-h" style={{ flex: '1 1 300px', minWidth: 0 }}>
              <section className="nj-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="nj-err-icon" aria-hidden="true"><IconLaptop size={22} /></span>
                  <h2 id="mac-h" className="nj-h2" style={{ margin: 0 }}>Runs on your Mac</h2>
                </div>
                <p className="nj-helper" role="status">
                  <span className={`nj-dot ${helper?.online ? 'mint' : 'amber'}`} />
                  {!data ? 'Checking the prep helper…' : helper?.online ? `Prep helper connected${helper.host ? ` · ${helper.host}` : ''}` : `Prep helper offline${helper?.lastSeen ? ` · last seen ${timeAgo(new Date(helper.lastSeen).toISOString())}` : ''}`}
                </p>
                {helper && !helper.online && (
                  <>
                    <p className="nj-muted" style={{ fontSize: 14, lineHeight: 1.5, margin: '12px 0 8px' }}>Jobs wait here until the helper is running. In the Nightjar folder on your Mac, run:</p>
                    <code className="nj-code">node tools/prep.mjs</code>
                  </>
                )}
                <ol className="nj-steps">
                  <li>Downloads the file from HL Cloud once</li>
                  <li>Makes an English AAC track with ffmpeg</li>
                  <li>Uploads it to "Nightjar Ready" next to the original</li>
                </ol>
              </section>
            </aside>
          </div>
        )}
      </main>
    </div>
  )
}
