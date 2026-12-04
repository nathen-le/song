/** Microphone recording with MediaRecorder. Processing is off so singing isn't squashed. */
export class Recorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  mimeType = '';

  static supported() {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  async open() {
    if (this.stream) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  }

  inputLatency() {
    const s = this.stream?.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
    return s?.latency ?? 0;
  }

  /** Resolves once the recorder has actually started capturing. */
  async start(): Promise<void> {
    await this.open();
    const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
    this.mimeType = types.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
    this.rec = new MediaRecorder(this.stream!, this.mimeType ? { mimeType: this.mimeType } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    await new Promise<void>((resolve, reject) => {
      this.rec!.onstart = () => resolve();
      this.rec!.onerror = () => reject(new Error('Recording failed'));
      this.rec!.start(250);
    });
  }

  get recording() {
    return this.rec?.state === 'recording';
  }

  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      const rec = this.rec;
      if (!rec || rec.state === 'inactive') return resolve(new Blob());
      rec.onstop = () => resolve(new Blob(this.chunks, { type: rec.mimeType || this.mimeType || 'audio/webm' }));
      rec.stop();
    });
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
