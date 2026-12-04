// HMAC helpers shared by host cookies and signed media URLs.
import type { Env } from './env';

const enc = new TextEncoder();
const keyCache = new Map<string, CryptoKey>();

async function key(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(secret);
  if (!k) {
    k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keyCache.set(secret, k);
  }
  return k;
}

export const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function hmac(secret: string, data: string): Promise<string> {
  return b64url(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(data)));
}

/** constant-time-ish string compare */
export function safeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** `/v/<fileId>?room=CODE&exp=<ms>&sig=…` (kind 'v' = bytes, 's' = subtitles as VTT) */
export async function signMediaUrl(env: Env, kind: 'v' | 's', fileId: string, room: string, expMs: number): Promise<string> {
  const sig = await hmac(env.SIGNING_KEY, `${kind}|${fileId}|${room}|${expMs}`);
  return `/${kind}/${encodeURIComponent(fileId)}?room=${encodeURIComponent(room)}&exp=${expMs}&sig=${sig}`;
}

export async function verifyMediaUrl(env: Env, kind: 'v' | 's', fileId: string, url: URL): Promise<boolean> {
  const room = url.searchParams.get('room') || '';
  const exp = Number(url.searchParams.get('exp') || 0);
  const sig = url.searchParams.get('sig') || '';
  if (!room || !exp || !sig || Date.now() > exp) return false;
  return safeEq(sig, await hmac(env.SIGNING_KEY, `${kind}|${fileId}|${room}|${exp}`));
}
