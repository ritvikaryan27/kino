// Google Drive access for the Worker: refresh-token grant → cached access token, plus small list/lookup helpers.
import type { Env } from './env';

const API = 'https://www.googleapis.com/drive/v3';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  parents?: string[];
  videoMediaMetadata?: { width?: number; height?: number; durationMillis?: string };
}

let token: { value: string; exp: number; refresh: string } | null = null;
/** Access token from the refresh token; cached until 60 s before it expires. */
export async function accessToken(env: Env, force = false): Promise<string> {
  if (!force && token && token.refresh === env.GOOGLE_REFRESH_TOKEN && Date.now() < token.exp - 60_000) return token.value;
  // (no shared in-flight promise: a Worker request must not wait on another request's I/O)
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw new Error(`google token ${r.status}`);
  }
  const j = (await r.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000, refresh: env.GOOGLE_REFRESH_TOKEN };
  return j.access_token;
}

/** Fetch `https://www.googleapis.com/drive/v3<path>` with the bearer token; one retry with a fresh token after a 401. */
export async function driveFetch(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  const go = async (force: boolean) => {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await accessToken(env, force)}`);
    return fetch(API + path, { ...init, headers });
  };
  let r = await go(false);
  if (r.status === 401) {
    await r.body?.cancel();
    r = await go(true);
  }
  return r;
}

const FIELDS = 'id,name,mimeType,size,modifiedTime,createdTime,parents';
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** files.list over the shared drive, every page. */
export async function listFiles(env: Env, q: string, fields = FIELDS): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken = '';
  do {
    const p = new URLSearchParams({
      q,
      fields: `nextPageToken,files(${fields})`,
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      corpora: 'drive',
      driveId: env.DRIVE_ID,
    });
    if (pageToken) p.set('pageToken', pageToken);
    const r = await driveFetch(env, `/files?${p}`);
    if (!r.ok) {
      const t = await r.text();
      throw new Error(`drive list ${r.status}: ${t.slice(0, 200)}`);
    }
    const j = (await r.json()) as { nextPageToken?: string; files?: DriveFile[] };
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

/** Everything directly inside any of these folders (batched so a big library stays a handful of requests). */
export async function listChildren(env: Env, folderIds: string[]): Promise<DriveFile[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < folderIds.length; i += 40) chunks.push(folderIds.slice(i, i + 40));
  const lists = await Promise.all(
    chunks.map((c) => listFiles(env, `(${c.map((id) => `'${esc(id)}' in parents`).join(' or ')}) and trashed=false`)),
  );
  return lists.flat();
}

const folders = new Map<string, { at: number; id: string | null }>();

/** Folder id by name on the shared drive (cached 10 min; a missing folder is re-checked after 1 min). */
export async function findFolder(env: Env, name: string): Promise<string | null> {
  const key = `${env.DRIVE_ID}|${name}`;
  const c = folders.get(key);
  if (c && Date.now() - c.at < (c.id ? 600_000 : 60_000)) return c.id;
  const found = await listFiles(env, `name='${esc(name)}' and mimeType='${FOLDER_MIME}' and trashed=false`);
  // prefer the one at the top of the drive
  const best = found.find((f) => f.parents?.includes(env.DRIVE_ID)) || found[0];
  const id = best?.id || null;
  folders.set(key, { at: Date.now(), id });
  return id;
}

/** Every file in "Nightjar Ready" (empty when the folder doesn't exist yet). */
export async function listReady(env: Env): Promise<DriveFile[]> {
  const id = await findFolder(env, env.READY_FOLDER);
  if (!id) return [];
  return (await listChildren(env, [id])).filter((f) => f.mimeType !== FOLDER_MIME);
}

/** A file in "Nightjar Ready" by exact name, e.g. `<fileId>.eng.m4a` (legacy `<fileId>.en.m4a`). */
export async function findReadyFile(env: Env, name: string): Promise<DriveFile | null> {
  const id = await findFolder(env, env.READY_FOLDER);
  if (!id) return null;
  const found = await listFiles(env, `'${esc(id)}' in parents and name='${esc(name)}' and trashed=false`);
  return found[0] || null;
}

const fileCache = new Map<string, { at: number; file: DriveFile | null }>();

/** files.get (name, size, type, video details); cached 10 min. null = not found. */
export async function getFile(env: Env, id: string): Promise<DriveFile | null> {
  const c = fileCache.get(id);
  if (c && Date.now() - c.at < 600_000) return c.file;
  const r = await driveFetch(
    env,
    `/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${encodeURIComponent(FIELDS + ',videoMediaMetadata(width,height,durationMillis)')}`,
  );
  if (r.status === 404) {
    await r.body?.cancel();
    fileCache.set(id, { at: Date.now(), file: null });
    return null;
  }
  if (!r.ok) {
    const t = await r.text();
    throw new Error(`drive get ${r.status}: ${t.slice(0, 200)}`);
  }
  const file = (await r.json()) as DriveFile;
  if (fileCache.size > 2000) fileCache.clear();
  fileCache.set(id, { at: Date.now(), file });
  return file;
}
