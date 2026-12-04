// Movie-night planner HTTP API (/api/nights*) and the /n/:id page with link-preview meta tags.
// Host (cookie): POST /api/nights · GET /api/nights · POST /api/nights/:id/room · DELETE /api/nights/:id
// Public:        GET /api/nights/:id · POST /api/nights/:id/vote · POST /api/nights/:id/rsvp · GET /api/nights/:id/ics
import { err, json, type Env } from './env';
import { isHost } from './auth';
import type { Night, NightCandidate } from '../../shared/protocol.ts';
import type { PlanDO } from './plan';

// ---------------------------------------------------------------- pure helpers (tested)

export const NAME_MAX = 24;
export const MAX_PEOPLE = 60;
export const EVENT_MS = 3 * 60 * 60 * 1000;
export const NIGHT_ID_RE = /^[A-Z]{2,12}-[A-Z]{2,12}(-[0-9]{1,3})?$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;

export type Rsvp = 'in' | 'maybe' | 'no';
export interface NightView extends Night {
  /** fileId → number of votes */
  tally: Record<string, number>;
  /** leading candidate's fileId (most votes, ties → earlier candidate; no votes → first candidate) */
  leader: string;
  /** true once votes have closed */
  closed: boolean;
}

export interface CreateNightInput {
  title: string;
  startsAt: number;
  votesCloseAt: number;
  maxVotes: number;
  candidates: NightCandidate[];
  host: string;
}

type Ok<T> = { ok: true; value: T };
type Bad = { ok: false; error: string };
export type Result<T> = Ok<T> | Bad;
const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
const bad = (error: string): Bad => ({ ok: false, error });

export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > NAME_MAX) return null;
  return s;
}

export function parseCreate(b: unknown, now: number): Result<CreateNightInput> {
  if (!b || typeof b !== 'object') return bad('bad body');
  const o = b as Record<string, unknown>;
  const startsAt = o.startsAt;
  if (typeof startsAt !== 'number' || !Number.isFinite(startsAt)) return bad('startsAt required');
  if (startsAt < now - 60 * 60 * 1000 || startsAt > now + 366 * 86400_000) return bad('startsAt out of range');
  let votesCloseAt = startsAt;
  if (o.votesCloseAt !== undefined && o.votesCloseAt !== null) {
    if (typeof o.votesCloseAt !== 'number' || !Number.isFinite(o.votesCloseAt)) return bad('bad votesCloseAt');
    votesCloseAt = Math.min(o.votesCloseAt, startsAt);
  }
  let maxVotes = 2;
  if (o.maxVotes !== undefined && o.maxVotes !== null) {
    if (typeof o.maxVotes !== 'number' || !Number.isInteger(o.maxVotes) || o.maxVotes < 1 || o.maxVotes > 6) return bad('maxVotes 1–6');
    maxVotes = o.maxVotes;
  }
  const title = typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 80) : defaultTitle(startsAt);
  const host = cleanName(o.host) || 'Sid';
  if (!Array.isArray(o.candidates)) return bad('candidates required');
  if (o.candidates.length < 2 || o.candidates.length > 6) return bad('pick 2–6 movies');
  const candidates: NightCandidate[] = [];
  for (const c of o.candidates) {
    if (!c || typeof c !== 'object') return bad('bad candidate');
    const r = c as Record<string, unknown>;
    if (typeof r.fileId !== 'string' || !FILE_ID_RE.test(r.fileId)) return bad('bad candidate fileId');
    if (typeof r.title !== 'string' || !r.title.trim()) return bad('candidate title required');
    if (candidates.some((x) => x.fileId === r.fileId)) return bad('duplicate candidate');
    const status = r.status === 'ready' || r.status === 'prep' ? r.status : 'unknown';
    const cand: NightCandidate = { fileId: r.fileId, title: r.title.trim().slice(0, 200), status };
    if (typeof r.year === 'number' && Number.isInteger(r.year) && r.year > 1800 && r.year < 3000) cand.year = r.year;
    candidates.push(cand);
  }
  maxVotes = Math.min(maxVotes, candidates.length);
  return ok({ title, startsAt, votesCloseAt, maxVotes, candidates, host });
}

export function defaultTitle(startsAt: number): string {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(startsAt));
  return `${day} movie night`;
}

/** case-insensitive lookup of an existing key, so "rahul" replaces "Rahul" */
function sameKey(rec: Record<string, unknown>, name: string): string {
  const lower = name.toLowerCase();
  return Object.keys(rec).find((k) => k.toLowerCase() === lower) ?? name;
}

/** Apply a vote. Empty fileIds removes the person's vote. Returns a new Night. */
export function applyVote(n: Night, nameIn: unknown, fileIdsIn: unknown, now: number): Result<Night> {
  if (now >= n.votesCloseAt) return bad('Voting has closed');
  const name = cleanName(nameIn);
  if (!name) return bad(`name required (≤${NAME_MAX} characters)`);
  if (!Array.isArray(fileIdsIn) || fileIdsIn.some((f) => typeof f !== 'string')) return bad('fileIds required');
  const ids = [...new Set(fileIdsIn as string[])];
  if (ids.length > n.maxVotes) return bad(`Pick up to ${n.maxVotes}`);
  if (ids.some((id) => !n.candidates.some((c) => c.fileId === id))) return bad('not a candidate');
  const votes = { ...n.votes };
  const key = sameKey(votes, name);
  if (!(key in votes) && Object.keys(votes).length >= MAX_PEOPLE) return bad('too many voters');
  delete votes[key];
  if (ids.length) votes[name] = ids;
  return ok({ ...n, votes });
}

export function applyRsvp(n: Night, nameIn: unknown, status: unknown): Result<Night> {
  const name = cleanName(nameIn);
  if (!name) return bad(`name required (≤${NAME_MAX} characters)`);
  if (status !== 'in' && status !== 'maybe' && status !== 'no') return bad('status must be in, maybe or no');
  const rsvps = { ...n.rsvps };
  const key = sameKey(rsvps, name);
  if (!(key in rsvps) && Object.keys(rsvps).length >= MAX_PEOPLE) return bad('too many people');
  delete rsvps[key];
  rsvps[name] = status;
  return ok({ ...n, rsvps });
}

export function tallyOf(n: Night): Record<string, number> {
  const t: Record<string, number> = {};
  for (const c of n.candidates) t[c.fileId] = 0;
  for (const ids of Object.values(n.votes)) for (const id of ids) if (id in t) t[id]! += 1;
  return t;
}

export function leaderOf(n: Night): string {
  const t = tallyOf(n);
  let best = n.candidates[0]?.fileId ?? '';
  for (const c of n.candidates) if ((t[c.fileId] ?? 0) > (t[best] ?? 0)) best = c.fileId;
  return best;
}

export function viewOf(n: Night, now: number): NightView {
  return { ...n, tally: tallyOf(n), leader: leaderOf(n), closed: now >= n.votesCloseAt };
}

/** upcoming nights (soonest first) + the last 5 past ones (newest first) */
export function listNights(all: Night[], now: number): Night[] {
  const up = all.filter((n) => n.startsAt + EVENT_MS > now).sort((a, b) => a.startsAt - b.startsAt);
  const past = all.filter((n) => n.startsAt + EVENT_MS <= now).sort((a, b) => b.startsAt - a.startsAt).slice(0, 5);
  return [...up, ...past];
}

const icsEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** RFC 5545 line folding at 75 octets (approximated by chars; continuation lines start with a space) */
function fold(line: string): string {
  if (line.length <= 74) return line;
  const out: string[] = [];
  for (let i = 0; i < line.length; i += 73) out.push((i ? ' ' : '') + line.slice(i, i + 73));
  return out.join('\r\n');
}

export function nightIcs(n: Night, origin: string, now: number): string {
  const url = `${origin}/n/${n.id}`;
  const lead = n.candidates.find((c) => c.fileId === leaderOf(n));
  const desc = `Vote for the movie and RSVP: ${url}` + (lead ? `\nLeading: ${lead.title}` : '') + (n.roomCode ? `\nRoom: ${origin}/r/${n.roomCode}` : '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nightjar//Movie night//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${n.id}@nightjar`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(n.startsAt)}`,
    `DTEND:${icsDate(n.startsAt + EVENT_MS)}`,
    `SUMMARY:${icsEsc(n.title)}`,
    `DESCRIPTION:${icsEsc(desc)}`,
    `URL:${url}`,
    `LOCATION:${icsEsc(url)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEsc(n.title + ' in an hour')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export const escHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** "Fri 9:30 PM" in IST */
export function whenLabel(ms: number): string {
  const d = new Date(ms);
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(d);
  return `${day} ${time}`;
}

export function metaTags(n: Night, origin: string): string {
  const lead = n.candidates.find((c) => c.fileId === leaderOf(n));
  const anyVotes = Object.keys(n.votes).length > 0;
  const title = `${n.title} at ${n.host}'s — vote + join` + (lead && anyVotes ? ` · ${lead.title} is leading` : '');
  const desc = `${whenLabel(n.startsAt)} · vote for the movie and RSVP`;
  const url = `${origin}/n/${n.id}`;
  const tags: [string, string, string][] = [
    ['property', 'og:title', title],
    ['property', 'og:description', desc],
    ['property', 'og:type', 'website'],
    ['property', 'og:url', url],
    ['property', 'og:site_name', 'Nightjar'],
    ['name', 'twitter:card', 'summary'],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', desc],
    ['name', 'description', desc],
  ];
  return tags.map(([a, k, v]) => `<meta ${a}="${k}" content="${escHtml(v)}">`).join('\n');
}

// ---------------------------------------------------------------- rate limit (per isolate)

const hits = new Map<string, { n: number; reset: number }>();
export const RATE_PER_MIN = 20;
export function rateOk(ip: string, now: number, map = hits): boolean {
  const h = map.get(ip);
  if (!h || h.reset <= now) {
    if (map.size > 5000) map.clear();
    map.set(ip, { n: 1, reset: now + 60_000 });
    return true;
  }
  h.n += 1;
  return h.n <= RATE_PER_MIN;
}

// ---------------------------------------------------------------- routes

const plan = (env: Env) => env.PLAN.get(env.PLAN.idFromName('nights')) as unknown as DurableObjectStub<PlanDO>;

/** best effort: queue "make it playable" (all languages) for a candidate that needs prep */
async function autoPrep(env: Env, n: Night, fileId: string): Promise<void> {
  const c = n.candidates.find((x) => x.fileId === fileId);
  if (!c || c.status !== 'prep') return;
  try {
    const q = env.PREP.get(env.PREP.idFromName('queue')) as unknown as {
      enqueue(fileId: string, title: string, detail?: string, langs?: string): Promise<unknown>;
    };
    await q.enqueue(c.fileId, c.title, undefined, 'all');
  } catch (e) {
    console.error('auto-prep failed', e);
  }
}

/** public origin for links: always https except on localhost */
export function publicOrigin(u: URL): string {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(u.host) ? u.origin : `https://${u.host}`;
}

export async function handleNights(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(3); // after /api/nights
  const m = req.method;
  const now = Date.now();
  const p = plan(env);

  if (parts.length === 0) {
    if (!(await isHost(req, env))) return err(401, 'host only');
    if (m === 'GET') {
      const all = (await p.list()) as Night[];
      return json(listNights(all, now).map((n) => viewOf(n, now)));
    }
    if (m === 'POST') {
      const parsed = parseCreate(await req.json().catch(() => null), now);
      if (!parsed.ok) return err(400, parsed.error);
      const night = (await p.create(parsed.value)) as Night;
      await autoPrep(env, night, leaderOf(night));
      return json(viewOf(night, now), { status: 201 });
    }
    return err(405, 'method');
  }

  const id = decodeURIComponent(parts[0]!).toUpperCase();
  if (!NIGHT_ID_RE.test(id) || parts.length > 2) return err(404, 'not found');
  const action = parts[1];

  if (!action) {
    if (m === 'GET') {
      const n = (await p.get(id)) as Night | null;
      return n ? json(viewOf(n, now)) : err(404, 'No such movie night');
    }
    if (m === 'DELETE') {
      if (!(await isHost(req, env))) return err(401, 'host only');
      return (await p.remove(id)) ? json({ ok: true }) : err(404, 'No such movie night');
    }
    return err(405, 'method');
  }

  if (action === 'ics') {
    if (m !== 'GET') return err(405, 'method');
    const n = (await p.get(id)) as Night | null;
    if (!n) return err(404, 'No such movie night');
    return new Response(nightIcs(n, publicOrigin(url), now), {
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `attachment; filename="nightjar-${id.toLowerCase()}.ics"`,
        'cache-control': 'no-store',
      },
    });
  }

  if (action === 'room') {
    if (m !== 'POST') return err(405, 'method');
    if (!(await isHost(req, env))) return err(401, 'host only');
    const b = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof b?.code === 'string' ? b.code.trim().toUpperCase() : '';
    if (!/^[A-Z]{2,12}-[A-Z]{2,12}$/.test(code)) return err(400, 'bad room code');
    const n = (await p.setRoom(id, code)) as Night | null;
    return n ? json(viewOf(n, now)) : err(404, 'No such movie night');
  }

  if (action === 'vote' || action === 'rsvp') {
    if (m !== 'POST') return err(405, 'method');
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (!rateOk(ip, now)) return err(429, 'Slow down a little');
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') return err(400, 'bad body');
    if (action === 'vote') {
      const r = (await p.vote(id, b.name, b.fileIds, now)) as { night: Night | null; error?: string; prevLeader?: string };
      if (!r.night) return err(r.error === 'missing' ? 404 : 400, r.error === 'missing' ? 'No such movie night' : r.error || 'bad vote');
      const lead = leaderOf(r.night);
      if (lead !== r.prevLeader) await autoPrep(env, r.night, lead);
      return json(viewOf(r.night, now));
    }
    const r = (await p.rsvp(id, b.name, b.status)) as { night: Night | null; error?: string };
    if (!r.night) return err(r.error === 'missing' ? 404 : 400, r.error === 'missing' ? 'No such movie night' : r.error || 'bad rsvp');
    return json(viewOf(r.night, now));
  }

  return err(404, 'not found');
}

/** serve index.html for /n/:id with og:title / og:description filled in (falls back to plain index.html) */
export async function handleNightPage(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  // needs `"binding": "ASSETS"` under `assets` in wrangler.jsonc
  if (!env.ASSETS) return err(500, 'ASSETS binding missing');
  const index = await env.ASSETS.fetch(new Request(new URL('/', req.url)));
  if (req.method !== 'GET' && req.method !== 'HEAD') return index;
  const id = decodeURIComponent(url.pathname.split('/')[2] || '').toUpperCase();
  if (!NIGHT_ID_RE.test(id)) return index;
  let n: Night | null = null;
  try {
    n = (await plan(env).get(id)) as Night | null;
  } catch (e) {
    console.error('night page lookup', e);
  }
  if (!n) return index;
  const tags = metaTags(n, publicOrigin(url));
  const pageTitle = escHtml(`${n.title} · Nightjar`);
  const out = new HTMLRewriter()
    .on('title', { element(e) { e.setInnerContent(pageTitle, { html: true }); } })
    .on('head', { element(e) { e.append(tags, { html: true }); } })
    .transform(index);
  const headers = new Headers(out.headers);
  headers.set('cache-control', 'no-store');
  return new Response(out.body, { status: index.status, headers });
}
