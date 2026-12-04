// Title parsing, ported from TorrANT (Library.swift → Titles.parse) with a few fixes for names seen in the library.

export const VIDEO_EXT = ['mkv', 'mp4', 'm4v', 'webm', 'mov'];
export const SUB_EXT = ['srt', 'vtt', 'ass', 'ssa'];

export function extOf(name: string): string {
  const m = /\.([a-z0-9]{2,5})$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}
export const baseOf = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '');
export const isVideo = (name: string) => VIDEO_EXT.includes(extOf(name));
export const isSub = (name: string) => SUB_EXT.includes(extOf(name));

export interface Parsed {
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  quality?: string;
}

/** '2160p' | '1080p' | '720p' | '480p' — an explicit resolution wins over a bare "4K"/"UHD" source tag. */
export function qualityOf(raw: string): string | undefined {
  const m = /(?:^|[^a-z0-9])(2160|1080|720|480)p(?![a-z0-9])/i.exec(raw);
  if (m) return `${m[1]}p`;
  if (/(?:^|[^a-z0-9])(4k|uhd)(?![a-z0-9])/i.test(raw)) return '2160p';
  return undefined;
}

/**
 * "The.Invite.2026.1080p.10bit.BluRay…" → { title: "The Invite", year: 2026 }
 * "Campus.Drivers.S01E03.1080p…"        → { title: "Campus Drivers", season: 1, episode: 3 }
 */
export function parseTitle(raw: string): Parsed {
  let s = raw.replace(/\.(mkv|mp4|m4v|avi|mov|webm|ts|wmv|flv|srt|vtt|ass|ssa)$/i, '');
  s = s.replace(/[._]/g, ' ');
  let cut = s.length;
  let year: number | undefined, season: number | undefined, episode: number | undefined;

  const se = /\bS(\d{1,2})(?: ?E(\d{1,3}))?\b/i.exec(s);
  if (se) {
    season = Number(se[1]);
    if (se[2] !== undefined) episode = Number(se[2]);
    cut = Math.min(cut, se.index);
  }
  const word = /\bSeason ?(\d{1,2})\b/i.exec(s);
  if (word) {
    if (season === undefined) season = Number(word[1]);
    cut = Math.min(cut, word.index);
  }
  if (episode === undefined) {
    const ep = /\b(?:Episode|Ep) ?(\d{1,3})\b/i.exec(s);
    if (ep && season !== undefined) {
      episode = Number(ep[1]);
      cut = Math.min(cut, ep.index);
    }
  }

  // a year in brackets is the release year ("Blade Runner 2049 (2017)"); otherwise the first one that isn't the title's first word
  const inBrackets = /[([]((?:19|20)\d{2})[)\]]/.exec(s);
  if (inBrackets && inBrackets.index > 0) {
    year = Number(inBrackets[1]);
    cut = Math.min(cut, inBrackets.index);
  } else {
    for (const m of s.matchAll(/\b(?:19|20)\d{2}\b/g)) {
      if (m.index > 0) {
        year = Number(m[0]);
        cut = Math.min(cut, m.index);
        break;
      }
    }
  }

  const q = /\b(2160p|1080p|720p|480p|4k|uhd|web[- ]?dl|webrip|bluray|brrip|hdrip|hdtv|dvdrip|remux|x264|x265|hevc|10bit)\b/i.exec(s);
  if (q && q.index > 0) cut = Math.min(cut, q.index);

  const title = s.slice(0, cut).replace(/\s+/g, ' ').replace(/^[\s\-[\](~]+|[\s\-[\](~]+$/g, '');
  const out: Parsed = { title: title || raw };
  if (year !== undefined) out.year = year;
  if (season !== undefined) out.season = season;
  if (episode !== undefined) out.episode = episode;
  const quality = qualityOf(raw);
  if (quality) out.quality = quality;
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "The Body S01E03" */
export function episodeTitle(show: string, season?: number, episode?: number): string {
  if (season === undefined && episode === undefined) return show;
  return `${show} ${season !== undefined ? `S${pad(season)}` : ''}${episode !== undefined ? `E${pad(episode)}` : ''}`.trim();
}

const LANGS: Record<string, string> = {
  en: 'English', eng: 'English', english: 'English',
  hi: 'Hindi', hin: 'Hindi', hindi: 'Hindi',
  fr: 'French', fre: 'French', fra: 'French',
  es: 'Spanish', spa: 'Spanish',
  de: 'German', ger: 'German', deu: 'German',
  it: 'Italian', ita: 'Italian',
  ja: 'Japanese', jpn: 'Japanese',
  ko: 'Korean', kor: 'Korean',
  ta: 'Tamil', tam: 'Tamil',
  te: 'Telugu', tel: 'Telugu',
  ml: 'Malayalam', mal: 'Malayalam',
  kn: 'Kannada', kan: 'Kannada',
  bn: 'Bengali', ben: 'Bengali',
  pa: 'Punjabi', pun: 'Punjabi',
  zh: 'Chinese', chi: 'Chinese', zho: 'Chinese',
  pt: 'Portuguese', por: 'Portuguese',
  ru: 'Russian', rus: 'Russian',
  ar: 'Arabic', ara: 'Arabic',
};

/** 'en' → 'English'; unknown tags are shown as they are. */
export function langLabel(tag: string): string {
  const t = tag.trim().toLowerCase();
  if (!t) return 'Subtitles';
  return LANGS[t] || tag.trim();
}
