import { describe, expect, it } from 'vitest';
import { cleanTracks, covers, mergeLangs, parseLangs } from './prep-langs';

describe('prep langs', () => {
  it('parseLangs: default all, normalises codes, rejects junk', () => {
    expect(parseLangs(undefined)).toBe('all');
    expect(parseLangs('all')).toBe('all');
    expect(parseLangs(['hi', 'ENG', 'hin'])).toEqual(['hin', 'eng']);
    expect(parseLangs('hin,tam')).toEqual(['hin', 'tam']);
    expect(parseLangs([])).toBeNull();
    expect(parseLangs(['hindi'])).toBeNull();
    expect(parseLangs([1])).toBeNull();
    expect(parseLangs({})).toBeNull();
  });
  it('covers: pre-v2 jobs made English only; all covers everything', () => {
    expect(covers(undefined, ['eng'])).toBe(true);
    expect(covers(undefined, 'all')).toBe(false);
    expect(covers(undefined, ['hin'])).toBe(false);
    expect(covers('all', ['hin'])).toBe(true);
    expect(covers(['eng', 'hin'], ['hin'])).toBe(true);
    expect(covers(['eng'], 'all')).toBe(false);
  });
  it('mergeLangs', () => {
    expect(mergeLangs(['hin'], ['tam', 'hin'])).toEqual(['hin', 'tam']);
    expect(mergeLangs(undefined, ['hin'])).toEqual(['eng', 'hin']);
    expect(mergeLangs(['hin'], 'all')).toBe('all');
  });
  it('cleanTracks keeps well-formed {lang,label,id}', () => {
    expect(cleanTracks([{ lang: 'eng', label: 'English', id: 'a_1-x' }, { lang: 'HIN', id: 'b' }, { lang: 'tam', id: 'bad id' }, { lang: 'tel', id: 'c' }]))
      .toEqual([{ lang: 'eng', label: 'English', id: 'a_1-x' }, { lang: 'tel', label: 'TEL', id: 'c' }]);
    expect(cleanTracks('x')).toBeUndefined();
    expect(cleanTracks([])).toBeUndefined();
  });
});
