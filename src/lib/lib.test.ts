import { describe, expect, it } from 'vitest';
import { countSyllables, splitLine, splitWord } from './syllables';
import { lineFromSlots, mapOntoSlots, reconcileLines, syllablesText, wordToSlots, buildUntimedLines } from './lines';
import { cleanWords, correctWithLyrics, segmentByTargets, syncLyrics } from './align';
import { estimateBpm, findOffset, quietCuts } from './dsp';
import type { TimedWord } from './types';

describe('syllables', () => {
  it('splits words without changing letters', () => {
    for (const w of ['wonderful', 'darkness', "I've", 'fire', 'little', 'beautiful', 'together', 'người', 'yesterday', 'boxes', 'loved', 'wanted', 'well-known', 'oh!']) {
      expect(splitWord(w).join('')).toBe(w);
    }
  });
  it('counts common words sensibly', () => {
    expect(countSyllables('hello darkness my old friend')).toBe(7);
    expect(countSyllables('fire')).toBe(1);
    expect(countSyllables('little table')).toBe(4);
    expect(countSyllables('loved wanted')).toBe(3);
    expect(countSyllables('the')).toBe(1);
    expect(countSyllables('beautiful')).toBe(3);
    expect(countSyllables('Em yêu anh nhiều lắm')).toBe(5);
    expect(countSyllables('你好世界')).toBe(4);
  });
  it('respects | hints and strips them', () => {
    expect(splitWord('fi|re')).toEqual(['fi', 're']);
    expect(splitLine('my fi|re').map((p) => p.text)).toEqual(['my', 'fi', 're']);
  });
  it('marks word starts', () => {
    expect(splitLine('hello you').map((p) => p.wordStart)).toEqual([true, false, true]);
  });
});

describe('mapping onto original timing', () => {
  const slots = [
    { start: 1, end: 1.2 },
    { start: 1.2, end: 1.5 },
    { start: 2.5, end: 4 }, // pause before, stretched note
  ];
  it('copies timing 1:1 when syllable counts match', () => {
    const s = mapOntoSlots(splitLine('la la laaa'), slots);
    expect(s.map((x) => [x.start, x.end])).toEqual([[1, 1.2], [1.2, 1.5], [2.5, 4]]);
  });
  it('flags mismatches and keeps words intact', () => {
    const l = lineFromSlots('one two', slots);
    expect(l.mismatch).toEqual({ original: 3, mine: 2 });
    expect(l.text).toBe('one two');
    expect(syllablesText(l.syllables)).toBe('one two');
    expect(l.syllables[0].start).toBe(1);
    expect(l.syllables[1].end).toBe(4);
  });
  it('gives held notes to the last syllable of a word', () => {
    const sl = wordToSlots({ text: 'darkness', start: 0, end: 2 });
    expect(sl).toHaveLength(2);
    expect(sl[0].end - sl[0].start).toBeLessThan(0.3);
    expect(sl[1].end).toBe(2);
  });
  it('keeps timing for unchanged lines and refits edited ones', () => {
    const old = [lineFromSlots('la la laaa', slots), lineFromSlots('second line', [{ start: 5, end: 6 }, { start: 6, end: 7 }, { start: 7, end: 8 }])];
    const next = reconcileLines(old, ['la la laaa', 'brand new words', 'extra']);
    expect(next[0]).toBe(old[0]);
    expect(next[1].text).toBe('brand new words');
    expect(next[1].syllables[0].start).toBe(5);
    expect(next[1].syllables.at(-1)!.end).toBe(8);
    expect(next[2].noOriginal).toBeUndefined();
    expect(next[2].syllables[0].timed).toBe(false);
  });
  it('builds untimed lines', () => {
    const l = buildUntimedLines(['a b', 'c']);
    expect(l).toHaveLength(2);
    expect(l[1].syllables[0].start).toBeGreaterThan(l[0].syllables[1].end);
  });
});

describe('lyrics correction and segmentation', () => {
  const raw: TimedWord[] = cleanWords([
    { text: ' Hello', timestamp: [0.38, 0.8] },
    { text: ' darkness', timestamp: [0.8, 1.14] },
    { text: ' my', timestamp: [1.14, 1.36] },
    { text: ' all', timestamp: [1.36, 1.7] }, // misheard "old"
    { text: ' friend,', timestamp: [1.7, 2.08] },
    { text: ' [Music]', timestamp: [2.1, 3] },
    { text: " I've", timestamp: [3.18, 3.42] },
    { text: ' come', timestamp: [3.42, 3.62] },
    // "to" missed
    { text: ' talk', timestamp: [3.84, 4.06] },
    { text: ' with', timestamp: [4.06, 4.22] },
    { text: ' you', timestamp: [4.22, 4.56] },
    { text: ' again.', timestamp: [4.56, 5.5] },
  ]);
  it('drops non-word chunks', () => {
    expect(raw.map((w) => w.text)).not.toContain('[Music]');
  });
  it('uses pasted lyrics words and interpolates missing ones', () => {
    const c = correctWithLyrics(raw, "Hello darkness my old friend\nI've come to talk with you again");
    expect(c.map((w) => w.text).join(' ')).toBe("Hello darkness my old friend I've come to talk with you again");
    const to = c.find((w) => w.text === 'to')!;
    expect(to.uncertain).toBe(true);
    expect(to.start).toBeGreaterThanOrEqual(3.62);
    expect(to.end).toBeLessThanOrEqual(3.84);
    expect(c.find((w) => w.text === 'Hello')!.start).toBe(0.38);
    expect(c[1].line).toBe(0);
    expect(c[5].line).toBe(1);
  });
  it('segments a word stream by my line syllable counts, breaking at pauses', () => {
    const groups = segmentByTargets(raw, [7, 8]);
    expect(groups[0].map((w) => w.text).join(' ')).toBe('Hello darkness my all friend,');
  });
  it('maps my parody lines onto original timing with offset', () => {
    const r = syncLyrics(raw, "Hello darkness my old friend\nI've come to talk with you again", 'Goodbye sadness my bad friend\nYou came to walk with me again', 0.5);
    expect(r.segmentation).toBe('pasted-lines');
    expect(r.lines[0].text).toBe('Goodbye sadness my bad friend');
    expect(r.lines[0].mismatch).toBeUndefined();
    expect(r.lines[0].syllables[0].start).toBeCloseTo(0.88);
    expect(r.lines[1].syllables.some((s) => s.uncertain)).toBe(true);
    // never changes my words
    expect(syllablesText(r.lines[1].syllables)).toBe('You came to walk with me again');
  });
  it('flags syllable count mismatches', () => {
    const r = syncLyrics(raw, '', 'Goodbye my friend\nYou came to walk', 0);
    expect(r.segmentation).toBe('my-lines');
    expect(r.lines.some((l) => l.mismatch)).toBe(true);
    expect(r.lines.map((l) => syllablesText(l.syllables))).toEqual(['Goodbye my friend', 'You came to walk']);
  });
});

describe('dsp', () => {
  it('finds the offset between two envelopes', () => {
    const rate = 100;
    const a = new Float32Array(6000);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < a.length; i++) if (rnd() < 0.05) a[i] = rnd();
    const lag = 237; // 2.37 s
    const b = new Float32Array(6500);
    for (let i = 0; i < a.length; i++) if (i + lag < b.length) b[i + lag] = a[i] * 0.7 + rnd() * 0.05;
    const r = findOffset(a, b, 30, rate);
    expect(r.offset).toBeCloseTo(2.37, 1);
    expect(r.confidence).toBeGreaterThan(6);
    const r2 = findOffset(b, a, 30, rate);
    expect(r2.offset).toBeCloseTo(-2.37, 1);
  });
  it('estimates tempo', () => {
    const env = new Float32Array(3000);
    const period = 50; // 120 BPM at 100 fps
    for (let i = 0; i < env.length; i += period) env[i] = 1;
    expect(estimateBpm(env)).toBeCloseTo(120, -1);
  });
  it('cuts long audio at quiet points', () => {
    const sr = 1000;
    const x = new Float32Array(sr * 70).map((_, i) => (Math.floor(i / sr) === 24 || Math.floor(i / sr) === 50 ? 0 : Math.sin(i)));
    const cuts = quietCuts(x, sr, 28, 8);
    expect(cuts.length).toBe(3);
    expect(Math.floor(cuts[1] / sr)).toBe(24);
    expect(Math.floor(cuts[2] / sr)).toBe(50);
  });
});

describe('snap to vocal', () => {
  it('moves late phrase starts/ends onto the real vocal onset/offset', async () => {
    const { snapToVocal } = await import('./align');
    const db = new Float32Array(1000).fill(-90);
    for (let f = 202; f < 415; f++) db[f] = -20; // voice 2.02–4.15 s
    const words = [
      { text: 'hello', start: 2.28, end: 2.6 },
      { text: 'there', start: 2.6, end: 3.96 },
    ];
    const s = snapToVocal(words, db);
    expect(s[0].start).toBeCloseTo(2.02, 2);
    expect(s[0].end).toBe(2.6); // inside the phrase: untouched
    expect(s[1].start).toBe(2.6);
    expect(s[1].end).toBeCloseTo(4.15, 2);
  });
  it('leaves words alone when the audio is not a clean vocal', async () => {
    const { snapToVocal } = await import('./align');
    const db = new Float32Array(1000).fill(-20);
    const words = [{ text: 'a', start: 1, end: 2 }];
    expect(snapToVocal(words, db)[0]).toEqual(words[0]);
  });
});
