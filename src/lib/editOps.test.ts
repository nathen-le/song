import { describe, expect, it } from 'vitest';
import { lineFromSlots, syllablesText } from './lines';
import { fitLineBefore, mergeSyllables, moveSyllables, placeLine, resizeSyllable, shiftAll, splitSyllable } from './editOps';

const mk = () => [
  lineFromSlots('hello world', [
    { start: 1, end: 1.2 },
    { start: 1.2, end: 1.5 },
    { start: 2, end: 3 },
  ]),
  lineFromSlots('next', [{ start: 4, end: 4.5 }]),
];

describe('edit ops', () => {
  it('moves a selection without crossing neighbours', () => {
    const l = mk();
    const id = l[0].syllables[2].id;
    const moved = moveSyllables(l, new Set([id]), 10);
    expect(moved[0].syllables[2].start).toBeCloseTo(3); // clamped against "next" at 4
    expect(moved[0].syllables[2].end).toBeCloseTo(4);
    const back = moveSyllables(l, new Set([id]), -10);
    expect(back[0].syllables[2].start).toBeCloseTo(1.5);
  });
  it('moves a whole group together', () => {
    const l = mk();
    const ids = new Set(l[0].syllables.map((s) => s.id));
    const moved = moveSyllables(l, ids, 0.5);
    expect(moved[0].syllables.map((s) => s.start)).toEqual([1.5, 1.7, 2.5]);
  });
  it('resizes within bounds', () => {
    const l = mk();
    const id = l[0].syllables[2].id;
    expect(resizeSyllable(l, id, 'end', 5)[0].syllables[2].end).toBe(4);
    expect(resizeSyllable(l, id, 'start', -5)[0].syllables[2].start).toBe(1.5);
    expect(resizeSyllable(l, id, 'start', 5)[0].syllables[2].start).toBeCloseTo(2.97);
  });
  it('splits and merges without changing words', () => {
    const l = mk();
    const w = l[0].syllables[2]; // "world"
    const split = splitSyllable(l, w.id, 3);
    expect(split[0].syllables.map((s) => s.text)).toEqual(['hel', 'lo', 'wor', 'ld']);
    expect(syllablesText(split[0].syllables)).toBe('hello world');
    expect(split[0].syllables[2].end).toBeCloseTo(2.6);
    const merged = mergeSyllables(split, new Set([split[0].syllables[2].id, split[0].syllables[3].id]));
    expect(merged[0].syllables.map((s) => s.text)).toEqual(['hel', 'lo', 'world']);
    // merging across a word boundary keeps the space
    const across = mergeSyllables(l, new Set([l[0].syllables[1].id]));
    expect(across[0].syllables.map((s) => s.text)).toEqual(['hel', 'lo world']);
    expect(syllablesText(across[0].syllables)).toBe('hello world');
    const resplit = splitSyllable(across, across[0].syllables[1].id, 3);
    expect(syllablesText(resplit[0].syllables)).toBe('hello world');
    expect(resplit[0].syllables[2].wordStart).toBe(true);
  });
  it('places and fits lines for line-tap mode', () => {
    const l = placeLine(mk(), 0, 10);
    expect(l[0].syllables.map((s) => s.start)).toEqual([10, 10.2, 11]);
    const f = fitLineBefore(l, 0, 11.05);
    expect(f[0].syllables[2].end).toBeCloseTo(11);
    expect(shiftAll(mk(), 0.5)[1].syllables[0].start).toBe(4.5);
  });
});
