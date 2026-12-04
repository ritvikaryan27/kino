import { describe, expect, it } from 'vitest';
import { assToVtt, decodeText, srtToVtt, toVtt } from './subs';

const SRT = '﻿1\r\n00:00:01,000 --> 00:00:03,500\r\nHello, there.\r\n\r\n2\r\n00:01:02,040 --> 00:01:04,000\r\n<i>Two lines</i>\r\nof text\r\n\r\n';

describe('srtToVtt', () => {
  it('adds the header, fixes timestamps, keeps cues', () => {
    expect(srtToVtt(SRT)).toBe('WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nHello, there.\n\n2\n00:01:02.040 --> 00:01:04.000\n<i>Two lines</i>\nof text\n');
  });
  it('leaves commas in the text alone and pads short hours', () => {
    const v = srtToVtt('1\n0:00:01,5 --> 0:00:02,25\nWell, well\n');
    expect(v).toContain('00:00:01.500 --> 00:00:02.250');
    expect(v).toContain('Well, well');
  });
  it('drops position tags', () => {
    expect(srtToVtt('1\n00:00:01,000 --> 00:00:02,000\n{\\an8}Up top\n')).toContain('\nUp top\n');
  });
});

describe('toVtt', () => {
  it('passes VTT through', () => {
    const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n';
    expect(toVtt(vtt, 'a.vtt')).toBe(vtt);
  });
  it('treats unknown text as SRT', () => {
    expect(toVtt(SRT, 'a.srt').startsWith('WEBVTT\n\n1\n00:00:01.000')).toBe(true);
  });
  it('converts ASS dialogue', () => {
    const ass = [
      '[Script Info]', 'Title: x', '', '[V4+ Styles]', 'Format: Name, Fontname', 'Style: Default,Arial', '',
      '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:05.00,0:00:07.50,Default,,0,0,0,,{\\i1}Later{\\i0}, friend\\Nsecond line',
      'Dialogue: 0,0:00:01.20,0:00:02.00,Default,,0,0,0,,First',
      'Comment: 0,0:00:01.20,0:00:02.00,Default,,0,0,0,,ignored',
    ].join('\n');
    expect(assToVtt(ass)).toBe('WEBVTT\n\n00:00:01.200 --> 00:00:02.000\nFirst\n\n00:00:05.000 --> 00:00:07.500\nLater, friend\nsecond line\n');
    expect(toVtt(ass, 'a.ass')).toContain('Later, friend');
  });
});

describe('decodeText', () => {
  it('reads UTF-16 LE with a BOM', () => {
    const s = 'Hi';
    const b = new Uint8Array([0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeText(b.buffer)).toBe('Hi');
  });
});
