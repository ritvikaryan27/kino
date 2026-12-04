// Audio-language helpers for per-person audio tracks (Media.audios).
import type { LangCode, Media } from '../../../shared/protocol'

/** ISO 639-1 (browser) → 639-2 (track ids) for the languages we are likely to see */
const TWO_TO_THREE: Record<string, string> = {
  en: 'eng', hi: 'hin', ta: 'tam', te: 'tel', ml: 'mal', kn: 'kan', bn: 'ben', mr: 'mar', gu: 'guj', pa: 'pan', ur: 'urd',
  es: 'spa', fr: 'fra', de: 'deu', it: 'ita', pt: 'por', ja: 'jpn', ko: 'kor', zh: 'zho', ru: 'rus', ar: 'ara',
}
const THREE_TO_TWO: Record<string, string> = Object.fromEntries(Object.entries(TWO_TO_THREE).map(([a, b]) => [b, a]))

/** 'eng' → 'EN', 'hin' → 'HI', 'en' → 'EN' */
export function langShort(lang: LangCode | undefined | null): string {
  if (!lang) return ''
  const l = lang.toLowerCase()
  return (THREE_TO_TWO[l] ?? l.slice(0, 2)).toUpperCase()
}

export function browserLang3(): string | null {
  try {
    const two = (navigator.language || '').slice(0, 2).toLowerCase()
    return TWO_TO_THREE[two] ?? null
  } catch { return null }
}

const key = (code: string) => `nj_lang_${code}`
export function readLangPref(code: string | undefined): string | null {
  if (!code) return null
  try { return localStorage.getItem(key(code)) } catch { return null }
}
export function saveLangPref(code: string | undefined, lang: string) {
  if (!code) return
  try { localStorage.setItem(key(code), lang) } catch { /* private mode */ }
}

export type AudioTrackRef = NonNullable<Media['audios']>[number]

/** The track this browser should hear: saved choice → browser language → English → first. */
export function pickAudio(audios: AudioTrackRef[] | undefined, pref: string | null): AudioTrackRef | null {
  if (!audios || audios.length === 0) return null
  const by = (l: string | null) => (l ? audios.find((a) => a.lang === l) : undefined)
  return by(pref) ?? by(browserLang3()) ?? by('eng') ?? audios[0]
}
