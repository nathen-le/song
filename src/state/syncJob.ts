import { to16kMono } from '../audio/analysis';
import { runWhisper, WHISPER_MODEL, type WhisperJob } from '../audio/whisperClient';
import { cleanWords, snapToVocal, syncLyrics } from '../lib/align';
import { rmsDb } from '../lib/dsp';
import type { Project, TimedWord } from '../lib/types';

export interface JobState {
  projectId: string | null;
  stage: 'idle' | 'preparing' | 'loading' | 'transcribing' | 'done' | 'error';
  progress: number;
  startedAt: number;
  error?: string;
  heard: string;
}

let state: JobState = { projectId: null, stage: 'idle', progress: 0, startedAt: 0, heard: '' };
const listeners = new Set<() => void>();
let job: WhisperJob | null = null;

const set = (p: Partial<JobState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};

export const syncJob = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => state,
  running: () => ['preparing', 'loading', 'transcribing'].includes(state.stage),
  reset() {
    set({ projectId: null, stage: 'idle', progress: 0, error: undefined, heard: '' });
  },
  cancel() {
    job?.cancel();
    job = null;
    set({ stage: 'idle', progress: 0 });
  },

  /** Transcribe the acapella (or original), then map the lyrics. `apply` receives the project patch. */
  async start(p: Project, apply: (id: string, patch: (cur: Project) => Partial<Project>) => void) {
    if (syncJob.running()) return;
    const source = p.audio.acapella ? 'acapella' : 'original';
    const ref = p.audio[source];
    if (!ref) return;
    set({ projectId: p.id, stage: 'preparing', progress: 0, startedAt: Date.now(), error: undefined, heard: '' });
    try {
      const pcm = await to16kMono(ref.blobKey);
      if (state.stage === 'idle') return; // cancelled while decoding
      job = runWhisper(
        pcm,
        p.settings.language,
        (stage, progress) => set({ stage, progress }),
        (chunks) => set({ heard: (state.heard + chunks.map((c) => c.text).join('')).slice(-400) }),
      );
      const chunks = await job.promise;
      job = null;
      let words: TimedWord[] = cleanWords(chunks);
      // A clean acapella lets us tighten phrase starts/ends to the actual voice.
      if (source === 'acapella') words = snapToVocal(words, rmsDb(pcm, 16000));
      if (!words.length) throw new Error('No sung words were recognised. Try uploading an acapella, or sync manually.');
      apply(p.id, (cur) => {
        const res = syncLyrics(words, cur.originalLyrics, cur.newLyrics, cur.offsets[source]);
        return {
          lines: res.lines,
          analysis: {
            source,
            model: WHISPER_MODEL,
            createdAt: Date.now(),
            words,
            corrected: res.corrected,
            usedLyrics: cur.originalLyrics.trim().length > 0,
            segmentation: res.segmentation,
          },
        };
      });
      set({ stage: 'done', progress: 1 });
    } catch (e) {
      job = null;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === 'cancelled') return;
      set({ stage: 'error', error: msg });
    }
  },
};

/** Re-map current lyrics onto a saved analysis (no re-transcription). */
export function remap(p: Project) {
  const a = p.analysis!;
  return syncLyrics(a.words, p.originalLyrics, p.newLyrics, p.offsets[a.source]);
}
