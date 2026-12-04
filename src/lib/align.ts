import { lineFromSlots, parseLyricLines, untimedSyllables, wordToSlots, lineEnd, type Slot } from './lines';
import { countSyllables, normWord, splitLine } from './syllables';
import type { Line, TimedWord } from './types';
import { uid } from './uid';

export function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

export function similarity(a: string, b: string) {
  const x = normWord(a);
  const y = normWord(b);
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/** Clean raw Whisper word chunks: drop non-words, fix missing/implausible times. */
export function cleanWords(raw: { text: string; timestamp: [number, number | null] }[]): TimedWord[] {
  const out: TimedWord[] = [];
  for (const c of raw) {
    const text = c.text.trim();
    if (!/[\p{L}\p{N}]/u.test(text) || /^\[.*\]$|^\(.*\)$/.test(text)) continue;
    const start = c.timestamp[0];
    let end = c.timestamp[1] ?? start + 0.5;
    if (end < start) end = start + 0.1;
    const dur = end - start;
    out.push({ text, start, end, uncertain: dur < 0.04 || dur > 4 || undefined });
  }
  return out;
}

/**
 * Use pasted lyrics to correct a transcription: every lyric word gets a time, taken from the
 * matching transcribed word or interpolated (and flagged uncertain) when no match exists.
 */
export function correctWithLyrics(words: TimedWord[], lyrics: string): TimedWord[] {
  const lines = parseLyricLines(lyrics);
  const tokens: { text: string; line: number }[] = [];
  lines.forEach((l, li) =>
    l.split(/\s+/).forEach((w) => {
      if (/[\p{L}\p{N}]/u.test(w)) tokens.push({ text: w, line: li });
    }),
  );
  const n = tokens.length;
  const m = words.length;
  if (!n) return words;
  const GAP = -0.6;
  const W = m + 1;
  const score = new Float32Array((n + 1) * W);
  const dir = new Uint8Array((n + 1) * W); // 0 diag, 1 up (token unmatched), 2 left (word unmatched)
  for (let i = 1; i <= n; i++) {
    score[i * W] = i * GAP;
    dir[i * W] = 1;
  }
  for (let j = 1; j <= m; j++) {
    score[j] = j * GAP;
    dir[j] = 2;
  }
  const normT = tokens.map((t) => normWord(t.text));
  const normW = words.map((w) => normWord(w.text));
  const sim = (i: number, j: number) => {
    const a = normT[i];
    const b = normW[j];
    if (!a || !b) return 0;
    if (a === b) return 1;
    return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  };
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const s = sim(i - 1, j - 1);
      const d = score[(i - 1) * W + j - 1] + (s >= 0.5 ? 1 + s : -1);
      const u = score[(i - 1) * W + j] + GAP;
      const l = score[i * W + j - 1] + GAP;
      if (d >= u && d >= l) {
        score[i * W + j] = d;
        dir[i * W + j] = 0;
      } else if (u >= l) {
        score[i * W + j] = u;
        dir[i * W + j] = 1;
      } else {
        score[i * W + j] = l;
        dir[i * W + j] = 2;
      }
    }
  }
  const match: (number | null)[] = new Array(n).fill(null);
  const matchSim: number[] = new Array(n).fill(0);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const d = dir[i * W + j];
    if (i > 0 && j > 0 && d === 0) {
      const s = sim(i - 1, j - 1);
      if (s >= 0.5) {
        match[i - 1] = j - 1;
        matchSim[i - 1] = s;
      }
      i--;
      j--;
    } else if (i > 0 && (d === 1 || j === 0)) i--;
    else j--;
  }

  const out: TimedWord[] = tokens.map((t, k) => {
    const w = match[k] !== null ? words[match[k]!] : null;
    return w
      ? { text: t.text, line: t.line, start: w.start, end: w.end, uncertain: w.uncertain || matchSim[k] < 0.75 || undefined }
      : { text: t.text, line: t.line, start: NaN, end: NaN, uncertain: true };
  });
  // Interpolate runs of unmatched tokens.
  let k = 0;
  while (k < n) {
    if (!isNaN(out[k].start)) {
      k++;
      continue;
    }
    let e = k;
    while (e < n && isNaN(out[e].start)) e++;
    const run = out.slice(k, e);
    const syl = run.map((w) => Math.max(1, countSyllables(w.text)));
    const total = syl.reduce((a, b) => a + b, 0);
    const prevEnd = k > 0 ? out[k - 1].end : null;
    const nextStart = e < n ? out[e].start : null;
    let from: number;
    let span: number;
    if (prevEnd !== null && nextStart !== null) {
      from = prevEnd;
      span = Math.max(0.05 * total, nextStart - prevEnd);
    } else if (nextStart !== null) {
      span = 0.3 * total;
      from = Math.max(0, nextStart - span);
    } else {
      from = (prevEnd ?? 0) + 0.2;
      span = 0.3 * total;
    }
    let t = from;
    run.forEach((w, r) => {
      const d = (span * syl[r]) / total;
      w.start = t;
      w.end = t + d * 0.92;
      t += d;
    });
    k = e;
  }
  return out;
}

/**
 * Split a word stream into lines so that each line's syllable count matches my lyric lines,
 * preferring to break at pauses (and at pasted line breaks when available).
 */
export function segmentByTargets(words: TimedWord[], targets: number[]): TimedWord[][] {
  const W = words.length;
  const N = targets.length;
  if (!N) return [];
  if (W < N) return words.map((w) => [w]).concat(Array.from({ length: N - W }, () => []));
  const syl = words.map((w) => Math.max(1, countSyllables(w.text)));
  const pre = [0];
  for (const s of syl) pre.push(pre[pre.length - 1] + s);
  const breakCost = (k: number) => {
    if (k === 0) return 0;
    const gap = words[k].start - words[k - 1].end;
    let c = 2 * Math.max(0, 1 - gap / 0.6);
    if (words[k].line !== undefined && words[k].line !== words[k - 1].line) c -= 1.5;
    return c;
  };
  const INF = 1e18;
  const dp: Float64Array[] = Array.from({ length: N + 1 }, () => new Float64Array(W + 1).fill(INF));
  const back: Int32Array[] = Array.from({ length: N + 1 }, () => new Int32Array(W + 1).fill(-1));
  dp[0][0] = 0;
  for (let i = 1; i <= N; i++) {
    const t = targets[i - 1];
    const maxWords = Math.max(6, t * 3 + 6);
    const jMin = i;
    const jMax = W - (N - i);
    for (let j = jMin; j <= jMax; j++) {
      const kMin = Math.max(i - 1, j - maxWords);
      for (let k = kMin; k < j; k++) {
        const prev = dp[i - 1][k];
        if (prev >= INF) continue;
        const c = prev + Math.abs(pre[j] - pre[k] - t) + breakCost(k);
        if (c < dp[i][j]) {
          dp[i][j] = c;
          back[i][j] = k;
        }
      }
    }
  }
  if (dp[N][W] >= INF) {
    // Fallback: even split
    const per = Math.ceil(W / N);
    return Array.from({ length: N }, (_, i) => words.slice(i * per, (i + 1) * per));
  }
  const cuts: number[] = [];
  let j = W;
  for (let i = N; i > 0; i--) {
    cuts.unshift(j);
    j = back[i][j];
  }
  const out: TimedWord[][] = [];
  let s = 0;
  for (const c of cuts) {
    out.push(words.slice(s, c));
    s = c;
  }
  return out;
}

export function groupByPastedLine(words: TimedWord[]): TimedWord[][] {
  const out: TimedWord[][] = [];
  let cur = -1;
  for (const w of words) {
    if (w.line !== cur) {
      out.push([]);
      cur = w.line ?? -1;
    }
    out[out.length - 1].push(w);
  }
  return out;
}

export interface SyncResult {
  lines: Line[];
  segmentation: 'pasted-lines' | 'my-lines';
  corrected: TimedWord[];
}

/**
 * Full auto-sync: correct with lyrics (optional), group into original lines, then map my
 * lines onto them syllable by syllable. `offset` moves source time onto the backing timeline.
 */
export function syncLyrics(raw: TimedWord[], originalLyrics: string, myLyrics: string, offset: number): SyncResult {
  const myLines = parseLyricLines(myLyrics);
  const hasLyrics = parseLyricLines(originalLyrics).length > 0;
  const corrected = hasLyrics ? correctWithLyrics(raw, originalLyrics) : raw;
  const pastedCount = hasLyrics ? parseLyricLines(originalLyrics).length : -1;
  const segmentation = pastedCount === myLines.length ? 'pasted-lines' : 'my-lines';
  const groups =
    segmentation === 'pasted-lines'
      ? groupByPastedLine(corrected)
      : segmentByTargets(corrected, myLines.map((l) => splitLine(l).length));
  const lines: Line[] = [];
  myLines.forEach((text, i) => {
    const g = groups[i];
    if (!g || g.length === 0) {
      const prevEnd = lines.length ? lineEnd(lines[lines.length - 1]) + 0.4 : 0;
      lines.push({ id: uid(), text, syllables: untimedSyllables(text, prevEnd), noOriginal: true });
      return;
    }
    const slots: Slot[] = g.flatMap((w) =>
      wordToSlots({ ...w, start: w.start + offset, end: w.end + offset }),
    );
    lines.push(lineFromSlots(text, slots));
  });
  return { lines, segmentation, corrected };
}

/**
 * Speech recognisers place word boundaries ~0.1–0.3 s off. On a clean vocal (acapella) we can
 * do better: snap the start of each phrase to where the voice actually gets loud, and the end
 * of each phrase to where it falls silent. Words inside a phrase are left alone.
 */
export function snapToVocal(words: TimedWord[], db: Float32Array, rate = 100): TimedWord[] {
  if (!words.length || db.length < 10) return words;
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const peak = sorted[Math.floor(sorted.length * 0.97)];
  if (peak - floor < 20) return words; // not a clean vocal; don't guess
  const thr = floor + 0.3 * (peak - floor);
  const loud = (f: number) => f >= 0 && f < db.length && db[f] >= thr;
  const out = words.map((w) => ({ ...w }));
  for (let i = 0; i < out.length; i++) {
    const w = out[i];
    const prev = out[i - 1];
    const next = words[i + 1];
    const phraseStart = !prev || w.start - prev.end > 0.12;
    const phraseEnd = !next || next.start - w.end > 0.12;
    if (phraseStart) {
      const lo = Math.max(prev ? prev.end + 0.05 : 0, w.start - 0.45);
      let f = Math.round(w.start * rate);
      if (loud(f)) {
        while (f - 1 >= lo * rate && loud(f - 1)) f--;
      } else {
        const hi = Math.min(w.end - 0.05, w.start + 0.15) * rate;
        while (f < hi && !loud(f)) f++;
      }
      if (loud(f) && f / rate < w.end - 0.05) w.start = f / rate;
    }
    if (phraseEnd) {
      const hi = next ? next.start - 0.05 : w.end + 1;
      let f = Math.round(w.end * rate);
      if (loud(f - 1)) {
        while ((f + 1) / rate <= Math.min(hi, w.end + 0.8) && loud(f)) f++;
      } else {
        while (f - 1 > (w.start + 0.05) * rate && f / rate > w.end - 0.3 && !loud(f - 1)) f--;
      }
      if (f / rate > w.start + 0.05) w.end = f / rate;
    }
  }
  return out;
}
