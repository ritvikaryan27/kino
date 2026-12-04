// LiveKit access tokens (HS256 JWT via WebCrypto, no SDK) + Live Share room codes.
// Routes:
//   POST /api/livekit/token       {room:"nj-<CODE>", identity, name} → {url, token}   (watch-room faces)
//   POST /api/livekit/live        (host only)                         → {code}         (new Live Share code)
//   POST /api/livekit/live-token  {code, identity, name}              → {url, token}   (room "live-<code>")
import { err, json, type Env } from './env';
import { isHost } from './auth';
import type { LiveKitTokenRes } from '../../shared/protocol';

export type TrackSource = 'camera' | 'microphone' | 'screen_share' | 'screen_share_audio';

export interface VideoGrant {
  room: string;
  roomJoin: true;
  canSubscribe: true;
  canPublish: boolean;
  canPublishData: true;
  canPublishSources: TrackSource[];
}

export interface TokenOpts {
  apiKey: string;
  apiSecret: string;
  identity: string;
  name: string;
  room: string;
  sources: TrackSource[];
  ttlSec?: number;
  /** seconds since epoch; injectable for tests */
  now?: number;
}

const TTL = 6 * 3600;
const enc = new TextEncoder();

export function b64url(bytes: Uint8Array | string): string {
  const b = typeof bytes === 'string' ? enc.encode(bytes) : bytes;
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hs256(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function mintToken(o: TokenOpts): Promise<string> {
  const now = o.now ?? Math.floor(Date.now() / 1000);
  const video: VideoGrant = {
    room: o.room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: o.sources.length > 0,
    canPublishData: true,
    canPublishSources: o.sources,
  };
  const header = { alg: 'HS256', typ: 'JWT' };
  const claims = {
    iss: o.apiKey,
    sub: o.identity,
    name: o.name,
    nbf: now - 10, // small clock-skew allowance
    exp: now + (o.ttlSec ?? TTL),
    jti: o.identity,
    video,
  };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  return `${body}.${b64url(await hs256(o.apiSecret, body))}`;
}

const CAM_MIC: TrackSource[] = ['camera', 'microphone'];
const HOST_LIVE: TrackSource[] = ['screen_share', 'screen_share_audio', 'camera', 'microphone'];
const LIVE_CODE = /^LIVE-[A-Z]{4}$/;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O (read aloud / typed from a phone)

export function newLiveCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(4));
  let s = 'LIVE-';
  for (const n of r) s += LETTERS[n % LETTERS.length];
  return s;
}

function cleanIdent(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length >= 1 && s.length <= 64 ? s : null;
}
function cleanName(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : fallback;
}

/** true unless the room DO positively says "not found". Stub (501) or failure → allow. */
async function watchRoomExists(env: Env, code: string): Promise<boolean> {
  try {
    const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://do/summary');
    return res.status !== 404;
  } catch {
    return true;
  }
}

export async function handleLiveKit(req: Request, env: Env): Promise<Response> {
  const p = new URL(req.url).pathname.replace(/\/+$/, '');
  if (req.method !== 'POST') return err(405, 'method');
  if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) return err(503, 'LiveKit not configured');

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reply = async (room: string, identity: string, name: string, sources: TrackSource[]) => {
    const token = await mintToken({ apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET, identity, name, room, sources });
    return json({ url: env.LIVEKIT_URL, token } satisfies LiveKitTokenRes);
  };

  if (p === '/api/livekit/token') {
    const room = typeof body.room === 'string' ? body.room : '';
    const m = /^nj-([A-Za-z0-9-]{2,40})$/.exec(room);
    if (!m) return err(400, 'room must be nj-<CODE>');
    const identity = cleanIdent(body.identity);
    if (!identity) return err(400, 'identity required');
    if (!(await watchRoomExists(env, m[1]))) return err(404, 'room not found');
    return reply(room, identity, cleanName(body.name, identity), CAM_MIC);
  }

  if (p === '/api/livekit/live') {
    if (!(await isHost(req, env))) return err(401, 'host only');
    return json({ code: newLiveCode() });
  }

  if (p === '/api/livekit/live-token') {
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!LIVE_CODE.test(code)) return err(400, 'bad code');
    const identity = cleanIdent(body.identity);
    if (!identity) return err(400, 'identity required');
    const host = await isHost(req, env);
    return reply(`live-${code}`, identity, cleanName(body.name, identity), host ? HOST_LIVE : CAM_MIC);
  }

  return err(404, 'not found');
}
