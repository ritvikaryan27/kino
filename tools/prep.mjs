#!/usr/bin/env node
// Nightjar "Make it playable" helper — runs on the host's Mac.
// Polls the Worker queue, makes one AAC stereo audio sidecar per language, `<fileId>.<lang3>.m4a`
// (eng, hin, tam, …), for a movie on the shared drive — all in one pass over the file — and uploads
// them to the "Nightjar Ready" folder. No npm deps; needs ffmpeg + ffprobe.
//
//   node tools/prep.mjs                       # config from tools/prep.env or env vars
//   node tools/prep.mjs --dev-vars .dev.vars --url http://localhost:8806
//   node tools/prep.mjs --max-seconds 60 --once   # test: 60 s of audio → <fileId>.<lang>.test.m4a
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, hostname } from 'node:os';
import { join, dirname } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---------------------------------------------------------------- pure helpers (tested)

const LANGS = { eng: 'English', en: 'English', hin: 'Hindi', hi: 'Hindi', tam: 'Tamil', tel: 'Telugu', spa: 'Spanish', fre: 'French', fra: 'French', ger: 'German', deu: 'German', jpn: 'Japanese', kor: 'Korean', ita: 'Italian', rus: 'Russian', chi: 'Chinese', zho: 'Chinese' };
const CODECS = { ac3: 'AC3', eac3: 'E-AC3', dts: 'DTS', truehd: 'TrueHD', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', mlp: 'MLP' };

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const lang = (s) => String(s?.tags?.language || s?.tags?.LANGUAGE || '').toLowerCase();
const title = (s) => String(s?.tags?.title || s?.tags?.TITLE || '');
const isEng = (s) => lang(s) === 'eng' || lang(s) === 'en';
const isCommentary = (s) => /commentary/i.test(title(s)) || s?.disposition?.comment === 1;

export function channelLabel(n) {
  return n === 1 ? 'mono' : n === 2 ? 'stereo' : n === 6 ? '5.1' : n === 8 ? '7.1' : n === 7 ? '6.1' : n ? `${n}ch` : '?ch';
}

export function codecLabel(s) {
  let c = CODECS[s.codec_name] || String(s.codec_name || 'audio').toUpperCase();
  if (s.codec_name === 'dts' && /MA/.test(s.profile || '')) c = 'DTS-HD MA';
  if (s.codec_name === 'truehd' && /atmos/i.test(title(s))) c = 'TrueHD Atmos';
  return c;
}

/**
 * Choose the audio track and compute its alignment with the video.
 * Returns { n (index among audio streams, for -map 0:a:n), stream, offsetSec, filter, detail, english }.
 * offsetSec = audio.start_time − video.start_time: > 0 → pad with silence, < 0 → trim the head.
 */
export function pickAudio(probe) {
  const streams = probe?.streams || [];
  const audios = streams.filter((s) => s.codec_type === 'audio').map((s, n) => ({ s, n }));
  if (!audios.length) throw new Error('no audio track');
  const video = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);

  const byPref = (a, b) =>
    (b.s.channels || 0) - (a.s.channels || 0) ||
    (b.s.disposition?.default || 0) - (a.s.disposition?.default || 0) ||
    a.n - b.n;
  const eng = audios.filter((a) => isEng(a.s) && !isCommentary(a.s)).sort(byPref);
  const pick =
    eng[0] ||
    audios.find((a) => a.s.disposition?.default === 1 && !isCommentary(a.s)) ||
    audios.find((a) => !isCommentary(a.s)) ||
    audios[0];

  const offsetSec = Math.round((num(pick.s.start_time) - num(video?.start_time)) * 1000) / 1000;
  const l = LANGS[lang(pick.s)] || (lang(pick.s) && lang(pick.s) !== 'und' ? lang(pick.s) : 'Default');
  const detail = `${l} ${codecLabel(pick.s)} ${channelLabel(pick.s.channels)} → AAC stereo`;
  return { n: pick.n, stream: pick.s, offsetSec, filter: audioFilter(offsetSec), detail, english: !!eng[0] };
}

/** ffmpeg -af chain: rebase audio to 0, then pad (adelay) or trim (atrim) by the offset. */
export function audioFilter(offsetSec) {
  const f = ['asetpts=PTS-STARTPTS'];
  if (offsetSec > 0.0005) f.push(`adelay=${Math.round(offsetSec * 1000)}:all=1`);
  else if (offsetSec < -0.0005) f.push(`atrim=start=${(-offsetSec).toFixed(3)}`, 'asetpts=PTS-STARTPTS');
  return f.join(',');
}

// ---------------------------------------------------------------- v2: every language

/** ISO 639 codes → one canonical 3-letter (B) code per language, as used in sidecar names. */
const CANON = {
  en: 'eng', hi: 'hin', ta: 'tam', te: 'tel', kn: 'kan', ml: 'mal', bn: 'ben', pa: 'pan', mr: 'mar', gu: 'guj', ur: 'urd',
  fr: 'fre', fra: 'fre', es: 'spa', de: 'ger', deu: 'ger', it: 'ita', ja: 'jpn', ko: 'kor', zh: 'chi', zho: 'chi',
  ru: 'rus', pt: 'por', ar: 'ara', nl: 'dut', nld: 'dut', cs: 'cze', ces: 'cze', pl: 'pol', tr: 'tur', th: 'tha',
  id: 'ind', vi: 'vie', sv: 'swe', da: 'dan', fi: 'fin', no: 'nor', nb: 'nor', nob: 'nor', el: 'gre', ell: 'gre',
  he: 'heb', hu: 'hun', ro: 'rum', ron: 'rum', uk: 'ukr', ms: 'may', msa: 'may', fa: 'per', fas: 'per',
};
const NAMES = {
  eng: 'English', hin: 'Hindi', tam: 'Tamil', tel: 'Telugu', kan: 'Kannada', mal: 'Malayalam', ben: 'Bengali', pan: 'Punjabi',
  mar: 'Marathi', guj: 'Gujarati', urd: 'Urdu', fre: 'French', spa: 'Spanish', ger: 'German', ita: 'Italian', jpn: 'Japanese',
  kor: 'Korean', chi: 'Chinese', rus: 'Russian', por: 'Portuguese', ara: 'Arabic', dut: 'Dutch', tur: 'Turkish', tha: 'Thai',
  pol: 'Polish', ind: 'Indonesian', und: 'Original',
};

/** 'en' / 'ENG' / 'fra' / 'pt-BR' → 'eng' / 'eng' / 'fre' / 'por'; unknown or missing → 'und'. */
export function normLang(s) {
  const t = String(s || '').trim().toLowerCase().split(/[-_]/)[0];
  if (!/^[a-z]{2,3}$/.test(t) || ['und', 'unk', 'mis', 'mul', 'zxx', 'qaa'].includes(t)) return 'und';
  return CANON[t] || t;
}
export const langName = (l) => NAMES[l] || l.toUpperCase();

const isDescriptive = (s) => s?.disposition?.visual_impaired === 1 || /descriptive|audio description|described video|\bAD\b/i.test(title(s));
const langOrder = (l) => (l === 'eng' ? 0 : l === 'hin' ? 1 : 2);
export const byLang = (a, b) => langOrder(a.lang) - langOrder(b.lang) || a.lang.localeCompare(b.lang);

/**
 * v2: one output per DISTINCT audio language.
 * Skips commentary / audio-description tracks; per language keeps the track with most channels (then the
 * default, then the first). An untagged ('und') track counts as the default track's language.
 * `langs` = 'all' or e.g. ['hin'] (2- or 3-letter codes). Returns { tracks, detail }, tracks sorted eng, hin, rest.
 * Each track: { lang, label, n (for -map 0:a:n), stream, offsetSec, filter }.
 */
export function planAudio(probe, langs = 'all') {
  const streams = probe?.streams || [];
  const audios = streams.filter((s) => s.codec_type === 'audio').map((s, n) => ({ s, n }));
  if (!audios.length) throw new Error('no audio track');
  const video = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  const byPref = (a, b) =>
    (b.s.channels || 0) - (a.s.channels || 0) ||
    (b.s.disposition?.default || 0) - (a.s.disposition?.default || 0) ||
    a.n - b.n;

  const main = audios.filter((a) => !isCommentary(a.s) && !isDescriptive(a.s));
  const pool = main.length ? main : [audios[0]];
  const def = pool.find((a) => a.s.disposition?.default === 1) || pool[0];
  const defLang = normLang(lang(def.s));
  const best = new Map();
  for (const a of pool) {
    let l = normLang(lang(a.s));
    if (l === 'und') l = defLang;
    const cur = best.get(l);
    if (!cur || byPref(a, cur) < 0) best.set(l, a);
  }
  let tracks = [...best].map(([l, a]) => {
    const offsetSec = Math.round((num(a.s.start_time) - num(video?.start_time)) * 1000) / 1000;
    return { lang: l, label: langName(l), n: a.n, stream: a.s, offsetSec, filter: audioFilter(offsetSec) };
  });
  if (Array.isArray(langs)) {
    const want = new Set(langs.map(normLang));
    const have = tracks.map((t) => t.lang).join(', ');
    tracks = tracks.filter((t) => want.has(t.lang));
    if (!tracks.length) throw new Error(`no ${[...want].map(langName).join('/')} audio (file has ${have})`);
  }
  tracks.sort(byLang);
  const detail = `${tracks.map((t) => `${t.label} ${codecLabel(t.stream)} ${channelLabel(t.stream.channels)}`).join(', ')} → AAC stereo`;
  return { tracks, detail };
}

/** Sidecar file name in "Nightjar Ready": `<fileId>.<lang3>.m4a` (test mode: `<fileId>.<lang3>.test.m4a`). */
export const sidecarName = (fileId, l, test = false) => `${fileId}.${l}${test ? '.test' : ''}.m4a`;

/** One ffmpeg run, one AAC stereo 192k .m4a per track (`outs[i]` for `tracks[i]`), reading the movie from stdin. */
export function ffmpegArgs(tracks, outs, maxSeconds = 0) {
  const argv = ['-hide_banner', '-v', 'error', '-y', '-progress', 'pipe:1', '-nostats', '-i', 'pipe:0'];
  tracks.forEach((t, i) => {
    argv.push('-map', `0:a:${t.n}`, '-vn', '-sn', '-dn', '-af', t.filter, '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart');
    if (maxSeconds > 0) argv.push('-t', String(maxSeconds));
    argv.push('-f', 'mp4', outs[i]);
  });
  return argv;
}

export function parseEnvFile(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

export function fmtEta(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}h${String(m).padStart(2, '0')}m` : m ? `${m}m${String(s).padStart(2, '0')}s` : `${s}s`;
}

// ---------------------------------------------------------------- config

const HERE = dirname(fileURLToPath(import.meta.url));
const KEYS = ['NIGHTJAR_URL', 'PREP_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'DRIVE_ID', 'READY_FOLDER', 'PREP_HOST'];

function parseArgs(argv) {
  const a = { once: false, maxSeconds: 0, devVars: '', url: '', env: '' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--once') a.once = true;
    else if (k === '--max-seconds') a.maxSeconds = Number(argv[++i]) || 0;
    else if (k === '--dev-vars') a.devVars = argv[++i];
    else if (k === '--url') a.url = argv[++i];
    else if (k === '--env') a.env = argv[++i];
    else if (k === '-h' || k === '--help') { console.log('usage: node tools/prep.mjs [--env file] [--dev-vars .dev.vars] [--url URL] [--max-seconds N] [--once]'); process.exit(0); }
    else { console.error(`unknown option ${k}`); process.exit(2); }
  }
  return a;
}

function loadConfig(args) {
  const cfg = {};
  const envFile = args.env || join(HERE, 'prep.env');
  if (existsSync(envFile)) Object.assign(cfg, parseEnvFile(readFileSync(envFile, 'utf8')));
  if (args.devVars) Object.assign(cfg, parseEnvFile(readFileSync(args.devVars, 'utf8')));
  for (const k of KEYS) if (process.env[k]) cfg[k] = process.env[k];
  if (args.url) cfg.NIGHTJAR_URL = args.url;
  cfg.DRIVE_ID ||= '0AL5QrgulXaTeUk9PVA';
  cfg.READY_FOLDER ||= 'Nightjar Ready';
  cfg.PREP_HOST ||= hostname().replace(/\.local$/, '');
  const missing = ['NIGHTJAR_URL', 'PREP_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'].filter((k) => !cfg[k]);
  if (missing.length) { console.error(`missing config: ${missing.join(', ')} (tools/prep.env or env vars)`); process.exit(2); }
  cfg.NIGHTJAR_URL = cfg.NIGHTJAR_URL.replace(/\/+$/, '');
  return cfg;
}

// ---------------------------------------------------------------- Google Drive

const DRIVE = 'https://www.googleapis.com/drive/v3';
let tok = { value: '', exp: 0 };

async function accessToken(cfg) {
  if (tok.value && Date.now() < tok.exp - 120_000) return tok.value;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: cfg.GOOGLE_CLIENT_ID, client_secret: cfg.GOOGLE_CLIENT_SECRET, refresh_token: cfg.GOOGLE_REFRESH_TOKEN }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`google token: ${j.error || r.status}`);
  tok = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tok.value;
}

async function gapi(cfg, url, init = {}) {
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${await accessToken(cfg)}`, ...(init.headers || {}) } });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    let msg = t; try { msg = JSON.parse(t).error.message; } catch {}
    throw new Error(`drive ${r.status}: ${String(msg).slice(0, 120)}`);
  }
  return r.status === 204 ? null : r.json();
}

const qs = (o) => new URLSearchParams(o).toString();
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function listFiles(cfg, q, fields = 'files(id,name)') {
  const j = await gapi(cfg, `${DRIVE}/files?${qs({ q, fields, corpora: 'drive', driveId: cfg.DRIVE_ID, includeItemsFromAllDrives: 'true', supportsAllDrives: 'true', pageSize: '100' })}`);
  return j.files || [];
}

let readyFolderId = '';
async function readyFolder(cfg) {
  if (readyFolderId) return readyFolderId;
  const found = await listFiles(cfg, `name='${esc(cfg.READY_FOLDER)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  if (found.length) return (readyFolderId = found[0].id);
  const made = await gapi(cfg, `${DRIVE}/files?supportsAllDrives=true&fields=id`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: cfg.READY_FOLDER, mimeType: 'application/vnd.google-apps.folder', parents: [cfg.DRIVE_ID] }),
  });
  return (readyFolderId = made.id);
}

/** Resumable upload in 8 MB chunks; retries a chunk after asking Drive how much it has. */
async function uploadResumable(cfg, path, name, folderId, onPct) {
  const size = statSync(path).size;
  const init = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await accessToken(cfg)}`,
      'content-type': 'application/json; charset=UTF-8',
      'x-upload-content-type': 'audio/mp4',
      'x-upload-content-length': String(size),
    },
    body: JSON.stringify({ name, parents: [folderId], mimeType: 'audio/mp4' }),
  });
  if (!init.ok) throw new Error(`upload init ${init.status}`);
  const session = init.headers.get('location');
  if (!session) throw new Error('upload init: no session');
  const CHUNK = 8 * 1024 * 1024;
  let off = 0, tries = 0;
  while (true) {
    const end = Math.min(off + CHUNK, size);
    let r;
    try {
      const body = await readRange(path, off, end);
      r = await fetch(session, { method: 'PUT', headers: { 'content-range': size ? `bytes ${off}-${end - 1}/${size}` : `bytes */0` }, body });
    } catch (e) {
      if (++tries > 6) throw new Error(`upload: ${e.message}`);
      await sleep(2000 * tries);
      off = await uploadedSoFar(session, size);
      continue;
    }
    if (r.status === 200 || r.status === 201) return (await r.json()).id;
    if (r.status === 308) {
      const range = r.headers.get('range');
      off = range ? Number(range.split('-')[1]) + 1 : 0;
      tries = 0;
      onPct?.(off / size);
      continue;
    }
    if (r.status >= 500 && ++tries <= 6) { await sleep(2000 * tries); off = await uploadedSoFar(session, size); continue; }
    throw new Error(`upload ${r.status}`);
  }
}

async function uploadedSoFar(session, size) {
  const r = await fetch(session, { method: 'PUT', headers: { 'content-range': `bytes */${size}` } });
  if (r.status === 308) { const range = r.headers.get('range'); return range ? Number(range.split('-')[1]) + 1 : 0; }
  return 0;
}

function readRange(path, start, end) {
  return new Promise((res, rej) => {
    if (end <= start) return res(Buffer.alloc(0));
    const parts = [];
    createReadStream(path, { start, end: end - 1 }).on('data', (d) => parts.push(d)).on('end', () => res(Buffer.concat(parts))).on('error', rej);
  });
}

// ---------------------------------------------------------------- ffprobe / ffmpeg

const mediaUrl = (id) => `${DRIVE}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`;

function run(cmd, argv, { capture = true } = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', errOut = '';
    p.stdout.on('data', (d) => { if (capture) out += d; });
    p.stderr.on('data', (d) => { errOut += d; if (errOut.length > 20000) errOut = errOut.slice(-10000); });
    p.on('error', rej);
    p.on('close', (code) => (code === 0 ? res(out) : rej(new Error(`${cmd} exited ${code}: ${errOut.trim().split('\n').pop() || ''}`))));
  });
}

async function probe(cfg, fileId) {
  const t = await accessToken(cfg);
  const out = await run('ffprobe', ['-v', 'error', '-headers', `Authorization: Bearer ${t}\r\n`, '-print_format', 'json', '-show_streams', '-show_format', mediaUrl(fileId)]);
  return JSON.parse(out);
}

/**
 * Stream the movie once (Node fetch → ffmpeg stdin, so a token expiring mid-movie does not matter)
 * and run ffmpeg with `argv` (all languages in one pass). Resolves when ffmpeg finishes; `ctl.kill()` aborts.
 */
function transcode(cfg, fileId, argv, durationSec, onProgress, ctl) {
  return new Promise(async (resolve, reject) => {
    const ac = new AbortController();
    let res;
    try {
      res = await fetch(mediaUrl(fileId), { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: ac.signal });
      if (!res.ok || !res.body) throw new Error(`download ${res.status}`);
    } catch (e) { return reject(e); }
    const ff = spawn('ffmpeg', argv, { stdio: ['pipe', 'pipe', 'pipe'] });
    let errOut = '', buf = '', killed = false;
    ctl.kill = () => { killed = true; ac.abort(); ff.kill('SIGKILL'); };
    ff.stdin.on('error', () => {}); // EPIPE when ffmpeg stops early (-t)
    const src = Readable.fromWeb(res.body);
    src.on('error', () => {});
    src.pipe(ff.stdin);
    ff.stderr.on('data', (d) => { errOut += d; if (errOut.length > 20000) errOut = errOut.slice(-10000); });
    ff.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
        if (m && durationSec > 0) onProgress(Math.min(1, Number(m[1]) / 1e6 / durationSec));
      }
    });
    ff.on('error', (e) => { ac.abort(); reject(e); });
    ff.on('close', (code) => {
      ac.abort(); src.destroy();
      if (killed) return reject(new Error('cancelled'));
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg: ${errOut.trim().split('\n').pop() || 'exit ' + code}`.slice(0, 160)));
    });
  });
}

// ---------------------------------------------------------------- worker API

async function api(cfg, path, init = {}) {
  const sep = path.includes('?') ? '&' : '?';
  return fetch(`${cfg.NIGHTJAR_URL}${path}${sep}host=${encodeURIComponent(cfg.PREP_HOST)}`, {
    ...init,
    headers: { 'x-prep-key': cfg.PREP_KEY, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) },
  });
}

async function report(cfg, id, body) {
  try {
    const r = await api(cfg, `/api/prep/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(body) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- main loop

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tty = process.stdout.isTTY;
function status(line, final = false) {
  if (tty) process.stdout.write(`\r\x1b[2K${line}${final ? '\n' : ''}`);
  else if (final) console.log(line);
}

let current = null; // { job, ctl, tmp }
let stopping = false;

async function processJob(cfg, args, job) {
  const ctl = { kill: () => {} };
  const tmp = mkdtempSync(join(tmpdir(), 'nightjar-prep-'));
  current = { job, ctl, tmp };
  const label = job.title.slice(0, 40);
  const t0 = Date.now();
  try {
    status(`${label}: probing…`);
    const meta = await gapi(cfg, `${DRIVE}/files/${encodeURIComponent(job.fileId)}?supportsAllDrives=true&fields=name,size`);
    const info = await probe(cfg, job.fileId);
    const langs = Array.isArray(job.langs) && job.langs.length ? job.langs : 'all';
    const { tracks, detail } = planAudio(info, langs);
    let duration = num(info.format?.duration) || Math.max(...(info.streams || []).map((s) => num(s.duration)), 0);
    if (args.maxSeconds > 0) duration = duration ? Math.min(duration, args.maxSeconds) : args.maxSeconds;
    const sizeGB = (num(meta.size) / 1e9).toFixed(1);
    let r = await report(cfg, job.id, { state: 'running', pct: 0, detail });
    if (r?.state === 'failed') throw new Error('cancelled');

    const test = args.maxSeconds > 0;
    const outs = tracks.map((t) => join(tmp, `${job.fileId}.${t.lang}.m4a`));
    let lastPost = 0, cancelled = false, pending = null;
    await transcode(cfg, job.fileId, ffmpegArgs(tracks, outs, args.maxSeconds), duration, (frac) => {
      const el = (Date.now() - t0) / 1000;
      const pct = Math.round(frac * 950) / 10; // 0–95 for the transcode, rest for the uploads
      const eta = frac > 0.005 ? (el * (1 - frac)) / frac : undefined;
      status(`${label}: ${detail} · ${pct.toFixed(1)}% · eta ${fmtEta(eta)} · ${sizeGB} GB`);
      if (Date.now() - lastPost > 3000 && !pending) {
        lastPost = Date.now();
        pending = report(cfg, job.id, { state: 'running', pct, etaSec: eta, detail }).then((j) => {
          pending = null;
          if (j?.state === 'failed') { cancelled = true; ctl.kill(); }
        });
      }
    }, ctl).catch((e) => { throw cancelled ? new Error('cancelled') : e; });

    const folder = await readyFolder(cfg);
    const audioTracks = [];
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      status(`${label}: uploading ${t.label} (${i + 1}/${tracks.length})…`);
      r = await report(cfg, job.id, { state: 'running', pct: 95 + Math.round((i / tracks.length) * 40) / 10, etaSec: 10 * (tracks.length - i), detail });
      if (r?.state === 'failed') throw new Error('cancelled');
      const name = sidecarName(job.fileId, t.lang, test);
      const olds = await listFiles(cfg, `name='${esc(name)}' and '${folder}' in parents and trashed=false`);
      const id = await uploadResumable(cfg, outs[i], name, folder);
      for (const o of olds) {
        if (o.id !== id) await gapi(cfg, `${DRIVE}/files/${o.id}?supportsAllDrives=true`, { method: 'DELETE' }).catch(() => {});
      }
      audioTracks.push({ lang: t.lang, label: t.label, id, name, kb: Math.round(statSync(outs[i]).size / 1024) });
    }
    const audioId = (audioTracks.find((t) => t.lang === 'eng') || audioTracks[0]).id;
    r = await report(cfg, job.id, { state: 'done', pct: 100, audioId, detail, audioTracks: audioTracks.map(({ lang, label, id }) => ({ lang, label, id })) });
    status(`${label}: done in ${fmtEta((Date.now() - t0) / 1000)} · ${detail}`, true);
    for (const t of audioTracks) console.log(`  ${t.label}: ${t.kb} KB → ${t.name} (${t.id})`);
  } catch (e) {
    const msg = String(e?.message || e).slice(0, 160);
    if (stopping) return; // Ctrl-C: shutdown() puts the job back in the queue
    if (msg !== 'cancelled') await report(cfg, job.id, { state: 'failed', error: msg });
    status(`${label}: ${msg === 'cancelled' ? 'cancelled' : 'failed: ' + msg}`, true);
  } finally {
    current = null;
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = loadConfig(args);
  const shutdown = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    const cur = current;
    if (cur) {
      cur.ctl.kill();
      await report(cfg, cur.job.id, { state: 'queued' });
      try { rmSync(cur.tmp, { recursive: true, force: true }); } catch {}
      status(`${cur.job.title.slice(0, 40)}: stopped, back in the queue`, true);
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  console.log(`nightjar prep helper · ${cfg.NIGHTJAR_URL} · host ${cfg.PREP_HOST}${args.maxSeconds ? ` · TEST ${args.maxSeconds}s` : ''}`);
  let warned = false;
  while (!stopping) {
    let job = null;
    try {
      const r = await api(cfg, '/api/prep/next');
      if (r.status === 200) job = await r.json();
      else if (r.status !== 204 && !warned) { console.error(`queue: HTTP ${r.status}${r.status === 401 ? ' (check PREP_KEY)' : ''}`); warned = true; }
      else if (r.status === 204) warned = false;
    } catch (e) {
      if (!warned) { console.error(`queue unreachable: ${e.message}`); warned = true; }
    }
    if (job) {
      await processJob(cfg, args, job);
      if (args.once) break;
      continue;
    }
    await sleep(5000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e?.message || e); process.exit(1); });
}
