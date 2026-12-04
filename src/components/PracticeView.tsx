import { useCallback, useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { Recorder } from '../audio/recorder';
import { deleteTake, getBlob, listTakes, putBlob, saveTake, uid } from '../lib/db';
import type { Take } from '../lib/types';
import { currentLineIndex, LEARN_STAGES, lineRange, useEngine, useStore, useTime } from '../state/store';
import { FocusLyrics } from './LyricsView';
import { PlayButton, Progress, usePlayerActions } from './PlayerBar';
import { Button, Card, fmt, Icon, IconButton, Pill, Slider, Toggle } from './ui';

function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={String(o.v)}
          onClick={() => onChange(o.v)}
          className={`h-8 rounded-full px-3 text-xs font-semibold transition ${value === o.v ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SpeedCard() {
  const { project, update } = useStore();
  const st = useEngine();
  const a = usePlayerActions();
  if (!project) return null;
  return (
    <Card title="Speed & count-in">
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="text-sub">Speed (pitch stays the same)</span>
        <span className="font-bold tabular-nums">{Math.round(st.rate * 100)}%</span>
      </div>
      <Slider label="Speed" min={0.5} max={1} step={0.05} value={st.rate} onChange={a.setRate} className="mb-3 w-full" />
      <Segmented value={st.rate} onChange={a.setRate} options={[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((r) => ({ v: r, label: `${r * 100}%` }))} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-sub">Count-in before playing</span>
        <Segmented
          value={project.settings.countIn}
          onChange={(v) => update((p) => ({ settings: { ...p.settings, countIn: v } }))}
          options={[
            { v: 0, label: 'Off' },
            { v: 2, label: '2 beats' },
            { v: 4, label: '4 beats' },
          ]}
        />
      </div>
      <label className="mt-3 flex items-center justify-between gap-3 text-sm text-sub">
        Tempo for clicks
        <span className="flex items-center gap-2">
          <input
            type="number"
            min={40}
            max={240}
            value={Math.round(project.bpm ?? 100)}
            onChange={(e) => update({ bpm: Math.max(40, Math.min(240, Number(e.target.value) || 100)) })}
            className="h-8 w-20 px-2 text-sm tabular-nums"
          />
          BPM
        </span>
      </label>
    </Card>
  );
}

function LoopCard() {
  const { project } = useStore();
  const st = useEngine();
  const t = useTime();
  const lines = project?.lines ?? [];
  const ci = Math.max(0, currentLineIndex(lines, t));
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(Math.min(3, Math.max(0, lines.length - 1)));
  if (!lines.length) return null;
  const loopLines = (a: number, b: number) => {
    const r = lineRange(lines, a, b);
    if (r) engine.setLoop(r);
  };
  return (
    <Card title="Loop" action={st.loop ? <Pill tone="green">{`${fmt(st.loop.start)}–${fmt(st.loop.end)}`}</Pill> : null}>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={st.loop ? 'secondary' : 'primary'} onClick={() => loopLines(ci, ci)}>
          <Icon.loop /> This line
        </Button>
        <Button size="sm" onClick={() => loopLines(ci, Math.min(lines.length - 1, ci + 1))}>
          This + next
        </Button>
        {st.loop && (
          <Button size="sm" variant="ghost" onClick={() => engine.setLoop(null)}>
            Stop looping
          </Button>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-sub">
        Section from
        <select value={from} onChange={(e) => setFrom(Number(e.target.value))} className="h-8 max-w-[9rem] px-2 text-xs">
          {lines.map((l, i) => (
            <option key={l.id} value={i}>
              {i + 1}. {l.text.slice(0, 24)}
            </option>
          ))}
        </select>
        to
        <select value={to} onChange={(e) => setTo(Number(e.target.value))} className="h-8 max-w-[9rem] px-2 text-xs">
          {lines.map((l, i) => (
            <option key={l.id} value={i}>
              {i + 1}. {l.text.slice(0, 24)}
            </option>
          ))}
        </select>
        <Button size="sm" onClick={() => loopLines(from, to)}>
          Loop section
        </Button>
      </div>
    </Card>
  );
}

function MixCard() {
  const { project, update } = useStore();
  const st = useEngine();
  const a = usePlayerActions();
  if (!project) return null;
  return (
    <Card title="Vocal guide & mix">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">Original vocal guide</div>
          <div className="text-xs text-sub">{st.guideAvailable ? 'Plays the original vocal in sync with the instrumental' : 'Upload an acapella or the original song to use the guide'}</div>
        </div>
        <Toggle on={st.guideOn} onChange={(v) => a.setGuide(v)} label="Vocal guide" />
      </div>
      <div className="mt-4 grid grid-cols-[6rem_1fr] items-center gap-x-3 gap-y-4 text-sm text-sub">
        <span>Guide</span>
        <Slider label="Guide volume" min={0} max={1} value={st.guideVolume} onChange={(v) => a.setGuide(st.guideOn || v > 0, v)} />
        <span>Instrumental</span>
        <Slider
          label="Instrumental volume"
          min={0}
          max={1}
          value={st.backingVolume}
          onChange={(v) => {
            engine.setBackingVolume(v);
            update((p) => ({ settings: { ...p.settings, backingVolume: v } }));
          }}
        />
      </div>
    </Card>
  );
}

function LearningCard() {
  const { project, learning, setLearning } = useStore();
  const st = useEngine();
  if (!project) return null;
  const start = () => {
    setLearning({ active: true, stage: 0, pass: 0, passesPerStage: learning.passesPerStage });
    engine.pause();
    engine.setRate(LEARN_STAGES[0].rate);
    engine.seek(st.loop?.start ?? 0);
    void engine.play(project.settings.countIn);
  };
  return (
    <Card
      title="Learning mode"
      action={
        learning.active ? (
          <Button size="sm" onClick={() => setLearning((l) => ({ ...l, active: false }))}>
            Stop
          </Button>
        ) : null
      }
    >
      <p className="mb-3 text-sm text-sub">
        Practise {st.loop ? 'the looped section' : 'the whole song'} slowly, then at full speed, then with more and more of the lyrics hidden.
      </p>
      <ol className="mb-4 flex flex-wrap gap-1">
        {LEARN_STAGES.map((s, i) => (
          <li key={s.label}>
            <button
              onClick={() => learning.active && setLearning((l) => ({ ...l, stage: i, pass: 0 }))}
              className={`flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold ${
                learning.active && learning.stage === i ? 'bg-accent text-black' : learning.active && i < learning.stage ? 'bg-accent/20 text-accent' : 'bg-white/10 text-sub'
              }`}
            >
              {learning.active && i < learning.stage && <Icon.check />}
              {s.label}
            </button>
          </li>
        ))}
      </ol>
      {learning.active ? (
        <p className="text-sm">
          Pass {learning.pass + 1} of {learning.passesPerStage} · {LEARN_STAGES[learning.stage].label}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={start} disabled={!st.ready || !project.lines.length}>
            <Icon.school /> Start learning
          </Button>
          <label className="flex items-center gap-2 text-xs text-sub">
            Passes per step
            <select value={learning.passesPerStage} onChange={(e) => setLearning((l) => ({ ...l, passesPerStage: Number(e.target.value) }))} className="h-8 px-2 text-xs">
              {[1, 2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
      )}
    </Card>
  );
}

const recorder = new Recorder();

function RecordCard() {
  const { project, update } = useStore();
  const st = useEngine();
  const [takes, setTakes] = useState<Take[]>([]);
  const [recording, setRecording] = useState(false);
  const [playingTake, setPlayingTake] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rec = useRef<{ recStart: number; playStart: number; t0: number; latency: number } | null>(null);
  const pid = project?.id;

  useEffect(() => {
    if (pid) listTakes(pid).then(setTakes);
  }, [pid]);

  const stop = useCallback(async () => {
    const r = rec.current;
    if (!r || !project) return;
    rec.current = null;
    engine.pause();
    const blob = await recorder.stop();
    setRecording(false);
    if (!blob.size) return;
    const take: Take = {
      id: uid(),
      projectId: project.id,
      blobKey: await putBlob(blob),
      createdAt: Date.now(),
      startAt: r.t0,
      lead: Math.max(0, (r.playStart - r.recStart) / 1000),
      latency: r.latency,
      rate: engine.state.rate,
      duration: (performance.now() - r.recStart) / 1000,
      mimeType: blob.type,
    };
    await saveTake(take);
    setTakes((t) => [take, ...t]);
  }, [project]);

  // Stop recording at the end of the loop or song
  useEffect(() => {
    if (!recording) return;
    const a = engine.onLoop(() => void stop());
    const b = engine.onEnded(() => void stop());
    return () => {
      a();
      b();
    };
  }, [recording, stop]);

  useEffect(() => () => void (rec.current && stop()), [stop]);

  if (!project) return null;

  const start = async () => {
    setErr(null);
    stopTake();
    try {
      engine.ensureCtx();
      await recorder.start();
    } catch (e) {
      setErr(e instanceof Error && e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in your browser’s site settings.' : 'Could not start the microphone.');
      return;
    }
    const recStart = performance.now();
    const t0 = st.loop ? st.loop.start : engine.time;
    engine.seek(t0);
    setRecording(true);
    const latency = engine.estimatedLatency() + recorder.inputLatency();
    rec.current = { recStart, playStart: 0, t0, latency };
    const ok = await engine.play(project.settings.countIn);
    if (!ok || !rec.current) {
      await recorder.stop();
      rec.current = null;
      setRecording(false);
      return;
    }
    rec.current.playStart = performance.now();
    rec.current.t0 = engine.backing.currentTime;
  };

  const takeOffset = (t: Take) => t.startAt - (t.lead + t.latency + project.settings.latencyMs / 1000) * t.rate;

  const playTake = async (t: Take) => {
    const blob = await getBlob(t.blobKey);
    if (!blob) return;
    engine.pause();
    engine.setLoop(null);
    engine.setRate(t.rate);
    engine.loadTake(blob, takeOffset(t), t.rate);
    engine.seek(Math.max(0, t.startAt - 0.3));
    setPlayingTake(t.id);
    void engine.play(0);
  };

  function stopTake() {
    if (!engine.state.takeActive) return;
    engine.pause();
    engine.loadTake(null, 0);
    engine.setRate(project!.settings.rate);
    setPlayingTake(null);
  }

  const remove = async (t: Take) => {
    if (!confirm('Delete this take?')) return;
    if (playingTake === t.id) stopTake();
    await deleteTake(t);
    setTakes((ts) => ts.filter((x) => x.id !== t.id));
  };

  const download = async (t: Take, i: number) => {
    const blob = await getBlob(t.blobKey);
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${project.title} - take ${takes.length - i}.${t.mimeType.includes('mp4') ? 'm4a' : t.mimeType.includes('ogg') ? 'ogg' : 'webm'}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <Card title="Record yourself" action={recording ? <Pill tone="red">● Recording</Pill> : null}>
      {!Recorder.supported() ? (
        <p className="text-sm text-sub">Recording isn’t supported in this browser.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-sub">
            Records from {st.loop ? 'the start of the loop (one pass)' : 'the current position'} while the instrumental plays. Use headphones so the mic only hears you.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {recording ? (
              <Button variant="danger" onClick={() => void stop()}>
                <span className="h-3 w-3 rounded-sm bg-red-400" /> Stop recording
              </Button>
            ) : (
              <Button variant="primary" onClick={() => void start()} disabled={!st.ready} className="!bg-red-500 !text-white hover:!bg-red-400">
                <span className="h-3 w-3 rounded-full bg-white" /> Record
              </Button>
            )}
            {st.takeActive && (
              <Button size="sm" onClick={stopTake}>
                Back to practice
              </Button>
            )}
          </div>
          {err && <p className="mt-3 text-sm text-red-300">{err}</p>}
        </>
      )}
      {takes.length > 0 && (
        <>
          <ul className="mt-4 divide-y divide-white/5">
            {takes.map((t, i) => (
              <li key={t.id} className="flex items-center gap-2 py-2">
                <IconButton label={playingTake === t.id && st.playing ? 'Pause take' : 'Play take over instrumental'} active={playingTake === t.id} onClick={() => (playingTake === t.id && st.playing ? engine.pause() : playingTake === t.id ? void engine.play(0) : void playTake(t))}>
                  {playingTake === t.id && st.playing ? <Icon.pause /> : <Icon.play />}
                </IconButton>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">Take {takes.length - i}</div>
                  <div className="text-xs text-sub">
                    from {fmt(t.startAt)} · {fmt(t.duration)} long{t.rate < 1 ? ` · ${Math.round(t.rate * 100)}%` : ''} · {new Date(t.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </div>
                </div>
                <IconButton label="Download take" onClick={() => void download(t, i)}>
                  <Icon.download />
                </IconButton>
                <IconButton label="Delete take" onClick={() => void remove(t)}>
                  <Icon.trash />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-[6rem_1fr_auto] items-center gap-3 text-xs text-sub">
            <span>Your volume</span>
            <Slider
              label="Take volume"
              min={0}
              max={1.5}
              value={st.takeVolume}
              onChange={(v) => {
                engine.setTakeVolume(v);
                update((p) => ({ settings: { ...p.settings, takeVolume: v } }));
              }}
            />
            <span />
            <span>Timing fix</span>
            <Slider
              label="Recording timing adjustment"
              min={-250}
              max={250}
              step={5}
              value={project.settings.latencyMs}
              onChange={(v) => {
                update((p) => ({ settings: { ...p.settings, latencyMs: v } }));
                const t = takes.find((x) => x.id === playingTake);
                if (t) engine.setTakeOffset(t.startAt - (t.lead + t.latency + v / 1000) * t.rate);
              }}
            />
            <span className="w-14 text-right tabular-nums">{project.settings.latencyMs} ms</span>
          </div>
          <p className="mt-1 text-[11px] text-dim">If your voice sounds late against the instrumental, move timing fix right; if early, left.</p>
        </>
      )}
    </Card>
  );
}

export function PracticeView() {
  const { project, learning, setView, sources } = useStore();
  const st = useEngine();
  if (!project) return null;
  const hide = learning.active ? LEARN_STAGES[learning.stage].hide : 0;
  const unsynced = project.lines.length > 0 && project.lines.every((l) => l.syllables.every((s) => !s.timed));
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <section className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#1f4d34] via-[#16301f] to-card p-5 sm:p-8">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h1 className="mr-auto truncate text-lg font-bold">{project.title}</h1>
          {learning.active && <Pill tone="green">Learning · {LEARN_STAGES[learning.stage].label}</Pill>}
          {st.loop && <Pill tone="green">Looping</Pill>}
          {st.takeActive && <Pill tone="amber">Playing your take</Pill>}
        </div>
        {!sources.backing ? (
          <div className="py-10 text-center">
            <p className="mb-4 text-sub">Add the instrumental (or the original song) to start practising.</p>
            <Button variant="primary" onClick={() => setView('setup')}>
              Go to Setup
            </Button>
          </div>
        ) : (
          <>
            {unsynced && (
              <p className="mb-3 rounded-lg bg-black/30 px-3 py-2 text-sm text-amber-200">
                Lyrics aren’t synced yet.{' '}
                <button className="font-semibold underline" onClick={() => setView('edit')}>
                  Sync them
                </button>{' '}
                to see the karaoke highlight.
              </p>
            )}
            <FocusLyrics lines={project.lines} hide={hide} />
            <div className="mt-6 flex items-center gap-4">
              <PlayButton size="lg" />
              <div className="flex-1">
                <Progress />
              </div>
            </div>
          </>
        )}
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <SpeedCard />
        <LoopCard />
        <LearningCard />
        <MixCard />
        <div className="lg:col-span-2">
          <RecordCard />
        </div>
      </div>
    </div>
  );
}

/** Advances learning-mode stages as passes complete. Mounted once at the app root. */
export function LearningDriver() {
  const { learning, setLearning, project } = useStore();
  const countIn = project?.settings.countIn ?? 0;
  const baseRate = project?.settings.rate ?? 1;

  useEffect(() => {
    if (learning.active) engine.setRate(LEARN_STAGES[learning.stage].rate);
  }, [learning.active, learning.stage]);

  useEffect(() => {
    if (!learning.active) {
      engine.setRate(baseRate);
      return;
    }
    const pass = () =>
      setLearning((l) => {
        let p = l.pass + 1;
        let s = l.stage;
        if (p >= l.passesPerStage && s < LEARN_STAGES.length - 1) {
          s++;
          p = 0;
        }
        return { ...l, pass: Math.min(p, l.passesPerStage - 1), stage: s };
      });
    const a = engine.onLoop(pass);
    const b = engine.onEnded(() => {
      pass();
      engine.seek(0);
      setTimeout(() => void engine.play(countIn), 800);
    });
    return () => {
      a();
      b();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [learning.active]);
  return null;
}
