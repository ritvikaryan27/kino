// Pure room state machine. No I/O, no clocks: RoomDO feeds in (room, memberId, msg, now) and does what the result says.
import {
  SYNC, targetPos,
  type ChatMsg, type ClientMsg, type ControlMode, type Media, type Member, type Reaction, type ReactionKind,
  type RoomEvent, type RoomState, type ServerMsg,
} from '../../shared/protocol.ts';

/** Bookkeeping that is not part of the public RoomState. */
export interface Aux {
  /** the room is paused by wait-for-everyone (not by a person) */
  autoPaused: boolean;
  /** member id → server ms when they started buffering */
  bufSince: Record<string, number>;
  /** members the room stopped waiting for; cleared when they stop buffering */
  skipped: string[];
  /** last time a low-priority (drift / buffer %) state broadcast went out */
  lastMinorAt: number;
  /** member id → recent reaction timestamps (rate limit) */
  reactAt: Record<string, number[]>;
}

export interface Room {
  state: RoomState;
  aux: Aux;
}

export interface Result {
  room: Room;
  /** shorthand for room.state */
  state: RoomState;
  /** something changed → persist */
  changed: boolean;
  /** broadcast {t:'state'} to everyone */
  broadcast: boolean;
  events: RoomEvent[];
  chat?: ChatMsg;
  reaction?: Reaction;
  /** send only to the sender */
  reply?: ServerMsg;
  /** earliest pending deadline (server ms); the DO keeps one alarm on it */
  alarmAt: number;
  /** join(): the member id for the socket */
  you?: string;
  /** tick(): the room is past expiresAt */
  expired?: boolean;
}

export const DRIFT_BROADCAST_MS = 2000;
export const BUFFER_PCT_BROADCAST_MS = 500;
export const RESUME_PREROLL_MS = 500;
export const REACT_PER_SEC = 5;
export const CHAT_MAX = 500;
export const REACTIONS_CAP = 5000;
const NAME_MAX = 32;
const DEFAULT_COLOR = '#c9a86a';
const REACTION_KINDS: readonly ReactionKind[] = ['laugh', 'fire', 'shock', 'heart'];

// ---------- helpers ----------

const clone = (room: Room): Room => structuredClone(room);
const errMsg = (code: 'full' | 'expired' | 'forbidden' | 'bad', message: string): ServerMsg => ({ t: 'error', code, message });
const findMember = (s: RoomState, id: string): Member | undefined => s.members.find((m) => m.id === id);
const canControl = (s: RoomState, m: Member) => s.controls === 'everyone' || m.role === 'host';

function clampPos(s: RoomState, pos: number): number {
  let p = Math.max(0, pos);
  const d = s.media?.durationSec;
  if (typeof d === 'number' && d > 0) p = Math.min(p, d);
  return p;
}

/** current movie position, never negative (playback.at can be in the future during a countdown / preroll) */
export function posNow(s: RoomState, now: number): number {
  return clampPos(s, targetPos(s.playback, now));
}

/** Earliest deadline the DO must wake up for. */
export function nextAlarm(room: Room): number {
  const { state: s, aux } = room;
  let at = s.expiresAt;
  if (s.phase === 'countdown' && s.countdownEndsAt) at = Math.min(at, s.countdownEndsAt);
  if ((s.phase === 'playing' || s.phase === 'countdown') && !s.playback.paused) {
    for (const m of s.members) {
      if (!m.online || !m.buffering || aux.skipped.includes(m.id)) continue;
      const since = Math.max(aux.bufSince[m.id] ?? s.playback.at, s.playback.at);
      at = Math.min(at, since + SYNC.WAIT_AFTER_MS);
    }
  }
  return at;
}

function done(room: Room, extra: Partial<Result> = {}): Result {
  return { room, state: room.state, changed: false, broadcast: false, events: [], alarmAt: nextAlarm(room), ...extra };
}
const reject = (room: Room, code: 'full' | 'expired' | 'forbidden' | 'bad', message: string) => done(room, { reply: errMsg(code, message) });

/** Pause for everyone when someone has stalled for WAIT_AFTER_MS. */
function checkStall(room: Room, now: number, events: RoomEvent[]): boolean {
  const { state: s, aux } = room;
  if (s.phase !== 'playing' || s.playback.paused) return false;
  const buffering = s.members.filter((m) => m.online && m.buffering && !aux.skipped.includes(m.id));
  const stalled = buffering.some((m) => now - Math.max(aux.bufSince[m.id] ?? s.playback.at, s.playback.at) >= SYNC.WAIT_AFTER_MS);
  if (!stalled) return false;
  const pos = posNow(s, now);
  s.playback = { paused: true, pos, at: now, rate: s.playback.rate };
  s.waitingFor = buffering.map((m) => m.id);
  aux.autoPaused = true;
  events.push({ kind: 'wait', names: buffering.map((m) => m.name), pos, at: now });
  return true;
}

/** Resume (with a short preroll) once nobody is being waited for. */
function maybeResume(room: Room, now: number, events: RoomEvent[]): boolean {
  const { state: s, aux } = room;
  if (!aux.autoPaused || s.waitingFor.length > 0) return false;
  aux.autoPaused = false;
  if (s.phase !== 'playing' || !s.playback.paused) return false;
  s.playback = { paused: false, pos: s.playback.pos, at: now + RESUME_PREROLL_MS, rate: 1 };
  events.push({ kind: 'resume', pos: s.playback.pos, at: now });
  return true;
}

function clearWait(room: Room) {
  room.state.waitingFor = [];
  room.aux.autoPaused = false;
}

function cleanName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const n = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  return n || 'Guest';
}
const cleanColor = (raw: string) => (/^#[0-9a-fA-F]{3,8}$/.test(raw) ? raw : DEFAULT_COLOR);

// ---------- lifecycle ----------

export function createRoom(code: string, media: Media | null, expiresAt: number, now: number): Room {
  return {
    state: {
      code,
      createdAt: now,
      expiresAt,
      controls: 'everyone',
      phase: 'lobby',
      media,
      playback: { paused: true, pos: 0, at: now, rate: 1 },
      waitingFor: [],
      members: [],
    },
    aux: { autoPaused: false, bufSince: {}, skipped: [], lastMinorAt: 0, reactAt: {} },
  };
}

/** Host swapped the movie: back to the lobby at 0, paused. */
export function setMedia(prev: Room, media: Media, now: number): Result {
  const room = clone(prev);
  const s = room.state;
  s.media = media;
  s.phase = 'lobby';
  delete s.countdownEndsAt;
  s.playback = { paused: true, pos: 0, at: now, rate: 1 };
  clearWait(room);
  room.aux.skipped = [];
  for (const m of s.members) m.ready = false;
  return done(room, { changed: true, broadcast: true });
}

/**
 * hello. `attachedId` = the member this socket already is (second hello on one socket),
 * `newId` = id to use for a brand-new member.
 */
export function join(
  prev: Room, msg: { name: string; color: string; memberId?: string }, isHost: boolean, now: number, newId: string, attachedId?: string,
): Result {
  if (now >= prev.state.expiresAt) return reject(prev, 'expired', 'This room has closed.');
  const room = clone(prev);
  const s = room.state;
  const wanted = attachedId ?? msg.memberId;
  let m = wanted ? findMember(s, wanted) : undefined;
  const online = s.members.filter((x) => x.online && x.id !== m?.id).length;
  if (online >= SYNC.MAX_MEMBERS) return reject(prev, 'full', `This room is full (${SYNC.MAX_MEMBERS} people).`);
  const name = cleanName(msg.name);
  const color = cleanColor(msg.color);
  // the role follows the socket's host cookie, never the member id
  const role = isHost ? 'host' : 'guest';
  if (m) {
    Object.assign(m, { name, color, role, online: true, buffering: false, bufferPct: 0 });
  } else {
    m = { id: newId, name, color, role, ready: false, buffering: false, bufferPct: 0, driftMs: 0, online: true };
    s.members.push(m);
  }
  delete room.aux.bufSince[m.id];
  const events: RoomEvent[] = [{ kind: 'join', by: m.id, name: m.name, at: now }];
  return done(room, { changed: true, broadcast: true, events, you: m.id });
}

/** Socket closed / errored. Members are never deleted (the recap needs names). */
export function leave(prev: Room, memberId: string, now: number): Result {
  const room = clone(prev);
  const s = room.state;
  const m = findMember(s, memberId);
  if (!m || !m.online) return done(prev);
  m.online = false;
  m.buffering = false;
  m.bufferPct = 0;
  m.ready = false;
  delete room.aux.bufSince[m.id];
  delete room.aux.reactAt[m.id];
  room.aux.skipped = room.aux.skipped.filter((id) => id !== m.id);
  s.waitingFor = s.waitingFor.filter((id) => id !== m.id);
  const events: RoomEvent[] = [{ kind: 'leave', by: m.id, name: m.name, at: now }];
  maybeResume(room, now, events);
  return done(room, { changed: true, broadcast: true, events });
}

/** Alarm fired: countdown end, wait-for-everyone timer, expiry. */
export function tick(prev: Room, now: number): Result {
  if (now >= prev.state.expiresAt) return done(prev, { expired: true });
  const room = clone(prev);
  const s = room.state;
  const events: RoomEvent[] = [];
  let changed = false;
  if (s.phase === 'countdown' && s.countdownEndsAt !== undefined && now >= s.countdownEndsAt) {
    s.phase = 'playing';
    delete s.countdownEndsAt;
    changed = true;
  }
  if (checkStall(room, now, events)) changed = true;
  return changed ? done(room, { changed, broadcast: true, events }) : done(prev);
}

// ---------- messages ----------

export function handle(prev: Room, memberId: string, msg: ClientMsg, now: number, newId: () => string = () => crypto.randomUUID()): Result {
  const room = clone(prev);
  const s = room.state;
  const aux = room.aux;
  const me = findMember(s, memberId);
  if (!me) return reject(prev, 'bad', 'Say hello first.');
  const events: RoomEvent[] = [];
  const ok = (extra: Partial<Result> = {}) => done(room, { changed: true, broadcast: true, events, ...extra });
  const who = { by: me.id, name: me.name };

  switch (msg.t) {
    case 'hello':
    case 'ping':
      return done(prev); // handled by the DO

    case 'play': {
      if (!canControl(s, me)) return reject(prev, 'forbidden', 'Only the host can control playback.');
      const pos = clampPos(s, msg.pos);
      s.playback = { paused: false, pos, at: now, rate: 1 };
      s.phase = 'playing';
      delete s.countdownEndsAt;
      clearWait(room);
      events.push({ kind: 'play', ...who, pos, at: now });
      return ok();
    }
    case 'pause': {
      if (!canControl(s, me)) return reject(prev, 'forbidden', 'Only the host can control playback.');
      const pos = clampPos(s, msg.pos);
      s.playback = { paused: true, pos, at: now, rate: s.playback.rate };
      if (s.phase === 'countdown') { s.phase = 'lobby'; delete s.countdownEndsAt; }
      clearWait(room);
      events.push({ kind: 'pause', ...who, pos, at: now });
      return ok();
    }
    case 'seek': {
      if (!canControl(s, me)) return reject(prev, 'forbidden', 'Only the host can control playback.');
      const pos = clampPos(s, msg.pos);
      // during a countdown / preroll keep the future start time
      s.playback = { ...s.playback, pos, at: Math.max(now, s.playback.paused ? now : s.playback.at) };
      events.push({ kind: 'seek', ...who, pos, at: now });
      return ok();
    }
    case 'start': {
      if (me.role !== 'host') return reject(prev, 'forbidden', 'Only the host can start the movie.');
      if (!s.media) return reject(prev, 'bad', 'Pick a movie first.');
      const pos = s.phase === 'ended' ? 0 : posNow(s, now);
      s.phase = 'countdown';
      s.countdownEndsAt = now + SYNC.COUNTDOWN_MS;
      s.playback = { paused: false, pos, at: s.countdownEndsAt, rate: 1 };
      clearWait(room);
      events.push({ kind: 'start', ...who, pos, at: now });
      return ok();
    }
    case 'end': {
      if (me.role !== 'host') return reject(prev, 'forbidden', 'Only the host can end the night.');
      const pos = posNow(s, now);
      s.playback = { paused: true, pos, at: now, rate: 1 };
      s.phase = 'ended';
      delete s.countdownEndsAt;
      clearWait(room);
      events.push({ kind: 'end', ...who, pos, at: now });
      return ok();
    }
    case 'controls': {
      if (me.role !== 'host') return reject(prev, 'forbidden', 'Only the host can change who controls playback.');
      if (s.controls === msg.mode) return done(prev);
      s.controls = msg.mode;
      events.push({ kind: 'controls', ...who, at: now });
      return ok();
    }
    case 'skipWait': {
      if (!canControl(s, me)) return reject(prev, 'forbidden', 'Only the host can skip the wait.');
      const target = findMember(s, msg.memberId);
      if (!target) return reject(prev, 'bad', 'No such member.');
      const waiting = s.waitingFor.includes(target.id);
      if (!waiting && !(target.online && target.buffering)) return done(prev);
      s.waitingFor = s.waitingFor.filter((id) => id !== target.id);
      if (target.buffering && !aux.skipped.includes(target.id)) aux.skipped.push(target.id);
      maybeResume(room, now, events);
      return ok();
    }
    case 'buffering': {
      const pct = Math.round(Math.min(100, Math.max(0, msg.pct)));
      const flipped = me.buffering !== msg.on;
      const pctChanged = me.bufferPct !== (msg.on ? pct : 0);
      if (!flipped && !pctChanged) return done(prev);
      me.buffering = msg.on;
      me.bufferPct = msg.on ? pct : 0;
      if (!flipped) {
        // progress only: throttle the broadcast
        const send = now - aux.lastMinorAt >= BUFFER_PCT_BROADCAST_MS;
        if (send) aux.lastMinorAt = now;
        return done(room, { changed: true, broadcast: send });
      }
      if (msg.on) {
        aux.bufSince[me.id] = now;
        // already paused for someone else → wait for this one too
        if (aux.autoPaused && !s.waitingFor.includes(me.id)) s.waitingFor.push(me.id);
        checkStall(room, now, events);
      } else {
        delete aux.bufSince[me.id];
        aux.skipped = aux.skipped.filter((id) => id !== me.id);
        s.waitingFor = s.waitingFor.filter((id) => id !== me.id);
        maybeResume(room, now, events);
      }
      return ok();
    }
    case 'ready': {
      if (me.ready === msg.ready) return done(prev);
      me.ready = msg.ready;
      return ok();
    }
    case 'drift': {
      me.driftMs = Math.round(Math.min(600_000, Math.max(-600_000, msg.ms)));
      const send = now - aux.lastMinorAt >= DRIFT_BROADCAST_MS;
      if (send) aux.lastMinorAt = now;
      return done(room, { changed: true, broadcast: send });
    }
    case 'chat': {
      const text = msg.text.trim().slice(0, CHAT_MAX).trim();
      if (!text) return done(prev);
      const chat: ChatMsg = { id: newId(), by: me.id, name: me.name, color: me.color, text, pos: posNow(s, now), at: now };
      return done(prev, { chat });
    }
    case 'react': {
      const recent = (aux.reactAt[me.id] ?? []).filter((t) => now - t < 1000);
      if (recent.length >= REACT_PER_SEC) return done(prev);
      recent.push(now);
      aux.reactAt[me.id] = recent;
      const reaction: Reaction = { by: me.id, name: me.name, kind: msg.kind, pos: posNow(s, now), at: now };
      return done(room, { changed: true, reaction });
    }
  }
  return reject(prev, 'bad', 'Unknown message.');
}

// ---------- validation ----------

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string';

/** Parse + validate a raw socket frame. Returns null for anything that is not a well-formed ClientMsg. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const m = v as Record<string, unknown>;
  switch (m.t) {
    case 'hello':
      if (!str(m.name) || m.name.length > 200) return null;
      if (m.memberId !== undefined && m.memberId !== null && (!str(m.memberId) || m.memberId.length > 64)) return null;
      return { t: 'hello', name: m.name, color: str(m.color) ? m.color.slice(0, 16) : '', ...(str(m.memberId) ? { memberId: m.memberId } : {}) };
    case 'ping':
      return num(m.id) && num(m.c) ? { t: 'ping', id: m.id, c: m.c } : null;
    case 'play':
    case 'pause':
    case 'seek':
      return num(m.pos) && m.pos >= 0 ? { t: m.t, pos: m.pos } : null;
    case 'buffering':
      return typeof m.on === 'boolean' ? { t: 'buffering', on: m.on, pct: num(m.pct) ? m.pct : 0 } : null;
    case 'ready':
      return typeof m.ready === 'boolean' ? { t: 'ready', ready: m.ready } : null;
    case 'drift':
      return num(m.ms) ? { t: 'drift', ms: m.ms } : null;
    case 'chat':
      return str(m.text) && m.text.length <= 4000 ? { t: 'chat', text: m.text } : null;
    case 'react':
      return REACTION_KINDS.includes(m.kind as ReactionKind) ? { t: 'react', kind: m.kind as ReactionKind } : null;
    case 'start':
      return { t: 'start' };
    case 'end':
      return { t: 'end' };
    case 'controls':
      return m.mode === 'everyone' || m.mode === 'host' ? { t: 'controls', mode: m.mode as ControlMode } : null;
    case 'skipWait':
      return str(m.memberId) && m.memberId.length <= 64 ? { t: 'skipWait', memberId: m.memberId } : null;
    default:
      return null;
  }
}
