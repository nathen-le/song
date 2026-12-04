/** Pure, immutable edits on timed lines (used by the timing editor and tap-sync). */
import type { Line, Syllable } from './types';
import { uid } from './uid';

const MIN = 0.03;

export function flatten(lines: Line[]) {
  return lines.flatMap((l, li) => l.syllables.map((s, si) => ({ s, li, si })));
}

function mapSyllables(lines: Line[], fn: (s: Syllable) => Syllable): Line[] {
  return lines.map((l) => {
    let changed = false;
    const syllables = l.syllables.map((s) => {
      const n = fn(s);
      if (n !== s) changed = true;
      return n;
    });
    return changed ? { ...l, syllables } : l;
  });
}

const touched = (s: Syllable, start: number, end: number): Syllable => ({ ...s, start, end, timed: true, uncertain: undefined });

/** Move the selected syllables by dt, clamped so they never cross unselected neighbours. */
export function moveSyllables(lines: Line[], ids: Set<string>, dt: number, duration = Infinity): Line[] {
  const flat = flatten(lines);
  let lo = -Infinity;
  let hi = Infinity;
  flat.forEach(({ s }, i) => {
    if (!ids.has(s.id)) return;
    const prev = flat[i - 1]?.s;
    const next = flat[i + 1]?.s;
    if (!prev) lo = Math.max(lo, -s.start);
    else if (!ids.has(prev.id)) lo = Math.max(lo, prev.end - s.start);
    if (!next) hi = Math.min(hi, duration - s.end);
    else if (!ids.has(next.id)) hi = Math.min(hi, next.start - s.end);
  });
  const d = lo <= hi ? Math.max(lo, Math.min(hi, dt)) : dt;
  if (d === 0) return lines;
  return mapSyllables(lines, (s) => (ids.has(s.id) ? touched(s, s.start + d, s.end + d) : s));
}

/** Drag one edge of a syllable. */
export function resizeSyllable(lines: Line[], id: string, edge: 'start' | 'end', dt: number, duration = Infinity): Line[] {
  const flat = flatten(lines);
  const i = flat.findIndex((f) => f.s.id === id);
  if (i < 0) return lines;
  const s = flat[i].s;
  const prev = flat[i - 1]?.s;
  const next = flat[i + 1]?.s;
  let start = s.start;
  let end = s.end;
  if (edge === 'start') start = Math.max(prev ? Math.min(prev.end, s.start) : 0, Math.min(s.end - MIN, s.start + dt));
  else end = Math.min(next ? Math.max(next.start, s.end) : duration, Math.max(s.start + MIN, s.end + dt));
  return mapSyllables(lines, (x) => (x.id === id ? touched(x, start, end) : x));
}

/** Split a syllable's text at character index `at`; time is divided in proportion. */
export function splitSyllable(lines: Line[], id: string, at: number): Line[] {
  return lines.map((l) => {
    const k = l.syllables.findIndex((s) => s.id === id);
    if (k < 0) return l;
    const s = l.syllables[k];
    const chars = Array.from(s.text);
    if (at <= 0 || at >= chars.length) return l;
    let left = chars.slice(0, at).join('');
    let right = chars.slice(at).join('');
    const rightWordStart = /^\s/.test(right) || /\s$/.test(left);
    left = left.replace(/\s+$/, '');
    right = right.replace(/^\s+/, '');
    if (!left || !right) return l;
    const mid = s.start + ((s.end - s.start) * at) / chars.length;
    const a: Syllable = { ...s, text: left, end: mid };
    const b: Syllable = { ...s, id: uid(), text: right, wordStart: rightWordStart, start: mid };
    const syllables = [...l.syllables.slice(0, k), a, b, ...l.syllables.slice(k + 1)];
    return { ...l, syllables };
  });
}

/** Merge selected contiguous syllables of one line (or one syllable with the next). */
export function mergeSyllables(lines: Line[], ids: Set<string>): Line[] {
  return lines.map((l) => {
    const idx = l.syllables.map((s, i) => (ids.has(s.id) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return l;
    let from = idx[0];
    let to = idx[idx.length - 1];
    if (from === to) to = from + 1;
    if (to >= l.syllables.length) {
      if (from === 0) return l;
      from = from - 1;
      to = l.syllables.length - 1;
    }
    const part = l.syllables.slice(from, to + 1);
    const text = part.map((s, i) => (i > 0 && s.wordStart ? ' ' : '') + s.text).join('');
    const merged: Syllable = {
      ...part[0],
      text,
      start: Math.min(...part.map((s) => s.start)),
      end: Math.max(...part.map((s) => s.end)),
      timed: part.every((s) => s.timed),
      uncertain: part.some((s) => s.uncertain) || undefined,
    };
    return { ...l, syllables: [...l.syllables.slice(0, from), merged, ...l.syllables.slice(to + 1)] };
  });
}

/** Shift everything (or a selection) in time without clamping. */
export function shiftAll(lines: Line[], dt: number, ids?: Set<string>): Line[] {
  return mapSyllables(lines, (s) => (!ids || ids.has(s.id) ? { ...s, start: Math.max(0, s.start + dt), end: Math.max(0.03, s.end + dt) } : s));
}

/** Place a whole line so it starts at `t`, keeping its internal rhythm if it has one. */
export function placeLine(lines: Line[], li: number, t: number): Line[] {
  const l = lines[li];
  if (!l?.syllables.length) return lines;
  const timed = l.syllables.every((s) => s.timed);
  const base = l.syllables[0].start;
  const syllables = l.syllables.map((s, i) =>
    timed ? { ...s, start: s.start - base + t, end: s.end - base + t, uncertain: undefined } : { ...s, start: t + i * 0.25, end: t + i * 0.25 + 0.22, timed: true, uncertain: undefined },
  );
  return lines.map((x, i) => (i === li ? { ...x, syllables } : x));
}

/** Squeeze a line so it ends before `t` (used when the next line is tapped early). */
export function fitLineBefore(lines: Line[], li: number, t: number): Line[] {
  const l = lines[li];
  if (!l?.syllables.length) return lines;
  const start = l.syllables[0].start;
  const end = l.syllables[l.syllables.length - 1].end;
  const limit = t - 0.05;
  if (end <= limit || limit <= start) return lines;
  const k = (limit - start) / (end - start);
  const syllables = l.syllables.map((s) => ({ ...s, start: start + (s.start - start) * k, end: start + (s.end - start) * k }));
  return lines.map((x, i) => (i === li ? { ...x, syllables } : x));
}

export function setSyllable(lines: Line[], li: number, si: number, patch: Partial<Syllable>): Line[] {
  return lines.map((l, i) => (i === li ? { ...l, syllables: l.syllables.map((s, j) => (j === si ? { ...s, ...patch } : s)) } : l));
}
