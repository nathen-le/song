import { useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { lineStart } from '../lib/lines';
import { currentLineIndex, lineRange, useEngine, useStore, useTime } from '../state/store';
import { fmt, Icon, IconButton, Slider } from './ui';

export function usePlayerActions() {
  const { project, update } = useStore();
  const lines = project?.lines ?? [];
  const st = useEngine();
  const countIn = project?.settings.countIn ?? 0;
  return {
    toggle: () => engine.toggle(countIn),
    prevLine: () => {
      const i = currentLineIndex(lines, engine.time);
      const cur = lines[i];
      // Within the first second of a line, go to the previous one
      const target = cur && engine.time - lineStart(cur) > 1 ? i : i - 1;
      engine.seek(target >= 0 ? Math.max(0, lineStart(lines[target]) - 0.5) : 0);
    },
    nextLine: () => {
      const i = currentLineIndex(lines, engine.time);
      if (lines[i + 1]) engine.seek(Math.max(0, lineStart(lines[i + 1]) - 0.5));
    },
    loopLine: () => {
      if (st.loop) return engine.setLoop(null);
      const i = Math.max(0, currentLineIndex(lines, engine.time));
      const r = lineRange(lines, i, i);
      if (r) engine.setLoop(r);
    },
    setRate: (r: number) => {
      engine.setRate(r);
      if (project) update((p) => ({ settings: { ...p.settings, rate: r } }));
    },
    setGuide: (on: boolean, vol?: number) => {
      engine.setGuide(on, vol);
      if (project) update((p) => ({ settings: { ...p.settings, guideOn: on, guideVolume: vol ?? p.settings.guideVolume } }));
    },
  };
}

function Progress({ compact }: { compact?: boolean }) {
  const t = useTime();
  const { duration, loop } = useEngine();
  const bar = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? t;
  const pct = duration ? (shown / duration) * 100 : 0;
  const at = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - r.left) / r.width)) * duration;
  };
  const track = (
    <div
      ref={bar}
      className="group relative flex h-4 flex-1 cursor-pointer items-center touch-none"
      onPointerDown={(e) => {
        if (!duration) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        setDrag(at(e.clientX));
      }}
      onPointerMove={(e) => drag !== null && setDrag(at(e.clientX))}
      onPointerUp={(e) => {
        if (drag === null) return;
        engine.seek(at(e.clientX));
        setDrag(null);
      }}
    >
      <div className={`relative w-full overflow-hidden rounded-full bg-white/25 ${compact ? 'h-0.5' : 'h-1'}`}>
        {loop && duration > 0 && (
          <div className="absolute inset-y-0 bg-accent/40" style={{ left: `${(loop.start / duration) * 100}%`, width: `${((loop.end - loop.start) / duration) * 100}%` }} />
        )}
        <div className="absolute inset-y-0 left-0 rounded-full bg-white group-hover:bg-accent" style={{ width: `${pct}%` }} />
      </div>
      {!compact && <div className="absolute h-3 w-3 -translate-x-1/2 rounded-full bg-white opacity-0 shadow group-hover:opacity-100" style={{ left: `${pct}%` }} />}
    </div>
  );
  if (compact) return track;
  return (
    <div className="flex w-full items-center gap-2 text-[11px] tabular-nums text-sub">
      <span className="w-10 text-right">{fmt(shown)}</span>
      {track}
      <span className="w-10">{fmt(duration)}</span>
    </div>
  );
}

function PlayButton({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { playing, countdown, ready } = useEngine();
  const a = usePlayerActions();
  const on = playing || countdown !== null;
  return (
    <button
      aria-label={on ? 'Pause' : 'Play'}
      disabled={!ready}
      onClick={a.toggle}
      className={`flex shrink-0 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 disabled:opacity-40 ${size === 'lg' ? 'h-14 w-14 text-2xl' : 'h-9 w-9 text-lg'}`}
    >
      {on ? <Icon.pause /> : <Icon.play className="translate-x-[1px]" />}
    </button>
  );
}

export { PlayButton, Progress };

export function PlayerBar() {
  const { project, setLyricsOpen, lyricsOpen, learning } = useStore();
  const st = useEngine();
  const a = usePlayerActions();
  const [speedOpen, setSpeedOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const t = useTime();
  const lines = project?.lines ?? [];
  const cur = lines[currentLineIndex(lines, t)];

  return (
    <>
      {/* Mobile mini player */}
      <div className="md:hidden mx-2 mb-1 overflow-hidden rounded-lg bg-[#2b2b2b]">
        <div className="flex items-center gap-3 px-3 py-2">
          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setLyricsOpen(true)}>
            <Cover title={project?.title ?? ''} small />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{project?.title ?? 'No song'}</div>
              <div className="truncate text-xs text-sub">{cur?.text ?? (st.ready ? 'Tap for lyrics' : 'Add audio in Setup')}</div>
            </div>
          </button>
          <IconButton label="Loop line" active={!!st.loop} onClick={a.loopLine}>
            <Icon.loop />
          </IconButton>
          <PlayButton />
        </div>
        <div className="px-2 pb-1">
          <Progress compact />
        </div>
      </div>

      {/* Desktop player bar */}
      <div className="hidden h-[72px] grid-cols-[1fr_minmax(0,40%)_1fr] items-center gap-4 px-4 md:grid">
        <div className="flex min-w-0 items-center gap-3">
          {project && <Cover title={project.title} />}
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{project?.title ?? 'No song selected'}</div>
            <div className="truncate text-xs text-sub">
              {learning.active ? 'Learning mode' : st.takeActive ? 'Playing your take' : `${Math.round(st.rate * 100)}% speed${st.guideOn ? ' · vocal guide on' : ''}`}
            </div>
          </div>
        </div>
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-4">
            <IconButton label="Previous line" onClick={a.prevLine}>
              <Icon.prev />
            </IconButton>
            <PlayButton />
            <IconButton label="Next line" onClick={a.nextLine}>
              <Icon.next />
            </IconButton>
            <IconButton label={st.loop ? 'Stop looping' : 'Loop current line'} active={!!st.loop} onClick={a.loopLine}>
              <Icon.loop />
              {st.loop && <span className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-accent" />}
            </IconButton>
          </div>
          <Progress />
        </div>
        <div className="flex items-center justify-end gap-1">
          <div className="relative">
            <button
              onClick={() => setSpeedOpen((v) => !v)}
              className={`h-8 rounded-full px-3 text-xs font-bold tabular-nums ${st.rate < 1 ? 'text-accent' : 'text-sub hover:text-white'}`}
              title="Speed"
            >
              {Math.round(st.rate * 100)}%
            </button>
            {speedOpen && (
              <Popover onClose={() => setSpeedOpen(false)}>
                <div className="mb-2 flex justify-between text-xs font-semibold text-sub">
                  <span>Speed</span>
                  <span className="text-white">{Math.round(st.rate * 100)}%</span>
                </div>
                <Slider label="Speed" min={0.5} max={1} step={0.05} value={st.rate} onChange={a.setRate} className="w-full" />
                <div className="mt-3 flex gap-1">
                  {[0.5, 0.7, 0.85, 1].map((r) => (
                    <button key={r} onClick={() => a.setRate(r)} className={`flex-1 rounded-full py-1 text-xs font-semibold ${st.rate === r ? 'bg-accent text-black' : 'bg-white/10 hover:bg-white/20'}`}>
                      {r * 100}%
                    </button>
                  ))}
                </div>
              </Popover>
            )}
          </div>
          <div className="relative">
            <IconButton label="Vocal guide" active={st.guideOn} disabled={!st.guideAvailable} onClick={() => setGuideOpen((v) => !v)}>
              <Icon.mic />
            </IconButton>
            {guideOpen && (
              <Popover onClose={() => setGuideOpen(false)}>
                <div className="mb-3 flex items-center justify-between text-xs font-semibold">
                  <span>Original vocal guide</span>
                  <button onClick={() => a.setGuide(!st.guideOn)} className={`rounded-full px-2 py-0.5 ${st.guideOn ? 'bg-accent text-black' : 'bg-white/10'}`}>
                    {st.guideOn ? 'On' : 'Off'}
                  </button>
                </div>
                <Slider label="Guide volume" min={0} max={1} value={st.guideVolume} onChange={(v) => a.setGuide(true, v)} className="w-full" />
              </Popover>
            )}
          </div>
          <IconButton label="Full-screen lyrics" active={lyricsOpen} onClick={() => setLyricsOpen(!lyricsOpen)}>
            <Icon.lyrics />
          </IconButton>
          <div className="flex w-28 items-center gap-2">
            <Icon.volume className="shrink-0 text-sub" />
            <Slider label="Backing volume" min={0} max={1} value={st.backingVolume} onChange={(v) => engine.setBackingVolume(v)} className="w-full" />
          </div>
        </div>
      </div>
    </>
  );
}

export function Popover({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="absolute bottom-full right-0 z-50 mb-3 w-60 rounded-lg bg-raised p-4 shadow-2xl shadow-black/60">{children}</div>
    </>
  );
}

export function Cover({ title, small, large }: { title: string; small?: boolean; large?: boolean }) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) % 360;
  const size = large ? 'h-40 w-40 sm:h-48 sm:w-48 text-6xl rounded-md' : small ? 'h-10 w-10 text-lg rounded' : 'h-14 w-14 text-2xl rounded';
  return (
    <div
      className={`flex shrink-0 items-center justify-center text-white/90 shadow-lg ${size}`}
      style={{ background: `linear-gradient(135deg, hsl(${h} 55% 45%), hsl(${(h + 50) % 360} 60% 22%))` }}
    >
      <Icon.music />
    </div>
  );
}
