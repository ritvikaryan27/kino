// Title details from keyless sources: TVmaze (shows), Wikipedia + Wikidata (films, scores). Never throws.
import type { TitleMeta } from '../../shared/protocol';

const UA = 'Nightjar/0.1 (private watch party)';
const cache = new Map<string, { until: number; meta: TitleMeta }>();

type Got = { data: any; throttled: boolean };

// Wikimedia allows clients without contact details in their User-Agent 10 requests a minute, counted per
// address across Wikipedia and Wikidata. Stay under it: count what we send, and when the minute's budget is
// spent answer without details instead of queueing (the page can ask again; hits are kept for a month).
const WIKI_PER_MIN = 9;
const sent: number[] = [];
let blockedUntil = 0;

/** Wikimedia requests still allowed this minute. */
function wikiBudget(): number {
  const now = Date.now();
  while (sent.length && now - sent[0] > 60_000) sent.shift();
  return now < blockedUntil ? 0 : WIKI_PER_MIN - sent.length;
}

async function get(url: string, ms = 5000): Promise<Got> {
  const wiki = /\.(wikipedia|wikidata)\.org$/.test(new URL(url).host);
  if (wiki) {
    if (wikiBudget() <= 0) return { data: null, throttled: true };
    sent.push(Date.now());
  }
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'api-user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) {
      await r.body?.cancel();
      const slow = r.status === 429 || r.status === 503;
      if (slow && wiki) blockedUntil = Date.now() + Math.min(Number(r.headers.get('retry-after')) || 30, 300) * 1000;
      return { data: null, throttled: slow };
    }
    return { data: await r.json(), throttled: false };
  } catch {
    return { data: null, throttled: false };
  }
}
const getJson = async (url: string, ms?: number) => (await get(url, ms)).data;

/** "<p><b>Show</b> is…</p>" → "Show is…" */
export function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first two sentences, at most ~340 characters. Bits like "U." don't count as sentences. */
export function short(s: string, sentences = 2, max = 340): string {
  const text = s.trim();
  let out = '';
  let count = 0;
  for (const m of text.matchAll(/[^.!?]+(?:[.!?]+["”’)]?|$)\s*/g)) {
    const piece = m[0];
    if (count >= sentences || (out && out.length + piece.length > max)) break;
    out += piece;
    if (piece.trim().length > 20) count++;
  }
  if (!out) out = text.slice(0, max);
  return out.trim();
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

interface Scores { imdb?: string; rt?: string; mc?: string }

/** Review scores on Wikidata, newest per site: imdb "8.2", rt "93%", mc "90". */
export async function wikidataScores(qid: string): Promise<Scores | null> {
  const d = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${encodeURIComponent(qid)}&property=P444&format=json`, 4000);
  if (!d) return null; // unavailable right now (not the same as "no scores")
  const claims: any[] = d?.claims?.P444 || [];
  const IMDB = 'Q37312', TOMATOES = 'Q105584', METACRITIC = 'Q150248', TOMATOMETER = 'Q108403393';
  const best: Record<string, { value: string; when: string }> = {};
  for (const c of claims) {
    const v = c?.mainsnak?.datavalue?.value;
    if (typeof v !== 'string') continue;
    const q = c.qualifiers || {};
    const ids = (p: string): string[] => (q[p] || []).map((x: any) => x?.datavalue?.value?.id).filter(Boolean);
    const when: string = q.P585?.[0]?.datavalue?.value?.time || '';
    const by = ids('P447')[0];
    if (!by) continue;
    if (by === TOMATOES && ids('P459').length && !ids('P459').includes(TOMATOMETER)) continue; // critics, not audience
    if (!best[by] || best[by].when <= when) best[by] = { value: v, when };
  }
  const out: Scores = {};
  if (best[IMDB]) out.imdb = best[IMDB].value.split('/')[0];
  if (best[TOMATOES]) out.rt = best[TOMATOES].value;
  if (best[METACRITIC]) out.mc = best[METACRITIC].value.split('/')[0];
  return out;
}

type Found = { meta: TitleMeta | null; /** full = nothing left to fetch; partial = scores skipped; cut = a source said slow down */ state: 'full' | 'partial' | 'cut' };

/** Scores are the optional part: only spend Wikimedia requests on them while there is room to spare. */
const roomForScores = (calls: number) => wikiBudget() - calls >= 3;

async function showMeta(title: string, year?: number): Promise<Found> {
  const got = await get(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}`);
  const d = got.data;
  if (!d?.name) return { meta: null, state: got.throttled ? 'cut' : 'full' };
  const meta: TitleMeta = { title: d.name, year: year ?? (Number(String(d.premiered || '').slice(0, 4)) || undefined) };
  if (d.summary) meta.synopsis = short(plain(d.summary));
  const rt = d.averageRuntime || d.runtime;
  if (rt) meta.runtimeMin = rt;
  const poster = d.image?.original || d.image?.medium;
  if (poster) meta.poster = String(poster).replace(/^http:/, 'https:');
  // scores: the Wikidata entry with the same IMDb id
  const imdbId = d.externals?.imdb;
  if (!imdbId) return { meta, state: 'full' };
  if (!roomForScores(2)) return { meta, state: 'partial' };
  const s = await get(
    `https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`haswbstatement:P345=${imdbId}`)}&srlimit=1&format=json`,
    4000,
  );
  const qid = s.data?.query?.search?.[0]?.title;
  if (!qid) return { meta, state: s.data ? 'full' : 'partial' };
  const scores = await wikidataScores(qid);
  if (!scores) return { meta, state: 'partial' };
  if (Object.keys(scores).length) meta.scores = scores;
  return { meta, state: 'full' };
}

interface WikiHit { key: string; title: string; description?: string | null }

/** Best Wikipedia page for a film: same title, says "film", mentions the year. */
export function pickFilm(hits: WikiHit[], title: string, year?: number): WikiHit | null {
  const want = norm(title);
  let best: WikiHit | null = null;
  let bestScore = 0;
  for (const h of hits) {
    const bare = norm(h.title.replace(/\s*\([^)]*\)\s*$/, ''));
    const desc = (h.description || '').toLowerCase();
    const tag = (/\(([^)]*)\)\s*$/.exec(h.title)?.[1] || '').toLowerCase();
    let s = 0;
    if (bare === want) s += 5;
    else if (bare.startsWith(want) || want.startsWith(bare)) s += 2;
    else continue;
    if (/film|movie/.test(desc) || /film/.test(tag)) s += 3;
    if (year && (desc.includes(String(year)) || tag.includes(String(year)))) s += 4;
    else if (year && /\b(19|20)\d{2}\b/.test(desc + ' ' + tag)) s -= 2; // some other year's film
    if (/disambiguation|novel|soundtrack|video game|album|song/.test(desc + ' ' + tag)) s -= 4;
    if (s > bestScore) {
      best = h;
      bestScore = s;
    }
  }
  return best;
}

const WIKI = 'https://en.wikipedia.org';

/** One search that also brings each page's description, intro, image and Wikidata id (one request per film). */
async function searchWithDetails(q: string): Promise<Got> {
  const p = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1',
    generator: 'search', gsrsearch: q, gsrlimit: '5',
    prop: 'extracts|pageimages|pageprops|description',
    exintro: '1', explaintext: '1', exlimit: '5',
    piprop: 'original|thumbnail', pithumbsize: '600', pilimit: '5', pilicense: 'any',
    ppprop: 'wikibase_item',
  });
  return get(`${WIKI}/w/api.php?${p}`);
}

async function movieMeta(title: string, year?: number): Promise<Found> {
  const got = await searchWithDetails(`${title}${year ? ` ${year}` : ''} film`);
  if (!got.data) return { meta: null, state: got.throttled ? 'cut' : 'partial' };
  const pages: any[] = (got.data?.query?.pages || []).sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
  const hit = pickFilm(pages.map((p) => ({ key: String(p.title), title: String(p.title), description: p.description })), title, year);
  const page = hit && pages.find((p) => p.title === hit.key);
  if (!page) return { meta: null, state: 'full' };
  const meta: TitleMeta = { title, year };
  if (page.extract) meta.synopsis = short(String(page.extract));
  const poster = page.original?.source || page.thumbnail?.source;
  if (poster) meta.poster = poster;
  // (running time comes from the file itself: /api/library/:id → durationSec)
  const qid = page.pageprops?.wikibase_item;
  if (!qid) return { meta, state: 'full' };
  if (!roomForScores(1)) return { meta, state: 'partial' };
  const scores = await wikidataScores(qid);
  if (!scores) return { meta, state: 'partial' };
  if (Object.keys(scores).length) meta.scores = scores;
  return { meta, state: 'full' };
}

const DAY = 86_400;
/** How long an answer is kept (s): a complete one a month, one without scores 6 h, a miss 1 h, a cut-short one 30 s. */
const keepFor = (f: Found) => (f.state === 'cut' ? 30 : f.state === 'partial' ? 6 * 3600 : f.meta ? 30 * DAY : 3600);

/** The Worker's edge cache, so details survive between isolates (absent in tests). */
function edgeCache(): Cache | null {
  try {
    return (globalThis as any).caches?.default || null;
  } catch {
    return null;
  }
}

export async function titleMeta(title: string, year: number | undefined, kind: 'movie' | 'show'): Promise<TitleMeta> {
  const bare: TitleMeta = year ? { title, year } : { title };
  if (!title) return bare;
  const key = `${kind}|${norm(title)}|${year || ''}`;
  const c = cache.get(key);
  if (c && Date.now() < c.until) return c.meta;
  const edge = edgeCache();
  const edgeKey = `https://meta.nightjar.invalid/v2/${encodeURIComponent(key)}`;
  try {
    const hit = await edge?.match(edgeKey);
    if (hit) {
      const meta = (await hit.json()) as TitleMeta;
      cache.set(key, { until: Date.now() + 3600_000, meta });
      return meta;
    }
  } catch {
    /* fall through to a fresh look-up */
  }
  let found: Found = { meta: null, state: 'partial' };
  try {
    found = kind === 'show' ? await showMeta(title, year) : await movieMeta(title, year);
  } catch (e) {
    console.warn('meta failed', title, e);
  }
  const out: TitleMeta = found.meta ? { ...bare, ...JSON.parse(JSON.stringify(found.meta)) } : bare;
  if (year) out.year = year;
  const keep = keepFor(found);
  if (cache.size > 1000) cache.clear();
  cache.set(key, { until: Date.now() + Math.min(keep, 3600) * 1000, meta: out });
  if (edge && found.meta && found.state !== 'cut') {
    try {
      await edge.put(edgeKey, new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${keep}` } }));
    } catch {
      /* the cache is a nicety */
    }
  }
  return out;
}
