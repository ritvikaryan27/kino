import { describe, expect, it } from 'vitest';
import { buildLibrary } from './drive';
import { FOLDER_MIME, type DriveFile } from './google';

const file = (id: string, name: string, size = 100, createdTime = '2026-11-01T00:00:00Z', mimeType = 'video/x-matroska'): DriveFile => ({ id, name, size: String(size), createdTime, mimeType });
const dir = (id: string, name: string, createdTime = '2026-11-01T00:00:00Z'): DriveFile => ({ id, name, createdTime, mimeType: FOLDER_MIME });

describe('buildLibrary', () => {
  const top = [
    file('mov1', 'Casino Royale (2006) 1080p UHD HDR10 BluRay x265.mkv', 5000, '2026-11-20T00:00:00Z'),
    file('mov2', 'Clip.2025.720p.mp4', 10, '2026-11-02T00:00:00Z'),
    file('srt1', 'Clip.2025.720p.en.srt', 1, undefined, 'text/plain'),
    file('junk', 'Installer.dmg', 1, undefined, 'application/octet-stream'),
    file('b3', 'The.Body.S01E03.1080p.mkv', 30, '2026-11-25T00:00:00Z'),
    file('b1', 'The.Body.S01E01.1080p.mkv', 10, '2026-11-24T00:00:00Z'),
    dir('got2', 'Game of Thrones (2011) S02 1080p ~ PSA.zip 2', '2026-11-16T00:00:00Z'),
    dir('app', 'Thing.app'),
    dir('hp', 'Harry Potter Saga 2001-2011'),
    dir('solo', 'Dune Part Two (2024) 2160p'),
  ];
  const children = new Map<string, DriveFile[]>([
    ['got2', [file('g2', 'Game.of.Thrones.S02E02.1080p.mkv', 7), file('g1', 'Game.of.Thrones.S02E01.1080p.mkv', 5), file('gs', 'Game.of.Thrones.S02E01.1080p.srt', 1)]],
    ['app', [file('x', 'Info.plist', 1)]],
    ['hp', [file('h1', 'Harry Potter and the Sorcerers Stone (2001) 1080p.mkv'), file('h2', 'Harry Potter and the Chamber of Secrets (2002) 1080p.mkv')]],
    ['solo', [file('d1', 'dune.part.two.2160p.mkv', 9), dir('subs', 'Subs')]],
    ['subs', [file('ds', 'English.srt', 1)]],
  ]);
  const ready = [file('a1', 'mov1.en.m4a', 5), file('s2', 'mov1.hi.vtt', 1), file('zz', 'notes.txt', 1)];
  const lib = buildLibrary({ top, children, ready });
  const by = (id: string) => lib.items.find((i) => i.id === id)!;

  it('shelves films, with sidecar audio and subs', () => {
    expect(by('mov1')).toMatchObject({ kind: 'movie', title: 'Casino Royale', year: 2006, quality: '1080p', status: 'ready', audioId: 'a1', subs: [{ id: 's2', label: 'Hindi' }] });
    expect(by('mov2')).toMatchObject({ status: 'ready', subs: [{ id: 'srt1', label: 'English' }] });
  });
  it('MKV without a sidecar needs prep', () => {
    expect(by('h1').status).toBe('prep');
    expect(by('h1').kind).toBe('movie');
    expect(by('h2').year).toBe(2002);
  });
  it('season folders become shows with sorted episodes', () => {
    const g = by('got2');
    expect(g).toMatchObject({ kind: 'show', title: 'Game of Thrones', year: 2011, season: 2, size: 12, status: 'prep' });
    expect(g.episodes!.map((e) => e.id)).toEqual(['g1', 'g2']);
    expect(lib.files.get('g1')).toMatchObject({ title: 'Game of Thrones S02E01', subs: [{ id: 'gs', label: 'English' }] });
  });
  it('groups loose episodes under the first one', () => {
    const b = by('b1');
    expect(b).toMatchObject({ kind: 'show', title: 'The Body', season: 1, size: 40 });
    expect(b.episodes).toEqual([
      { id: 'b1', name: 'The.Body.S01E01.1080p.mkv', size: 10, season: 1, episode: 1 },
      { id: 'b3', name: 'The.Body.S01E03.1080p.mkv', size: 30, season: 1, episode: 3 },
    ]);
  });
  it('a film in its own folder is a film, with the folder subs', () => {
    expect(by('d1')).toMatchObject({ kind: 'movie', title: 'Dune Part Two', year: 2024, quality: '2160p', subs: [{ id: 'ds', label: 'English' }] });
  });
  it('skips junk and sorts newest first', () => {
    expect(lib.items.some((i) => i.id === 'app' || i.id === 'junk')).toBe(false);
    expect(lib.items[0].id).toBe('b1');
    expect(lib.items[1].id).toBe('mov1');
  });
});
