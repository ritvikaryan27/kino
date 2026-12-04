// /api/rooms* : create a room, swap its movie, public summary, and the WebSocket door into the RoomDO.
import { err, json, type Env } from './env';
import { isHost } from './auth';
import { signMediaUrl } from './sign';
import { CODE_RE, randomCode } from './words';
import { SYNC, type AudioTrack, type CreateRoomReq, type CreateRoomRes, type Media } from '../../shared/protocol.ts';

export const AUDIO_TRACKS_MAX = 8;
const LANG_RE = /^[A-Za-z0-9_-]{1,8}$/;

/** audioTracks from a request body: undefined when absent, null when malformed */
export function readAudioTracks(v: unknown): AudioTrack[] | undefined | null {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length > AUDIO_TRACKS_MAX) return null;
  const out: AudioTrack[] = [];
  for (const t of v) {
    if (!t || typeof t !== 'object') return null;
    const { lang, label, id } = t as Record<string, unknown>;
    if (typeof lang !== 'string' || !LANG_RE.test(lang)) return null;
    if (typeof id !== 'string' || !id || id.length > 200) return null;
    if (label !== undefined && (typeof label !== 'string' || label.length > 60)) return null;
    out.push({ lang, label: (typeof label === 'string' && label.trim()) || lang, id });
  }
  return out;
}

/** Sign every audio track; the default (audioUrl) is the 'eng' track, else the first. */
export async function mintAudios(
  tracks: readonly AudioTrack[], sign: (id: string) => Promise<string>,
): Promise<{ audios: NonNullable<Media['audios']>; defaultUrl?: string }> {
  const audios = await Promise.all(tracks.map(async (t) => ({ lang: t.lang, label: t.label, url: await sign(t.id) })));
  const def = audios.find((a) => a.lang === 'eng') ?? audios[0];
  return { audios, ...(def ? { defaultUrl: def.url } : {}) };
}

const stubFor = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

const optStr = (v: unknown, max: number): v is string | undefined | null => v === undefined || v === null || (typeof v === 'string' && v.length <= max);
const optNum = (v: unknown): v is number | undefined | null => v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

async function readCreateReq(req: Request): Promise<CreateRoomReq | null> {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return null;
  if (typeof b.fileId !== 'string' || !b.fileId || b.fileId.length > 200) return null;
  if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 300) return null;
  if (!optNum(b.year) || !optNum(b.durationSec)) return null;
  if (!optStr(b.audioId, 200) || !optStr(b.subsId, 200) || !optStr(b.subsLabel, 100)) return null;
  const audioTracks = readAudioTracks(b.audioTracks);
  if (audioTracks === null) return null;
  return {
    fileId: b.fileId,
    title: b.title.trim(),
    ...(typeof b.year === 'number' ? { year: b.year } : {}),
    ...(typeof b.durationSec === 'number' && b.durationSec > 0 ? { durationSec: b.durationSec } : {}),
    ...(b.audioId ? { audioId: b.audioId } : {}),
    ...(b.subsId ? { subsId: b.subsId } : {}),
    ...(b.subsLabel ? { subsLabel: b.subsLabel } : {}),
    ...(audioTracks && audioTracks.length ? { audioTracks } : {}),
  };
}

async function mintMedia(env: Env, r: CreateRoomReq, code: string, expiresAt: number): Promise<Media> {
  const media: Media = {
    fileId: r.fileId,
    title: r.title,
    videoUrl: await signMediaUrl(env, 'v', r.fileId, code, expiresAt),
  };
  if (r.year !== undefined) media.year = r.year;
  if (r.durationSec !== undefined) media.durationSec = r.durationSec;
  if (r.audioId) media.audioUrl = await signMediaUrl(env, 'v', r.audioId, code, expiresAt);
  if (r.audioTracks?.length) {
    const { audios, defaultUrl } = await mintAudios(r.audioTracks, (id) => signMediaUrl(env, 'v', id, code, expiresAt));
    media.audios = audios;
    if (!r.audioId && defaultUrl) media.audioUrl = defaultUrl;
  }
  if (r.subsId) {
    media.subsUrl = await signMediaUrl(env, 's', r.subsId, code, expiresAt);
    if (r.subsLabel) media.subsLabel = r.subsLabel;
  }
  return media;
}

const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function handleRooms(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const seg = url.pathname.replace(/\/+$/, '').split('/'); // ['', 'api', 'rooms', code?, action?]
  if (seg[2] !== 'rooms' || seg.length > 5) return err(404, 'not found');

  // POST /api/rooms
  if (seg.length === 3) {
    if (req.method !== 'POST') return err(405, 'method');
    if (!(await isHost(req, env))) return err(401, 'host only');
    const body = await readCreateReq(req);
    if (!body) return err(400, 'bad request');
    for (let i = 0; i < 12; i++) {
      const code = randomCode();
      const expiresAt = Date.now() + SYNC.ROOM_TTL_MS;
      const media = await mintMedia(env, body, code, expiresAt);
      const res = await stubFor(env, code).fetch('https://do/init', post({ code, media, expiresAt }));
      if (res.ok) return json({ code } satisfies CreateRoomRes);
      if (res.status !== 409) return err(500, 'could not create the room');
    }
    return err(503, 'no free room code, try again');
  }

  const code = (seg[3] || '').toUpperCase();
  if (!CODE_RE.test(code)) return json({ exists: false, error: 'No such room.' }, { status: 404 });
  const stub = stubFor(env, code);
  const action = seg[4];

  // GET /api/rooms/:code
  if (!action) {
    if (req.method !== 'GET') return err(405, 'method');
    return stub.fetch('https://do/summary');
  }

  // POST /api/rooms/:code/media
  if (action === 'media') {
    if (req.method !== 'POST') return err(405, 'method');
    if (!(await isHost(req, env))) return err(401, 'host only');
    const body = await readCreateReq(req);
    if (!body) return err(400, 'bad request');
    const sum = await stub.fetch('https://do/summary');
    if (!sum.ok) return json({ exists: false, error: 'No such room.' }, { status: 404 });
    const { expiresAt } = (await sum.json()) as { expiresAt: number };
    const media = await mintMedia(env, body, code, expiresAt);
    const res = await stub.fetch('https://do/media', post({ media }));
    if (!res.ok) return res.status === 404 ? json({ exists: false, error: 'No such room.' }, { status: 404 }) : err(500, 'could not change the movie');
    return json({ ok: true, code });
  }

  // GET /api/rooms/:code/ws
  if (action === 'ws') {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return err(426, 'websocket only');
    const headers = new Headers(req.headers);
    headers.delete('x-nj-host'); // never trust the client's copy
    if (await isHost(req, env)) headers.set('x-nj-host', '1');
    return stub.fetch('https://do/ws', { headers });
  }

  return err(404, 'not found');
}
