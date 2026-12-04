/**
 * Playback engine. The backing track (instrumental) element is the master clock; the vocal
 * guide and a recorded take are "followers" kept in sync with it. Speed changes use the media
 * element's pitch-preserving playbackRate.
 */

export interface EngineState {
  ready: boolean;
  playing: boolean;
  duration: number;
  rate: number;
  loop: { start: number; end: number } | null;
  countdown: number | null;
  guideAvailable: boolean;
  guideOn: boolean;
  guideVolume: number;
  backingVolume: number;
  takeActive: boolean;
  takeVolume: number;
}

interface Follower {
  el: HTMLAudioElement;
  gain: GainNode | null;
  offset: number; // follower time = (backing time - offset) * scale
  scale: number;
  enabled: boolean;
  volume: number;
  url: string | null;
}

type Listener = () => void;

function makeEl() {
  const el = new Audio();
  el.preload = 'auto';
  el.preservesPitch = true;
  (el as unknown as { webkitPreservesPitch: boolean }).webkitPreservesPitch = true;
  return el;
}

export class Engine {
  backing = makeEl();
  private backingGain: GainNode | null = null;
  private backingUrl: string | null = null;
  guide: Follower = { el: makeEl(), gain: null, offset: 0, scale: 1, enabled: false, volume: 0.6, url: null };
  take: Follower = { el: makeEl(), gain: null, offset: 0, scale: 1, enabled: false, volume: 1, url: null };
  ctx: AudioContext | null = null;
  private listeners = new Set<Listener>();
  private loopListeners = new Set<() => void>();
  private endListeners = new Set<() => void>();
  private raf = 0;
  private countToken = 0;
  private lastMedia = 0;
  private lastPerf = 0;
  bpm = 100;
  state: EngineState = {
    ready: false,
    playing: false,
    duration: 0,
    rate: 1,
    loop: null,
    countdown: null,
    guideAvailable: false,
    guideOn: false,
    guideVolume: 0.6,
    backingVolume: 1,
    takeActive: false,
    takeVolume: 1,
  };

  constructor() {
    this.backing.addEventListener('loadedmetadata', () => this.set({ duration: this.backing.duration, ready: true }));
    this.backing.addEventListener('ended', () => {
      this.set({ playing: false });
      this.pauseFollowers();
      this.endListeners.forEach((f) => f());
    });
    this.backing.addEventListener('pause', () => {
      if (this.state.playing && !this.backing.ended) this.set({ playing: false });
      this.pauseFollowers();
    });
    this.backing.addEventListener('seeking', () => this.syncFollowers(true));
  }

  // ---- subscription (for useSyncExternalStore) ----
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;
  onLoop(f: () => void) {
    this.loopListeners.add(f);
    return () => this.loopListeners.delete(f);
  }
  onEnded(f: () => void) {
    this.endListeners.add(f);
    return () => this.endListeners.delete(f);
  }
  private set(p: Partial<EngineState>) {
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }

  /** Smooth current time (media currentTime updates in coarse steps on some browsers). */
  get time() {
    const m = this.backing.currentTime;
    const now = performance.now();
    if (!this.state.playing || m !== this.lastMedia) {
      this.lastMedia = m;
      this.lastPerf = now;
      return m;
    }
    return m + Math.min(0.1, ((now - this.lastPerf) / 1000) * this.state.rate);
  }

  // ---- loading ----
  loadBacking(blob: Blob | null) {
    this.pause();
    if (this.backingUrl) URL.revokeObjectURL(this.backingUrl);
    this.backingUrl = blob ? URL.createObjectURL(blob) : null;
    this.set({ ready: false, duration: 0, loop: null });
    if (this.backingUrl) this.backing.src = this.backingUrl;
    else this.backing.removeAttribute('src');
    this.backing.playbackRate = this.state.rate;
  }

  private loadFollower(f: Follower, blob: Blob | null, offset: number, scale = 1) {
    if (f.url) URL.revokeObjectURL(f.url);
    f.url = blob ? URL.createObjectURL(blob) : null;
    f.offset = offset;
    f.scale = scale;
    f.el.pause();
    if (f.url) f.el.src = f.url;
    else f.el.removeAttribute('src');
  }

  loadGuide(blob: Blob | null, offset: number) {
    this.loadFollower(this.guide, blob, offset);
    this.guide.enabled = !!blob && this.state.guideOn;
    this.set({ guideAvailable: !!blob });
  }

  setGuideOffset(offset: number) {
    this.guide.offset = offset;
    this.syncFollowers(true);
  }

  setTakeOffset(offset: number) {
    this.take.offset = offset;
    this.syncFollowers(true);
  }

  /** A take recorded in real time while the backing ran at `recordedRate`. */
  loadTake(blob: Blob | null, offset: number, recordedRate = 1) {
    this.loadFollower(this.take, blob, offset, 1 / recordedRate);
    this.take.enabled = !!blob;
    this.set({ takeActive: !!blob });
  }

  // ---- audio graph ----
  /** Must be called from a user gesture (creates/resumes the AudioContext). */
  ensureCtx() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const connect = (el: HTMLAudioElement, vol: number) => {
        const src = this.ctx!.createMediaElementSource(el);
        const g = this.ctx!.createGain();
        g.gain.value = vol;
        src.connect(g).connect(this.ctx!.destination);
        return g;
      };
      this.backingGain = connect(this.backing, this.state.backingVolume);
      this.guide.gain = connect(this.guide.el, this.state.guideVolume);
      this.take.gain = connect(this.take.el, this.state.takeVolume);
      // Unlock followers for programmatic play() on iOS.
      for (const el of [this.guide.el, this.take.el])
        if (el.src) el.play().then(() => el.pause()).catch(() => {});
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  private applyVolumes() {
    const set = (g: GainNode | null, el: HTMLAudioElement, v: number) => {
      if (g) g.gain.value = v;
      else el.volume = Math.min(1, v);
    };
    set(this.backingGain, this.backing, this.state.backingVolume);
    set(this.guide.gain, this.guide.el, this.state.guideVolume);
    set(this.take.gain, this.take.el, this.state.takeVolume);
  }

  setGuide(on: boolean, volume = this.state.guideVolume) {
    this.guide.enabled = on && this.state.guideAvailable;
    this.set({ guideOn: on, guideVolume: volume });
    this.applyVolumes();
    this.syncFollowers(true);
  }
  setBackingVolume(v: number) {
    this.set({ backingVolume: v });
    this.applyVolumes();
  }
  setTakeVolume(v: number) {
    this.set({ takeVolume: v });
    this.applyVolumes();
  }

  setRate(rate: number) {
    const r = Math.max(0.5, Math.min(1, rate));
    this.backing.playbackRate = r;
    this.guide.el.playbackRate = r * this.guide.scale;
    this.take.el.playbackRate = r * this.take.scale;
    this.set({ rate: r });
  }

  setLoop(loop: { start: number; end: number } | null) {
    if (loop && loop.end - loop.start < 0.2) loop = { start: loop.start, end: loop.start + 0.2 };
    this.set({ loop });
    if (loop) {
      const t = this.backing.currentTime;
      if (t < loop.start || t > loop.end) this.seek(loop.start);
    }
  }

  // ---- transport ----
  seek(t: number) {
    const d = this.state.duration || this.backing.duration || 0;
    this.backing.currentTime = Math.max(0, d ? Math.min(d - 0.01, t) : t);
    this.lastMedia = -1;
    this.syncFollowers(true);
    this.listeners.forEach((l) => l());
  }

  click(when: number, accent: boolean) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1500 : 1000;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.5, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.08);
    o.connect(g).connect(ctx.destination);
    o.start(when);
    o.stop(when + 0.1);
  }

  /** Start playback, optionally after a count-in of `beats` clicks. Resolves when audio starts. */
  async play(countIn = 0): Promise<boolean> {
    if (!this.backing.src) return false;
    const ctx = this.ensureCtx();
    const token = ++this.countToken;
    if (this.backing.ended) this.seek(this.state.loop?.start ?? 0);
    if (countIn > 0) {
      const beat = 60 / (this.bpm || 100) / this.state.rate;
      const t0 = ctx.currentTime + 0.05;
      for (let i = 0; i < countIn; i++) this.click(t0 + i * beat, i === 0);
      for (let i = 0; i < countIn; i++) {
        if (token !== this.countToken) return false;
        this.set({ countdown: countIn - i });
        await new Promise((r) => setTimeout(r, beat * 1000));
      }
      if (token !== this.countToken) return false;
      this.set({ countdown: null });
    }
    try {
      await this.backing.play();
    } catch {
      this.set({ countdown: null });
      return false;
    }
    if (token !== this.countToken) return false;
    this.set({ playing: true });
    this.syncFollowers(true);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
    return true;
  }

  pause() {
    this.countToken++;
    this.backing.pause();
    this.pauseFollowers();
    cancelAnimationFrame(this.raf);
    this.set({ playing: false, countdown: null });
  }

  toggle(countIn = 0) {
    if (this.state.playing || this.state.countdown !== null) this.pause();
    else void this.play(countIn);
  }

  private pauseFollowers() {
    for (const f of [this.guide, this.take]) if (!f.el.paused) f.el.pause();
  }

  private tick = () => {
    if (!this.state.playing) return;
    const loop = this.state.loop;
    if (loop && this.backing.currentTime >= loop.end) {
      this.backing.currentTime = loop.start;
      this.syncFollowers(true);
      this.loopListeners.forEach((f) => f());
    } else this.syncFollowers(false);
    this.raf = requestAnimationFrame(this.tick);
  };

  private syncFollowers(hard: boolean) {
    const t = this.backing.currentTime;
    for (const f of [this.guide, this.take]) {
      const el = f.el;
      if (!f.enabled || !f.url || !this.state.playing) {
        if (!el.paused) el.pause();
        if (f.url && hard) {
          const target = (t - f.offset) * f.scale;
          if (target >= 0 && el.duration && target < el.duration) el.currentTime = target;
        }
        continue;
      }
      const target = (t - f.offset) * f.scale;
      const rate = this.state.rate * f.scale;
      if (target < 0 || (el.duration && target >= el.duration)) {
        if (!el.paused) el.pause();
        if (target < 0 && el.currentTime !== 0) el.currentTime = 0;
        continue;
      }
      if (el.paused) {
        el.currentTime = target;
        el.playbackRate = rate;
        el.play().catch(() => {});
        continue;
      }
      const drift = target - el.currentTime;
      if (hard || Math.abs(drift) > 0.2) {
        el.currentTime = target;
        el.playbackRate = rate;
      } else {
        const want = rate * (1 + Math.max(-0.04, Math.min(0.04, drift * 0.8)));
        if (Math.abs(el.playbackRate - want) > 0.002) el.playbackRate = want;
      }
    }
  }

  /** Estimated output+input latency in seconds (for aligning recordings). */
  estimatedLatency() {
    const ctx = this.ctx;
    if (!ctx) return 0.05;
    return (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + 0.02;
  }
}

export const engine = new Engine();
