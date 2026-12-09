// The demo rooms' message relay: free public MQTT brokers over secure WebSockets.
// Every browser connects *out* to the brokers (like loading a web page), so phone networks and
// firewalls that block direct browser-to-browser links don't matter.
//
// - Two brokers at once; each message carries (sender, channel, sequence) so copies from the second
//   broker are dropped and order is kept.
// - Payloads are AES-GCM encrypted with a key derived from the room code, and the topic is a hash of
//   the code, so the broker sees neither. (Codes are short word pairs: privacy from casual snooping,
//   not strong secrecy.)
// - Presence: a heartbeat every few seconds; silence means the peer left.
import mqtt, { type MqttClient } from 'mqtt'
import type { Transport, Wire } from './p2p'

const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt']
const BEAT_MS = 4000
const GONE_MS = 16_000
const GAP_MS = 1500

type Ctl = { k: '@join' } | { k: '@beat' } | { k: '@leave' }
/** f = sender, c = channel ('a' broadcast / 'd' direct to me), s = sequence on that channel */
interface Frame { f: string; c: 'a' | 'd'; s: number; w: Wire | Ctl }

const enc = new TextEncoder()
const dec = new TextDecoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
/** payloads travel as base64 text: identical handling in browsers and Node */
const toB64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const randomId = () => hex(crypto.getRandomValues(new Uint8Array(8)).buffer)

export function relayTransport(code: string): Transport {
  const me = randomId()
  const onMsg: ((w: Wire, from: string) => void)[] = []
  const onJoin: ((peer: string) => void)[] = []
  const onLeave: ((peer: string) => void)[] = []

  const setup = (async () => {
    const [keyRaw, topicHash] = await Promise.all([
      crypto.subtle.digest('SHA-256', enc.encode(`kino-demo-key:${code}`)),
      crypto.subtle.digest('SHA-256', enc.encode(`kino-demo-topic:${code}`)),
    ])
    const key = await crypto.subtle.importKey('raw', keyRaw, 'AES-GCM', false, ['encrypt', 'decrypt'])
    const base = `kino-demo/v1/${hex(topicHash).slice(0, 32)}`
    return { key, base }
  })()

  let left = false
  const clients: MqttClient[] = []
  // sends wait until at least one broker has subscribed us, so replies to our first message aren't missed
  let markReady: () => void = () => {}
  const ready = new Promise<void>((r) => { markReady = r; setTimeout(r, 10_000) })

  void setup.then(({ base }) => {
    if (left) return
    for (const url of BROKERS) {
      const c = mqtt.connect(url, {
        clientId: `kino_${me}_${clients.length}`,
        keepalive: 30,
        reconnectPeriod: 2000,
        connectTimeout: 10_000,
        clean: true,
      })
      c.on('connect', () => {
        c.subscribe([`${base}/all`, `${base}/to/${me}`], { qos: 0 }, (err) => { if (!err) markReady() })
      })
      c.on('message', (_t, payload) => receive(payload.toString()))
      c.on('error', () => { /* mqtt.js reconnects */ })
      clients.push(c)
    }
  })

  // ---- sending (one ordered queue: encryption is async)
  const seqAll = { n: 0 }
  const seqTo = new Map<string, number>()
  let outQ: Promise<unknown> = Promise.resolve()
  const send = (w: Wire | Ctl, to?: string) => {
    if (left && w.k !== '@leave') return
    const s = to ? (seqTo.get(to) ?? 0) + 1 : ++seqAll.n
    if (to) seqTo.set(to, s)
    const frame: Frame = { f: me, c: to ? 'd' : 'a', s, w }
    outQ = outQ.then(async () => {
      await ready
      const { key, base } = await setup
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(frame))))
      const msg = new Uint8Array(iv.length + ct.length)
      msg.set(iv)
      msg.set(ct, iv.length)
      const topic = to ? `${base}/to/${to}` : `${base}/all`
      const text = toB64(msg)
      for (const c of clients) c.publish(topic, text, { qos: 0 })
    }).catch(() => { /* a broker hiccup: the other one carries it */ })
  }

  // ---- receiving: decrypt in arrival order, then de-duplicate and re-order per (sender, channel)
  let inQ: Promise<unknown> = Promise.resolve()
  const receive = (text: string) => {
    inQ = inQ.then(async () => {
      const payload = fromB64(text)
      if (payload.length < 13) return
      const { key } = await setup
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(0, 12) }, key, payload.slice(12))
      const f = JSON.parse(dec.decode(plain)) as Frame
      if (f && typeof f.f === 'string' && f.f !== me && typeof f.s === 'number' && f.w && typeof f.w === 'object') order(f)
    }).catch(() => { /* not ours / corrupt */ })
  }

  const streams = new Map<string, { next: number; buf: Map<number, Frame>; timer?: ReturnType<typeof setTimeout> }>()
  const order = (f: Frame) => {
    const k = `${f.f}|${f.c}`
    let st = streams.get(k)
    if (!st) { st = { next: f.s, buf: new Map() }; streams.set(k, st) }
    if (f.s < st.next || st.buf.has(f.s)) return // a copy from the other broker
    st.buf.set(f.s, f)
    drain(st)
    if (st.buf.size && !st.timer) {
      const s = st
      // a gap that doesn't fill (a message both brokers lost): skip ahead
      s.timer = setTimeout(() => { s.timer = undefined; s.next = Math.min(...s.buf.keys()); drain(s) }, GAP_MS)
    }
  }
  const drain = (st: { next: number; buf: Map<number, Frame>; timer?: ReturnType<typeof setTimeout> }) => {
    while (st.buf.has(st.next)) {
      const f = st.buf.get(st.next)!
      st.buf.delete(st.next)
      st.next++
      deliver(f)
    }
    if (!st.buf.size && st.timer) { clearTimeout(st.timer); st.timer = undefined }
  }

  // ---- presence
  const seen = new Map<string, number>()
  const deliver = (f: Frame) => {
    if (left) return
    if (f.w.k === '@leave') return gone(f.f)
    const known = seen.has(f.f)
    seen.set(f.f, Date.now())
    if (!known) for (const cb of onJoin) cb(f.f)
    if (f.w.k === '@join' || f.w.k === '@beat') return
    for (const cb of onMsg) cb(f.w as Wire, f.f)
  }
  const gone = (peer: string) => {
    if (!seen.delete(peer)) return
    for (const k of [...streams.keys()]) if (k.startsWith(`${peer}|`)) { clearTimeout(streams.get(k)?.timer); streams.delete(k) }
    for (const cb of onLeave) cb(peer)
  }
  send({ k: '@join' })
  const beat = setInterval(() => {
    send({ k: '@beat' })
    const cutoff = Date.now() - GONE_MS
    for (const [peer, at] of seen) if (at < cutoff) gone(peer)
  }, BEAT_MS)
  const onHide = () => send({ k: '@leave' })
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onHide)

  return {
    send: (w, to) => send(w, to),
    onMessage: (cb) => { onMsg.push(cb) },
    onPeerJoin: (cb) => { onJoin.push(cb) },
    onPeerLeave: (cb) => { onLeave.push(cb) },
    leave: () => {
      if (left) return
      send({ k: '@leave' })
      left = true
      clearInterval(beat)
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', onHide)
      void outQ.then(() => setTimeout(() => { for (const c of clients) c.end(true) }, 300))
    },
  }
}
