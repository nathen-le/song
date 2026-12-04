import { useEffect } from 'react';
import { engine } from './audio/engine';
import { EditorView } from './components/EditorView';
import { FullLyrics } from './components/FullLyrics';
import { BottomNav, LibraryView, Sidebar } from './components/Library';
import { PlayerBar } from './components/PlayerBar';
import { LearningDriver, PracticeView } from './components/PracticeView';
import { SetupView } from './components/SetupView';
import { useStore, type View } from './state/store';

const TABS: { v: View; label: string }[] = [
  { v: 'setup', label: 'Setup' },
  { v: 'edit', label: 'Sync & edit' },
  { v: 'practice', label: 'Practice' },
];

export default function App() {
  const { view, setView, project } = useStore();

  // Global Space = play/pause outside text fields (the editor handles its own keys)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view === 'edit') return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (e.code === 'Space') {
        e.preventDefault();
        engine.toggle(project?.settings.countIn ?? 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, project?.settings.countIn]);

  const effective: View = !project && view !== 'library' ? 'setup' : view;

  return (
    <div className="flex h-full flex-col bg-black text-white">
      <LearningDriver />
      <div className="flex min-h-0 flex-1 gap-2 md:p-2 md:pb-0">
        <Sidebar />
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-panel md:rounded-lg">
          {project && effective !== 'library' && (
            <nav className="sticky top-0 z-10 hidden gap-2 bg-panel/95 px-6 pb-2 pt-4 backdrop-blur md:flex">
              {TABS.map((t) => (
                <button
                  key={t.v}
                  onClick={() => setView(t.v)}
                  className={`h-8 rounded-full px-4 text-sm font-semibold transition ${effective === t.v ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto pt-[env(safe-area-inset-top)]">
            {effective === 'library' && <LibraryView />}
            {effective === 'setup' && <SetupView />}
            {effective === 'edit' && <EditorView />}
            {effective === 'practice' && <PracticeView />}
          </div>
        </main>
      </div>
      <footer className="shrink-0 bg-black">
        <PlayerBar />
        <BottomNav />
      </footer>
      <FullLyrics />
    </div>
  );
}
