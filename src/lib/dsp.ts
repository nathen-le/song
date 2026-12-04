/** Pure signal-processing helpers (no DOM), so they can be unit-tested. */

export const ENV_RATE = 100; // onset envelope frames per second

/** In-place iterative radix-2 FFT. */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
}

/**
 * Onset-strength envelope: log energy of the pre-emphasised signal in 10 ms frames,
 * half-wave rectified first difference. Robust for aligning mixes, stems and acapellas.
 */
export function onsetEnvelope(mono: Float32Array, sampleRate: number): Float32Array {
  const hop = Math.round(sampleRate / ENV_RATE);
  const frames = Math.floor(mono.length / hop);
  const energy = new Float32Array(frames);
  let prevSample = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    const o = f * hop;
    for (let i = 0; i < hop; i++) {
      const x = mono[o + i];
      const d = x - 0.97 * prevSample;
      prevSample = x;
      e += d * d;
    }
    energy[f] = Math.log(1e-9 + e / hop);
  }
  const env = new Float32Array(frames);
  for (let f = 1; f < frames; f++) env[f] = Math.max(0, energy[f] - energy[f - 1]);
  return env;
}

function normalise(x: Float32Array) {
  let mean = 0;
  for (const v of x) mean += v;
  mean /= x.length || 1;
  let sd = 0;
  for (const v of x) sd += (v - mean) ** 2;
  sd = Math.sqrt(sd / (x.length || 1)) || 1;
  return Float32Array.from(x, (v) => (v - mean) / sd);
}

/**
 * Find lag L (seconds) such that an event at time t in `a` appears at t + L in `b`,
 * searching ±maxLag seconds. Confidence is the peak's z-score against other lags (≥ 6 is solid).
 */
export function findOffset(a: Float32Array, b: Float32Array, maxLagSec = 30, rate = ENV_RATE) {
  const na = normalise(a);
  const nb = normalise(b);
  let n = 1;
  while (n < na.length + nb.length) n <<= 1;
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  ar.set(na);
  br.set(nb);
  fft(ar, ai);
  fft(br, bi);
  // conj(A) * B
  for (let k = 0; k < n; k++) {
    const r = ar[k] * br[k] + ai[k] * bi[k];
    const i = ar[k] * bi[k] - ai[k] * br[k];
    ar[k] = r;
    ai[k] = i;
  }
  fft(ar, ai, true);
  const maxLag = Math.min(Math.round(maxLagSec * rate), n / 2 - 1);
  let best = -Infinity;
  let bestLag = 0;
  const vals: number[] = [];
  for (let L = -maxLag; L <= maxLag; L++) {
    const v = ar[(L + n) % n];
    vals.push(v);
    if (v > best) {
      best = v;
      bestLag = L;
    }
  }
  // Parabolic interpolation for sub-frame precision
  const y0 = ar[(bestLag - 1 + n) % n];
  const y2 = ar[(bestLag + 1 + n) % n];
  const denom = y0 - 2 * best + y2;
  const frac = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
  // Confidence: z-score of peak excluding its neighbourhood
  const others = vals.filter((_, idx) => Math.abs(idx - maxLag - bestLag) > 5);
  const mean = others.reduce((s, v) => s + v, 0) / (others.length || 1);
  const sd = Math.sqrt(others.reduce((s, v) => s + (v - mean) ** 2, 0) / (others.length || 1)) || 1;
  return { offset: (bestLag + Math.max(-0.5, Math.min(0.5, frac))) / rate, confidence: (best - mean) / sd };
}

/** Estimate tempo from an onset envelope by autocorrelation (prefers 70–160 BPM). */
export function estimateBpm(env: Float32Array, rate = ENV_RATE): number {
  const x = normalise(env.length > rate * 120 ? env.subarray(0, rate * 120) : env);
  const minLag = Math.round((60 / 200) * rate);
  const maxLag = Math.round((60 / 50) * rate);
  let best = -Infinity;
  let bestLag = minLag;
  for (let L = minLag; L <= maxLag; L++) {
    let s = 0;
    for (let i = 0; i + L < x.length; i++) s += x[i] * x[i + L];
    s /= x.length - L;
    const bpm = (60 * rate) / L;
    // Gentle log-Gaussian preference around 115 BPM
    const w = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2);
    if (s * w > best) {
      best = s * w;
      bestLag = L;
    }
  }
  return Math.round(((60 * rate) / bestLag) * 10) / 10;
}

/**
 * Min/max peaks per pixel bucket on the backing timeline. A source with offset `offset`
 * plays its time s at backing time s + offset.
 */
export function computePeaks(mono: Float32Array, sampleRate: number, totalDur: number, perSec: number, offset = 0) {
  const n = Math.max(1, Math.ceil(totalDur * perSec));
  const out = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const s0 = Math.floor((p / perSec - offset) * sampleRate);
    const s1 = Math.floor(((p + 1) / perSec - offset) * sampleRate);
    let max = 0;
    for (let i = Math.max(0, s0); i < Math.min(mono.length, s1); i++) {
      const v = Math.abs(mono[i]);
      if (v > max) max = v;
    }
    out[p] = max;
  }
  return out;
}

export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const len = channels[0].length;
  const out = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) out[i] += ch[i] / channels.length;
  return out;
}

/**
 * Cut long audio into ≤ maxSec pieces at the quietest point in the last part of each piece,
 * so words are rarely cut in half.
 */
export function quietCuts(mono: Float32Array, sampleRate: number, maxSec = 28, searchSec = 8): number[] {
  const cuts = [0];
  const win = Math.round(sampleRate * 0.05);
  let start = 0;
  while (mono.length - start > maxSec * sampleRate) {
    const lo = start + Math.round((maxSec - searchSec) * sampleRate);
    const hi = start + Math.round(maxSec * sampleRate);
    let bestPos = hi;
    let bestE = Infinity;
    for (let p = lo; p + win < hi; p += win) {
      let e = 0;
      for (let i = p; i < p + win; i++) e += mono[i] * mono[i];
      if (e < bestE) {
        bestE = e;
        bestPos = p + Math.floor(win / 2);
      }
    }
    cuts.push(bestPos);
    start = bestPos;
  }
  return cuts;
}

/** Loudness in dB per 10 ms frame. */
export function rmsDb(mono: Float32Array, sampleRate: number): Float32Array {
  const hop = Math.round(sampleRate / ENV_RATE);
  const frames = Math.floor(mono.length / hop);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += mono[i] * mono[i];
    out[f] = 10 * Math.log10(1e-12 + e / hop);
  }
  return out;
}
