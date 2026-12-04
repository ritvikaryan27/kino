// Nightjar sync protocol: the ONE contract between the browser and the Room Durable Object.
// Every lane codes against this file. Change it only in the main branch.

export const SYNC = {
  /** |drift| below this (seconds) → leave playback alone */
  IGNORE_S: 0.04,
  /** |drift| above this (seconds) → hard seek instead of nudging the rate */
  SEEK_S: 0.6,
  /** playbackRate nudge while catching up / slowing down (1 ± NUDGE) */
  NUDGE: 0.04,
  /** a member stalled this long (ms) pauses the room for everyone */
  WAIT_AFTER_MS: 1500,
  /** clock sync: pings per burst, keep the lowest round trip */
  PINGS: 5,
  /** start countdown length (ms) */
  COUNTDOWN_MS: 3000,
  /** rooms close after this long (ms) */
  ROOM_TTL_MS: 12 * 60 * 60 * 1000,
  MAX_MEMBERS: 8,
  CHAT_KEEP: 200,
} as const;

export type Role = 'host' | 'guest';
export type ControlMode = 'everyone' | 'host';
export type Phase = 'lobby' | 'countdown' | 'playing' | 'ended';
/** a Nightjar emoji id, a legacy kind or 'popcorn' — validated against shared/emoji.ts REACTION_IDS */
export type ReactionKind = string;
/** low-poly avatar ids a1…a8 (see web/src/cinema/contract.ts) */
export type AvatarId = string;
/** seat ids 'A1'…'E10' in Hall 1 (rows A–E, 10 seats each) */
export type SeatId = string;
export type SnackId = 'popcorn' | 'cola' | 'nachos' | 'choco';
/** audio language code, e.g. 'eng', 'hin' */
export type LangCode = string;

/** What is playing. Signed URLs are minted by the Worker when the host sets the media. */
export interface Media {
  fileId: string;
  title: string;
  year?: number;
  durationSec?: number;
  /** signed /v/:fileId URL for the original video (MKV/MP4) */
  videoUrl: string;
  /** signed /v/:audioId URL for the English AAC sidecar, when the original audio can't play in browsers */
  audioUrl?: string;
  /** signed /s/:subsId URL that returns WebVTT */
  subsUrl?: string;
  subsLabel?: string;
  /** every prepared audio language (signed URLs); each person picks their own. audioUrl = the default one. */
  audios?: { lang: LangCode; label: string; url: string }[];
}

export interface Playback {
  paused: boolean;
  /** media position (s) at server time `at` */
  pos: number;
  /** server clock (ms since epoch) when `pos` was true */
  at: number;
  rate: number;
}

export interface Member {
  id: string;
  name: string;
  /** hex colour picked on join */
  color: string;
  role: Role;
  ready: boolean;
  buffering: boolean;
  /** 0–100 while buffering */
  bufferPct: number;
  /** last reported drift (ms, + = ahead) */
  driftMs: number;
  online: boolean;
  /** v2 extras (optional so v1 clients keep working) */
  avatar?: AvatarId;
  /** audio language this person is listening to */
  lang?: LangCode;
  seat?: SeatId;
  snack?: SnackId;
  /** where they are in the 3D walk-in: 'outside' | 'lobby' | 'hall' | 'player' */
  place?: 'outside' | 'lobby' | 'hall' | 'player';
}

/** Bathroom break: playback is paused for everyone until `until` (server ms), then resumes with a 3 s preroll. */
export interface BreakState {
  by: string; // member id
  name: string;
  until: number;
}

export interface Rating { stars: number; tags: string[]; at: number }

/** GIF sent as a reaction (from the GIPHY proxy). */
export interface GifRef {
  id: string;
  title: string;
  /** small looping mp4 or webp URL on GIPHY's CDN */
  url: string;
  w: number;
  h: number;
}

export interface RoomState {
  code: string;
  createdAt: number;
  expiresAt: number;
  controls: ControlMode;
  phase: Phase;
  /** server ms when the countdown ends and playback starts */
  countdownEndsAt?: number;
  media: Media | null;
  playback: Playback;
  /** member ids the room is paused for (wait-for-everyone) */
  waitingFor: string[];
  members: Member[];
  /** active bathroom break, if any */
  break?: BreakState | null;
  /** after the movie: member id → rating */
  ratings?: Record<string, Rating>;
}

export interface ChatMsg {
  id: string;
  by: string; // member id
  name: string;
  color: string;
  text: string;
  /** a GIF message (text may be empty) */
  gif?: GifRef;
  /** movie position when sent (s) */
  pos: number;
  at: number; // server ms
}

export interface Reaction {
  by: string;
  name: string;
  kind: ReactionKind;
  /** a GIF reaction (kind = 'gif') */
  gif?: GifRef;
  pos: number; // movie position (s)
  at: number; // server ms
}

export type RoomEventKind = 'play' | 'pause' | 'seek' | 'join' | 'leave' | 'wait' | 'resume' | 'controls' | 'start' | 'end' | 'break' | 'breakEnd' | 'media' | 'lang' | 'seat' | 'rate';
export interface RoomEvent {
  kind: RoomEventKind;
  by?: string; // member id
  name?: string;
  pos?: number;
  /** for 'wait': who we are waiting for */
  names?: string[];
  /** free-form detail, e.g. 'hin' for lang, 'C6' for seat, minutes for break */
  detail?: string;
  at: number;
}

// ---------- browser → room ----------
export type ClientMsg =
  | { t: 'hello'; name: string; color: string; /** previous member id to rejoin */ memberId?: string; avatar?: AvatarId; lang?: LangCode }
  | { t: 'ping'; id: number; c: number }
  | { t: 'play'; pos: number }
  | { t: 'pause'; pos: number }
  | { t: 'seek'; pos: number }
  | { t: 'buffering'; on: boolean; pct: number }
  | { t: 'ready'; ready: boolean }
  | { t: 'drift'; ms: number }
  | { t: 'chat'; text: string }
  | { t: 'react'; kind: ReactionKind; gif?: GifRef }
  | { t: 'chatGif'; gif: GifRef; text?: string }
  // ---- v2: 3D walk-in presence (not persisted; relayed ≤10 Hz per member) ----
  | { t: 'pos'; x: number; z: number; ry: number; moving: boolean }
  | { t: 'place'; place: 'outside' | 'lobby' | 'hall' | 'player' }
  | { t: 'seat'; seat: SeatId | null } // taken seats are refused (error 'bad')
  | { t: 'snack'; snack: SnackId | null }
  | { t: 'avatar'; avatar: AvatarId }
  | { t: 'lang'; lang: LangCode }
  // ---- v2: bathroom break ----
  | { t: 'break'; minutes: number } // 1–10; pauses for everyone
  | { t: 'breakExtend'; minutes: number } // +1 etc.
  | { t: 'breakEnd' } // host, or the person on break: resume now (3 s preroll)
  // ---- v2: after the credits ----
  | { t: 'rate'; stars: number; tags: string[] }
  | { t: 'start' } // host: 3 s countdown then play from playback.pos
  | { t: 'controls'; mode: ControlMode } // host
  | { t: 'skipWait'; memberId: string } // host or everyone (per controls): stop waiting for this member
  | { t: 'end' }; // host: go to recap

// ---------- room → browser ----------
export type ServerMsg =
  | { t: 'welcome'; you: string; state: RoomState; chat: ChatMsg[]; reactions: Reaction[]; serverNow: number }
  | { t: 'pong'; id: number; c: number; s: number }
  | { t: 'state'; state: RoomState }
  | { t: 'event'; ev: RoomEvent }
  | { t: 'chat'; msg: ChatMsg }
  | { t: 'react'; r: Reaction }
  | { t: 'pos'; id: string; x: number; z: number; ry: number; moving: boolean }
  /** sent right after welcome: last known positions of everyone in the 3D lobby */
  | { t: 'positions'; list: { id: string; x: number; z: number; ry: number; moving: boolean }[] }
  | { t: 'error'; code: 'full' | 'expired' | 'forbidden' | 'bad'; message: string };

/** Where playback should be right now, given the room state and the server clock. */
export function targetPos(p: Playback, serverNow: number): number {
  if (p.paused) return p.pos;
  return p.pos + ((serverNow - p.at) / 1000) * p.rate;
}

// ---------- HTTP API shapes ----------
export interface LibraryItem {
  id: string; // Drive file id (movie) or folder id (show)
  kind: 'movie' | 'show';
  name: string; // raw file/folder name
  title: string;
  year?: number;
  season?: number;
  size: number; // bytes (sum for shows)
  modified: string; // ISO
  /** 'ready' = plays in Chrome as-is or has an audio sidecar; 'prep' = needs an audio track */
  status: 'ready' | 'prep' | 'unknown';
  audioId?: string; // sidecar file id in "Nightjar Ready"
  /** every prepared audio language (v2) */
  audioTracks?: AudioTrack[];
  subs?: { id: string; label: string }[];
  episodes?: { id: string; name: string; season?: number; episode?: number; size: number }[];
  quality?: string; // '2160p' | '1080p' …
}

export interface TitleMeta {
  title: string;
  year?: number;
  synopsis?: string;
  runtimeMin?: number;
  scores?: { imdb?: string; rt?: string; mc?: string };
  poster?: string;
}

export interface CreateRoomReq {
  fileId: string;
  title: string;
  year?: number;
  durationSec?: number;
  audioId?: string;
  subsId?: string;
  subsLabel?: string;
  /** v2: all prepared languages (ids in "Nightjar Ready") */
  audioTracks?: AudioTrack[];
}
export interface CreateRoomRes { code: string }

export interface LiveKitTokenReq { room: string; identity: string; name: string; publishScreen?: boolean }
export interface LiveKitTokenRes { url: string; token: string }

export interface PrepJob {
  id: string;
  fileId: string;
  title: string;
  state: 'queued' | 'running' | 'done' | 'failed';
  pct: number;
  etaSec?: number;
  detail?: string; // "English DDP 5.1 → AAC"
  audioId?: string;
  error?: string;
  updatedAt: number;
  /** v2: which audio languages to prepare ('all' = every language in the file) */
  langs?: 'all' | string[];
  /** v2: every sidecar this job produced */
  audioTracks?: AudioTrack[];
}

// ---------- v2 HTTP shapes ----------
/** a prepared audio language for a title (sidecar file `<fileId>.<lang>.m4a` in "Nightjar Ready") */
export interface AudioTrack { lang: LangCode; label: string; id: string }

/** GET /api/gifs?q=&room=CODE (q empty = trending) */
export interface GifSearchRes { gifs: GifRef[]; next?: string }

/** Movie-night planner */
export interface NightCandidate { fileId: string; title: string; year?: number; status: 'ready' | 'prep' | 'unknown' }
export interface Night {
  id: string;
  title: string; // "Friday movie night"
  startsAt: number; // ms
  votesCloseAt: number; // ms
  maxVotes: number; // per person
  candidates: NightCandidate[];
  /** voter name → fileIds */
  votes: Record<string, string[]>;
  /** name → rsvp */
  rsvps: Record<string, 'in' | 'maybe' | 'no'>;
  host: string;
  /** set when the host opens the room for this night */
  roomCode?: string;
  createdAt: number;
}
