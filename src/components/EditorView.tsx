import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { getAudioFeatures, shiftPeaks } from '../audio/analysis';
import { flatten, mergeSyllables, moveSyllables, shiftAll, splitSyllable } from '../lib/editOps';
import { lineStart } from '../lib/lines';
import type { Line } from '../lib/types';
import { currentLineIndex, useEngine, useStore } from '../state/store';
import { TapSync } from './TapSync';
import { Timeline } from './Timeline';
import { Button, Card, fmt, Icon, IconButton, Pill, Slider } from './ui';

export function EditorView() {
  const { project, setLines, undo, redo, canUndo, canRedo, sources, setView } = useStore();
  const st = useEngine();
  const [draft, setDraft] = useState<Line[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pps, setPps] = useState(140);
  const [waveSrc, setWaveSrc] = useState<'guide' | 'backing'>('guide');
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [tapping, setTapping] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [showTap, setShowTap] = useState(() => !project?.lines.some((l) => l.syllables.some((s) => s.timed)));
  const scrollRef = useRef<HTMLDivElement>(null);
  const lines = draft ?? project?.lines ?? [];
  const duration = st.duration || (sources.backing ? project?.audio[sources.backing]?.duration ?? 0 : 0);

  // Waveform peaks on the backing timeline
  const src = waveSrc === 'guide' && sources.guide ? sources.guide : sources.backing;
  const key = src ? project?.audio[src]?.blobKey : undefined;
  const offset = src === 'acapella' || (src === 'original' && sources.backing === 'instrumental') ? project!.offsets[src as 'acapella' | 'original'] : 0;
  useEffect(() => {
    let cancel = false;
    setPeaks(null);
    if (!key || !duration) return;
    getAudioFeatures(key)
      .then((f) => !cancel && setPeaks(shiftPeaks(f.peaks, offset, duration)))
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [key, offset, duration]);

  // Jump to a line flagged in Setup
  useEffect(() => {
    const id = localStorage.getItem('editorFocusLine');
    if (!id || !project) return;
    localStorage.removeItem('editorFocusLine');
    const l = project.lines.find((x) => x.id === id);
    if (l) focusLine(l);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  const commit = useCallback((next: Line[]) => setLines(next), [setLines]);

  const focusLine = (l: Line) => {
    setSel(new Set(l.syllables.map((s) => s.id)));
    engine.seek(Math.max(0, lineStart(l) - 0.5));
    requestAnimationFrame(() => {
      const sc = scrollRef.current;
      if (sc) sc.scrollLeft = Math.max(0, lineStart(l) * pps - sc.clientWidth * 0.15);
    });
  };

  const selRange = useMemo(() => {
    const ss = flatten(lines).filter((f) => sel.has(f.s.id));
    if (!ss.length) return null;
    return { start: Math.min(...ss.map((f) => f.s.start)), end: Math.max(...ss.map((f) => f.s.end)), items: ss };
  }, [lines, sel]);
  const single = selRange?.items.length === 1 ? selRange.items[0].s : null;

  const nudge = (dt: number) => {
    if (!project) return;
    if (sel.size) setLines(moveSyllables(project.lines, sel, dt, duration));
  };
  const merge = () => {
    if (!project || !sel.size) return;
    const next = mergeSyllables(project.lines, sel);
    setLines(next);
    const first = selRange!.items[0];
    const keep = next[first.li].syllables[Math.min(first.si, next[first.li].syllables.length - 1)];
    setSel(new Set(keep ? [keep.id] : []));
  };

  const zoomTo = (v: number) => {
    const sc = scrollRef.current;
    const minPps = sc && duration ? Math.max(8, sc.clientWidth / duration) : 8;
    const n = Math.max(minPps, Math.min(600, v));
    // Keep the playhead in the same place on screen
    if (sc) {
      const t = engine.time;
      const screenX = t * pps - sc.scrollLeft;
      requestAnimationFrame(() => (sc.scrollLeft = t * n - screenX));
    }
    setPps(n);
  };

  // Keyboard shortcuts (tap-sync takes over the keyboard while active)
  useEffect(() => {
    if (tapping) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.code === 'Space') {
        e.preventDefault();
        engine.toggle(0);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!sel.size) return;
        e.preventDefault();
        nudge((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.05 : 0.01));
      } else if (e.key === 'm' && !mod) merge();
      else if (e.key === 's' && !mod && single) setSplitOpen(true);
      else if (e.key === 'Escape') setSel(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!project) return null;
  if (!project.lines.length)
    return (
      <div className="p-6">
        <Card title="Sync">
          <p className="mb-4 text-sm text-sub">Add your lyrics in Setup first, one bar per line.</p>
          <Button variant="primary" onClick={() => setView('setup')}>
            Go to Setup
          </Button>
        </Card>
      </div>
    );

  const ci = currentLineIndex(lines, engine.time);
  const flaggedCount = lines.filter((l) => l.mismatch || l.noOriginal || l.syllables.some((s) => s.uncertain)).length;

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Sync & edit</h1>
        <div className="flex items-center gap-2">
          {flaggedCount > 0 && <Pill tone="amber">{flaggedCount} {flaggedCount === 1 ? 'line' : 'lines'} to check</Pill>}
          <Button size="sm" variant={showTap ? 'primary' : 'secondary'} onClick={() => setShowTap((v) => !v)} disabled={tapping}>
            <Icon.tap /> Tap to sync
          </Button>
        </div>
      </div>

      {showTap && (
        <TapSync
          lines={project.lines}
          onDraft={setDraft}
          onCommit={commit}
          onActive={(a) => {
            setTapping(a);
            setSel(new Set());
          }}
        />
      )}

      <div className="rounded-xl bg-card p-3 sm:p-4">
        {/* Toolbar */}
        <div className="mb-3 flex flex-wrap items-center gap-1">
          <button
            aria-label={st.playing ? 'Pause' : 'Play'}
            onClick={() => engine.toggle(0)}
            className="mr-1 flex h-9 w-9 items-center justify-center rounded-full bg-white text-black hover:scale-105"
          >
            {st.playing ? <Icon.pause /> : <Icon.play />}
          </button>
          <IconButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo || tapping}>
            <Icon.undo />
          </IconButton>
          <IconButton label="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!canRedo || tapping}>
            <Icon.redo />
          </IconButton>
          <span className="mx-1 h-6 w-px bg-white/10" />
          <div className="relative">
            <IconButton label="Split syllable (S)" disabled={!single || Array.from(single.text).length < 2} onClick={() => setSplitOpen((v) => !v)}>
              <Icon.scissors />
            </IconButton>
            {splitOpen && single && (
              <SplitPicker
                text={single.text}
                onPick={(at) => {
                  setLines(splitSyllable(project.lines, single.id, at));
                  setSplitOpen(false);
                }}
                onClose={() => setSplitOpen(false)}
              />
            )}
          </div>
          <IconButton label="Merge with next (M)" disabled={!sel.size} onClick={merge}>
            <Icon.merge />
          </IconButton>
          <span className="mx-1 h-6 w-px bg-white/10" />
          {[-0.05, -0.01, 0.01, 0.05].map((d) => (
            <button
              key={d}
              disabled={tapping}
              title={sel.size ? 'Nudge selection' : 'Shift all lyrics'}
              onClick={() => (sel.size ? nudge(d) : setLines(shiftAll(project.lines, d)))}
              className="h-8 rounded-full bg-white/10 px-2.5 text-xs font-semibold tabular-nums hover:bg-white/20 disabled:opacity-30"
            >
              {d > 0 ? '+' : '−'}
              {Math.abs(d * 1000)}ms
            </button>
          ))}
          <span className="ml-1 text-xs text-sub">{sel.size ? `${sel.size} selected` : 'all lyrics'}</span>
          {selRange && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  engine.seek(Math.max(0, selRange.start - 0.7));
                  void engine.play(0);
                }}
              >
                <Icon.play /> Play
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => (st.loop ? engine.setLoop(null) : engine.setLoop({ start: Math.max(0, selRange.start - 0.4), end: selRange.end + 0.3 }))}
              >
                <Icon.loop /> {st.loop ? 'Stop loop' : 'Loop'}
              </Button>
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            {sources.guide && sources.backing && (
              <select value={waveSrc} onChange={(e) => setWaveSrc(e.target.value as 'guide' | 'backing')} className="h-8 px-2 text-xs" aria-label="Waveform">
                <option value="guide">Vocal waveform</option>
                <option value="backing">Instrumental waveform</option>
              </select>
            )}
            <span className="text-xs text-sub">Zoom</span>
            <Slider label="Zoom" min={Math.log(8)} max={Math.log(600)} step={0.01} value={Math.log(pps)} onChange={(v) => zoomTo(Math.exp(v))} className="w-24 sm:w-32" />
          </div>
        </div>

        <Timeline
          lines={lines}
          duration={duration}
          pps={pps}
          peaks={peaks}
          selected={sel}
          onSelect={setSel}
          onDraft={setDraft}
          onCommit={commit}
          scrollRef={scrollRef}
          follow
        />
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-sub">
          <span className="flex items-center gap-1">
            <i className="inline-block h-2.5 w-2.5 rounded-sm border border-accent bg-accent/20" /> synced
          </span>
          <span className="flex items-center gap-1">
            <i className="inline-block h-2.5 w-2.5 rounded-sm border border-amber-400 bg-amber-400/20" /> syllable count differs from original
          </span>
          <span className="flex items-center gap-1">
            <i className="inline-block h-2.5 w-2.5 rounded-sm border border-red-400 bg-red-400/20" /> uncertain timing
          </span>
          <span className="hidden sm:inline">Drag blocks to move, edges to resize. Shift-click selects a range. Arrow keys nudge.</span>
        </div>
      </div>

      <Card title="Lines">
        <ul className="divide-y divide-white/5">
          {lines.map((l, i) => {
            const unc = l.syllables.filter((s) => s.uncertain).length;
            const untimed = l.syllables.some((s) => !s.timed);
            return (
              <li key={l.id}>
                <button onClick={() => focusLine(l)} className={`flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-white/5 ${i === ci ? 'text-accent' : ''}`}>
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums text-dim">{i + 1}</span>
                  <span className="w-10 shrink-0 text-xs tabular-nums text-sub">{untimed ? '—' : fmt(lineStart(l))}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{l.text}</span>
                  <span className="hidden text-xs text-dim sm:inline">{l.syllables.length} syl</span>
                  {untimed && <Pill>not synced</Pill>}
                  {l.mismatch && (
                    <Pill tone="amber">
                      {l.mismatch.mine} vs {l.mismatch.original}
                    </Pill>
                  )}
                  {unc > 0 && <Pill tone="red">{unc} uncertain</Pill>}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

function SplitPicker({ text, onPick, onClose }: { text: string; onPick: (at: number) => void; onClose: () => void }) {
  const chars = Array.from(text);
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="absolute left-0 top-full z-50 mt-2 rounded-lg bg-raised p-3 shadow-2xl shadow-black/60">
        <div className="mb-2 text-xs text-sub">Click where to split</div>
        <div className="flex items-center text-2xl font-bold">
          {chars.map((c, i) => (
            <span key={i} className="flex items-center">
              {i > 0 && (
                <button aria-label={`Split before ${c}`} onClick={() => onPick(i)} className="mx-0.5 h-8 w-2 rounded-full bg-white/10 hover:bg-accent" />
              )}
              <span>{c === ' ' ? '␣' : c}</span>
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
