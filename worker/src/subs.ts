// Subtitles → WebVTT (what <track> needs).

/** Bytes → text: honours UTF-8 / UTF-16 byte-order marks, UTF-8 otherwise. */
export function decodeText(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let enc = 'utf-8';
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
  else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
  return new TextDecoder(enc).decode(b).replace(/^﻿/, '');
}

const clean = (text: string) => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

/** SRT → VTT: WEBVTT header, comma → dot in timestamps, cues kept as they are. */
export function srtToVtt(srt: string): string {
  const lines = clean(srt).split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (line.includes('-->')) {
      out.push(
        line
          .replace(/(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})/g, (_m, t: string, ms: string) => `${t.padStart(8, '0')}.${ms.padEnd(3, '0')}`)
          .replace(/\s+-->\s+/, ' --> ')
          .trim(),
      );
    } else {
      out.push(line.replace(/\{\\[^}]*\}/g, ''));
    }
  }
  const body = out.join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
  return `WEBVTT\n\n${body}\n`;
}

/** "0:01:02.50" → "00:01:02.500" */
function assTime(t: string): string | null {
  const m = /^(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})$/.exec(t.trim());
  if (!m) return null;
  return `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}:${m[3].padStart(2, '0')}.${m[4].padEnd(3, '0').slice(0, 3)}`;
}

/** ASS/SSA → VTT: the Dialogue lines, without styling. */
export function assToVtt(ass: string): string {
  const lines = clean(ass).split('\n');
  let format = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  let inEvents = false;
  const cues: { start: string; end: string; text: string }[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (/^\[.+\]$/.test(l)) {
      inEvents = /^\[events\]$/i.test(l);
      continue;
    }
    if (!inEvents) continue;
    if (/^format:/i.test(l)) {
      format = l.slice(7).split(',').map((s) => s.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue:/i.test(l)) continue;
    const rest = l.slice(9).trim();
    const parts = rest.split(',');
    const n = format.length;
    if (parts.length < n) continue;
    const fields = [...parts.slice(0, n - 1), parts.slice(n - 1).join(',')];
    const start = assTime(fields[format.indexOf('start')] || '');
    const end = assTime(fields[format.indexOf('end')] || '');
    const ti = format.indexOf('text');
    if (!start || !end || ti < 0) continue;
    const text = fields[ti]
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N/gi, '\n')
      .replace(/\\h/g, ' ')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n');
    if (text) cues.push({ start, end, text });
  }
  cues.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return `WEBVTT\n\n${cues.map((c) => `${c.start} --> ${c.end}\n${c.text}`).join('\n\n')}\n`;
}

/** Any supported subtitle text → VTT (by extension, then by what it looks like). */
export function toVtt(text: string, name = ''): string {
  const t = clean(text);
  if (/^\s*WEBVTT/.test(t)) return t;
  if (/\.(ass|ssa)$/i.test(name) || /^\s*\[script info\]/i.test(t)) return assToVtt(t);
  return srtToVtt(t);
}
