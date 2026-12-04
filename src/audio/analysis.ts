import { getBlob, getCache, setCache } from '../lib/db';
import { estimateBpm, findOffset, mixToMono, onsetEnvelope } from '../lib/dsp';
import type { Project } from '../lib/types';

let decodeCtx: AudioContext | null = null;

export async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  decodeCtx ??= new AudioContext();
  const data = await blob.arrayBuffer();
  return await decodeCtx.decodeAudioData(data);
}

export async function decodeKey(key: string) {
  const blob = await getBlob(key);
  if (!blob) throw new Error('Audio file missing from storage');
  return decodeBlob(blob);
}

function monoOf(buf: AudioBuffer) {
  return mixToMono(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)));
}

export const PEAKS_PER_SEC = 200;

interface Cached {
  env: Float32Array;
  peaks: Float32Array;
  duration: number;
}

/** Envelope + waveform peaks for a stored file, computed once and cached in IndexedDB. */
export async function getAudioFeatures(key: string): Promise<Cached> {
  const hit = await getCache<Cached>(`env:${key}`);
  if (hit) return hit;
  const buf = await decodeKey(key);
  const mono = monoOf(buf);
  const env = onsetEnvelope(mono, buf.sampleRate);
  const n = Math.ceil(buf.duration * PEAKS_PER_SEC);
  const peaks = new Float32Array(n);
  const per = buf.sampleRate / PEAKS_PER_SEC;
  for (let p = 0; p < n; p++) {
    let max = 0;
    const end = Math.min(mono.length, Math.floor((p + 1) * per));
    for (let i = Math.floor(p * per); i < end; i++) {
      const v = mono[i] < 0 ? -mono[i] : mono[i];
      if (v > max) max = v;
    }
    peaks[p] = max;
  }
  const out = { env, peaks, duration: buf.duration };
  await setCache(`env:${key}`, out);
  return out;
}

/** Peaks of a source shifted onto the backing timeline. */
export function shiftPeaks(peaks: Float32Array, offset: number, totalDur: number) {
  const n = Math.ceil(totalDur * PEAKS_PER_SEC);
  const out = new Float32Array(n);
  const shift = Math.round(offset * PEAKS_PER_SEC);
  for (let p = 0; p < n; p++) {
    const s = p - shift;
    if (s >= 0 && s < peaks.length) out[p] = peaks[s];
  }
  return out;
}

export interface OffsetResult {
  original: number;
  acapella: number;
  confidence: { original?: number; acapella?: number };
  bpm?: number;
}

/**
 * Detect how the original and acapella line up with the instrumental.
 * original→instrumental by correlating mix vs instrumental; acapella→original by correlating
 * acapella vs mix, then chaining.
 */
export async function detectOffsets(p: Project): Promise<OffsetResult> {
  const res: OffsetResult = { original: p.offsets.original, acapella: p.offsets.acapella, confidence: {} };
  const inst = p.audio.instrumental;
  const orig = p.audio.original;
  const aca = p.audio.acapella;
  const instF = inst ? await getAudioFeatures(inst.blobKey) : null;
  const origF = orig ? await getAudioFeatures(orig.blobKey) : null;
  if (instF) res.bpm = estimateBpm(instF.env);
  else if (origF) res.bpm = estimateBpm(origF.env);
  if (instF && origF) {
    const r = findOffset(origF.env, instF.env, 45);
    res.original = r.offset;
    res.confidence.original = r.confidence;
  } else res.original = 0;
  if (aca) {
    const acaF = await getAudioFeatures(aca.blobKey);
    if (origF) {
      const r = findOffset(acaF.env, origF.env, 45);
      res.acapella = r.offset + res.original;
      res.confidence.acapella = r.confidence;
    } else if (instF) {
      res.acapella = 0;
    }
  }
  return res;
}

/** Mono 16 kHz Float32 for Whisper. */
export async function to16kMono(key: string): Promise<Float32Array> {
  const buf = await decodeKey(key);
  const len = Math.ceil(buf.duration * 16000);
  const off = new OfflineAudioContext(1, len, 16000);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return out.getChannelData(0);
}
