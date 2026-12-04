// Pure room state machine. No I/O, no clocks: RoomDO feeds in (room, memberId, msg, now) and does what the result says.
import {
  SYNC, targetPos,
  type ChatMsg, type ClientMsg, type ControlMode, type GifRef, type Media, type Member, type Reaction, type ReactionKind,
  type RoomEvent, type RoomState, type ServerMsg, type SnackId,
} from '../../shared/protocol.ts';
import { REACTION_IDS } from '../../shared/emoji.ts';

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
  /** v2: member id → recent chat timestamps (rate limit). Optional: rooms stored by v1 lack it. */
  chatAt?: Record<string, number[]>;
  /** v2: server ms when the current break started (caps extensions) */
  breakAt?: number;
  /** v2: member id → last place broadcast (ms) */
  placeAt?: Record<string, number>;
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
/** chat (text + GIF): at most CHAT_PER_WINDOW messages per CHAT_WINDOW_MS per member */
export const CHAT_PER_WINDOW = 5;
export const CHAT_WINDOW_MS = 3000;
/** bathroom break: 1–10 min, +1–5 min per extension, 20 min total at most, 3 s preroll on resume */
export const BREAK_MAX_MIN = 10;
export const BREAK_EXTEND_MAX_MIN = 5;
export const BREAK_TOTAL_MS = 20 * 60_000;
export const BREAK_PREROLL_MS = 3000;
/** 3D walk-in: per-member pos relay throttle, snapshot age limit, world bounds */
export const POS_MIN_MS = 80;
export const POS_STALE_MS = 60_000;
export const POS_BOUND = 100;
export const PLACE_BROADCAST_MS = 250;
export const RATE_TAGS_MAX = 5;
export const RATE_TAG_LEN = 24;
export const GIF_FIELD_MAX = 200;
export const GIF_DIM_MAX = 2000;
export const SEAT_RE = /^[A-E](10|[1-9])$/;
export const SNACKS: readonly SnackId[] = ['popcorn', 'cola', 'nachos', 'choco'];
export const PLACES = ['outside', 'lobby', 'hall', 'player'] as const;
const NAME_MAX = 32;
const DEFAULT_COLOR = '#c9a86a';
const SHORT_ID_RE = /^[A-Za-z0-9_-]{1,8}$/;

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
  if (s.break) at = Math.min(at, s.break.until);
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
  if (s.phase !== 'playing' || s.playback.paused || s.break) return false;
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
  if (s.break) return false; // the break owns the pause
  if (s.phase !== 'playing' || !s.playback.paused) return false;
  s.playback = { paused: false, pos: s.playback.pos, at: now + RESUME_PREROLL_MS, rate: 1 };
  events.push({ kind: 'resume', pos: s.playback.pos, at: now });
  return true;
}

function clearWait(room: Room) {
  room.state.waitingFor = [];
  room.aux.autoPaused = false;
}

function clearBreak(room: Room) {
  room.state.break = null;
  delete room.aux.breakAt;
}

/** End the break (manual or by the alarm) and resume after a 3 s preroll. */
function endBreak(room: Room, now: number, events: RoomEvent[], who?: { by: string; name: string }) {
  const s = room.state;
  clearBreak(room);
  clearWait(room);
  if (s.phase === 'playing') {
    s.playback = { paused: false, pos: clampPos(s, s.playback.pos), at: now + BREAK_PREROLL_MS, rate: 1 };
  }
  events.push({ kind: 'breakEnd', ...(who ?? {}), pos: s.playback.pos, at: now });
}

/** sliding-window rate limit; mutates `log` and returns false when over budget */
function allow(log: Record<string, number[]>, id: string, now: number, windowMs: number, max: number): boolean {
  const recent = (log[id] ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) { log[id] = recent; return false; }
  recent.push(now);
  log[id] = recent;
  return true;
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
      break: null,
      ratings: {},
    },
    aux: { autoPaused: false, bufSince: {}, skipped: [], lastMinorAt: 0, reactAt: {}, chatAt: {}, placeAt: {} },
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
  clearBreak(room);
  s.ratings = {};
  room.aux.skipped = [];
  for (const m of s.members) m.ready = false;
  const events: RoomEvent[] = [{ kind: 'media', detail: media.title, at: now }];
  return done(room, { changed: true, broadcast: true, events });
}

/**
 * hello. `attachedId` = the member this socket already is (second hello on one socket),
 * `newId` = id to use for a brand-new member.
 */
export function join(
  prev: Room, msg: { name: string; color: string; memberId?: string; avatar?: string; lang?: string },
  isHost: boolean, now: number, newId: string, attachedId?: string,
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
  if (msg.avatar !== undefined && SHORT_ID_RE.test(msg.avatar)) m.avatar = msg.avatar;
  if (msg.lang !== undefined && SHORT_ID_RE.test(msg.lang)) m.lang = msg.lang;
  // a rejoin keeps its seat unless someone online took it meanwhile
  const mine = m;
  if (mine.seat && s.members.some((x) => x.id !== mine.id && x.online && x.seat === mine.seat)) delete mine.seat;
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
  if (room.aux.chatAt) delete room.aux.chatAt[m.id];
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
  if (s.break && now >= s.break.until) {
    endBreak(room, now, events);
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
      clearBreak(room);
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
      clearBreak(room);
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
      clearBreak(room);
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
      if (!allow((aux.chatAt ??= {}), me.id, now, CHAT_WINDOW_MS, CHAT_PER_WINDOW)) return done(room); // rate limit: in memory only
      const chat: ChatMsg = { id: newId(), by: me.id, name: me.name, color: me.color, text, pos: posNow(s, now), at: now };
      return done(room, { chat });
    }
    case 'chatGif': {
      if (!validGif(msg.gif)) return reject(prev, 'bad', 'That GIF is not from GIPHY.');
      if (!allow((aux.chatAt ??= {}), me.id, now, CHAT_WINDOW_MS, CHAT_PER_WINDOW)) return done(room);
      const text = (msg.text ?? '').trim().slice(0, CHAT_MAX).trim();
      const chat: ChatMsg = { id: newId(), by: me.id, name: me.name, color: me.color, text, gif: cleanGif(msg.gif), pos: posNow(s, now), at: now };
      return done(room, { chat });
    }
    case 'react': {
      if (msg.kind === 'gif' ? !validGif(msg.gif) : !REACTION_IDS.includes(msg.kind)) return reject(prev, 'bad', 'Unknown reaction.');
      if (!allow(aux.reactAt, me.id, now, 1000, REACT_PER_SEC)) return done(prev);
      const reaction: Reaction = { by: me.id, name: me.name, kind: msg.kind, pos: posNow(s, now), at: now };
      if (msg.kind === 'gif' && msg.gif) reaction.gif = cleanGif(msg.gif);
      return done(room, { changed: true, reaction });
    }

    // ---------- v2: 3D walk-in ----------
    case 'pos':
      return done(prev); // relayed by the DO from memory, never stored (see acceptPos / positionsSnapshot)
    case 'place': {
      if (!(PLACES as readonly string[]).includes(msg.place)) return reject(prev, 'bad', 'Unknown place.');
      if (me.place === msg.place) return done(prev);
      me.place = msg.place;
      const placeAt = (aux.placeAt ??= {});
      const send = now - (placeAt[me.id] ?? 0) >= PLACE_BROADCAST_MS;
      if (send) placeAt[me.id] = now;
      return done(room, { changed: true, broadcast: send });
    }
    case 'seat': {
      const seat = msg.seat;
      if (seat !== null && !SEAT_RE.test(seat)) return reject(prev, 'bad', 'No such seat.');
      if ((me.seat ?? null) === seat) return done(prev);
      if (seat !== null && s.members.some((x) => x.id !== me.id && x.online && x.seat === seat)) return reject(prev, 'bad', 'Seat taken');
      if (seat === null) delete me.seat; else me.seat = seat;
      events.push({ kind: 'seat', ...who, ...(seat ? { detail: seat } : {}), at: now });
      return ok();
    }
    case 'snack': {
      if (msg.snack !== null && !SNACKS.includes(msg.snack)) return reject(prev, 'bad', 'Unknown snack.');
      if ((me.snack ?? null) === msg.snack) return done(prev);
      if (msg.snack === null) delete me.snack; else me.snack = msg.snack;
      return ok();
    }
    case 'avatar': {
      if (!SHORT_ID_RE.test(msg.avatar)) return reject(prev, 'bad', 'Unknown avatar.');
      if (me.avatar === msg.avatar) return done(prev);
      me.avatar = msg.avatar;
      return ok();
    }
    case 'lang': {
      if (!SHORT_ID_RE.test(msg.lang)) return reject(prev, 'bad', 'Unknown language.');
      if (me.lang === msg.lang) return done(prev);
      me.lang = msg.lang;
      events.push({ kind: 'lang', ...who, detail: msg.lang, at: now });
      return ok();
    }

    // ---------- v2: bathroom break ----------
    case 'break': {
      if (!canControl(s, me)) return reject(prev, 'forbidden', 'Only the host can call a break.');
      if (!Number.isInteger(msg.minutes) || msg.minutes < 1 || msg.minutes > BREAK_MAX_MIN) return reject(prev, 'bad', `Breaks are 1–${BREAK_MAX_MIN} minutes.`);
      if (s.phase !== 'playing') return reject(prev, 'bad', 'Nothing is playing.');
      if (s.break) return reject(prev, 'bad', `${s.break.name} is already on a break.`);
      const pos = posNow(s, now);
      s.playback = { paused: true, pos, at: now, rate: s.playback.rate };
      clearWait(room);
      aux.skipped = [];
      s.break = { by: me.id, name: me.name, until: now + msg.minutes * 60_000 };
      aux.breakAt = now;
      events.push({ kind: 'break', ...who, pos, detail: String(msg.minutes), at: now });
      return ok();
    }
    case 'breakExtend': {
      if (!s.break) return reject(prev, 'bad', 'Nobody is on a break.');
      if (s.break.by !== me.id && me.role !== 'host') return reject(prev, 'forbidden', 'Only the host or the person on break can extend it.');
      if (!Number.isInteger(msg.minutes) || msg.minutes < 1 || msg.minutes > BREAK_EXTEND_MAX_MIN) return reject(prev, 'bad', `Extend by 1–${BREAK_EXTEND_MAX_MIN} minutes.`);
      const cap = (aux.breakAt ?? now) + BREAK_TOTAL_MS;
      const until = Math.min(cap, s.break.until + msg.minutes * 60_000);
      if (until <= s.break.until) return reject(prev, 'bad', 'Breaks max out at 20 minutes.');
      s.break.until = until;
      events.push({ kind: 'break', ...who, pos: s.playback.pos, detail: `+${msg.minutes}`, at: now });
      return ok();
    }
    case 'breakEnd': {
      if (!s.break) return done(prev);
      if (s.break.by !== me.id && me.role !== 'host') return reject(prev, 'forbidden', 'Only the host or the person on break can end it.');
      endBreak(room, now, events, who);
      return ok();
    }

    // ---------- v2: after the credits ----------
    case 'rate': {
      if (s.phase !== 'playing' && s.phase !== 'ended') return reject(prev, 'bad', 'Rate it once the movie has started.');
      if (!validStars(msg.stars)) return reject(prev, 'bad', 'Stars are 1–5 in half steps.');
      const tags = cleanTags(msg.tags);
      if (!tags) return reject(prev, 'bad', `Up to ${RATE_TAGS_MAX} tags, ${RATE_TAG_LEN} characters each.`);
      (s.ratings ??= {})[me.id] = { stars: msg.stars, tags, at: now };
      events.push({ kind: 'rate', ...who, detail: String(msg.stars), at: now });
      return ok();
    }
  }
  return reject(prev, 'bad', 'Unknown message.');
}

// ---------- validation ----------

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string';

/** GIPHY-only GIF refs: https on giphy.com / *.giphy.com, sane sizes. */
export function validGif(g: unknown): g is GifRef {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return false;
  const v = g as Record<string, unknown>;
  if (!str(v.id) || !v.id || v.id.length > GIF_FIELD_MAX) return false;
  if (!str(v.title) || v.title.length > GIF_FIELD_MAX) return false;
  if (!num(v.w) || v.w <= 0 || v.w > GIF_DIM_MAX || !num(v.h) || v.h <= 0 || v.h > GIF_DIM_MAX) return false;
  if (!str(v.url) || v.url.length > 1000) return false;
  let u: URL;
  try { u = new URL(v.url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase();
  return host === 'giphy.com' || host.endsWith('.giphy.com');
}
/** only the GifRef fields (drop anything extra the client sent) */
export const cleanGif = (g: GifRef): GifRef => ({ id: g.id, title: g.title, url: g.url, w: g.w, h: g.h });

export const validStars = (n: unknown): n is number => num(n) && n >= 1 && n <= 5 && Number.isInteger(n * 2);

/** trimmed, de-duplicated, non-empty tags; null when the list breaks the limits */
export function cleanTags(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > RATE_TAGS_MAX) return null;
  const out: string[] = [];
  for (const t of raw) {
    if (!str(t)) return null;
    // eslint-disable-next-line no-control-regex
    const c = t.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (c.length > RATE_TAG_LEN) return null;
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

// ---------- v2: 3D walk-in positions (memory only, never part of RoomState) ----------

export interface PosEntry { x: number; z: number; ry: number; moving: boolean; at: number }

/** throttle: relay at most one pos per member every POS_MIN_MS */
export const acceptPos = (lastAt: number | undefined, now: number): boolean => lastAt === undefined || now - lastAt >= POS_MIN_MS;

/** last-known positions of online members, at most POS_STALE_MS old (excluding `except`) */
export function positionsSnapshot(
  positions: ReadonlyMap<string, PosEntry>, state: RoomState, now: number, except?: string,
): { id: string; x: number; z: number; ry: number; moving: boolean }[] {
  const online = new Set(state.members.filter((m) => m.online).map((m) => m.id));
  const list: { id: string; x: number; z: number; ry: number; moving: boolean }[] = [];
  for (const [id, p] of positions) {
    if (id === except || !online.has(id) || now - p.at > POS_STALE_MS) continue;
    list.push({ id, x: p.x, z: p.z, ry: p.ry, moving: p.moving });
  }
  return list;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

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
      return {
        t: 'hello', name: m.name, color: str(m.color) ? m.color.slice(0, 16) : '',
        ...(str(m.memberId) ? { memberId: m.memberId } : {}),
        // v2 extras: bad values are dropped, never fatal (v1 clients send none)
        ...(str(m.avatar) && SHORT_ID_RE.test(m.avatar) ? { avatar: m.avatar } : {}),
        ...(str(m.lang) && SHORT_ID_RE.test(m.lang) ? { lang: m.lang } : {}),
      };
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
      if (m.kind === 'gif') return validGif(m.gif) ? { t: 'react', kind: 'gif', gif: cleanGif(m.gif) } : null;
      return str(m.kind) && REACTION_IDS.includes(m.kind) ? { t: 'react', kind: m.kind as ReactionKind } : null;
    case 'chatGif':
      if (!validGif(m.gif)) return null;
      if (m.text !== undefined && m.text !== null && (!str(m.text) || m.text.length > CHAT_MAX)) return null;
      return { t: 'chatGif', gif: cleanGif(m.gif), ...(str(m.text) ? { text: m.text } : {}) };
    case 'pos':
      if (!num(m.x) || !num(m.z) || Math.abs(m.x) > POS_BOUND || Math.abs(m.z) > POS_BOUND) return null;
      if (m.ry !== undefined && !num(m.ry)) return null;
      return { t: 'pos', x: round2(m.x), z: round2(m.z), ry: num(m.ry) ? round2(m.ry % (2 * Math.PI)) : 0, moving: m.moving === true };
    case 'place':
      return (PLACES as readonly unknown[]).includes(m.place) ? { t: 'place', place: m.place as (typeof PLACES)[number] } : null;
    case 'seat':
      if (m.seat === null) return { t: 'seat', seat: null };
      return str(m.seat) && SEAT_RE.test(m.seat) ? { t: 'seat', seat: m.seat } : null;
    case 'snack':
      if (m.snack === null) return { t: 'snack', snack: null };
      return (SNACKS as readonly unknown[]).includes(m.snack) ? { t: 'snack', snack: m.snack as SnackId } : null;
    case 'avatar':
      return str(m.avatar) && SHORT_ID_RE.test(m.avatar) ? { t: 'avatar', avatar: m.avatar } : null;
    case 'lang':
      return str(m.lang) && SHORT_ID_RE.test(m.lang) ? { t: 'lang', lang: m.lang } : null;
    case 'break':
      return num(m.minutes) && Number.isInteger(m.minutes) && m.minutes >= 1 && m.minutes <= BREAK_MAX_MIN ? { t: 'break', minutes: m.minutes } : null;
    case 'breakExtend':
      return num(m.minutes) && Number.isInteger(m.minutes) && m.minutes >= 1 && m.minutes <= BREAK_EXTEND_MAX_MIN ? { t: 'breakExtend', minutes: m.minutes } : null;
    case 'breakEnd':
      return { t: 'breakEnd' };
    case 'rate': {
      if (!validStars(m.stars)) return null;
      const tags = cleanTags(m.tags);
      return tags ? { t: 'rate', stars: m.stars, tags } : null;
    }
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
