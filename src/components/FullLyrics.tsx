import { useEffect, useState } from 'react';
import { LEARN_STAGES, useEngine, useStore } from '../state/store';
import { CountIn, FocusLyrics, ScrollLyrics } from './LyricsView';
import { PlayButton, Progress, usePlayerActions } from './PlayerBar';
import { Icon, IconButton } from './ui';

/** Full-screen lyrics overlay with large bold text. */
export function FullLyrics() {
  const { project, lyricsOpen, setLyricsOpen, learning } = useStore();
  const st = useEngine();
  const a = usePlayerActions();
  const [mode, setMode] = useState<'scroll' | 'focus'>('scroll');
  useEffect(() => {
    if (!lyricsOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setLyricsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lyricsOpen, setLyricsOpen]);
  if (!lyricsOpen || !project) return null;
  const hide = learning.active ? LEARN_STAGES[learning.stage].hide : 0;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gradient-to-b from-[#1f4d34] via-[#123222] to-[#0a0a0a]">
      <header className="flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
        <IconButton label="Close lyrics" onClick={() => setLyricsOpen(false)} className="text-2xl">
          <Icon.close />
        </IconButton>
        <div className="min-w-0 text-center">
          <div className="truncate text-sm font-bold">{project.title}</div>
          {learning.active && <div className="text-xs font-semibold text-accent">Learning · {LEARN_STAGES[learning.stage].label}</div>}
        </div>
        <button onClick={() => setMode(mode === 'scroll' ? 'focus' : 'scroll')} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold hover:bg-white/20">
          {mode === 'scroll' ? 'Focus' : 'All lines'}
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <CountIn />
        {mode === 'scroll' ? (
          <ScrollLyrics lines={project.lines} hide={hide} />
        ) : (
          <div className="flex h-full items-center px-6 sm:px-12">
            <div className="mx-auto w-full max-w-4xl">
              <FocusLyrics lines={project.lines} hide={hide} showCount={false} />
            </div>
          </div>
        )}
      </div>
      <footer className="pb-safe px-6 pb-4">
        <div className="mx-auto max-w-2xl">
          <Progress />
          <div className="mt-2 flex items-center justify-center gap-6">
            <button onClick={() => a.setRate(st.rate === 1 ? 0.7 : 1)} className={`w-12 text-sm font-bold ${st.rate < 1 ? 'text-accent' : 'text-sub'}`}>
              {Math.round(st.rate * 100)}%
            </button>
            <IconButton label="Previous line" onClick={a.prevLine} className="text-2xl">
              <Icon.prev />
            </IconButton>
            <PlayButton size="lg" />
            <IconButton label="Next line" onClick={a.nextLine} className="text-2xl">
              <Icon.next />
            </IconButton>
            <IconButton label="Loop line" active={!!st.loop} onClick={a.loopLine} className="text-2xl">
              <Icon.loop />
            </IconButton>
          </div>
        </div>
      </footer>
    </div>
  );
}
