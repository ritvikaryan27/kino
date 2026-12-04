import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, api, post } from '../api'
import { IconArrowLeft, IconBackspace, IconCloud, IconLock, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'
import { sfx } from '../sound'

const LEN = 6

export default function HostSignIn() {
  const nav = useNavigate()
  const [pin, setPin] = useState('')
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shake, setShake] = useState(0)
  const busyRef = useRef(false)

  useEffect(() => {
    api<{ host: boolean }>('/api/auth').then((r) => { if (r.host) nav('/host/library', { replace: true }) }).catch(() => {})
  }, [nav])

  const submit = useCallback(async (p: string) => {
    if (p.length !== LEN || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await post('/api/auth', { pin: p, remember })
      sfx.play('confirm', { volume: 0.45 })
      nav('/host/library', { replace: true })
    } catch (e) {
      const st = e instanceof ApiError ? e.status : 0
      setPin('')
      if (st === 429) setError('Too many tries. Wait a few minutes, then try again.')
      else if (st === 401) { setError("That PIN isn't right."); setShake((n) => n + 1); sfx.play('buzz', { volume: 0.35 }) }
      else setError("Couldn't reach Nightjar. Check your connection and try again.")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [nav, remember])

  const press = useCallback((d: string) => {
    setError('')
    sfx.play('key', { volume: 0.4 })
    setPin((p) => {
      if (p.length >= LEN) return p
      const n = p + d
      if (n.length === LEN) setTimeout(() => submit(n), 80)
      return n
    })
  }, [submit])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement
      if (t && t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'checkbox') return
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key) }
      else if (e.key === 'Backspace') { e.preventDefault(); setPin((p) => p.slice(0, -1)) }
      else if (e.key === 'Escape') setPin('')
      else if (e.key === 'Enter' && pin.length === LEN) submit(pin)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [press, submit, pin])

  const left = LEN - pin.length

  return (
    <div className="nj-page tint-warm">
      <header className="nj-topbar">
        <div className="nj-wrap nj-topbar-in" style={{ maxWidth: 1120, justifyContent: 'space-between' }}>
          <Link to="/" className="nj-logo" aria-label="Nightjar home"><Logo /><span>Nightjar</span></Link>
          <Link to="/" className="g-btn"><IconArrowLeft /> Back to home</Link>
        </div>
      </header>
      <main className="nj-center" style={{ paddingTop: 24 }}>
        <section className="nj-signin" aria-labelledby="signin-title">
          <div className="nj-signin-badge"><IconLock size={24} /></div>
          <h1 id="signin-title">Host sign in</h1>
          <p className="nj-muted" style={{ margin: '10px 0 0', fontSize: 16 }}>Enter your 6-digit PIN. You can type it too.</p>

          <div key={shake} className={`nj-pin${shake ? ' nj-shake' : ''}`} role="group" aria-label={`PIN, ${pin.length} of ${LEN} digits entered`}>
            {Array.from({ length: LEN }, (_, i) => (
              <div key={i} className={i < pin.length ? 'on' : i === pin.length && !busy ? 'cur' : ''}>
                {i < pin.length ? <span className="pip" /> : i === pin.length && !busy ? <span className="caret" /> : null}
              </div>
            ))}
          </div>

          <div className="nj-msg" role="alert" aria-live="assertive">{error}</div>

          <div className="nj-keys">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} type="button" className="nj-key" onClick={() => press(d)} disabled={busy}>{d}</button>
            ))}
            <button type="button" className="nj-key plain" onClick={() => { setPin(''); setError('') }} disabled={busy}>Clear</button>
            <button type="button" className="nj-key" onClick={() => press('0')} disabled={busy}>0</button>
            <button type="button" className="nj-key plain" aria-label="Delete last digit" onClick={() => setPin((p) => p.slice(0, -1))} disabled={busy}>
              <IconBackspace />
            </button>
          </div>

          <label htmlFor="remember" className="nj-remember">
            <input id="remember" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember this device for 30 days
          </label>

          <button type="button" className="nj-btn lg" style={{ marginTop: 14, width: '100%' }} disabled={left > 0 || busy} onClick={() => submit(pin)}>
            {busy ? 'Checking…' : left > 0 ? `Unlock · ${left} more digit${left === 1 ? '' : 's'}` : 'Unlock'}
          </button>

          <p className="nj-signin-foot"><IconCloud /> Only the host can browse HL Cloud and open rooms.</p>
        </section>
      </main>
    </div>
  )
}
