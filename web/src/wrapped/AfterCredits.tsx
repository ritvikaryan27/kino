// After the credits: rate the film (stars + tags), see the group score, and get the shareable "Nightjar Wrapped" card.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { toBlob, toPng } from 'html-to-image'
import type { RoomConn } from '../sync/useRoom'
import { Emoji } from '../emoji'
import { NIGHTJAR_EMOJI } from '../../../shared/emoji'
import { Blobs, Face, fmtClock, fmtDur } from '../plan/common'
import { computeWrapped, groupScore, sparkPath } from './stats'

export interface AfterCreditsProps { room: RoomConn; isHost: boolean }

const TAGS = ['Tense', 'Funny', 'Iconic score', 'Rewatchable', 'Slow', 'Twisty']
const WORDS = ['', 'Not for us', 'Meh', 'Pretty good', 'Really good', 'All-timer']
const isEmojiId = (k: string) => (NIGHTJAR_EMOJI as readonly string[]).includes(k)

function Star({ fill, idx, onPick }: { fill: number; idx: number; onPick: (v: number) => void }) {
  const gid = `lg-star-${idx}`
  const d = 'M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.3l-5.8 3.1 1.2-6.5L2.6 9.4l6.5-.8z'
  return (
    <span className="lg-star">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient id={gid}>
            <stop offset={`${fill * 100}%`} stopColor="#FFB547" />
            <stop offset={`${fill * 100}%`} stopColor="rgba(255,255,255,0.14)" />
          </linearGradient>
        </defs>
        <path d={d} fill={`url(#${gid})`} stroke={fill > 0 ? '#FFD08A' : 'rgba(255,255,255,0.45)'} strokeWidth="1" strokeLinejoin="round" />
      </svg>
      <button type="button" className="half l" aria-label={`${idx - 0.5} stars`} onClick={() => onPick(idx - 0.5)} />
      <button type="button" className="half r" aria-label={`${idx} ${idx === 1 ? 'star' : 'stars'}`} onClick={() => onPick(idx)} />
    </span>
  )
}

export default function AfterCredits({ room, isHost }: AfterCreditsProps) {
  const state = room.state
  const mine = room.you ? state?.ratings?.[room.you] : undefined
  const [stars, setStars] = useState<number>(mine?.stars || 0)
  const [tags, setTags] = useState<string[]>(mine?.tags || [])
  const [note, setNote] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  // pick up a rating saved before a reload
  useEffect(() => {
    if (mine && !stars) { setStars(mine.stars); setTags(mine.tags) }
  }, [mine]) // eslint-disable-line react-hooks/exhaustive-deps

  const wrapped = useMemo(() => computeWrapped(state, room.reactions), [state, room.reactions])
  const group = useMemo(() => groupScore(state), [state])
  const title = state?.media?.title || 'the movie'
  const spark = sparkPath(wrapped.spark, 300, 56)
  const dateLabel = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

  function send(s: number, t: string[]) {
    if (s > 0) room.send({ t: 'rate', stars: s, tags: t })
  }
  function pick(v: number) { setStars(v); send(v, tags) }
  function toggleTag(t: string) {
    const next = tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t]
    setTags(next)
    send(stars, next)
  }

  const flash = (s: string) => { setNote(s); setTimeout(() => setNote(null), 2200) }
  const imgOpts = { pixelRatio: 2, cacheBust: true, backgroundColor: '#15111F' }

  async function saveImage() {
    if (!cardRef.current) return
    try {
      const url = await toPng(cardRef.current, imgOpts)
      const a = document.createElement('a')
      a.href = url
      a.download = 'nightjar-wrapped.png'
      a.click()
    } catch { flash('Could not make the image') }
  }
  async function shareCard() {
    const text = `Nightjar Wrapped · ${title}: ${fmtDur(wrapped.durationSec)} together, ${wrapped.totalReactions} reactions${group.avg ? `, group score ${group.avg}★` : ''}. ${location.origin}`
    try {
      if (cardRef.current && navigator.share && navigator.canShare) {
        const blob = await toBlob(cardRef.current, imgOpts)
        const file = blob ? new File([blob], 'nightjar-wrapped.png', { type: 'image/png' }) : null
        if (file && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Nightjar Wrapped', text }); return }
      }
      if (navigator.share) { await navigator.share({ title: 'Nightjar Wrapped', text }); return }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
    try { await navigator.clipboard.writeText(text); flash('Copied to clipboard') } catch { flash('Could not share') }
  }

  const rated = group.list.length
  const total = state?.members.length || rated

  return (
    <div className="lg-page"><Blobs />
      <div className="lg-wrap">
        <header className="lg-top">
          <span className="lg-brand"><Emoji id="moon_owl" size={26} /> Nightjar</span>
          {state?.code && <span className="lg-pill">Room {state.code}</span>}
          <span className="lg-spacer" />
          <span className="lg-small lg-muted">After the credits</span>
        </header>

        <div className="lg-grid2">
          <div className="lg-stack">
            <section className="lg-glass lg-pad lg-stack" aria-label="Your rating">
              <div>
                <p className="lg-label">Credits rolled</p>
                <h1 className="lg-h1">How was {title}?</h1>
              </div>
              <div className="lg-row" style={{ gap: 16 }}>
                <div className="lg-stars" role="group" aria-label="Stars (click the left half for a half star)">
                  {[1, 2, 3, 4, 5].map((i) => <Star key={i} idx={i} fill={Math.max(0, Math.min(1, stars - (i - 1)))} onPick={pick} />)}
                </div>
                {stars > 0 && <div><b style={{ fontFamily: 'Bricolage Grotesque', fontSize: 22 }}>{stars} / 5</b><div className="lg-small lg-muted">{WORDS[Math.ceil(stars)]}</div></div>}
              </div>
              <div>
                <p className="lg-label">What stood out?</p>
                <div className="lg-row">
                  {TAGS.map((t) => <button key={t} type="button" className="lg-chip" aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)}>{t}</button>)}
                </div>
              </div>
              {stars > 0 && <p className="lg-small" style={{ color: 'var(--lg-mint)', margin: 0 }}>Saved. Change it any time.</p>}
            </section>

            <section className="lg-glass lg-pad lg-stack" aria-label="Group score">
              <div className="lg-row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <p className="lg-label">Group score</p>
                  <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 800, fontSize: 52, lineHeight: 1 }}>{group.avg ?? '–'}<span style={{ fontSize: 26, color: '#FFB547' }}> ★</span></div>
                </div>
                <span className="lg-pill">{rated ? (rated >= total ? `All ${rated} rated` : `${rated} of ${total} rated`) : 'Waiting for ratings'}</span>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {group.list.map((p) => (
                  <div key={p.id} className="lg-row" style={{ justifyContent: 'space-between' }}>
                    <span className="lg-row"><Face name={p.name} color={p.color} size={30} /> {p.name}{p.id === room.you ? ' (you)' : ''}</span>
                    <b>{p.stars} ★</b>
                  </div>
                ))}
              </div>
            </section>

            <section className="lg-glass lg-pad lg-stack">
              {isHost && (
                <>
                  <div>
                    <h2 className="lg-h2">Same time next week?</h2>
                    <p className="lg-small lg-muted" style={{ margin: '4px 0 0' }}>Open the vote now while everyone's still here.</p>
                  </div>
                  <Link className="lg-btn lg-primary lg-block" to="/host/plan">Plan next movie night</Link>
                </>
              )}
              <Link className="lg-btn lg-block" to="/">Back to start</Link>
            </section>
          </div>

          <div className="lg-stack" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div ref={cardRef} className="lg-wrapped">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700, letterSpacing: '0.14em' }}>
                <Emoji id="moon_owl" size={22} /> NIGHTJAR WRAPPED
              </div>
              <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 800, fontSize: 32, lineHeight: 1.02, margin: '14px 0 4px' }}>{title}</div>
              <div className="k">{dateLabel}{state?.code ? ` · ${state.code}` : ''}</div>
              <div className="lg-faces" style={{ margin: '14px 0 16px' }}>
                {wrapped.members.slice(0, 8).map((m) => <Face key={m.id} name={m.name} color={m.color} size={34} />)}
              </div>
              <div className="tiles">
                <div className="lg-tile"><div className="big">{fmtDur(wrapped.durationSec)}</div><div className="k">together, in sync</div></div>
                <div className="lg-tile"><div className="big">{wrapped.totalReactions}</div><div className="k">reactions sent</div></div>
              </div>
              <div className="lg-tile" style={{ marginTop: 10 }}>
                <div className="k">Funniest moment</div>
                {wrapped.funniest ? (
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2 }}>
                    <span className="big">{fmtClock(wrapped.funniest.atSec)}</span>
                    <span className="k">{wrapped.funniest.count} laughs in 2 min</span>
                  </div>
                ) : <div style={{ marginTop: 4 }}>Straight faces all night</div>}
              </div>
              <div className="lg-tile" style={{ marginTop: 10 }}>
                <div className="k" style={{ marginBottom: 6 }}>Reactions over the film</div>
                <svg viewBox="0 0 300 56" width="100%" height="56" preserveAspectRatio="none" aria-label="Reactions over the film">
                  <defs>
                    <linearGradient id="lg-spark" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#FF6B5A" stopOpacity="0.55" /><stop offset="1" stopColor="#FF6B5A" stopOpacity="0" /></linearGradient>
                  </defs>
                  {spark.area && <path d={spark.area} fill="url(#lg-spark)" />}
                  {spark.line && <path d={spark.line} fill="none" stroke="#FFB547" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
                  {wrapped.funniest && wrapped.durationSec > 0 && <circle cx={(wrapped.funniest.atSec / wrapped.durationSec) * 300} cy="8" r="4" fill="#4FD6A5" />}
                </svg>
                <div style={{ display: 'flex', justifyContent: 'space-between' }} className="k"><span>0:00</span><span>{fmtClock(wrapped.durationSec)}</span></div>
              </div>
              <div className="tiles" style={{ marginTop: 10 }}>
                <div className="lg-tile">
                  <div className="k">Top reactor</div>
                  {wrapped.topReactor ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                      <Face name={wrapped.topReactor.name} color={wrapped.topReactor.color} size={26} />
                      <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{wrapped.topReactor.name}</b>
                    </div>
                  ) : <div style={{ marginTop: 6 }}>–</div>}
                  {wrapped.topReactor && (
                    <div className="k" style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                      × {wrapped.topReactor.count} · fav {isEmojiId(wrapped.topReactor.favKind) ? <Emoji id={wrapped.topReactor.favKind} size={18} /> : wrapped.topReactor.favKind}
                    </div>
                  )}
                </div>
                <div className="lg-tile">
                  <div className="k">Most-used GIF</div>
                  {wrapped.topGif ? (
                    <>
                      <div style={{ marginTop: 6, fontWeight: 800, fontSize: 14, textTransform: 'uppercase', lineHeight: 1.1, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{wrapped.topGif.title}</div>
                      <div className="k" style={{ marginTop: 4 }}>dropped {wrapped.topGif.count}×</div>
                    </>
                  ) : <div style={{ marginTop: 6 }}>No GIFs this time</div>}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }} className="k">
                <span>{location.host || 'nightjar.sidhyarth.com'}</span>
                <span>{group.avg ? `Group score ${group.avg} ★` : ''}</span>
              </div>
            </div>
            <div className="lg-row" style={{ justifyContent: 'center', marginTop: 16 }}>
              <button type="button" className="lg-btn lg-primary" onClick={shareCard}>Share card</button>
              <button type="button" className="lg-btn" onClick={saveImage}>Save image</button>
            </div>
            {note && <p className="lg-small" role="status" style={{ textAlign: 'center' }}>{note}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
