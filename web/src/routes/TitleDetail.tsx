import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError, api, post } from '../api'
import type { LibraryItem, PrepJob } from '../../../shared/protocol'
import TopBar from '../ui/TopBar'
import ErrorCard from '../ui/ErrorCard'
import { backdropWord, duotone, fileLine, fmtBytes, fmtDur, fmtEta, parseFileName, prepSeconds } from '../ui/format'
import { useMeta } from '../ui/meta'
import { createRoom } from '../ui/rooms'
import { IconAlert, IconArrowLeft, IconCaptions, IconCheck, IconChevron, IconFile, IconFilm, IconPlay, IconWave } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'
import { sfx } from '../sound'

interface FileInfo { name: string; size: number; mimeType?: string; durationSec?: number; width?: number; height?: number }
interface Detail { item: LibraryItem; file: FileInfo }

const pad = (n?: number) => String(n ?? 0).padStart(2, '0')

export default function TitleDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<'' | 'missing' | 'offline'>('')
  const [season, setSeason] = useState<number | undefined>()
  const [epId, setEpId] = useState<string>('')
  const [ep, setEp] = useState<Detail | null>(null)
  const [epLoading, setEpLoading] = useState(false)
  const [subsIdx, setSubsIdx] = useState(0) // index into subs, -1 = off
  const [busy, setBusy] = useState<'' | 'room' | 'prep' | 'prepAll'>('')
  const [actionErr, setActionErr] = useState('')

  const load = useCallback(() => {
    setError('')
    api<Detail>(`/api/library/${encodeURIComponent(id)}`)
      .then((d) => {
        setDetail(d)
        const eps = d.item.episodes || []
        if (eps.length) {
          const s = eps[0].season ?? d.item.season
          setSeason(s)
          setEpId(eps.find((e) => (e.season ?? d.item.season) === s)?.id || eps[0].id)
        }
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) nav('/host', { replace: true })
        else setError(e instanceof ApiError && e.status === 404 ? 'missing' : 'offline')
      })
  }, [id, nav])
  useEffect(load, [load])

  // Episode details (status/audioId per file)
  useEffect(() => {
    if (!epId) { setEp(null); return }
    let alive = true
    setEpLoading(true)
    api<Detail>(`/api/library/${encodeURIComponent(epId)}`)
      .then((d) => { if (alive) setEp(d) })
      .catch(() => { if (alive) setEp(null) })
      .finally(() => { if (alive) setEpLoading(false) })
    return () => { alive = false }
  }, [epId])

  const item = detail?.item
  const meta = useMeta(item?.title, item?.year, item?.kind)
  const isShow = item?.kind === 'show' || !!item?.episodes?.length
  const seasons = useMemo(() => {
    const s = new Set<number>()
    for (const e of item?.episodes || []) s.add(e.season ?? item?.season ?? 1)
    return [...s].sort((a, b) => a - b)
  }, [item])
  const episodes = useMemo(() => (item?.episodes || []).filter((e) => (e.season ?? item?.season ?? 1) === (season ?? seasons[0])), [item, season, seasons])
  const chosenEp = item?.episodes?.find((e) => e.id === epId)

  // What we'd actually play
  const target: Detail | null = isShow ? ep : detail
  const tItem = target?.item
  const tFile = target?.file
  const status = isShow ? (tItem?.status ?? 'unknown') : (item?.status ?? 'unknown')
  const subs = tItem?.subs?.length ? tItem.subs : item?.subs || []
  const facts = parseFileName(tFile?.name || item?.name || '', tItem?.quality || item?.quality, tFile?.width, tFile?.height)
  const size = tFile?.size || (isShow ? chosenEp?.size : item?.size) || 0
  const duration = tFile?.durationSec || (meta?.runtimeMin ? meta.runtimeMin * 60 : undefined)
  const tracks = tItem?.audioTracks?.length ? tItem.audioTracks : (!isShow && item?.audioTracks) || []
  const epLabel = chosenEp ? ` S${pad(chosenEp.season ?? season)}E${pad(chosenEp.episode)}` : ''

  const startRoom = async (withAudio: boolean) => {
    if (!item) return
    setBusy('room'); setActionErr('')
    try {
      const sub = subsIdx >= 0 ? subs[subsIdx] : undefined
      const def = tracks.find((t) => t.lang === 'eng' || t.lang === 'en') || tracks[0]
      const code = await createRoom({
        fileId: isShow ? epId : item.id,
        title: item.title + (isShow ? epLabel : ''),
        year: item.year,
        durationSec: duration ? Math.round(duration) : undefined,
        audioId: withAudio ? (def?.id || tItem?.audioId || item.audioId) : undefined,
        audioTracks: withAudio && tracks.length ? tracks : undefined,
        subsId: sub?.id,
        subsLabel: sub?.label,
      })
      sfx.play('confirm', { volume: 0.45 })
      nav(`/r/${code}`)
    } catch (e) {
      setActionErr(e instanceof ApiError && e.status === 401 ? 'Your host session ended. Sign in again.' : "Couldn't open a room. Try again in a moment.")
    } finally { setBusy('') }
  }

  const makePlayable = async () => {
    if (!item) return
    setBusy('prep'); setActionErr('')
    try {
      await post<PrepJob>('/api/prep', { fileId: isShow ? epId : item.id, title: item.title + (isShow ? epLabel : '') + (item.year && !isShow ? ` (${item.year})` : ''), detail: tFile?.name || item.name })
      nav('/host/prep')
    } catch {
      setActionErr("Couldn't add it to the prep queue. Try again in a moment.")
    } finally { setBusy('') }
  }

  const prepAll = async () => {
    if (!item) return
    setBusy('prepAll'); setActionErr('')
    try {
      await post<unknown>('/api/prep', { fileId: isShow ? epId : item.id, title: item.title + (isShow ? epLabel : '') + (item.year && !isShow ? ` (${item.year})` : ''), langs: 'all' })
      nav('/host/prep')
    } catch {
      setActionErr("Couldn't queue the other languages. Try again in a moment.")
    } finally { setBusy('') }
  }

  if (error) {
    return (
      <div className="nj-page tint-emerald">
        <TopBar />
        <main className="nj-center">
          {error === 'missing' ? (
            <ErrorCard kind="generic" context="Opening a title" title="This title isn't in HL Cloud" body="It may have been moved or renamed on Drive.">
              <Link to="/host/library" className="nj-btn">Back to library</Link>
            </ErrorCard>
          ) : (
            <ErrorCard kind="offline" context="Loading the title" title="Can't reach HL Cloud" body="The movie drive isn't answering.">
              <button type="button" className="nj-btn" onClick={load}>Retry now</button>
              <Link to="/host/library" className="nj-ghost">Back to library</Link>
            </ErrorCard>
          )}
        </main>
      </div>
    )
  }

  if (!item) {
    return (
      <div className="nj-page tint-emerald">
        <TopBar />
        <main className="nj-center" aria-busy="true"><div className="nj-spin" role="status" aria-label="Loading title" /></main>
      </div>
    )
  }

  const d = duotone(item.title)
  const ready = status === 'ready'
  const metaLine = [
    item.year,
    meta?.runtimeMin ? fmtDur(meta.runtimeMin * 60) : duration ? fmtDur(duration) : '',
    meta?.scores?.imdb ? `IMDb ${meta.scores.imdb}` : '',
    meta?.scores?.rt ? `Rotten Tomatoes ${meta.scores.rt}` : '',
    meta?.scores?.mc ? `Metacritic ${meta.scores.mc}` : '',
  ].filter(Boolean).join(' · ')

  return (
    <div className="nj-page tint-emerald">
      <TopBar />
      <main className="nj-wrap" style={{ paddingTop: 16, paddingBottom: 48 }}>
        <Link to="/host/library" className="nj-back"><IconArrowLeft /> Library</Link>

        <section className="glass nj-td-glass g-fade" aria-labelledby="title" style={{ borderRadius: 36 }}>
          <div className="nj-lhero-poster" aria-hidden="true" style={{ background: d.bg, color: d.fg }}>
            {meta?.poster ? <img src={meta.poster} alt="" /> : (
              <>
                <span className="ring" style={{ borderColor: d.fg }} />
                <span className="w">{backdropWord(item.title)}</span>
                <span className="y">{item.year || ''}</span>
              </>
            )}
          </div>
          <div className="nj-lhero-text">
            <p style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span className={`g-pill ${ready ? 'mint' : status === 'prep' ? 'amber' : ''}`}>
                <span className="g-glow" />
                {ready ? 'Ready' : status === 'prep' ? 'Needs prep' : isShow && epLoading ? 'Checking episode' : 'Checking'}
              </span>
              {tracks.map((t) => <span key={t.lang} className="g-pill">{t.label}</span>)}
            </p>
            <h1 id="title">{item.title}</h1>
            {metaLine && <p className="nj-lhero-line">{metaLine}</p>}
            {meta?.synopsis && <p className="nj-lhero-syn" style={{ WebkitLineClamp: 5 }}>{meta.synopsis}</p>}
          </div>
        </section>

        <div className="nj-td-cols">
          <div className="nj-td-main">
            {isShow && (
              <section className="nj-card" aria-labelledby="ep-h">
                <h2 id="ep-h" className="nj-h2">Pick an episode</h2>
                <div className="nj-ep-pick">
                  {seasons.length > 1 && (
                    <div>
                      <label htmlFor="season" className="nj-label">Season</label>
                      <div className="nj-select">
                        <select id="season" value={season} onChange={(e) => {
                          const s = Number(e.target.value)
                          setSeason(s)
                          const first = (item.episodes || []).find((x) => (x.season ?? item.season ?? 1) === s)
                          if (first) setEpId(first.id)
                        }}>
                          {seasons.map((s) => <option key={s} value={s}>Season {s}</option>)}
                        </select>
                        <IconChevron />
                      </div>
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <label htmlFor="episode" className="nj-label">Episode</label>
                    <div className="nj-select">
                      <select id="episode" value={epId} onChange={(e) => setEpId(e.target.value)} style={{ width: '100%' }}>
                        {episodes.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.episode != null ? `E${pad(e.episode)} · ` : ''}{e.name} · {fmtBytes(e.size)}
                          </option>
                        ))}
                      </select>
                      <IconChevron />
                    </div>
                  </div>
                </div>
              </section>
            )}

            <section className="nj-card" aria-labelledby="file-h">
              <div className="nj-file-head">
                <span className="nj-err-icon" aria-hidden="true"><IconFile size={22} /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 id="file-h" className="nj-h2" style={{ margin: 0 }}>Original file</h2>
                  <p className="nj-muted nj-ellipsis" style={{ margin: '2px 0 0', fontSize: 14 }}>{tFile?.name || chosenEp?.name || item.name}</p>
                </div>
              </div>
              <p className="nj-file-line">{fileLine(facts, size) || fmtBytes(size)}</p>
              <dl className="nj-dl">
                {duration ? (<><dt>Duration</dt><dd>{fmtDur(duration)}</dd></>) : null}
                {tFile?.width && tFile?.height ? (<><dt>Picture</dt><dd>{tFile.width} × {tFile.height}</dd></>) : null}
                {facts.audio ? (<><dt>Audio</dt><dd>{facts.audio}</dd></>) : null}
                <dt>Subtitles</dt><dd>{subs.length ? subs.map((s) => s.label).join(', ') : 'None found'}</dd>
              </dl>
            </section>

            <section className="nj-card" aria-labelledby="aud-h">
              <div className="nj-sec-head">
                <h2 id="aud-h" className="nj-h2" style={{ margin: 0 }}>Audio languages</h2>
                <span className="nj-muted" style={{ fontSize: 14 }}>Browser copies · each person picks their own</span>
              </div>
              {tracks.length > 0 ? (
                <ul className="nj-langs">
                  {tracks.map((t) => (
                    <li key={t.lang}>
                      <span className="code" aria-hidden="true">{t.lang.slice(0, 2).toUpperCase()}</span>
                      <span className="name">{t.label}</span>
                      <span className="g-pill mint"><span className="g-glow" />Ready</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="nj-muted" style={{ margin: '12px 0 0', fontSize: 14 }}>{ready ? 'This file plays in browsers as-is. Other languages in the file can be prepared too.' : 'No language is prepared yet.'}</p>
              )}
              <button type="button" className="g-btn" style={{ marginTop: 16 }} disabled={!!busy} onClick={prepAll}>
                <IconWave size={16} /> {busy === 'prepAll' ? 'Queuing…' : 'Prepare all languages'}
              </button>
            </section>

            {subs.length > 0 && (
              <section className="nj-card" aria-labelledby="lang-h">
                <h2 id="lang-h" className="nj-h2">What the room reads</h2>
                <fieldset className="nj-fieldset">
                  <legend className="nj-label">Subtitles</legend>
                  <div className="nj-seg" style={{ flexWrap: 'wrap', borderRadius: 24 }}>
                    {subs.map((s, i) => (
                      <label key={s.id}>
                        <input type="radio" name="subs" checked={subsIdx === i} onChange={() => setSubsIdx(i)} />
                        <span>{s.label}</span>
                      </label>
                    ))}
                    <label>
                      <input type="radio" name="subs" checked={subsIdx === -1} onChange={() => setSubsIdx(-1)} />
                      <span>Off</span>
                    </label>
                  </div>
                </fieldset>
              </section>
            )}
          </div>

          <section className="nj-card nj-preflight" aria-labelledby="pre-h">
            <h2 id="pre-h" className="nj-h2">Pre-flight check</h2>
            <ul className="nj-checks">
              <li><span className="ok"><IconFilm size={18} /></span><span><strong>Video</strong> <span>{[facts.codec, facts.bit10 ? '10-bit' : '', facts.hdr].filter(Boolean).join(' ') || 'Original'} plays as-is</span></span></li>
              <li><span className={subs.length ? 'ok' : 'dim'}><IconCaptions size={18} /></span><span><strong>Subtitles</strong> <span>{subs.length ? `${subs[0].label} text track found` : 'none in this file'}</span></span></li>
              <li>
                <span className={ready ? 'ok' : 'warn'}>{ready ? <IconWave size={18} /> : <IconAlert size={18} />}</span>
                <span><strong>Audio</strong> <span>{ready ? (tracks.length ? `${tracks.length} language${tracks.length === 1 ? '' : 's'} ready` : tItem?.audioId || item.audioId ? 'English AAC track ready' : 'plays in browsers') : status === 'prep' ? 'needs one fix' : 'checking…'}</span></span>
              </li>
            </ul>

            {isShow && epLoading ? (
              <div className="nj-muted" role="status" style={{ marginTop: 20 }}>Checking this episode…</div>
            ) : ready ? (
              <>
                <button type="button" className="g-primary" style={{ width: '100%', marginTop: 20, minHeight: 60, fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 20 }} disabled={!!busy} onClick={() => startRoom(true)}>
                  <IconPlay size={20} /> {busy === 'room' ? 'Opening room…' : 'Start a room'}
                </button>
                <p className="nj-muted" style={{ margin: '10px 0 0', fontSize: 14, textAlign: 'center' }}>You get a link and a QR code to share.</p>
              </>
            ) : status === 'prep' ? (
              <>
                <div className="nj-prep-note" role="status">
                  <IconAlert size={20} />
                  <div>
                    <p><strong>Browsers can't play this {isShow ? 'episode' : 'movie'}'s Dolby/DTS audio.</strong></p>
                    <p>Nightjar adds an English AAC track next to it — the video isn't touched. Time ≈ downloading the file once on the host's Mac{size ? <> (about <strong>{fmtEta(prepSeconds(size)).replace('≈', '')}</strong> for {fmtBytes(size)} at 50 Mbit/s)</> : null}.</p>
                  </div>
                </div>
                <button type="button" className="g-primary" style={{ width: '100%', marginTop: 16, minHeight: 60, fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 20 }} disabled={!!busy} onClick={makePlayable}>
                  <IconCheck size={20} /> {busy === 'prep' ? 'Adding…' : 'Make it playable'}
                </button>
                <button type="button" className="nj-link" style={{ display: 'block', margin: '8px auto 0' }} disabled={!!busy} onClick={() => startRoom(false)}>
                  Start anyway (video only, no sound)
                </button>
              </>
            ) : (
              <p className="nj-muted" style={{ marginTop: 20 }}>
                Nightjar hasn't checked this file's audio yet.{' '}
                <button type="button" className="nj-link" disabled={!!busy} onClick={() => startRoom(true)}>Try a room anyway</button>
              </p>
            )}
            <div className="nj-msg" role="alert">{actionErr}</div>
          </section>
        </div>
      </main>
    </div>
  )
}
