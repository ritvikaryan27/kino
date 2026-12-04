// Glass popovers anchored above the control capsule: reactions tray, "Your audio", break menu.
import { Component, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { GifRef } from '../../../shared/protocol'
import { EMOJI, Emoji } from '../emoji'
import GifPicker from '../gif/GifPicker'
import { GifView } from '../gif/GifPicker'
import { CheckIcon, CloseIcon, SearchIcon } from './icons'
import { langShort } from './lang'
import type { AudioTrackRef } from './lang'

// ---------- recent reactions (per browser) ----------
export interface RecentItem { kind: string; gif?: GifRef }
const RECENT_KEY = 'nj_recent_reactions'
export function readRecent(): RecentItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? (v as RecentItem[]).filter((x) => x && typeof x.kind === 'string').slice(0, 16) : []
  } catch { return [] }
}
export function pushRecent(item: RecentItem): RecentItem[] {
  const same = (a: RecentItem) => (item.gif ? a.gif?.id === item.gif.id : !a.gif && a.kind === item.kind)
  const next = [item, ...readRecent().filter((a) => !same(a))].slice(0, 16)
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* private mode */ }
  return next
}

export type TrayTab = 'emoji' | 'gifs' | 'recent'

class GifBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <NoGifs /> : this.props.children }
}
const NoGifs = () => <p className="nj-tray-empty">GIFs aren’t set up yet.</p>

function GifTab({ roomCode, onPick }: { roomCode: string; onPick: (g: GifRef) => void }) {
  // probe the GIF proxy once: if search isn't configured, say so instead of an empty box
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/gifs?q=&room=${encodeURIComponent(roomCode)}`)
      .then((r) => { if (live) setOk(r.ok) })
      .catch(() => { if (live) setOk(false) })
    return () => { live = false }
  }, [roomCode])
  if (ok === false) return <NoGifs />
  if (ok === null) return <p className="nj-tray-empty">Loading GIFs…</p>
  return <GifBoundary><div className="nj-tray-gifs"><GifPicker roomCode={roomCode} onPick={onPick} /></div></GifBoundary>
}

export function ReactionTray({ tab, onTab, roomCode, onEmoji, onGif, onClose }: {
  tab: TrayTab; onTab: (t: TrayTab) => void; roomCode: string
  onEmoji: (id: string) => void; onGif: (g: GifRef) => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [recent, setRecent] = useState(readRecent)
  const emoji = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/:/g, '')
    return s ? EMOJI.filter((e) => e.id.includes(s) || e.label.toLowerCase().includes(s)) : EMOJI
  }, [q])
  const frequent = useMemo(() => {
    const ids = recent.filter((r) => !r.gif && EMOJI.some((e) => e.id === r.kind)).map((r) => r.kind)
    for (const e of EMOJI) { if (ids.length >= 8) break; if (!ids.includes(e.id)) ids.push(e.id) }
    return ids.slice(0, 8)
  }, [recent])
  const pickEmoji = (id: string) => { setRecent(pushRecent({ kind: id })); onEmoji(id) }
  const pickGif = (g: GifRef) => { setRecent(pushRecent({ kind: 'gif', gif: g })); onGif(g) }

  const tabs: { id: TrayTab; label: string }[] = [{ id: 'emoji', label: 'Emoji' }, { id: 'gifs', label: 'GIFs' }, { id: 'recent', label: 'Recent' }]
  return (
    <div className="nj-glass nj-pop nj-tray" role="dialog" aria-label="Reactions">
      <div className="nj-tray-head">
        <div role="tablist" aria-label="Reaction type" className="nj-rseg">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => onTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <button type="button" className="nj-gbtn nj-gbtn-sm" aria-label="Close reactions" onClick={onClose}><CloseIcon size={16} /></button>
      </div>

      {tab === 'emoji' && (
        <div role="tabpanel" aria-label="Emoji" className="nj-tray-body">
          <label className="nj-search">
            <SearchIcon />
            <span className="nj-sr">Search emoji</span>
            <input type="search" placeholder="Search emoji" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          </label>
          {!q && (
            <>
              <div className="nj-tray-label">Frequently used</div>
              <div className="nj-tray-row" role="group" aria-label="Frequently used">
                {frequent.map((id) => (
                  <button key={id} type="button" className="nj-ej" aria-label={`:${id}:`} data-tip={`:${id}:`} onClick={() => pickEmoji(id)}><Emoji id={id} size={28} /></button>
                ))}
              </div>
              <div className="nj-tray-label">Nightjar pack</div>
            </>
          )}
          <div className="nj-tray-grid" role="group" aria-label="All emoji">
            {emoji.map((e) => (
              <button key={e.id} type="button" className="nj-ej" aria-label={e.label} data-tip={`:${e.id}:`} onClick={() => pickEmoji(e.id)}><Emoji id={e.id} size={36} /></button>
            ))}
            {emoji.length === 0 && <p className="nj-tray-empty">No emoji called “{q}”.</p>}
          </div>
        </div>
      )}
      {tab === 'gifs' && <div role="tabpanel" aria-label="GIFs" className="nj-tray-body"><GifTab roomCode={roomCode} onPick={pickGif} /></div>}
      {tab === 'recent' && (
        <div role="tabpanel" aria-label="Recent" className="nj-tray-body">
          {recent.length === 0 ? <p className="nj-tray-empty">Reactions you send show up here.</p> : (
            <div className="nj-tray-grid nj-tray-recent">
              {recent.map((r) => r.gif ? (
                <button key={`g-${r.gif.id}`} type="button" className="nj-ej nj-ej-gif" aria-label={`GIF: ${r.gif.title}`} onClick={() => pickGif(r.gif!)}><GifView gif={r.gif} width={64} /></button>
              ) : (
                <button key={r.kind} type="button" className="nj-ej" aria-label={`:${r.kind}:`} data-tip={`:${r.kind}:`} onClick={() => pickEmoji(r.kind)}><Emoji id={r.kind} size={36} /></button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function AudioMenu({ audios, current, title, onPick, onClose }: {
  audios: AudioTrackRef[]; current: string | null; title?: string; onPick: (lang: string) => void; onClose: () => void
}) {
  return (
    <div className="nj-glass nj-pop nj-audio-pop" role="dialog" aria-labelledby="nj-audio-title">
      <div className="nj-pop-head">
        <div>
          <h2 id="nj-audio-title">Your audio</h2>
          {title && <span className="nj-pop-sub">{title} · {audios.length} languages</span>}
        </div>
        <button type="button" className="nj-gbtn nj-gbtn-sm" aria-label="Close audio menu" onClick={onClose}><CloseIcon size={16} /></button>
      </div>
      <fieldset className="nj-audio-list">
        <legend className="nj-sr">Audio language</legend>
        {audios.map((a) => (
          <label key={a.lang} className="nj-audio-row" data-on={a.lang === current || undefined}>
            <input type="radio" name="nj-audio" value={a.lang} checked={a.lang === current} onChange={() => onPick(a.lang)} />
            <span className="nj-lang-badge" aria-hidden="true">{langShort(a.lang)}</span>
            <span className="nj-audio-label">{a.label}</span>
            {a.lang === current && <span className="nj-eq" aria-hidden="true"><span /><span /><span /></span>}
            <span className="nj-radio" aria-hidden="true"><CheckIcon size={11} /></span>
          </label>
        ))}
      </fieldset>
      <p className="nj-pop-note">Only you hear this. Everyone stays on the same frame.</p>
    </div>
  )
}

export function BreakMenu({ people, onPick, onClose }: { people: number; onPick: (minutes: number) => void; onClose: () => void }) {
  return (
    <div className="nj-glass nj-pop nj-break-pop" role="dialog" aria-labelledby="nj-break-title">
      <div className="nj-pop-head">
        <h2 id="nj-break-title">Break for everyone</h2>
        <button type="button" className="nj-gbtn nj-gbtn-sm" aria-label="Close break menu" onClick={onClose}><CloseIcon size={16} /></button>
      </div>
      <div className="nj-break-opts">
        {[2, 5, 10].map((m) => (
          <button key={m} type="button" className="nj-gchip" onClick={() => onPick(m)}>{m} min</button>
        ))}
      </div>
      <p className="nj-pop-note">Pauses {people > 1 ? `all ${people} screens` : 'the movie'}. Picks up on the same frame.</p>
    </div>
  )
}
