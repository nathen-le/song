import { uid } from './uid';
import { splitLine, type SyllablePiece } from './syllables';
import type { Line, Syllable } from './types';

export interface Slot {
  start: number;
  end: number;
  uncertain?: boolean;
}

/** Non-empty lines of a lyrics text box. Blank lines are section breaks and are skipped. */
export function parseLyricLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l));
}

export function untimedSyllables(text: string, from: number, per = 0.3): Syllable[] {
  return splitLine(text).map((p, i) => ({
    id: uid(),
    text: p.text,
    wordStart: p.wordStart,
    start: from + i * per,
    end: from + (i + 1) * per - 0.02,
    timed: false,
  }));
}

/**
 * Map n syllables onto m timed slots, preserving the gaps between slots (pauses) and each
 * slot's length (stretched notes). Syllable i covers the fractional slot range
 * [i·m/n, (i+1)·m/n]; when n === m this is an exact one-to-one copy.
 */
export function mapOntoSlots(pieces: SyllablePiece[], slots: Slot[]): Syllable[] {
  const n = pieces.length;
  const m = slots.length;
  if (n === 0) return [];
  if (m === 0) return untimedSyllables(pieces.map((p) => p.text).join(' '), 0);
  const at = (pos: number, isEnd: boolean) => {
    let k = isEnd ? Math.ceil(pos) - 1 : Math.floor(pos);
    k = Math.max(0, Math.min(m - 1, k));
    const f = Math.max(0, Math.min(1, pos - k));
    const s = slots[k];
    return s.start + f * (s.end - s.start);
  };
  return pieces.map((p, i) => {
    const a = (i * m) / n;
    const b = ((i + 1) * m) / n;
    const k0 = Math.floor(a);
    const k1 = Math.max(k0, Math.ceil(b) - 1);
    let uncertain = false;
    for (let k = k0; k <= Math.min(k1, m - 1); k++) if (slots[k].uncertain) uncertain = true;
    return {
      id: uid(),
      text: p.text,
      wordStart: p.wordStart,
      start: at(a, false),
      end: at(b, true),
      timed: true,
      uncertain: uncertain || undefined,
    };
  });
}

/** Split a timed word into syllable slots. Extra length goes to the last syllable (held note). */
export function wordToSlots(word: { text: string; start: number; end: number; uncertain?: boolean }): Slot[] {
  const n = Math.max(1, splitLine(word.text).length);
  const dur = Math.max(0.02, word.end - word.start);
  if (n === 1) return [{ start: word.start, end: word.start + dur, uncertain: word.uncertain }];
  const each = Math.min(dur / n, 0.28);
  const slots: Slot[] = [];
  for (let i = 0; i < n; i++) {
    const s = word.start + i * each;
    const e = i === n - 1 ? word.start + dur : s + each;
    slots.push({ start: s, end: e, uncertain: word.uncertain });
  }
  return slots;
}

export function lineFromSlots(text: string, slots: Slot[], id = uid()): Line {
  const pieces = splitLine(text);
  const syllables = mapOntoSlots(pieces, slots);
  const line: Line = { id, text, syllables };
  if (slots.length !== pieces.length) line.mismatch = { original: slots.length, mine: pieces.length };
  return line;
}

export function lineStart(l: Line) {
  return l.syllables[0]?.start ?? 0;
}
export function lineEnd(l: Line) {
  return l.syllables[l.syllables.length - 1]?.end ?? 0;
}

/** Text of a line rebuilt from its (possibly split/merged) syllables. */
export function syllablesText(s: Syllable[]) {
  return s.map((x, i) => (i > 0 && x.wordStart ? ' ' : '') + x.text).join('');
}

/**
 * Bring existing timed lines in line with edited lyrics. Unchanged lines keep their timing,
 * edited lines are re-fitted onto the old line's syllable timing, new lines are left unsynced.
 */
export function reconcileLines(old: Line[], texts: string[]): Line[] {
  const a = old.map((l) => l.text);
  const n = a.length;
  const m = texts.length;
  // LCS table
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === texts[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);

  const out: Line[] = [];
  let i = 0;
  let j = 0;
  let removed: Line[] = [];
  const pushNew = (text: string) => {
    const donor = removed.shift();
    if (donor && donor.syllables.length) {
      const slots = donor.syllables.map((s) => ({ start: s.start, end: s.end, uncertain: s.uncertain }));
      const line = lineFromSlots(text, slots, donor.id);
      line.mismatch = donor.mismatch;
      line.noOriginal = donor.noOriginal;
      if (!donor.syllables.every((s) => s.timed)) line.syllables.forEach((s) => (s.timed = false));
      out.push(line);
    } else {
      const prevEnd = out.length ? lineEnd(out[out.length - 1]) + 0.4 : 0;
      out.push({ id: uid(), text, syllables: untimedSyllables(text, prevEnd) });
    }
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === texts[j]) {
      removed = [];
      out.push(old[i]);
      i++;
      j++;
    } else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) {
      removed.push(old[i]);
      i++;
    } else {
      pushNew(texts[j]);
      j++;
    }
  }
  return out;
}

export function buildUntimedLines(texts: string[]): Line[] {
  return reconcileLines([], texts);
}
