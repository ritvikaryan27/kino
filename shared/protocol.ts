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
export type ReactionKind = 'laugh' | 'fire' | 'shock' | 'heart';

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
}

export interface ChatMsg {
  id: string;
  by: string; // member id
  name: string;
  color: string;
  text: string;
  /** movie position when sent (s) */
  pos: number;
  at: number; // server ms
}

export interface Reaction {
  by: string;
  name: string;
  kind: ReactionKind;
  pos: number; // movie position (s)
  at: number; // server ms
}

export type RoomEventKind = 'play' | 'pause' | 'seek' | 'join' | 'leave' | 'wait' | 'resume' | 'controls' | 'start' | 'end';
export interface RoomEvent {
  kind: RoomEventKind;
  by?: string; // member id
  name?: string;
  pos?: number;
  /** for 'wait': who we are waiting for */
  names?: string[];
  at: number;
}

// ---------- browser → room ----------
export type ClientMsg =
  | { t: 'hello'; name: string; color: string; /** previous member id to rejoin */ memberId?: string }
  | { t: 'ping'; id: number; c: number }
  | { t: 'play'; pos: number }
  | { t: 'pause'; pos: number }
  | { t: 'seek'; pos: number }
  | { t: 'buffering'; on: boolean; pct: number }
  | { t: 'ready'; ready: boolean }
  | { t: 'drift'; ms: number }
  | { t: 'chat'; text: string }
  | { t: 'react'; kind: ReactionKind }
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
}
