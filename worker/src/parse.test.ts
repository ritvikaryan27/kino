import { describe, expect, it } from 'vitest';
import { episodeTitle, isVideo, langLabel, parseTitle, qualityOf } from './parse';

describe('parseTitle', () => {
  it('dotted release name', () => {
    expect(parseTitle('Animals.2026.1080p.10bit.WEB-DL.HIN-ENG.x265.ESub-KatmovieHD.mkv')).toEqual({ title: 'Animals', year: 2026, quality: '1080p' });
  });
  it('year in brackets, 1080p wins over UHD', () => {
    const p = parseTitle('Casino Royale (2006) 1080p UHD HDR10 BluRay x265 10bit HEVC [Org Hindi DD 5.1 ~ 448Kbps + English DDP 5.1] ESubs ~ Pahe.mkv');
    expect(p).toEqual({ title: 'Casino Royale', year: 2006, quality: '1080p' });
  });
  it('keeps "- Part 1" in the title', () => {
    const p = parseTitle('Harry Potter and the Deathly Hallows - Part 1 (2010) 1080p BluRay x265 HEVC 10bit.mkv');
    expect(p.title).toBe('Harry Potter and the Deathly Hallows - Part 1');
    expect(p.year).toBe(2010);
  });
  it('season folder with a year', () => {
    const p = parseTitle('Game of Thrones (2011) S02 1080p BluRay 10bit x265 HEVC [Hindi + English] ~ PSA.zip 2');
    expect(p).toEqual({ title: 'Game of Thrones', year: 2011, season: 2, quality: '1080p' });
  });
  it('loose episode', () => {
    expect(parseTitle('The.Body.S01E03.1080p.10bit.WEB-DL.HIN-ENG.5.1.x265.mkv')).toEqual({ title: 'The Body', season: 1, episode: 3, quality: '1080p' });
  });
  it('bare season folder', () => {
    expect(parseTitle('Panchayat S05')).toEqual({ title: 'Panchayat', season: 5 });
  });
  it('"Season 1 S01" folder', () => {
    const p = parseTitle('The Mentalist (2008) Season 1 S01 (1080p BluRay x265 HEVC 10bit AC3 5.1 RZeroX) [QxR]');
    expect(p).toEqual({ title: 'The Mentalist', year: 2008, season: 1, quality: '1080p' });
  });
  it('2160p 4K', () => {
    expect(parseTitle('Soulm8te.2026.2160p.4K.iT.WEB-DL.DDP5.1.Atmos.H.265.mkv')).toEqual({ title: 'Soulm8te', year: 2026, quality: '2160p' });
  });
  it('a title that starts with a year, and a year-like title', () => {
    expect(parseTitle('2001.A.Space.Odyssey.1968.1080p.BluRay.mkv')).toMatchObject({ title: '2001 A Space Odyssey', year: 1968 });
    expect(parseTitle('Blade Runner 2049 (2017) 2160p.mkv')).toMatchObject({ title: 'Blade Runner 2049', year: 2017, quality: '2160p' });
  });
  it('"Season 2" without an S tag', () => {
    expect(parseTitle('Dark Season 2')).toEqual({ title: 'Dark', season: 2 });
  });
  it('nothing to parse → the raw name', () => {
    expect(parseTitle('1080p.mkv').title).toBeTruthy();
  });
});

describe('helpers', () => {
  it('quality', () => {
    expect(qualityOf('Movie.UHD.BluRay.mkv')).toBe('2160p');
    expect(qualityOf('Movie.720p.mkv')).toBe('720p');
    expect(qualityOf('Movie.mkv')).toBeUndefined();
  });
  it('video check', () => {
    expect(isVideo('a.MKV')).toBe(true);
    expect(isVideo('a.dmg')).toBe(false);
    expect(isVideo('Game of Thrones ~ PSA.zip 2')).toBe(false);
  });
  it('episode title and language labels', () => {
    expect(episodeTitle('The Body', 1, 3)).toBe('The Body S01E03');
    expect(langLabel('en')).toBe('English');
    expect(langLabel('hin')).toBe('Hindi');
  });
});
