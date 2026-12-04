import { describe, expect, it } from 'vitest';
// @ts-ignore plain ESM helper, no types
import { pickAudio, audioFilter, channelLabel, parseEnvFile, fmtEta } from './prep.mjs';

const v = (start = '0.000000') => ({ index: 0, codec_type: 'video', codec_name: 'hevc', start_time: start, disposition: { default: 1, attached_pic: 0 } });
const a = (index: number, codec: string, lang: string, ch: number, start = '0.000000', extra: Record<string, unknown> = {}) => ({
  index, codec_type: 'audio', codec_name: codec, channels: ch, start_time: start,
  disposition: { default: 0, comment: 0, ...(extra.disposition as object || {}) },
  tags: { language: lang, ...(extra.tags as object || {}) },
  ...(extra.profile ? { profile: extra.profile } : {}),
});
const pgs = (index: number) => ({ index, codec_type: 'subtitle', codec_name: 'hdmv_pgs_subtitle', start_time: '0.000000', tags: { language: 'eng' } });

describe('pickAudio', () => {
  it('Hindi AC3 first, English E-AC3 at +7 ms → picks eng, pads 7 ms', () => {
    const probe = { streams: [v(), a(1, 'ac3', 'hin', 6, '0.000000', { disposition: { default: 1 } }), a(2, 'eac3', 'eng', 6, '0.007000'), pgs(3), pgs(4)] };
    const p = pickAudio(probe);
    expect(p.n).toBe(1);
    expect(p.english).toBe(true);
    expect(p.offsetSec).toBeCloseTo(0.007, 6);
    expect(p.filter).toBe('asetpts=PTS-STARTPTS,adelay=7:all=1');
    expect(p.detail).toBe('English E-AC3 5.1 → AAC stereo');
  });

  it('TrueHD 7.1 + AC3 5.1 English → prefers most channels; skips commentary', () => {
    const probe = {
      streams: [
        v('0.042000'),
        a(1, 'ac3', 'eng', 2, '0.042000', { tags: { title: "Director's Commentary" } }),
        a(2, 'truehd', 'eng', 8, '0.000000', { tags: { title: 'TrueHD Atmos 7.1' } }),
        a(3, 'ac3', 'eng', 6, '0.000000', { disposition: { default: 1 } }),
        pgs(4),
      ],
    };
    const p = pickAudio(probe);
    expect(p.n).toBe(1); // second audio stream
    expect(p.stream.codec_name).toBe('truehd');
    expect(p.offsetSec).toBeCloseTo(-0.042, 6); // audio starts before video → trim head
    expect(p.filter).toBe('asetpts=PTS-STARTPTS,atrim=start=0.042,asetpts=PTS-STARTPTS');
    expect(p.detail).toBe('English TrueHD Atmos 7.1 → AAC stereo');
  });

  it('same channels → default track wins', () => {
    const p = pickAudio({ streams: [v(), a(1, 'dts', 'eng', 6, '0', { profile: 'DTS-HD MA' }), a(2, 'ac3', 'eng', 6, '0', { disposition: { default: 1 } })] });
    expect(p.n).toBe(1);
    const q = pickAudio({ streams: [v(), a(1, 'dts', 'eng', 6, '0', { profile: 'DTS-HD MA' })] });
    expect(q.detail).toBe('English DTS-HD MA 5.1 → AAC stereo');
  });

  it('no English → default track, else first; no offset when aligned', () => {
    const probe = { streams: [v(), a(1, 'ac3', 'hin', 6), a(2, 'ac3', 'tam', 6, '0', { disposition: { default: 1 } })] };
    const p = pickAudio(probe);
    expect(p.english).toBe(false);
    expect(p.n).toBe(1);
    expect(p.filter).toBe('asetpts=PTS-STARTPTS');
    expect(p.detail).toBe('Tamil AC3 5.1 → AAC stereo');
    const q = pickAudio({ streams: [v(), a(1, 'dts', 'hin', 6), a(2, 'ac3', 'und', 2)] });
    expect(q.n).toBe(0);
    expect(q.detail).toBe('Hindi DTS 5.1 → AAC stereo');
  });

  it('ignores cover-art video streams and missing start times', () => {
    const probe = { streams: [{ codec_type: 'video', codec_name: 'mjpeg', start_time: '5', disposition: { attached_pic: 1 } }, v('1.500000'), { codec_type: 'audio', codec_name: 'eac3', channels: 6, tags: { language: 'eng' } }] };
    const p = pickAudio(probe);
    expect(p.offsetSec).toBeCloseTo(-1.5, 6);
  });

  it('throws without audio', () => {
    expect(() => pickAudio({ streams: [v()] })).toThrow(/no audio/);
  });
});

describe('helpers', () => {
  it('audioFilter rounds and ignores sub-ms jitter', () => {
    expect(audioFilter(0.0002)).toBe('asetpts=PTS-STARTPTS');
    expect(audioFilter(1.2345)).toBe('asetpts=PTS-STARTPTS,adelay=1235:all=1');
  });
  it('channelLabel', () => {
    expect([1, 2, 6, 8, 3].map(channelLabel)).toEqual(['mono', 'stereo', '5.1', '7.1', '3ch']);
  });
  it('parseEnvFile + fmtEta', () => {
    expect(parseEnvFile('A=1\n# c\nexport B="x y"\nC = \'z\'\n')).toEqual({ A: '1', B: 'x y', C: 'z' });
    expect(fmtEta(3725)).toBe('1h02m');
    expect(fmtEta(65)).toBe('1m05s');
  });
});

// ---------------------------------------------------------------- v2: every language
// @ts-ignore plain ESM helper, no types
import { planAudio, normLang, langName, sidecarName, ffmpegArgs } from './prep.mjs';

describe('planAudio (v2, every language)', () => {
  it('Casino Royale-like: hevc + AC3 hin (default) + E-AC3 eng at +7 ms + PGS subs → eng then hin', () => {
    const probe = { streams: [v(), a(1, 'ac3', 'hin', 6, '0.000000', { disposition: { default: 1 } }), a(2, 'eac3', 'eng', 6, '0.007000'), pgs(3), pgs(4)] };
    const { tracks, detail } = planAudio(probe);
    expect(tracks.map((t: any) => [t.lang, t.label, t.n])).toEqual([['eng', 'English', 1], ['hin', 'Hindi', 0]]);
    expect(tracks[0].filter).toBe('asetpts=PTS-STARTPTS,adelay=7:all=1');
    expect(tracks[1].filter).toBe('asetpts=PTS-STARTPTS');
    expect(detail).toBe('English E-AC3 5.1, Hindi AC3 5.1 → AAC stereo');
  });

  it('per language keeps most channels; skips commentary and audio description', () => {
    const probe = {
      streams: [
        v('0.042000'),
        a(1, 'ac3', 'eng', 2, '0.042000', { tags: { title: "Director's Commentary" } }),
        a(2, 'truehd', 'eng', 8, '0.000000', { tags: { title: 'TrueHD Atmos 7.1' } }),
        a(3, 'ac3', 'eng', 6, '0.000000', { disposition: { default: 1 } }),
        a(4, 'ac3', 'hin', 2, '0.042000', { disposition: { visual_impaired: 1 } }),
        a(5, 'ac3', 'spa', 2, '0.042000', { tags: { title: 'Audio Description' } }),
        a(6, 'dts', 'hi', 6, '0.042000'),
        a(7, 'ac3', 'fra', 6, '0.042000'),
        a(8, 'ac3', 'fre', 2, '0.042000'),
        a(9, 'ac3', 'tam', 6, '0.042000'),
      ],
    };
    const { tracks } = planAudio(probe);
    expect(tracks.map((t: any) => [t.lang, t.n])).toEqual([['eng', 1], ['hin', 5], ['fre', 6], ['tam', 8]]);
    expect(tracks[0].offsetSec).toBeCloseTo(-0.042, 6);
    expect(tracks[1].offsetSec).toBe(0);
  });

  it("untagged tracks take the default track's language; all-untagged → 'und' (Original)", () => {
    const p = planAudio({ streams: [v(), a(1, 'ac3', 'hin', 6, '0', { disposition: { default: 1 } }), a(2, 'ac3', 'und', 2), a(3, 'eac3', 'eng', 6)] });
    expect(p.tracks.map((t: any) => [t.lang, t.n])).toEqual([['eng', 2], ['hin', 0]]);
    const q = planAudio({ streams: [v(), { codec_type: 'audio', codec_name: 'dts', channels: 6, start_time: '0' }] });
    expect(q.tracks.map((t: any) => [t.lang, t.label])).toEqual([['und', 'Original']]);
  });

  it('langs filter: only the asked-for languages; none present → error naming what exists', () => {
    const probe = { streams: [v(), a(1, 'ac3', 'hin', 6), a(2, 'eac3', 'eng', 6)] };
    expect(planAudio(probe, ['hi']).tracks.map((t: any) => t.lang)).toEqual(['hin']);
    expect(planAudio(probe, ['eng', 'hin']).detail).toBe('English E-AC3 5.1, Hindi AC3 5.1 → AAC stereo');
    expect(() => planAudio(probe, ['tam'])).toThrow('no Tamil audio (file has hin, eng)');
  });

  it('only commentary → falls back to the first track', () => {
    const p = planAudio({ streams: [v(), a(1, 'ac3', 'eng', 2, '0', { tags: { title: 'Commentary' } })] });
    expect(p.tracks.map((t: any) => t.n)).toEqual([0]);
  });
});

describe('v2 helpers', () => {
  it('normLang + langName', () => {
    expect(['en', 'ENG', 'hi', 'fra', 'fre', 'deu', 'pt-BR', '', 'und', 'zxx', 'swa'].map(normLang)).toEqual(['eng', 'eng', 'hin', 'fre', 'fre', 'ger', 'por', 'und', 'und', 'und', 'swa']);
    expect(['kan', 'mal', 'jpn', 'kor', 'swa'].map(langName)).toEqual(['Kannada', 'Malayalam', 'Japanese', 'Korean', 'SWA']);
  });
  it('sidecarName', () => {
    expect(sidecarName('abc', 'hin')).toBe('abc.hin.m4a');
    expect(sidecarName('abc', 'eng', true)).toBe('abc.eng.test.m4a');
  });
  it('ffmpegArgs: one input pass, one AAC output per language', () => {
    const { tracks } = planAudio({ streams: [v(), a(1, 'ac3', 'hin', 6, '0', { disposition: { default: 1 } }), a(2, 'eac3', 'eng', 6, '0.007')] });
    const argv = ffmpegArgs(tracks, ['/t/x.eng.m4a', '/t/x.hin.m4a'], 60);
    expect(argv.filter((x: string) => x === '-i')).toHaveLength(1);
    expect(argv.slice(0, 9)).toEqual(['-hide_banner', '-v', 'error', '-y', '-progress', 'pipe:1', '-nostats', '-i', 'pipe:0']);
    const out = ['-vn', '-sn', '-dn', '-af'];
    const enc = ['-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', '-t', '60', '-f', 'mp4'];
    expect(argv.slice(9)).toEqual([
      '-map', '0:a:1', ...out, 'asetpts=PTS-STARTPTS,adelay=7:all=1', ...enc, '/t/x.eng.m4a',
      '-map', '0:a:0', ...out, 'asetpts=PTS-STARTPTS', ...enc, '/t/x.hin.m4a',
    ]);
    expect(ffmpegArgs(tracks.slice(0, 1), ['/o.m4a'])).not.toContain('-t');
  });
});
