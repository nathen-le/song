/// <reference lib="webworker" />
import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { quietCuts } from '../lib/dsp';

env.allowLocalModels = false;

export const MODEL = 'onnx-community/whisper-base_timestamped';

export type WorkerIn = { type: 'run'; audio: Float32Array; language: string };
export type RawChunk = { text: string; timestamp: [number, number | null] };
export type WorkerOut =
  | { type: 'status'; stage: 'loading' | 'transcribing'; progress: number }
  | { type: 'partial'; chunks: RawChunk[] }
  | { type: 'done'; chunks: RawChunk[] }
  | { type: 'error'; message: string };

const post = (m: WorkerOut) => (self as DedicatedWorkerGlobalScope).postMessage(m);

let asrP: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load() {
  if (!asrP) {
    const files = new Map<string, { loaded: number; total: number }>();
    asrP = pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status === 'progress' && p.file && p.total) {
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
          let l = 0;
          let t = 0;
          files.forEach((f) => {
            l += f.loaded;
            t += f.total;
          });
          post({ type: 'status', stage: 'loading', progress: t ? l / t : 0 });
        }
      },
    }) as Promise<AutomaticSpeechRecognitionPipeline>;
    asrP.catch(() => (asrP = null));
  }
  return asrP;
}

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  if (e.data.type !== 'run') return;
  const { audio, language } = e.data;
  try {
    post({ type: 'status', stage: 'loading', progress: 0 });
    const asr = await load();
    const SR = 16000;
    const cuts = quietCuts(audio, SR, 28, 8);
    const all: RawChunk[] = [];
    for (let i = 0; i < cuts.length; i++) {
      post({ type: 'status', stage: 'transcribing', progress: i / cuts.length });
      const s = cuts[i];
      const e2 = i + 1 < cuts.length ? cuts[i + 1] : audio.length;
      const seg = audio.subarray(s, e2);
      // Skip near-silent pieces (Whisper tends to hallucinate on silence).
      let energy = 0;
      for (let k = 0; k < seg.length; k += 4) energy += seg[k] * seg[k];
      if (energy / (seg.length / 4) < 1e-6) continue;
      const out = (await asr(seg, {
        return_timestamps: 'word',
        ...(language && language !== 'auto' ? { language } : {}),
        task: 'transcribe',
      })) as { chunks?: RawChunk[] };
      const off = s / SR;
      const chunks = (out.chunks ?? []).map((c) => ({
        text: c.text,
        timestamp: [c.timestamp[0] + off, c.timestamp[1] === null ? null : c.timestamp[1] + off] as [number, number | null],
      }));
      all.push(...chunks);
      post({ type: 'partial', chunks });
    }
    post({ type: 'status', stage: 'transcribing', progress: 1 });
    post({ type: 'done', chunks: all });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
