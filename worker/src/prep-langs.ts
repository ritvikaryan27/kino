// Pure helpers for the v2 "every language" prep queue (kept out of prep.ts so tests run without cloudflare:workers).
import type { AudioTrack } from '../../shared/protocol';
import { normLang } from './drive';

/** Which audio languages to make: 'all' or 3-letter codes. (v2 — TODO move into shared PrepJob.langs.) */
export type PrepLangs = 'all' | string[];

/** Does a job's language set include everything `want` asks for? Jobs from before v2 made English only. */
export function covers(have: PrepLangs | undefined, want: PrepLangs): boolean {
  const h = have ?? ['eng'];
  if (h === 'all') return true;
  if (want === 'all') return false;
  return want.every((l) => h.includes(l));
}

/** Union of two language sets ('all' absorbs everything). */
export function mergeLangs(a: PrepLangs | undefined, b: PrepLangs): PrepLangs {
  if (a === 'all' || b === 'all') return 'all';
  return [...new Set([...(a ?? ['eng']), ...b])];
}

/** The helper's finished track list, cleaned: [{lang,label,id}], at most 20. */
export function cleanTracks(v: unknown): AudioTrack[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: AudioTrack[] = [];
  for (const t of v.slice(0, 20)) {
    const r = t as Record<string, unknown>;
    if (typeof r?.lang !== 'string' || !/^[a-z]{2,3}$/.test(r.lang) || typeof r.id !== 'string' || !/^[\w-]{1,128}$/.test(r.id)) continue;
    out.push({ lang: r.lang, label: typeof r.label === 'string' ? r.label.slice(0, 40) : r.lang.toUpperCase(), id: r.id });
  }
  return out.length ? out : undefined;
}

/** POST body `langs`: absent/'all' → 'all'; ['hi','eng'] → ['hin','eng']; anything else → null (400). */
export function parseLangs(v: unknown): PrepLangs | null {
  if (v === undefined || v === null || v === 'all') return 'all';
  if (typeof v === 'string') v = v.split(',');
  if (!Array.isArray(v) || !v.length || v.length > 20) return null;
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string' || !/^[A-Za-z]{2,3}$/.test(x.trim())) return null;
    const l = normLang(x);
    if (l !== 'und' && !out.includes(l)) out.push(l);
  }
  return out.length ? out : null;
}
