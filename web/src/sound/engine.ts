// Tiny sound engine on Web Audio. One AudioContext, created on the first pointerdown/keydown
// (browsers block audio before a gesture). Clips are small mp3s under /sfx, fetched lazily and
// cached; ambience loops and a few effects are synthesized (filtered noise) so they cost no bytes.
// Every failure is swallowed: no audio → everything still works, silently.

export type ClipName =
  | 'step_pave_0' | 'step_pave_1' | 'step_pave_2' | 'step_carpet_0' | 'step_carpet_1' | 'step_carpet_2'
  | 'ding' | 'tick' | 'key' | 'fwip' | 'scan' | 'pop' | 'crinkle' | 'tap' | 'thump' | 'start'
  | 'boing' | 'squeak' | 'chime' | 'thunk' | 'count' | 'go' | 'break_start' | 'break_end'
  | 'blip' | 'join' | 'leave' | 'open' | 'close' | 'buzz' | 'confirm' | 'toggle'
export type SynthName = 'whoosh' | 'door' | 'hush' | 'printer' | 'clap' | 'popcorn'
export type SoundName = ClipName | SynthName
export type LoopName = 'street' | 'murmur' | 'popcornMachine' | 'projector'
export type Bus = 'fx' | 'amb'

export interface PlayOpts {
  /** 0…1 (before master volume) */
  volume?: number
  /** playback rate; a small random variation is added on top unless vary = 0 */
  rate?: number
  vary?: number
  /** −1 (left) … 1 (right) */
  pan?: number
  /** seconds from now */
  delay?: number
}

const SYNTHS: ReadonlySet<string> = new Set<SynthName>(['whoosh', 'door', 'hush', 'printer', 'clap', 'popcorn'])
const KEY = 'nj_sfx'
const DEFAULT_VOLUME = 0.35
const DEV = import.meta.env.DEV

// ---------- settings (persisted) ----------
interface Settings { volume: number; muted: boolean }
function readSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>
      return { volume: typeof s.volume === 'number' ? Math.max(0, Math.min(1, s.volume)) : DEFAULT_VOLUME, muted: !!s.muted }
    }
  } catch { /* storage blocked */ }
  return { volume: DEFAULT_VOLUME, muted: false }
}
let settings = readSettings()
const subs = new Set<() => void>()
function emit() { subs.forEach((f) => f()) }
export function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } }
export function getSettings(): Settings { return settings }
export function setVolume(v: number) { update({ volume: Math.max(0, Math.min(1, v)), muted: v <= 0 ? true : false }) }
export function setMuted(m: boolean) { update({ ...settings, muted: m }) }
export function toggleMuted() { setMuted(!settings.muted) }
function update(s: Settings) {
  settings = s
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* ignore */ }
  applyMaster()
  emit()
}

// ---------- context + buses ----------
let ctx: AudioContext | null = null
let master: GainNode | null = null
const buses: Partial<Record<Bus, GainNode>> = {}
const busLevel: Record<Bus, number> = { fx: 1, amb: 1 }

function applyMaster() {
  if (!ctx || !master) return
  const v = settings.muted ? 0 : settings.volume
  master.gain.setTargetAtTime(v, ctx.currentTime, 0.05)
}

/** true once the first gesture created the context */
export function unlocked() { return !!ctx }

function unlock() {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume().catch(() => {}); return }
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = settings.muted ? 0 : settings.volume
    master.connect(ctx.destination)
    for (const b of ['fx', 'amb'] as Bus[]) {
      const g = ctx.createGain()
      g.gain.value = busLevel[b]
      g.connect(master)
      buses[b] = g
    }
    void ctx.resume().catch(() => {})
    if (DEV) console.log('[sfx] unlocked, AudioContext', ctx.state)
    // loops requested before the gesture start now
    for (const [name, l] of loops) if (!l.src) startLoopNodes(name, l)
  } catch { ctx = null }
}
if (typeof window !== 'undefined') {
  const opts = { capture: true, passive: true } as AddEventListenerOptions
  window.addEventListener('pointerdown', unlock, opts)
  window.addEventListener('keydown', unlock, opts)
  window.addEventListener('touchend', unlock, opts)
}

/** fade a bus (fx = one-shots, amb = loops) to a level over `secs` */
export function setBus(bus: Bus, level: number, secs = 0.8) {
  busLevel[bus] = level
  const g = buses[bus]
  if (ctx && g) g.gain.setTargetAtTime(level, ctx.currentTime, Math.max(0.01, secs / 3))
}

// ---------- clip cache ----------
const raw = new Map<string, Promise<ArrayBuffer | null>>()
const decoded = new Map<string, Promise<AudioBuffer | null>>()
function fetchRaw(name: string) {
  let p = raw.get(name)
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}sfx/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
    raw.set(name, p)
  }
  return p
}
function buffer(name: string): Promise<AudioBuffer | null> {
  const c = ctx
  if (!c) return Promise.resolve(null)
  let p = decoded.get(name)
  if (!p) {
    p = fetchRaw(name).then((ab) => (ab ? c.decodeAudioData(ab.slice(0)) : null)).catch(() => null)
    decoded.set(name, p)
  }
  return p
}
/** warm the cache (fetch only — decoding waits for the gesture) */
export function preload(names: ClipName[]) { for (const n of names) void fetchRaw(n) }

// ---------- one-shots ----------
const lastPlay = new Map<string, number>()
export const playLog: { name: string; t: number; volume: number }[] = []

export function play(name: SoundName, o: PlayOpts = {}) {
  const vol = Math.max(0, Math.min(1.5, o.volume ?? 1))
  if (DEV) {
    playLog.push({ name, t: Math.round(performance.now()), volume: +vol.toFixed(2) })
    if (playLog.length > 200) playLog.shift()
    console.log(`[sfx] play ${name} vol=${vol.toFixed(2)}${o.pan ? ` pan=${o.pan.toFixed(2)}` : ''}${ctx ? '' : ' (locked → skipped)'}`)
  }
  if (!ctx || settings.muted || vol <= 0.001) return
  const c = ctx
  try {
    // repeats of the same sound within a second get a little pitch wobble
    const now = performance.now()
    const recent = now - (lastPlay.get(name) ?? -1e9) < 1000
    lastPlay.set(name, now)
    const vary = o.vary ?? (recent ? 0.06 : 0.02)
    const rate = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vary)
    const when = c.currentTime + (o.delay ?? 0)
    const out = chain(c, vol, o.pan)
    if (SYNTHS.has(name)) { synth(c, name as SynthName, out, when, rate); return }
    void buffer(name).then((b) => {
      if (!b || !ctx) return
      const s = c.createBufferSource()
      s.buffer = b
      s.playbackRate.value = rate
      s.connect(out)
      s.start(Math.max(c.currentTime, when))
    })
  } catch { /* ignore */ }
}

function chain(c: AudioContext, vol: number, pan?: number): AudioNode {
  const g = c.createGain()
  g.gain.value = vol
  g.connect(buses.fx ?? master!)
  if (pan && c.createStereoPanner) {
    const p = c.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, pan))
    p.connect(g)
    return p
  }
  return g
}

// ---------- synth one-shots (filtered noise) ----------
let noiseBuf: AudioBuffer | null = null
function noise(c: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  noiseBuf = b
  return b
}
function noiseBurst(c: AudioContext, out: AudioNode, when: number, dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack = 0.02) {
  const s = c.createBufferSource()
  s.buffer = noise(c)
  s.loop = true
  const f = c.createBiquadFilter()
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(f0, when)
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, when)
  g.gain.exponentialRampToValueAtTime(peak, when + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur)
  s.connect(f).connect(g).connect(out)
  s.start(when, Math.random() * 1.5)
  s.stop(when + dur + 0.05)
}
function synth(c: AudioContext, name: SynthName, out: AudioNode, t: number, rate: number) {
  switch (name) {
    case 'whoosh': noiseBurst(c, out, t, 0.9 / rate, 'bandpass', 300 * rate, 3200 * rate, 1.2, 0.5, 0.35); break
    case 'door': // pneumatic slide: a soft hiss and a low rumble
      noiseBurst(c, out, t, 0.75, 'bandpass', 1800, 700, 0.9, 0.18, 0.08)
      noiseBurst(c, out, t, 0.8, 'lowpass', 260, 120, 0.7, 0.5, 0.1)
      break
    case 'hush': noiseBurst(c, out, t, 2.4, 'lowpass', 3000, 200, 0.5, 0.18, 0.6); break
    case 'printer': // whirr: buzzy motor + paper
      for (let i = 0; i < 9; i++) noiseBurst(c, out, t + i * 0.09, 0.08, 'bandpass', 2400, 1800, 4, 0.22, 0.01)
      {
        const o = c.createOscillator(); const g = c.createGain()
        o.type = 'sawtooth'; o.frequency.value = 92
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.05); g.gain.setValueAtTime(0.08, t + 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9)
        o.connect(lp).connect(g).connect(out); o.start(t); o.stop(t + 0.95)
      }
      break
    case 'clap': for (let i = 0; i < 3; i++) noiseBurst(c, out, t + i * 0.012 + (i === 2 ? 0.16 : 0), 0.11, 'bandpass', 1300 * rate, 900, 1.4, 0.7, 0.002); break
    case 'popcorn': // crunchy little pops at random
      for (let i = 0; i < 6; i++) noiseBurst(c, out, t + Math.random() * 0.6, 0.05, 'bandpass', 900 + Math.random() * 1600, 600, 3, 0.5, 0.002)
      break
  }
}

// ---------- loops (synthesized ambience) ----------
interface LoopState { volume: number; src?: AudioBufferSourceNode; gain?: GainNode; stop?: () => void }
const loops = new Map<LoopName, LoopState>()
const loopBufs = new Map<LoopName, AudioBuffer>()

/** pre-rendered seamless buffers (all modulation periods divide the buffer length) */
function loopBuffer(c: AudioContext, name: LoopName): AudioBuffer {
  const have = loopBufs.get(name)
  if (have) return have
  const sr = c.sampleRate
  const secs = name === 'popcornMachine' ? 3 : 6
  const n = sr * secs
  const b = c.createBuffer(1, n, sr)
  const d = b.getChannelData(0)
  let brown = 0
  if (name === 'popcornMachine') {
    // sparse pops on top of a faint kettle hiss
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * 0.02
    for (let k = 0; k < 26; k++) {
      const at = Math.floor(Math.random() * (n - sr * 0.03))
      const len = Math.floor(sr * (0.008 + Math.random() * 0.02))
      const amp = 0.3 + Math.random() * 0.6
      for (let i = 0; i < len; i++) d[at + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / (len / 4))
    }
  } else {
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1
      const ph = i / n // 0…1 over the loop
      if (name === 'street') {
        brown = (brown + 0.02 * w) / 1.02
        // distant traffic swells: 1 and 2 cycles per loop
        d[i] = brown * 3.2 * (0.65 + 0.25 * Math.sin(ph * Math.PI * 2) + 0.1 * Math.sin(ph * Math.PI * 4 + 1))
      } else if (name === 'murmur') {
        brown = (brown + 0.08 * w) / 1.08
        // many voices: overlapping syllable-rate wobble (integer cycles per loop)
        const env = 0.55 + 0.15 * Math.sin(ph * Math.PI * 2 * 23) + 0.12 * Math.sin(ph * Math.PI * 2 * 31 + 2) + 0.1 * Math.sin(ph * Math.PI * 2 * 7)
        d[i] = brown * 2.2 * env
      } else { // projector: flicker-rate rattle + hum
        d[i] = w * 0.25 * (0.6 + 0.4 * Math.sin(ph * Math.PI * 2 * 24 * secs)) + 0.25 * Math.sin(ph * Math.PI * 2 * 50 * secs)
      }
    }
  }
  loopBufs.set(name, b)
  return b
}
const LOOP_FILTER: Record<LoopName, [BiquadFilterType, number, number]> = {
  street: ['lowpass', 900, 0.5],
  murmur: ['bandpass', 520, 0.8],
  popcornMachine: ['highpass', 700, 0.7],
  projector: ['bandpass', 900, 0.6],
}

function startLoopNodes(name: LoopName, l: LoopState) {
  const c = ctx
  if (!c) return
  try {
    const s = c.createBufferSource()
    s.buffer = loopBuffer(c, name)
    s.loop = true
    const [type, freq, q] = LOOP_FILTER[name]
    const f = c.createBiquadFilter()
    f.type = type; f.frequency.value = freq; f.Q.value = q
    const g = c.createGain()
    g.gain.value = 0.0001
    s.connect(f).connect(g).connect(buses.amb ?? master!)
    s.start()
    l.src = s
    l.gain = g
    g.gain.setTargetAtTime(Math.max(0.0001, l.volume), c.currentTime, 0.4)
  } catch { /* ignore */ }
}

/** start (or keep) a loop; safe to call before the gesture — it starts on unlock */
export function loop(name: LoopName, volume = 0.3) {
  const l = loops.get(name)
  if (l) { setLoopVolume(name, volume); return }
  if (DEV) console.log(`[sfx] loop ${name} vol=${volume.toFixed(2)}`)
  const st: LoopState = { volume }
  loops.set(name, st)
  startLoopNodes(name, st)
}
export function setLoopVolume(name: LoopName, volume: number, secs = 0.5) {
  const l = loops.get(name)
  if (!l) return
  l.volume = volume
  if (ctx && l.gain) l.gain.gain.setTargetAtTime(Math.max(0.0001, volume), ctx.currentTime, Math.max(0.01, secs / 3))
}
export function stopLoop(name: LoopName, fade = 1) {
  const l = loops.get(name)
  if (!l) return
  loops.delete(name)
  if (DEV) console.log(`[sfx] stopLoop ${name}`)
  if (!ctx || !l.gain || !l.src) return
  const c = ctx
  l.gain.gain.setTargetAtTime(0.0001, c.currentTime, Math.max(0.01, fade / 3))
  try { l.src.stop(c.currentTime + fade + 0.1) } catch { /* ignore */ }
}
export function stopAllLoops(fade = 1.5) { for (const n of [...loops.keys()]) stopLoop(n, fade) }

/** simple volume-by-distance + pan from a listener at (lx, lz) to a source at (sx, sz) */
export function spatial(lx: number, lz: number, sx: number, sz: number, maxD = 16): { volume: number; pan: number } {
  const d = Math.hypot(sx - lx, sz - lz)
  const v = Math.max(0, 1 - d / maxD)
  return { volume: v * v, pan: Math.max(-0.7, Math.min(0.7, (sx - lx) / 8)) }
}

if (DEV && typeof window !== 'undefined') {
  (window as unknown as { __njSfx: unknown }).__njSfx = { get state() { return ctx?.state ?? 'locked' }, log: playLog, loops: () => [...loops].map(([n, l]) => [n, +l.volume.toFixed(3)]) }
}
