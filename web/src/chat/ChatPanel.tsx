// Glass room chat (RChatGlass): messages with movie time, Nightjar emoji (:name:), GIFs, system lines.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatMsg, GifRef, RoomEvent } from '../../../shared/protocol'
import type { RoomConn } from '../sync/useRoom'
import { EMOJI, Emoji, EmojiGrid, renderEmojiText } from '../emoji'
import GifPicker, { GifView } from '../gif/GifPicker'
import './chat.css'

export interface ChatPanelProps { room: RoomConn; open: boolean; onClose: () => void; variant?: 'drawer' | 'phone' }

const MAX_LEN = 500
const KEEP_ROWS = 250

type Row = { k: 'msg'; at: number; m: ChatMsg } | { k: 'ev'; at: number; e: RoomEvent }
const SHOWN: RoomEvent['kind'][] = ['play', 'pause', 'seek', 'join', 'leave', 'break', 'breakEnd']

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

function evText(e: RoomEvent): string {
  const who = e.name || 'Someone'
  const at = e.pos != null ? ` at ${fmtClock(e.pos)}` : ''
  switch (e.kind) {
    case 'play': return `${who} pressed play${at}`
    case 'pause': return `${who} paused${at}`
    case 'seek': return `${who} jumped to ${e.pos != null ? fmtClock(e.pos) : 'a new spot'}`
    case 'join': return `${who} joined`
    case 'leave': return `${who} left`
    case 'break': return `${who} called a break${e.detail ? ` (${e.detail} min)` : ''}`
    case 'breakEnd': return 'Break over, back to the movie'
    default: return who
  }
}

/** :token being typed right before the caret → { start, query } */
function tokenAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s):([a-z0-9_]{1,24})$/i.exec(text.slice(0, caret))
  if (!m) return null
  return { start: caret - m[2].length - 1, query: m[2].toLowerCase() }
}

function isSubseq(q: string, s: string): boolean {
  let i = 0
  for (const ch of s) if (ch === q[i]) i++
  return i === q.length
}

function matchEmoji(q: string) {
  const score = (id: string, label: string) => {
    if (id.startsWith(q)) return 0
    if (id.split('_').some((p) => p.startsWith(q)) || label.toLowerCase().startsWith(q)) return 1
    if (isSubseq(q, id)) return 2
    return 9
  }
  return EMOJI.map((e) => ({ e, s: score(e.id, e.label) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s)
    .slice(0, 6)
    .map((x) => x.e)
}

function initial(name: string) { return (name.trim()[0] || '?').toUpperCase() }

function IconX() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
}
function IconSend() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
}
function IconSmile() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2" /><path d="M9 9.5h.01M15 9.5h.01" strokeWidth="3" /></svg>
}
function IconSys({ kind }: { kind: RoomEvent['kind'] }) {
  if (kind === 'pause') return <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
  if (kind === 'play') return <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z" /></svg>
  return null
}

function MsgBody({ m }: { m: ChatMsg }) {
  const { nodes, jumbo } = useMemo(() => renderEmojiText(m.text || '', 22), [m.text])
  return (
    <>
      {m.gif && <GifMsg gif={m.gif} />}
      {m.text && (jumbo ? (
        <div className="njc-jumbo" aria-label={m.text}>{nodes}</div>
      ) : (
        <div className="njc-bubble">{nodes}</div>
      ))}
    </>
  )
}

function GifMsg({ gif }: { gif: GifRef }) {
  const w = Math.min(240, Math.round(gif.w * 1.4) || 240)
  return (
    <div className="njc-gif">
      <div className="njc-gif-frame" style={{ width: w }}>
        <GifView gif={gif} width={w} />
        <span aria-hidden="true" className="nj-gif-badge">GIF</span>
      </div>
      <div className="njc-via">via GIPHY</div>
    </div>
  )
}

export default function ChatPanel({ room, open, onClose, variant = 'drawer' }: ChatPanelProps) {
  const [text, setText] = useState('')
  const [caret, setCaret] = useState(0)
  const [pop, setPop] = useState<null | 'emoji' | 'gif'>(null)
  const [sel, setSel] = useState(0)
  const [acDismissed, setAcDismissed] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const stick = useRef(true)

  const you = room.you
  const code = room.state?.code || ''
  const watching = room.state?.members.filter((m) => m.online).length ?? 0

  const rows = useMemo<Row[]>(() => {
    const r: Row[] = room.chat.map((m) => ({ k: 'msg', at: m.at, m }))
    for (const e of room.events) if (SHOWN.includes(e.kind)) r.push({ k: 'ev', at: e.at, e })
    return r.sort((a, b) => a.at - b.at).slice(-KEEP_ROWS)
  }, [room.chat, room.events])

  // keep pinned to the bottom unless the reader scrolled up
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [rows.length, open])

  useEffect(() => {
    if (open && variant === 'drawer') inputRef.current?.focus()
    if (!open) setPop(null)
  }, [open, variant])

  const tok = acDismissed ? null : tokenAt(text, caret)
  const matches = useMemo(() => (tok ? matchEmoji(tok.query) : []), [tok?.query]) // eslint-disable-line react-hooks/exhaustive-deps
  const acOpen = !!tok && matches.length > 0 && pop === null
  const selIdx = Math.min(sel, Math.max(0, matches.length - 1))

  const setValue = (v: string, c: number) => {
    setText(v.slice(0, MAX_LEN))
    setCaret(Math.min(c, MAX_LEN))
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(Math.min(c, MAX_LEN), Math.min(c, MAX_LEN))
    })
  }

  const insertToken = (id: string) => {
    const el = inputRef.current
    const pos = el ? el.selectionStart ?? text.length : text.length
    const before = text.slice(0, pos)
    const pad = before && !/\s$/.test(before) ? ' ' : ''
    const ins = `${pad}:${id}: `
    setValue(before + ins + text.slice(pos), pos + ins.length)
  }

  const completeToken = (id: string) => {
    if (!tok) return
    const ins = `:${id}: `
    setValue(text.slice(0, tok.start) + ins + text.slice(caret).replace(/^[a-z0-9_]*:?\s?/i, ''), tok.start + ins.length)
    setSel(0)
  }

  const submit = () => {
    const t = text.trim()
    if (!t) return
    room.send({ t: 'chat', text: t.slice(0, MAX_LEN) })
    setText('')
    setCaret(0)
    stick.current = true
  }

  const sendGif = (gif: GifRef) => {
    room.send({ t: 'chatGif', gif })
    setPop(null)
    stick.current = true
    inputRef.current?.focus()
  }

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (acOpen) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel((selIdx + 1) % matches.length); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSel((selIdx - 1 + matches.length) % matches.length); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); completeToken(matches[selIdx].id); return }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAcDismissed(true); return }
    }
    if (e.key === 'Enter') { e.preventDefault(); submit() }
  }

  const onPanelKey = (e: KeyboardEvent<HTMLElement>) => {
    // typing in chat must never trigger player hotkeys (space, k, f, arrows…)
    e.stopPropagation()
    if (e.key === 'Escape') {
      if (pop) { setPop(null); inputRef.current?.focus() }
      else onClose()
    }
  }

  return (
    <aside
      className={`njc njc-${variant}${open ? ' open' : ''}`}
      aria-label="Room chat"
      hidden={!open}
      onKeyDown={onPanelKey}
    >
      <div className="njc-sheen" aria-hidden="true" />
      <header className="njc-head">
        <div className="njc-title">
          <h2>Room chat</h2>
          <span>
            <i className="njc-dot" aria-hidden="true" />
            {watching} watching{code ? <span className="njc-code"> · {code}</span> : null}
          </span>
        </div>
        <button type="button" className="njc-icon" aria-label="Hide chat" onClick={onClose}><IconX /></button>
      </header>

      <div
        className="njc-list"
        ref={listRef}
        role="log"
        aria-label="Messages"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        {rows.length === 0 && (
          <div className="njc-empty">
            <Emoji id="popcorn_spill" size={48} />
            <span>No messages yet. Say hi, or try <code>:nj_lol:</code></span>
          </div>
        )}
        {rows.map((r) =>
          r.k === 'msg' ? (
            <div key={r.m.id} className={`njc-msg${r.m.by === you ? ' mine' : ''}`}>
              <div
                className="njc-ava"
                aria-hidden="true"
                style={{ background: `linear-gradient(135deg, ${r.m.color}, color-mix(in srgb, ${r.m.color} 60%, #1A1426))` }}
              >
                {initial(r.m.name)}
              </div>
              <div className="njc-main">
                <div className="njc-meta">
                  <span className="njc-name" style={{ color: r.m.color }}>{r.m.by === you ? `${r.m.name} (you)` : r.m.name}</span>
                  <span className="njc-at">at {fmtClock(r.m.pos)}</span>
                </div>
                <MsgBody m={r.m} />
              </div>
            </div>
          ) : (
            <div key={`e${r.e.at}${r.e.kind}${r.e.by || ''}`} role="status" className="njc-sys">
              <span className="njc-rule" />
              <IconSys kind={r.e.kind} />
              {evText(r.e)}
              <span className="njc-rule" />
            </div>
          ),
        )}
      </div>

      {acOpen && (
        <div className="njc-pop njc-ac">
          <div className="njc-pop-head">
            <span>EMOJI MATCHING <code>:{tok!.query}</code></span>
            <span>Nightjar Pack</span>
          </div>
          <ul role="listbox" id="njc-emoji-list" aria-label="Emoji suggestions">
            {matches.map((m, i) => (
              <li
                key={m.id}
                id={`njc-opt-${m.id}`}
                role="option"
                aria-selected={i === selIdx}
                className={i === selIdx ? 'on' : ''}
                onMouseEnter={() => setSel(i)}
                onMouseDown={(e) => { e.preventDefault(); completeToken(m.id) }}
              >
                <Emoji id={m.id} size={28} />
                <code>:{m.id}:</code>
                <span className="njc-ac-label">{m.label}</span>
              </li>
            ))}
          </ul>
          <div className="njc-pop-foot">Tab or Enter to insert · Esc to close</div>
        </div>
      )}

      {pop === 'emoji' && (
        <div className="njc-pop njc-emo-pop" role="dialog" aria-label="Nightjar emoji">
          <div className="njc-pop-head"><span>NIGHTJAR PACK</span><span>click to add</span></div>
          <EmojiGrid onPick={(id) => { insertToken(id); setPop(null) }} size={36} />
        </div>
      )}

      {pop === 'gif' && (
        <div className="njc-pop njc-gif-pop" role="dialog" aria-label="Send a GIF">
          <GifPicker roomCode={code} onPick={sendGif} />
        </div>
      )}

      <form className="njc-composer" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="njc-field">
          <label htmlFor="njc-input" className="nj-gif-sr">Message the room</label>
          <input
            id="njc-input"
            ref={inputRef}
            type="text"
            placeholder="Message the room… type : for emoji"
            autoComplete="off"
            maxLength={MAX_LEN}
            value={text}
            role="combobox"
            aria-expanded={acOpen}
            aria-controls="njc-emoji-list"
            aria-autocomplete="list"
            aria-activedescendant={acOpen ? `njc-opt-${matches[selIdx].id}` : undefined}
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setAcDismissed(false); setSel(0) }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={onInputKey}
            onFocus={() => { if (pop === 'emoji') setPop(null) }}
          />
          <button
            type="button"
            className={`njc-icon sm${pop === 'emoji' ? ' on' : ''}`}
            aria-label="Emoji"
            aria-expanded={pop === 'emoji'}
            onClick={() => setPop(pop === 'emoji' ? null : 'emoji')}
          >
            <IconSmile />
          </button>
          <button
            type="button"
            className={`njc-gifbtn${pop === 'gif' ? ' on' : ''}`}
            aria-label="GIF"
            aria-expanded={pop === 'gif'}
            onClick={() => setPop(pop === 'gif' ? null : 'gif')}
          >
            <span>GIF</span>
          </button>
        </div>
        <button type="submit" className="njc-send" aria-label="Send message" disabled={!text.trim()}><IconSend /></button>
      </form>
    </aside>
  )
}
