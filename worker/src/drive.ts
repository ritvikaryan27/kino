// Library, title details, and the byte/subtitle proxies in front of the host's shared drive. Owned by lane A.
import type { LibraryItem } from '../../shared/protocol';
import { err, json, type Env } from './env';
import { verifyMediaUrl } from './sign';
import { FOLDER_MIME, driveFetch, findFolder, getFile, listChildren, listReady, type DriveFile } from './google';
import { baseOf, episodeTitle, extOf, isSub, isVideo, langLabel, parseTitle, qualityOf } from './parse';
import { titleMeta } from './meta';
import { decodeText, toVtt } from './subs';

type Sub = { id: string; label: string };
type Status = LibraryItem['status'];

/** One playable video file, with what we know about it. */
export interface Playable {
  file: DriveFile;
  /** "Casino Royale" or "The Body S01E03" */
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  status: Status;
  audioId?: string;
  subs: Sub[];
}

export interface Library {
  items: LibraryItem[];
  /** every playable file by id (movies and episodes) */
  files: Map<string, Playable>;
}

export interface LibraryInput {
  /** direct children of the library folder */
  top: DriveFile[];
  /** children of each folder, by folder id (two levels) */
  children: Map<string, DriveFile[]>;
  /** files in "Nightjar Ready" */
  ready: DriveFile[];
}

const sizeOf = (f: DriveFile) => Number(f.size || 0);
const whenOf = (f: DriveFile) => f.createdTime || f.modifiedTime || new Date(0).toISOString();
const isDir = (f: DriveFile) => f.mimeType === FOLDER_MIME;
const byName = (a: DriveFile, b: DriveFile) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });

/** Plays in Chrome as it is? MP4/WebM usually do; MKV needs the English AAC sidecar. */
const playsAsIs = (name: string) => ['mp4', 'm4v', 'webm'].includes(extOf(name));

/** Shape Drive listings into the library. Pure, so it can be tested without Drive. */
export function buildLibrary(input: LibraryInput): Library {
  // "Nightjar Ready": <fileId>.en.m4a (audio sidecar), <fileId>.<lang>.srt|.vtt (subtitles)
  const audio = new Map<string, string>();
  const readySubs = new Map<string, Sub[]>();
  for (const f of input.ready) {
    const m = /^(.+)\.([A-Za-z-]{2,8})\.(m4a|srt|vtt)$/i.exec(f.name);
    if (!m) continue;
    const [, fileId, lang, ext] = m;
    if (ext.toLowerCase() === 'm4a') {
      if (lang.toLowerCase() === 'en') audio.set(fileId, f.id);
    } else {
      const list = readySubs.get(fileId) || [];
      list.push({ id: f.id, label: langLabel(lang) });
      readySubs.set(fileId, list);
    }
  }

  const files = new Map<string, Playable>();
  const items: LibraryItem[] = [];

  /** subtitles for a video: prepared ones first, then files beside it with the same base name */
  const subsFor = (v: DriveFile, siblings: DriveFile[], only: boolean): Sub[] => {
    const out = [...(readySubs.get(v.id) || [])];
    const base = baseOf(v.name).toLowerCase();
    for (const s of siblings) {
      if (isDir(s) || !isSub(s.name)) continue;
      const sb = baseOf(s.name).toLowerCase();
      if (sb === base) out.push({ id: s.id, label: 'English' });
      else if (sb.startsWith(base + '.')) out.push({ id: s.id, label: langLabel(sb.slice(base.length + 1)) });
      else if (only) {
        const tag = /(?:^|[. _-])([a-z]{2,3}|english|hindi)$/i.exec(sb)?.[1] || '';
        out.push({ id: s.id, label: tag ? langLabel(tag) : 'Subtitles' });
      }
    }
    return out;
  };

  const playable = (v: DriveFile, title: string, p: { year?: number; season?: number; episode?: number }, subs: Sub[]): Playable => {
    const audioId = audio.get(v.id);
    const rec: Playable = { file: v, title, status: audioId || playsAsIs(v.name) ? 'ready' : 'prep', subs };
    if (p.year !== undefined) rec.year = p.year;
    if (p.season !== undefined) rec.season = p.season;
    if (p.episode !== undefined) rec.episode = p.episode;
    if (audioId) rec.audioId = audioId;
    files.set(v.id, rec);
    return rec;
  };

  const movie = (v: DriveFile, title: string, year: number | undefined, siblings: DriveFile[], only: boolean, when?: string) => {
    const rec = playable(v, title, { year }, subsFor(v, siblings, only));
    items.push(movieItem(rec, when));
  };

  interface Ep { file: DriveFile; season?: number; episode?: number; siblings: DriveFile[] }
  const show = (id: string, name: string, title: string, year: number | undefined, season: number | undefined, eps: Ep[], when: string) => {
    eps.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 1e6) - (b.episode ?? 1e6) || byName(a.file, b.file));
    const recs = eps.map((e) =>
      playable(e.file, episodeTitle(title, e.season, e.episode), { year, season: e.season, episode: e.episode }, subsFor(e.file, e.siblings, false)),
    );
    const seasons = [...new Set(eps.map((e) => e.season).filter((s): s is number => s !== undefined))];
    const item: LibraryItem = {
      id,
      kind: 'show',
      name,
      title,
      size: eps.reduce((n, e) => n + sizeOf(e.file), 0),
      modified: [when, ...eps.map((e) => whenOf(e.file))].sort().pop()!,
      status: recs.every((r) => r.status === 'ready') ? 'ready' : 'prep',
      episodes: eps.map((e) => {
        const ep: NonNullable<LibraryItem['episodes']>[number] = { id: e.file.id, name: e.file.name, size: sizeOf(e.file) };
        if (e.season !== undefined) ep.season = e.season;
        if (e.episode !== undefined) ep.episode = e.episode;
        return ep;
      }),
    };
    if (year !== undefined) item.year = year;
    const s = season ?? (seasons.length === 1 ? seasons[0] : undefined);
    if (s !== undefined) item.season = s;
    const quality = qualityOf(name) || qualityOf(eps[0]?.file.name || '');
    if (quality) item.quality = quality;
    items.push(item);
  };

  const loose = new Map<string, { title: string; year?: number; season: number; eps: Ep[] }>();

  for (const t of input.top) {
    const p = parseTitle(t.name);
    if (isDir(t)) {
      // videos in the folder and one level of sub-folders ("Season 1/", "Subs/")
      const level1 = input.children.get(t.id) || [];
      const eps: Ep[] = [];
      const allSubs: DriveFile[] = level1.filter((f) => !isDir(f) && isSub(f.name));
      for (const c of level1) {
        if (isDir(c)) {
          const inner = input.children.get(c.id) || [];
          const cp = parseTitle(c.name);
          allSubs.push(...inner.filter((f) => !isDir(f) && isSub(f.name)));
          for (const v of inner) {
            if (isDir(v) || !isVideo(v.name)) continue;
            const vp = parseTitle(v.name);
            eps.push({ file: v, season: vp.season ?? cp.season ?? p.season, episode: vp.episode, siblings: inner });
          }
        } else if (isVideo(c.name)) {
          const vp = parseTitle(c.name);
          eps.push({ file: c, season: vp.season ?? p.season, episode: vp.episode, siblings: level1 });
        }
      }
      if (!eps.length) continue; // .app bundles, unpacked junk

      // a folder of films ("Harry Potter Saga 2001-2011"): one file per film, each with its own year
      const parsed = eps.map((e) => ({ e, p: parseTitle(e.file.name) }));
      const years = parsed.map((x) => x.p.year).filter((y) => y !== undefined);
      if (eps.length >= 2 && years.length === eps.length && new Set(years).size === years.length && !parsed.some((x) => x.p.season !== undefined || x.p.episode !== undefined)) {
        for (const x of parsed) movie(x.e.file, x.p.title, x.p.year, x.e.siblings, false);
        continue;
      }
      if (p.season === undefined && eps.length === 1 && eps[0].episode === undefined) {
        // a film in its own folder
        const fp = parseTitle(eps[0].file.name);
        const use = p.year !== undefined || fp.year === undefined ? p : fp;
        movie(eps[0].file, use.title, use.year ?? fp.year, allSubs, true, whenOf(t));
        continue;
      }
      show(t.id, t.name, p.title, p.year, p.season, eps, whenOf(t));
    } else if (isVideo(t.name)) {
      if (p.season !== undefined && p.episode !== undefined) {
        const key = `${p.title.toLowerCase()}|${p.season}`;
        const g = loose.get(key) || { title: p.title, year: p.year, season: p.season, eps: [] };
        g.year ??= p.year;
        g.eps.push({ file: t, season: p.season, episode: p.episode, siblings: input.top });
        loose.set(key, g);
      } else {
        movie(t, p.title, p.year, input.top, false);
      }
    }
  }

  // loose top-level episodes → one show per title + season; id = its first episode
  for (const g of loose.values()) {
    g.eps.sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0) || byName(a.file, b.file));
    const first = g.eps[0].file;
    show(first.id, first.name, g.title, g.year, g.season, g.eps, whenOf(first));
  }

  items.sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : a.title.localeCompare(b.title)));
  return { items, files };
}

/** A single file as a library item (a film, or one episode shown on its own). */
function movieItem(rec: Playable, when?: string): LibraryItem {
  const f = rec.file;
  const item: LibraryItem = {
    id: f.id,
    kind: 'movie',
    name: f.name,
    title: rec.title,
    size: sizeOf(f),
    modified: when && when > whenOf(f) ? when : whenOf(f),
    status: rec.status,
  };
  if (rec.year !== undefined) item.year = rec.year;
  if (rec.season !== undefined) item.season = rec.season;
  if (rec.audioId) item.audioId = rec.audioId;
  if (rec.subs.length) item.subs = rec.subs;
  const quality = qualityOf(f.name);
  if (quality) item.quality = quality;
  return item;
}

// ---------- library cache ----------
let cached: { at: number; key: string; lib: Library } | null = null;

async function loadLibrary(env: Env): Promise<Library> {
  const root = await findFolder(env, env.LIBRARY_FOLDER);
  if (!root) return { items: [], files: new Map() };
  const [top, ready] = await Promise.all([listChildren(env, [root]), listReady(env)]);
  const children = new Map<string, DriveFile[]>();
  const index = (list: DriveFile[], parents: Set<string>) => {
    for (const f of list) for (const p of f.parents || []) if (parents.has(p)) children.set(p, [...(children.get(p) || []), f]);
  };
  const l1 = top.filter(isDir).map((f) => f.id);
  const level1 = l1.length ? await listChildren(env, l1) : [];
  index(level1, new Set(l1));
  const l2 = level1.filter(isDir).map((f) => f.id);
  if (l2.length) index(await listChildren(env, l2), new Set(l2));
  return buildLibrary({ top, children, ready });
}

export async function getLibrary(env: Env, refresh = false): Promise<Library> {
  const key = `${env.DRIVE_ID}|${env.LIBRARY_FOLDER}|${env.READY_FOLDER}`;
  if (!refresh && cached && cached.key === key && Date.now() - cached.at < 60_000) return cached.lib;
  // (no shared in-flight promise: a Worker request must not wait on another request's I/O)
  const lib = await loadLibrary(env);
  cached = { at: Date.now(), key, lib };
  return lib;
}

// ---------- /api/library, /api/library/:id, /api/meta ----------
export async function handleLibrary(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname.replace(/\/+$/, '');
  if (req.method !== 'GET') return err(405, 'method');

  if (p === '/api/meta') {
    const title = (url.searchParams.get('title') || '').trim().slice(0, 200);
    if (!title) return err(400, 'title needed');
    const year = Number(url.searchParams.get('year')) || undefined;
    const kind = url.searchParams.get('kind') === 'show' ? 'show' : 'movie';
    return json(await titleMeta(title, year, kind), { headers: { 'cache-control': 'private, max-age=3600' } });
  }

  if (p === '/api/library') {
    const lib = await getLibrary(env, url.searchParams.get('refresh') === '1');
    return json(lib.items);
  }

  const m = /^\/api\/library\/([^/]+)$/.exec(p);
  if (!m) return err(404, 'not found');
  const id = decodeURIComponent(m[1]);
  if (!/^[\w-]{10,}$/.test(id)) return err(404, 'not found');
  const lib = await getLibrary(env, url.searchParams.get('refresh') === '1');

  let item = lib.items.find((i) => i.id === id && i.kind === 'show') || null;
  let fileId = id;
  if (item) {
    // a show: describe its first episode's file
    fileId = item.episodes?.[0]?.id || id;
  } else {
    const rec = lib.files.get(id);
    if (rec) item = lib.items.find((i) => i.id === id) || movieItem(rec);
  }
  const f = await getFile(env, fileId);
  if (!item) {
    // not on the shelf (new upload, or a file elsewhere on the drive): describe it from its name
    if (!f || isDir(f) || !isVideo(f.name)) return err(404, 'not found');
    const pt = parseTitle(f.name);
    const ready = await listReady(env);
    const one = buildLibrary({ top: [f], children: new Map(), ready });
    const rec = one.files.get(f.id);
    if (!rec) return err(404, 'not found');
    rec.title = episodeTitle(pt.title, pt.season, pt.episode);
    item = movieItem(rec);
  }
  if (!f) return err(404, 'not found');
  const v = f.videoMediaMetadata;
  return json({
    item,
    file: {
      name: f.name,
      size: sizeOf(f),
      mimeType: mimeFor(f.name, f.mimeType),
      durationSec: v?.durationMillis ? Math.round(Number(v.durationMillis) / 1000) : undefined,
      width: v?.width,
      height: v?.height,
    },
  });
}

// ---------- /v/:fileId — the original bytes, with Range ----------
const MIME: Record<string, string> = {
  mkv: 'video/x-matroska',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  m4a: 'audio/mp4',
};
function mimeFor(name: string, fallback?: string): string {
  return MIME[extOf(name)] || fallback || 'application/octet-stream';
}

const QUOTA = /rateLimitExceeded|userRateLimitExceeded|downloadQuotaExceeded|dailyLimitExceeded|quotaExceeded|sharingRateLimitExceeded/;

/** Google's error → ours. Rate limits and quotas become 503 + Retry-After so players back off and retry. */
async function upstreamError(up: Response): Promise<Response> {
  const text = await up.text().catch(() => '');
  if (up.status === 429 || (up.status === 403 && QUOTA.test(text)) || up.status >= 500) {
    return new Response(JSON.stringify({ error: 'Drive is busy. Trying again shortly.' }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8', 'retry-after': '10', 'cache-control': 'no-store' },
    });
  }
  if (up.status === 404) return err(404, 'not found');
  if (up.status === 416) return new Response(null, { status: 416, headers: { 'accept-ranges': 'bytes', 'cache-control': 'no-store' } });
  console.warn('drive media', up.status, text.slice(0, 200));
  return err(up.status === 403 ? 403 : 502, 'drive error');
}

function mediaId(url: URL, prefix: string): string | null {
  const raw = url.pathname.slice(prefix.length);
  if (!raw || raw.includes('/')) return null;
  try {
    const id = decodeURIComponent(raw);
    return /^[\w-]{10,}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export async function handleStream(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return err(405, 'method');
  const url = new URL(req.url);
  const id = mediaId(url, '/v/');
  if (!id || !(await verifyMediaUrl(env, 'v', id, url))) return err(403, 'link expired or invalid');

  const info = await getFile(env, id);
  if (!info || isDir(info)) return err(404, 'not found');
  const headers = new Headers({
    'accept-ranges': 'bytes',
    'content-type': mimeFor(info.name, info.mimeType),
    'cache-control': 'private, max-age=3600',
  });

  if (req.method === 'HEAD') {
    if (info.size) headers.set('content-length', info.size);
    return new Response(null, { status: 200, headers });
  }

  const pass = new Headers();
  const range = req.headers.get('range');
  if (range) pass.set('range', range);
  const ifRange = req.headers.get('if-range');
  if (ifRange) pass.set('if-range', ifRange);
  const up = await driveFetch(env, `/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { headers: pass });
  if (up.status !== 200 && up.status !== 206) return upstreamError(up);

  for (const h of ['content-range', 'content-length', 'etag', 'last-modified']) {
    const v = up.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (!headers.has('content-length') && up.status === 200 && info.size) headers.set('content-length', info.size);
  // straight through: the body is never buffered here
  return new Response(up.body, { status: up.status, headers });
}

// ---------- /s/:fileId — subtitles as WebVTT ----------
const MAX_SUB_BYTES = 8 * 1024 * 1024;

export async function handleSubs(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return err(405, 'method');
  const url = new URL(req.url);
  const id = mediaId(url, '/s/');
  if (!id || !(await verifyMediaUrl(env, 's', id, url))) return err(403, 'link expired or invalid');

  const info = await getFile(env, id);
  if (!info || isDir(info)) return err(404, 'not found');
  if (!isSub(info.name) || Number(info.size || 0) > MAX_SUB_BYTES) return err(415, 'not a subtitle file');
  const up = await driveFetch(env, `/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  if (!up.ok) return upstreamError(up);
  const vtt = toVtt(decodeText(await up.arrayBuffer()), info.name);
  return new Response(req.method === 'HEAD' ? null : vtt, {
    headers: { 'content-type': 'text/vtt; charset=utf-8', 'cache-control': 'private, max-age=3600' },
  });
}
