/** A timed word as returned by speech recognition (times in the source file's own timeline). */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
  /** Set when the timing was interpolated or looks implausible. */
  uncertain?: boolean;
  /** Index of the pasted original-lyrics line this word belongs to, if lyrics were pasted. */
  line?: number;
}

/** One sung syllable of my new lyrics. Times are on the backing-track (instrumental) timeline. */
export interface Syllable {
  id: string;
  text: string;
  /** True when this syllable starts a new word (a space is shown before it). */
  wordStart: boolean;
  start: number;
  end: number;
  timed: boolean;
  uncertain?: boolean;
}

export interface Line {
  id: string;
  /** Exactly what I typed. Never modified by the app. */
  text: string;
  syllables: Syllable[];
  /** Syllable count of the original line this was mapped onto, when it differs. */
  mismatch?: { original: number; mine: number };
  /** No original line existed to map this onto. */
  noOriginal?: boolean;
}

export type SourceKind = 'original' | 'instrumental' | 'acapella';

export interface AudioRef {
  blobKey: string;
  name: string;
  duration: number;
}

export interface Analysis {
  source: 'acapella' | 'original';
  model: string;
  createdAt: number;
  /** Raw transcription, source timeline. */
  words: TimedWord[];
  /** Transcription corrected against pasted lyrics (or same as words), source timeline. */
  corrected: TimedWord[];
  usedLyrics: boolean;
  segmentation: 'pasted-lines' | 'my-lines';
}

export interface Project {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  audio: Partial<Record<SourceKind, AudioRef>>;
  originalLyrics: string;
  newLyrics: string;
  /** Seconds to add to a source's time to land on the backing-track timeline. */
  offsets: { original: number; acapella: number };
  offsetConfidence?: { original?: number; acapella?: number };
  bpm?: number;
  lines: Line[];
  analysis?: Analysis;
  settings: PracticeSettings;
}

export interface PracticeSettings {
  rate: number;
  countIn: number; // beats, 0 = off
  guideOn: boolean;
  guideVolume: number;
  backingVolume: number;
  takeVolume: number;
  latencyMs: number;
  language: string;
}

export interface Take {
  id: string;
  projectId: string;
  blobKey: string;
  createdAt: number;
  /** Backing-track time when backing playback started. */
  startAt: number;
  /** Seconds into the recording when backing playback started. */
  lead: number;
  /** Estimated round-trip audio latency at record time (seconds). */
  latency: number;
  rate: number;
  duration: number;
  mimeType: string;
}

export const DEFAULT_SETTINGS: PracticeSettings = {
  rate: 1,
  countIn: 4,
  guideOn: false,
  guideVolume: 0.6,
  backingVolume: 1,
  takeVolume: 1,
  latencyMs: 0,
  language: 'english',
};
