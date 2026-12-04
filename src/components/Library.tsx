import { useState } from 'react';
import type { Project } from '../lib/types';
import { useStore } from '../state/store';
import { Cover } from './PlayerBar';
import { Icon } from './ui';

function syncedPct(p: Project) {
  const all = p.lines.flatMap((l) => l.syllables);
  if (!all.length) return 0;
  return Math.round((all.filter((s) => s.timed).length / all.length) * 100);
}

function subtitle(p: Project) {
  if (!p.audio.original && !p.audio.instrumental) return 'Needs audio';
  if (!p.lines.length) return 'Needs lyrics';
  const pct = syncedPct(p);
  return `${p.lines.length} lines · ${pct === 100 ? 'synced' : `${pct}% synced`}`;
}

export function SongList({ onPick }: { onPick?: () => void }) {
  const { projects, project, open, remove } = useStore();
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!projects.length) return <p className="px-2 py-4 text-sm text-sub">No songs yet. Add one to start practising.</p>;
  return (
    <ul className="flex flex-col">
      {projects.map((p) => (
        <li key={p.id} className="group relative">
          <button
            onClick={() => {
              open(p.id);
              onPick?.();
            }}
            className={`flex w-full items-center gap-3 rounded-md p-2 text-left transition ${p.id === project?.id ? 'bg-white/10' : 'hover:bg-white/5'}`}
          >
            <Cover title={p.title} />
            <div className="min-w-0 flex-1">
              <div className={`truncate font-semibold ${p.id === project?.id ? 'text-accent' : ''}`}>{p.title}</div>
              <div className="truncate text-sm text-sub">{subtitle(p)}</div>
            </div>
          </button>
          {confirm === p.id ? (
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 gap-1">
              <button className="rounded-full bg-red-500 px-3 py-1 text-xs font-bold" onClick={() => remove(p).then(() => setConfirm(null))}>
                Delete
              </button>
              <button className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold" onClick={() => setConfirm(null)}>
                Keep
              </button>
            </div>
          ) : (
            <button
              aria-label={`Delete ${p.title}`}
              onClick={() => setConfirm(p.id)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-sub opacity-0 hover:text-white group-hover:opacity-100 max-md:opacity-60"
            >
              <Icon.trash />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Sidebar() {
  const { create } = useStore();
  return (
    <aside className="hidden w-[300px] shrink-0 flex-col overflow-hidden rounded-lg bg-panel md:flex">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <h2 className="flex items-center gap-3 font-bold text-sub">
          <Icon.library className="text-2xl" /> Your songs
        </h2>
        <button aria-label="New song" title="New song" onClick={() => create()} className="flex h-8 w-8 items-center justify-center rounded-full text-xl text-sub hover:bg-white/10 hover:text-white">
          <Icon.plus />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <SongList />
      </div>
    </aside>
  );
}

export function LibraryView() {
  const { create, setView } = useStore();
  return (
    <div className="p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Your songs</h1>
        <button aria-label="New song" onClick={() => create()} className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-2xl text-black">
          <Icon.plus />
        </button>
      </div>
      <SongList onPick={() => setView('practice')} />
    </div>
  );
}

export function BottomNav() {
  const { view, setView, project } = useStore();
  const items = [
    { v: 'library' as const, label: 'Songs', icon: <Icon.library /> },
    { v: 'setup' as const, label: 'Setup', icon: <Icon.upload /> },
    { v: 'edit' as const, label: 'Sync', icon: <Icon.edit /> },
    { v: 'practice' as const, label: 'Practice', icon: <Icon.mic /> },
  ];
  return (
    <nav className="pb-safe grid grid-cols-4 bg-gradient-to-t from-black via-black/95 to-black/80 md:hidden">
      {items.map((it) => (
        <button
          key={it.v}
          disabled={!project && it.v !== 'library'}
          onClick={() => setView(it.v)}
          className={`flex flex-col items-center gap-1 py-2 text-[11px] font-medium disabled:opacity-30 ${view === it.v ? 'text-white' : 'text-sub'}`}
        >
          <span className="text-2xl">{it.icon}</span>
          {it.label}
        </button>
      ))}
    </nav>
  );
}
