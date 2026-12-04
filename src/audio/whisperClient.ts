import type { RawChunk, WorkerOut } from '../workers/whisper.worker';

export const WHISPER_MODEL = 'whisper-base (word timestamps)';

export interface WhisperJob {
  promise: Promise<RawChunk[]>;
  cancel: () => void;
}

export function runWhisper(
  audio: Float32Array,
  language: string,
  onStatus: (stage: 'loading' | 'transcribing', progress: number) => void,
  onPartial: (chunks: RawChunk[]) => void,
): WhisperJob {
  const worker = new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), { type: 'module' });
  let reject: (e: Error) => void = () => {};
  const promise = new Promise<RawChunk[]>((resolve, rej) => {
    reject = rej;
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'status') onStatus(m.stage, m.progress);
      else if (m.type === 'partial') onPartial(m.chunks);
      else if (m.type === 'done') {
        resolve(m.chunks);
        worker.terminate();
      } else if (m.type === 'error') {
        rej(new Error(m.message));
        worker.terminate();
      }
    };
    worker.onerror = (e) => {
      rej(new Error(e.message || 'Analysis worker crashed'));
      worker.terminate();
    };
  });
  const copy = audio.slice(); // AudioBuffer-backed arrays can't be transferred directly
  worker.postMessage({ type: 'run', audio: copy, language }, [copy.buffer]);
  return {
    promise,
    cancel: () => {
      worker.terminate();
      reject(new Error('cancelled'));
    },
  };
}
