import { useCallback, useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { fitLineBefore, placeLine, setSyllable } from '../lib/editOps';
import { lineEnd, lineStart } from '../lib/lines';
import type { Line, Syllable } from '../lib/types';
import { useEngine, useStore } from '../state/store';
import { Button, Icon } from './ui';

type Pos = { li: number; si: number };
type Tap = { pos: Pos; prev: Syllable[] }; // previous syllables of the touched line, for undo

/**
 * Tap-to-sync: press (and hold for long notes) once per syllable, or once per line.
 * Works on a draft; the result is committed as one undo step when you stop.
 */
export function TapSync({ lines, onDraft, onCommit, onActive }: { lines: Line[]; onDraft: (l: Line[] | null) => void; onCommit: (l: Line[]) => void; onActive: (a: boolean) => void }) {
  const { project } = useStore();
  const st = useEngine();
  const [mode, setMode] = useState<'syllable' | 'line'>('syllable');
  const firstUntimed = Math.max(0, lines.findIndex((l) => l.syllables.some((s) => !s.timed)));
  const [startLine, setStartLine] = useState(firstUntimed);
  const [active, setActive] = useState(false);
  const [pos, setPos] = useState<Pos>({ li: 0, si: 0 });
  const [pressed, setPressed] = useState(false);
  const draft = useRef<Line[]>(lines);
  const taps = useRef<Tap[]>([]);
  const pending = useRef<{ li: number; si: number; downAt: number } | null>(null);
  const posRef = useRef(pos);
  posRef.current = pos;
  const activeRef = useRef(false);
  const cb = useRef({ onDraft, onCommit, onActive });
  cb.current = { onDraft, onCommit, onActive };

  useEffect(() => {
    if (!active) setStartLine(firstUntimed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length]);

  const push = (next: Line[]) => {
    draft.current = next;
    cb.current.onDraft(next);
  };

  const finish = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    engine.pause();
    // Close a syllable still waiting for its end
    const p = pending.current;
    if (p) {
      const s = draft.current[p.li].syllables[p.si];
      push(setSyllable(draft.current, p.li, p.si, { end: Math.max(s.start + 0.05, Math.min(s.end, s.start + 0.4)) }));
    }
    pending.current = null;
    if (taps.current.length) cb.current.onCommit(draft.current);
    cb.current.onDraft(null);
    taps.current = [];
    setActive(false);
    cb.current.onActive(false);
  }, []);

  const begin = async () => {
    draft.current = lines;
    taps.current = [];
    pending.current = null;
    const l = lines[startLine];
    if (!l) return;
    const prevEnd = startLine > 0 ? lineEnd(lines[startLine - 1]) : 0;
    const timedAlready = l.syllables[0]?.timed;
    const from = timedAlready ? lineStart(l) - 3 : startLine > 0 ? prevEnd - 1 : 0;
    engine.seek(Math.max(0, from));
    setPos({ li: startLine, si: 0 });
    activeRef.current = true;
    setActive(true);
    cb.current.onActive(true);
    const ok = await engine.play(project?.settings.countIn ?? 0);
    if (!ok && activeRef.current) finish();
  };

  const advance = (p: Pos): Pos | null => {
    const l = draft.current[p.li];
    if (mode === 'line') return p.li + 1 < draft.current.length ? { li: p.li + 1, si: 0 } : null;
    if (p.si + 1 < l.syllables.length) return { li: p.li, si: p.si + 1 };
    return p.li + 1 < draft.current.length ? { li: p.li + 1, si: 0 } : null;
  };

  const down = () => {
    if (!activeRef.current || !engine.state.playing) return;
    const now = engine.time;
    const p = posRef.current;
    let d = draft.current;
    if (!d[p.li]) return;
    taps.current.push({ pos: p, prev: d[p.li].syllables });
    // End the previous syllable if it was a quick tap
    const pend = pending.current;
    if (pend) {
      const s = d[pend.li].syllables[pend.si];
      d = setSyllable(d, pend.li, pend.si, { end: Math.max(s.start + 0.05, Math.min(now - 0.02, s.start + 0.45)) });
    }
    if (mode === 'syllable') {
      d = setSyllable(d, p.li, p.si, { start: now, end: now + 0.3, timed: true, uncertain: undefined });
      pending.current = { li: p.li, si: p.si, downAt: now };
    } else {
      if (p.li > 0) d = fitLineBefore(d, p.li - 1, now);
      d = placeLine(d, p.li, now);
      pending.current = null;
    }
    push(d);
    setPressed(true);
    const n = advance(p);
    if (n) setPos(n);
    else setPos({ li: draft.current.length, si: 0 });
  };

  const up = () => {
    setPressed(false);
    if (!activeRef.current) return;
    const pend = pending.current;
    const now = engine.time;
    if (pend && now - pend.downAt >= 0.18) {
      // Held: the release marks the end (long note)
      push(setSyllable(draft.current, pend.li, pend.si, { end: now }));
      pending.current = null;
    }
    if (posRef.current.li >= draft.current.length) setTimeout(finish, 400);
  };

  const undoTap = () => {
    const t = taps.current.pop();
    if (!t) return;
    const d = draft.current.map((l, i) => (i === t.pos.li ? { ...l, syllables: t.prev } : l));
    pending.current = null;
    push(d);
    setPos(t.pos);
    engine.seek(Math.max(0, engine.time - 2));
  };

  // Keyboard: Space taps, Backspace undoes, Esc stops
  useEffect(() => {
    if (!active) return;
    const kd = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) down();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        undoTap();
      } else if (e.key === 'Escape') finish();
    };
    const ku = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        up();
      }
    };
    window.addEventListener('keydown', kd, true);
    window.addEventListener('keyup', ku, true);
    return () => {
      window.removeEventListener('keydown', kd, true);
      window.removeEventListener('keyup', ku, true);
    };
  });

  // Stop the session if playback ends
  useEffect(() => {
    if (active && !st.playing && st.countdown === null && engine.backing.ended) finish();
  }, [active, st.playing, st.countdown, finish]);

  useEffect(() => () => finish(), [finish]);

  const view = active ? draft.current : lines;
  const cur = view[pos.li];
  const next = view[pos.li + 1];

  return (
    <div className="rounded-lg bg-raised p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-full bg-black/40 p-0.5 text-xs font-bold">
          {(['syllable', 'line'] as const).map((m) => (
            <button key={m} disabled={active} onClick={() => setMode(m)} className={`rounded-full px-3 py-1.5 ${mode === m ? 'bg-white text-black' : 'text-sub'}`}>
              {m === 'syllable' ? 'Every syllable' : 'One tap per line'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-sub">
          from line
          <select value={startLine} disabled={active} onChange={(e) => setStartLine(Number(e.target.value))} className="h-8 max-w-[12rem] px-2 text-xs">
            {lines.map((l, i) => (
              <option key={l.id} value={i}>
                {i + 1}. {l.text.slice(0, 40)}
              </option>
            ))}
          </select>
        </label>
        <span className="text-xs text-sub">at {Math.round(st.rate * 100)}% speed</span>
        <div className="ml-auto flex gap-2">
          {active ? (
            <>
              <Button size="sm" onClick={undoTap}>
                <Icon.undo /> Undo tap
              </Button>
              <Button size="sm" variant="primary" onClick={finish}>
                Done
              </Button>
            </>
          ) : (
            <Button size="sm" variant="primary" onClick={begin} disabled={!lines.length || !st.ready}>
              <Icon.play /> Start tapping
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-center">
        <div className="min-h-[4.5rem] min-w-0 flex-1">
          {cur ? (
            <>
              <p className="text-xl font-extrabold leading-snug sm:text-2xl">
                {cur.syllables.map((s, i) => {
                  const done = active && (mode === 'line' ? false : i < pos.si);
                  const target = active && (mode === 'line' || i === pos.si);
                  return (
                    <span key={s.id}>
                      {i > 0 && s.wordStart ? ' ' : i > 0 && mode === 'syllable' ? <span className="text-dim">·</span> : ''}
                      <span className={target ? 'rounded bg-accent px-0.5 text-black' : done ? 'text-white' : 'text-white/45'}>{s.text}</span>
                    </span>
                  );
                })}
              </p>
              {next && <p className="mt-1 truncate text-sm font-semibold text-sub">{next.text}</p>}
            </>
          ) : (
            <p className="text-sm text-sub">{active ? 'All lines tapped. Nice!' : 'Add lyrics in Setup first.'}</p>
          )}
        </div>
        <button
          disabled={!active}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            down();
          }}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={(e) => e.preventDefault()}
          className={`flex h-24 shrink-0 select-none items-center justify-center rounded-2xl text-lg font-black tracking-wide transition sm:w-48 ${
            active ? (pressed ? 'scale-95 bg-accent-hi text-black' : 'bg-accent text-black') : 'bg-white/10 text-dim'
          }`}
          style={{ touchAction: 'none' }}
        >
          TAP
        </button>
      </div>
      <p className="mt-3 text-xs text-sub">
        {mode === 'syllable'
          ? 'Press as each syllable starts; hold through long notes and let go when the note ends. Keyboard: hold Space. Backspace undoes a tap, Esc stops.'
          : 'Tap once as each line starts. The rest of the line keeps its rhythm, or gets spread evenly. Then fine-tune below.'}
        {' '}Slow the speed down in the player bar if it’s too fast.
      </p>
    </div>
  );
}
