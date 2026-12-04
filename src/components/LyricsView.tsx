import { memo, useEffect, useRef } from 'react';
import { engine } from '../audio/engine';
import { lineStart } from '../lib/lines';
import type { Line, Syllable } from '../lib/types';
import { currentLineIndex, useEngine, useTime } from '../state/store';

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** Group syllables into words (for hiding whole words in learning mode). */
function words(line: Line) {
  const out: Syllable[][] = [];
  for (const s of line.syllables) {
    if (s.wordStart || !out.length) out.push([s]);
    else out[out.length - 1].push(s);
  }
  return out;
}

type Status = 'past' | 'current' | 'next' | 'future';

const LineRow = memo(function LineRow({ line, status, t, hide, size, onClick }: { line: Line; status: Status; t?: number; hide: number; size: 'xl' | 'lg' | 'md'; onClick?: () => void }) {
  const ws = words(line);
  const color = {
    past: 'rgb(255 255 255 / 0.62)',
    current: 'rgb(255 255 255 / 0.5)',
    next: 'rgb(255 255 255 / 0.36)',
    future: 'rgb(255 255 255 / 0.2)',
  }[status];
  const fz = {
    xl: 'text-[clamp(1.75rem,6vw,3.5rem)] leading-[1.15]',
    lg: 'text-[clamp(1.5rem,4.5vw,2.6rem)] leading-[1.2]',
    md: 'text-[clamp(1.1rem,3vw,1.6rem)] leading-snug',
  }[size];
  return (
    <p
      onClick={onClick}
      data-status={status}
      className={`font-extrabold tracking-tight transition-[opacity,transform] duration-300 ${fz} ${onClick ? 'cursor-pointer hover:!opacity-100' : ''} ${
        status === 'current' ? 'scale-100' : ''
      }`}
      style={{ color }}
    >
      {ws.map((w, wi) => {
        const hidden = hide > 0 && hash(`${line.id}:${wi}`) < hide;
        const wordEnd = w[w.length - 1].end;
        const revealed = !hidden || (t !== undefined ? t >= wordEnd : status === 'past');
        return (
          <span key={w[0].id}>
            {wi > 0 ? ' ' : ''}
            {!revealed ? (
              <span className="rounded-md bg-white/15" style={{ color: 'transparent' }}>
                {w.map((s) => s.text).join('')}
              </span>
            ) : (
              w.map((s) => {
                if (status !== 'current' || t === undefined) return <span key={s.id}>{s.text}</span>;
                const p = t <= s.start ? 0 : t >= s.end ? 100 : ((t - s.start) / Math.max(0.01, s.end - s.start)) * 100;
                return (
                  <span key={s.id} className="syl" style={{ ['--p' as string]: `${p}%`, ['--rest' as string]: 'rgb(255 255 255 / 0.5)' }}>
                    {s.text}
                  </span>
                );
              })
            )}
          </span>
        );
      })}
    </p>
  );
});

export function CountIn() {
  const { countdown } = useEngine();
  if (countdown === null) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
      <span key={countdown} className="animate-pop text-[7rem] font-black text-accent drop-shadow-[0_4px_30px_rgba(0,0,0,.6)]">
        {countdown}
      </span>
    </div>
  );
}

/** Large current line + next line. */
export function FocusLyrics({ lines, hide, showCount = true }: { lines: Line[]; hide: number; showCount?: boolean }) {
  const t = useTime();
  const idx = currentLineIndex(lines, t);
  const cur = lines[idx];
  const next = lines[idx + 1];
  const after = lines[idx + 2];
  if (!lines.length) return <p className="text-sub">Add your lyrics in Setup to see them here.</p>;
  return (
    <div className="relative flex min-h-[220px] flex-col justify-center gap-4">
      {showCount && <CountIn />}
      {idx < 0 && <p className="text-sm font-bold uppercase tracking-widest text-sub">Up first</p>}
      {cur ? <LineRow line={cur} status="current" t={t} hide={hide} size="xl" /> : null}
      {next && <LineRow line={next} status="next" hide={hide} size={cur ? 'lg' : 'xl'} />}
      {after && <LineRow line={after} status="future" hide={hide} size="md" />}
    </div>
  );
}

/** Full scrolling lyrics (full-screen view). */
export function ScrollLyrics({ lines, hide }: { lines: Line[]; hide: number }) {
  const t = useTime();
  const { playing } = useEngine();
  const idx = currentLineIndex(lines, t);
  const box = useRef<HTMLDivElement>(null);
  const userScroll = useRef(0);

  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-i="${Math.max(0, idx)}"]`);
    if (!el || !box.current) return;
    if (Date.now() - userScroll.current < 3000) return;
    const top = el.offsetTop - box.current.clientHeight * 0.35;
    box.current.scrollTo({ top, behavior: 'smooth' });
  }, [idx]);

  return (
    <div
      ref={box}
      onWheel={() => (userScroll.current = Date.now())}
      onTouchMove={() => (userScroll.current = Date.now())}
      className="relative h-full overflow-y-auto px-6 sm:px-12"
      style={{ maskImage: 'linear-gradient(transparent 0, black 12%, black 80%, transparent 100%)' }}
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-5 py-[35vh]">
        {lines.map((l, i) => (
          <div key={l.id} data-i={i}>
            <LineRow
              line={l}
              status={i === idx ? 'current' : i === idx + 1 ? 'next' : i < idx ? 'past' : 'future'}
              t={i === idx ? t : undefined}
              hide={hide}
              size="lg"
              onClick={() => {
                userScroll.current = 0;
                engine.seek(Math.max(0, lineStart(l) - 0.5));
                if (!playing) void engine.play(0);
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
