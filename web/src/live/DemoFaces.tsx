// Face bubbles for the demo build (no LiveKit server): every browser calls every other browser directly
// (WebRTC, at most 8 people). Call setup (offer/answer) travels through the same encrypted public relay
// as the room, on its own channel; camera and mic go browser to browser, encrypted by WebRTC.
// Some phone networks block direct links: set VITE_TURN_URLS (comma-separated), VITE_TURN_USER and
// VITE_TURN_PASS to add a TURN relay for them. Never blocks the movie: failures show initials instead.
import { useEffect, useRef, useState } from 'react'
import type { Transport, Wire } from '../demo/p2p'
import { Icon, Quiet, colorFor, initials } from './lk'
import { usePlayerRoom } from '../sync/playerContext'
import { langShort } from '../player/lang'
import type { FaceBubblesProps } from './FaceBubbles'
import './live.css'

const MAX = 8
const GATHER_MS = 3000

type Hello = { id: string; name: string; color: string; cam: boolean; mic: boolean }
type Sig =
  | ({ k: 'av-hi' } & Hello)
  | ({ k: 'av-offer'; sdp: string } & Hello)
  | { k: 'av-answer'; sdp: string }
  | { k: 'av-state'; cam: boolean; mic: boolean }

interface Peer {
  key: string
  pc: RTCPeerConnection | null
  stream: MediaStream
  id: string
  name: string
  color: string
  cam: boolean
  mic: boolean
  linked: boolean
}

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }]
  const turn = (import.meta.env.VITE_TURN_URLS as string | undefined)?.split(',').map((s) => s.trim()).filter(Boolean)
  if (turn?.length) servers.push({ urls: turn, username: import.meta.env.VITE_TURN_USER, credential: import.meta.env.VITE_TURN_PASS })
  return servers
}

/** whole-offer signalling: wait for ICE candidates once instead of sending each one through the relay */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(t); resolve() }
    const check = () => { if (pc.iceGatheringState === 'complete') done() }
    const t = setTimeout(done, GATHER_MS)
    pc.addEventListener('icegatheringstatechange', check)
  })
}

async function getMedia(kind: 'video' | 'audio'): Promise<MediaStreamTrack | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null
  const tries: MediaStreamConstraints[] = kind === 'video'
    ? [{ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 24 } } }, { video: true }]
    : [{ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }, { audio: true }]
  for (const c of tries) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(c)
      const track = s.getTracks()[0]
      if (track) return track
    } catch (e) {
      console.warn(`[kino] ${kind === 'video' ? 'camera' : 'microphone'} unavailable:`, e)
      // refused by the person: asking again with simpler settings won't help
      if ((e as DOMException)?.name === 'NotAllowedError') return null
    }
  }
  return null
}

export default function DemoFaces(props: FaceBubblesProps) {
  return (
    <Quiet label="face bubbles">
      <DemoFacesInner {...props} />
    </Quiet>
  )
}

function DemoFacesInner({ roomCode, identity, name, color, compact }: FaceBubblesProps) {
  const { state: roomState } = usePlayerRoom()
  const [, setVersion] = useState(0)
  const bump = () => setVersion((v) => v + 1)
  const peers = useRef(new Map<string, Peer>())
  const local = useRef({ video: null as MediaStreamTrack | null, audio: null as MediaStreamTrack | null, cam: false, mic: false })
  const localStream = useRef(new MediaStream())
  const api = useRef<{ toggle: (kind: 'cam' | 'mic') => Promise<void> } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!roomCode || !identity) return
    let cancelled = false
    let t: Transport | null = null
    const me = () => ({ id: identity, name, color, cam: local.current.cam, mic: local.current.mic })
    const send = (s: Sig, to?: string) => t?.send(s as unknown as Wire, to)

    /** put our current camera/mic tracks on every outgoing slot of this call */
    const attach = (pc: RTCPeerConnection) => {
      for (const tr of pc.getTransceivers()) {
        const kind = tr.receiver.track?.kind
        if (kind !== 'audio' && kind !== 'video') continue
        if (tr.direction !== 'stopped') tr.direction = 'sendrecv'
        void tr.sender.replaceTrack(kind === 'video' ? local.current.video : local.current.audio).catch(() => {})
      }
    }

    const newPc = (p: Peer) => {
      p.pc?.close()
      const pc = new RTCPeerConnection({ iceServers: iceServers() })
      p.pc = pc
      p.linked = false
      p.stream = new MediaStream()
      pc.ontrack = (e) => { if (p.pc === pc && !p.stream.getTracks().includes(e.track)) { p.stream.addTrack(e.track); bump() } }
      // connectionState is missing in some browsers: ICE state says the same thing
      const update = () => {
        if (p.pc !== pc) return
        const ice = pc.iceConnectionState
        const linked = pc.connectionState === 'connected' || ice === 'connected' || ice === 'completed'
        if (linked !== p.linked) { p.linked = linked; bump() }
        if (pc.connectionState === 'failed' || ice === 'failed') console.warn('[kino] could not connect video with', p.name)
      }
      pc.onconnectionstatechange = update
      pc.oniceconnectionstatechange = update
      return pc
    }

    const peerFor = (key: string, h: Hello) => {
      let p = peers.current.get(key)
      if (!p) { p = { key, pc: null, stream: new MediaStream(), linked: false, ...h }; peers.current.set(key, p) }
      else Object.assign(p, h)
      return p
    }

    const call = async (p: Peer) => {
      const pc = newPc(p)
      pc.addTransceiver('audio', { direction: 'sendrecv' })
      pc.addTransceiver('video', { direction: 'sendrecv' })
      attach(pc)
      await pc.setLocalDescription(await pc.createOffer())
      await gathered(pc)
      if (cancelled || p.pc !== pc) return
      send({ k: 'av-offer', sdp: pc.localDescription!.sdp, ...me() }, p.key)
    }

    const answer = async (p: Peer, sdp: string) => {
      const pc = newPc(p)
      await pc.setRemoteDescription({ type: 'offer', sdp })
      attach(pc)
      await pc.setLocalDescription(await pc.createAnswer())
      await gathered(pc)
      if (cancelled || p.pc !== pc) return
      send({ k: 'av-answer', sdp: pc.localDescription!.sdp }, p.key)
    }

    const onSig = (s: Sig, from: string) => {
      if (s.k === 'av-hi') {
        if (s.id === identity) return // our own other tab
        const p = peerFor(from, s)
        bump()
        // one side of each pair starts the call: the smaller id
        if (!p.pc && identity < s.id) void call(p).catch((e) => console.warn('[kino] video call failed:', e))
      } else if (s.k === 'av-offer') {
        if (s.id === identity) return
        const p = peerFor(from, s)
        bump()
        void answer(p, s.sdp).catch((e) => console.warn('[kino] video answer failed:', e))
      } else if (s.k === 'av-answer') {
        const p = peers.current.get(from)
        if (p?.pc && p.pc.signalingState === 'have-local-offer') void p.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }).catch(() => {})
      } else if (s.k === 'av-state') {
        const p = peers.current.get(from)
        if (p) { p.cam = s.cam; p.mic = s.mic; bump() }
      }
    }

    const setTrack = (kind: 'video' | 'audio', track: MediaStreamTrack | null) => {
      const old = local.current[kind]
      if (old) { old.stop(); localStream.current.removeTrack(old) }
      local.current[kind] = track
      if (track) localStream.current.addTrack(track)
      for (const p of peers.current.values()) if (p.pc) attach(p.pc)
    }

    api.current = {
      toggle: async (kind) => {
        const isCam = kind === 'cam'
        const on = isCam ? local.current.cam : local.current.mic
        if (on) {
          // off = release the device, so the camera light goes out
          setTrack(isCam ? 'video' : 'audio', null)
        } else {
          const track = await getMedia(isCam ? 'video' : 'audio')
          if (cancelled || !track) return
          setTrack(isCam ? 'video' : 'audio', track)
        }
        if (isCam) local.current.cam = !on && !!local.current.video
        else local.current.mic = !on && !!local.current.audio
        send({ k: 'av-state', cam: local.current.cam, mic: local.current.mic })
        bump()
      },
    }

    ;(async () => {
      // camera and mic on when you arrive, like the full version; either can be refused on its own
      const [video, audio] = await Promise.all([getMedia('video'), getMedia('audio')])
      if (cancelled) { video?.stop(); audio?.stop(); return }
      setTrack('video', video)
      setTrack('audio', audio)
      local.current.cam = !!video
      local.current.mic = !!audio
      bump()
      const { relayTransport } = await import('../demo/relay')
      if (cancelled) return
      t = relayTransport(`av:${roomCode}`)
      t.onMessage((w, from) => onSig(w as unknown as Sig, from))
      t.onPeerJoin((peer) => send({ k: 'av-hi', ...me() }, peer))
      t.onPeerLeave((peer) => {
        const p = peers.current.get(peer)
        if (!p) return
        p.pc?.close()
        peers.current.delete(peer)
        bump()
      })
      send({ k: 'av-hi', ...me() })
    })().catch((e) => console.warn('[kino] face bubbles unavailable:', e))

    return () => {
      cancelled = true
      api.current = null
      t?.leave()
      for (const p of peers.current.values()) p.pc?.close()
      peers.current.clear()
      for (const tr of localStream.current.getTracks()) { tr.stop(); localStream.current.removeTrack(tr) }
      local.current = { video: null, audio: null, cam: false, mic: false }
    }
  }, [roomCode, identity, name, color])

  const toggle = async (kind: 'cam' | 'mic') => {
    if (busy || !api.current) return
    setBusy(true)
    try { await api.current.toggle(kind) } finally { setBusy(false) }
  }

  // the same person may show up under an old and a new link after a refresh: keep the newest
  const byId = new Map<string, Peer>()
  for (const p of peers.current.values()) byId.set(p.id, p)
  const remotes = [...byId.values()]
  const shown = remotes.slice(0, MAX - 1)
  const extra = remotes.length - shown.length
  const me = local.current

  const face = (key: string, who: string, faceColor: string, stream: MediaStream | null, camOn: boolean, micOn: boolean, self: boolean, memberId: string) => {
    const member = roomState?.members.find((m) => m.id === memberId)
    const lang = member?.online ? langShort(member.lang) : ''
    const away = !!roomState?.break && roomState.break.by === memberId
    const desc = `${who}${self ? ' (you)' : ''}, ${away ? 'on a break' : micOn ? 'mic on' : 'mic off'}${lang ? `, listening in ${lang}` : ''}`
    return (
      <li key={key} className={`nj-face${self ? ' is-self' : ''}${away ? ' is-away' : ''}`}>
        <span className="nj-face-disc" role="img" aria-label={desc} title={who} style={{ background: faceColor }}>
          {camOn && stream ? <StreamVideo stream={stream} mirror={self} /> : <span className="nj-face-initial">{initials(who)}</span>}
        </span>
        {away && <span className="nj-face-brb" aria-hidden="true">BRB</span>}
        {lang && <span className="nj-face-lang" aria-hidden="true">{lang}</span>}
        {roomState && <span className="nj-face-name" aria-hidden="true">{self ? 'You' : who}</span>}
        {!micOn && <span className="nj-face-badge" aria-hidden="true">{Icon.micOff}</span>}
        {self && (
          <span className="nj-face-ctrls">
            <button type="button" disabled={busy} aria-pressed={me.cam} aria-label={me.cam ? 'Turn camera off' : 'Turn camera on'} onClick={() => void toggle('cam')}>
              {me.cam ? Icon.cam : Icon.camOff}
            </button>
            <button type="button" disabled={busy} aria-pressed={me.mic} aria-label={me.mic ? 'Mute microphone' : 'Unmute microphone'} onClick={() => void toggle('mic')}>
              {me.mic ? Icon.mic : Icon.micOff}
            </button>
          </span>
        )}
      </li>
    )
  }

  return (
    <>
      <ul className={`nj-faces${compact ? ' is-compact' : ''}`} aria-label="People in the room">
        {face('me', name, color, localStream.current, me.cam, me.mic, true, identity)}
        {shown.map((p) => {
          const who = roomState?.members.find((m) => m.id === p.id)?.name || p.name || 'Friend'
          return face(p.key, who, p.color || colorFor(p.id), p.linked ? p.stream : null, p.cam, p.mic, false, p.id)
        })}
        {extra > 0 && <li className="nj-face nj-face-more" aria-label={`${extra} more`}><span className="nj-face-disc">+{extra}</span></li>}
      </ul>
      <div hidden>
        {remotes.map((p) => (p.linked ? <StreamAudio key={p.key} stream={p.stream} /> : null))}
      </div>
    </>
  )
}

function StreamVideo({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream }, [stream])
  return <video ref={ref} autoPlay playsInline muted style={mirror ? { transform: 'scaleX(-1)' } : undefined} />
}

function StreamAudio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.srcObject !== stream) el.srcObject = stream
    // autoplay can be blocked until the person taps: try again on their next tap anywhere
    const retry = () => { void el.play().catch(() => {}) }
    void el.play().catch(() => document.addEventListener('pointerdown', retry, { once: true }))
    return () => document.removeEventListener('pointerdown', retry)
  }, [stream])
  return <audio ref={ref} autoPlay />
}
