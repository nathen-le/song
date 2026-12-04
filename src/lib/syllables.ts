/**
 * Heuristic syllable splitting. The concatenation of the returned pieces always equals the
 * input word (minus any `|` split hints the user typed), so words are never changed.
 */

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/;

function base(ch: string) {
  return ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function isLetter(ch: string) {
  return /\p{L}|\p{N}|'|’/u.test(ch);
}

function isVowelAt(chars: string[], i: number) {
  const b = base(chars[i]);
  // Vietnamese đ/ơ/ư etc. decompose to a base letter; ư/ơ decompose to u/o.
  if ('aeiouæøå'.includes(b)) return true;
  if (b === 'y') {
    // y is a consonant at the start of a word or before a vowel ("you", "beyond")
    if (i === 0) return false;
    const next = chars[i + 1];
    // "bye", "goodbye": y followed by a final e is the vowel
    if (next && base(next) === 'e' && !(chars[i + 2] && /\p{L}/u.test(chars[i + 2]))) return true;
    return !(next && 'aeiou'.includes(base(next)));
  }
  return false;
}

const KEEP_TOGETHER = ['th', 'ch', 'sh', 'ph', 'wh', 'ck', 'ng', 'gh', 'qu', 'tr', 'br', 'cr', 'dr', 'fr', 'gr', 'pr', 'bl', 'cl', 'fl', 'gl', 'pl', 'sl', 'st'];

/** Split one word (may contain punctuation) into syllables. */
export function splitWord(word: string): string[] {
  if (!word) return [];
  // Explicit hints: "fi|re" → ["fi", "re"]
  if (word.includes('|')) {
    return word.split('|').filter((p) => p.length > 0);
  }
  return splitWordNoHint(word);
}

function splitWordNoHint(word: string): string[] {
  const chars = Array.from(word);
  // CJK: one syllable per character (attach punctuation to neighbours).
  if (chars.some((c) => CJK.test(c))) {
    const out: string[] = [];
    for (const c of chars) {
      if (CJK.test(c) || out.length === 0) out.push(c);
      else out[out.length - 1] += c;
    }
    return out;
  }
  // Hyphenated words split at hyphens first.
  if (/\p{L}-\p{L}/u.test(word)) {
    const pieces = word.split(/(?<=-)/);
    return pieces.flatMap((p) => splitWordNoHint(p));
  }

  // Find vowel groups.
  const groups: [number, number][] = [];
  for (let i = 0; i < chars.length; i++) {
    if (!isLetter(chars[i])) continue;
    if (isVowelAt(chars, i)) {
      const last = groups[groups.length - 1];
      if (last && last[1] === i) last[1] = i + 1;
      else groups.push([i, i + 1]);
    }
  }
  if (groups.length <= 1) return [word];

  const lower = chars.map(base).join('');
  const letters = lower.replace(/[^\p{L}\p{N}'’]/gu, '');
  // Silent endings: drop a final vowel group that doesn't make its own syllable.
  const lastG = groups[groups.length - 1];
  const tailLen = (() => {
    let j = chars.length;
    while (j > 0 && !isLetter(chars[j - 1])) j--;
    return j;
  })();
  const lastGroupText = lower.slice(lastG[0], lastG[1]);
  const afterLast = lower.slice(lastG[1], tailLen);
  const beforeLast = lower[lastG[0] - 1] ?? '';
  const beforeBefore = lower[lastG[0] - 2] ?? '';
  let drop = false;
  if (lastGroupText === 'e' && afterLast === '' && !(beforeLast === 'l' && !'aeiou'.includes(beforeBefore))) {
    drop = !/^(the|me|be|we|he|she)$/.test(letters); // silent e: "fire", "love"
  } else if (lastGroupText === 'e' && afterLast === 's') {
    const prev2 = lower.slice(lastG[0] - 2, lastG[0]);
    drop = !(/[sxzgc]/.test(beforeLast) || prev2 === 'ch' || prev2 === 'sh'); // "loves" vs "boxes"
  } else if (lastGroupText === 'e' && afterLast === 'd' && !'td'.includes(beforeLast)) {
    drop = true; // "loved", "burned"
  }
  if (drop) groups.pop();
  if (groups.length <= 1) return [word];

  // Choose split points between vowel groups.
  const cuts: number[] = [];
  for (let g = 0; g < groups.length - 1; g++) {
    const consStart = groups[g][1];
    const consEnd = groups[g + 1][0];
    const cons = lower.slice(consStart, consEnd);
    let cut: number;
    if (cons.length === 0) cut = consStart;
    else if (cons.length === 1) cut = consStart; // V-CV
    else if (cons.length === 2 && KEEP_TOGETHER.includes(cons) && cons !== 'ck' && cons !== 'ng') cut = consStart;
    else if (cons.endsWith('le') && g === groups.length - 2) cut = consEnd - 1;
    else {
      // VC-CV, but keep a trailing digraph together
      const tail2 = cons.slice(-2);
      cut = cons.length >= 3 && KEEP_TOGETHER.includes(tail2) ? consEnd - 2 : consStart + 1;
      if (cons.startsWith('ck') || cons.startsWith('ng')) cut = consStart + 2;
    }
    cuts.push(Math.max(cut, (cuts[cuts.length - 1] ?? 0) + 1));
  }
  const out: string[] = [];
  let prev = 0;
  for (const c of cuts) {
    if (c > prev && c < chars.length) {
      out.push(chars.slice(prev, c).join(''));
      prev = c;
    }
  }
  out.push(chars.slice(prev).join(''));
  return out.filter((s) => s.length > 0);
}

export function countSyllables(text: string): number {
  return splitLine(text).length;
}

export interface SyllablePiece {
  text: string;
  wordStart: boolean;
}

/** Words of a line, without `|` hints. */
export function lineWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => w.replace(/\|/g, '').length > 0 && /[\p{L}\p{N}]/u.test(w));
}

export function splitLine(text: string): SyllablePiece[] {
  const out: SyllablePiece[] = [];
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  let pendingPunct = '';
  for (const tok of tokens) {
    // Standalone punctuation ("-", "...") attaches to the previous syllable.
    if (!/[\p{L}\p{N}]/u.test(tok)) {
      if (out.length) out[out.length - 1].text += ' ' + tok;
      else pendingPunct += tok + ' ';
      continue;
    }
    const parts = splitWord(tok);
    parts.forEach((p, i) => out.push({ text: (i === 0 ? pendingPunct : '') + p, wordStart: i === 0 }));
    pendingPunct = '';
  }
  return out;
}

/** Display a line's syllables as plain text (hints removed). */
export function displayText(text: string) {
  return text.replace(/\|/g, '');
}

/** Normalise a word for fuzzy comparison. */
export function normWord(w: string) {
  return base(w).replace(/[^\p{L}\p{N}]/gu, '');
}
