import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { engine } from '../audio/engine';
import { deleteProject, getBlob, listProjects, saveProject, uid } from '../lib/db';
import type { Line, Project } from '../lib/types';
import { DEFAULT_SETTINGS } from '../lib/types';
import { lineEnd, lineStart } from '../lib/lines';

export type View = 'library' | 'setup' | 'edit' | 'practice';

export interface Learning {
  active: boolean;
  stage: number;
  pass: number;
  passesPerStage: number;
}

export const LEARN_STAGES = [
  { label: 'Slow', rate: 0.7, hide: 0 },
  { label: 'Full speed', rate: 1, hide: 0 },
  { label: 'Hide some', rate: 1, hide: 0.35 },
  { label: 'Hide most', rate: 1, hide: 0.7 },
  { label: 'From memory', rate: 1, hide: 1 },
];

interface Store {
  projects: Project[];
  project: Project | null;
  view: View;
  setView: (v: View) => void;
  lyricsOpen: boolean;
  setLyricsOpen: (v: boolean) => void;
  open: (id: string) => void;
  create: () => Promise<Project>;
  remove: (p: Project) => Promise<void>;
  update: (patch: Partial<Project> | ((p: Project) => Partial<Project>)) => void;
  updateProject: (id: string, patch: Partial<Project> | ((p: Project) => Partial<Project>)) => void;
  setLines: (lines: Line[], record?: boolean) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  learning: Learning;
  setLearning: (l: Learning | ((l: Learning) => Learning)) => void;
  /** Backing-track source and guide source in use. */
  sources: { backing: 'instrumental' | 'original' | null; guide: 'acapella' | 'original' | null };
}

const Ctx = createContext<Store | null>(null);

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('no store');
  return s;
}

export function useEngine() {
  return useSyncExternalStore(engine.subscribe, engine.getState);
}

/** Current playback time, updated every frame while playing. */
export function useTime() {
  const st = useEngine();
  const [t, setT] = useState(() => engine.time);
  useEffect(() => {
    setT(engine.time);
    if (!st.playing) return;
    let r = 0;
    const f = () => {
      setT(engine.time);
      r = requestAnimationFrame(f);
    };
    r = requestAnimationFrame(f);
    return () => cancelAnimationFrame(r);
  }, [st]);
  return t;
}

export function currentLineIndex(lines: Line[], t: number) {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lineStart(lines[i]) - 0.15 <= t) idx = i;
    else break;
  }
  return idx;
}

export function newProject(): Project {
  const now = Date.now();
  return {
    id: uid(),
    title: 'Untitled song',
    createdAt: now,
    updatedAt: now,
    audio: {},
    originalLyrics: '',
    newLyrics: '',
    offsets: { original: 0, acapella: 0 },
    lines: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function sourcesOf(p: Project | null): Store['sources'] {
  if (!p) return { backing: null, guide: null };
  const backing = p.audio.instrumental ? 'instrumental' : p.audio.original ? 'original' : null;
  const guide = p.audio.acapella ? 'acapella' : p.audio.original && backing === 'instrumental' ? 'original' : null;
  return { backing, guide };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(() => localStorage.getItem('lastProject'));
  const [view, setViewState] = useState<View>(() => (localStorage.getItem('lastView') as View) || 'setup');
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [past, setPast] = useState<Line[][]>([]);
  const [future, setFuture] = useState<Line[][]>([]);
  const [learning, setLearning] = useState<Learning>({ active: false, stage: 0, pass: 0, passesPerStage: 2 });
  const saveTimers = useRef(new Map<string, number>());
  const latest = useRef<Project[]>([]);
  latest.current = projects;

  useEffect(() => {
    listProjects().then((ps) => {
      setProjects(ps);
      if (!ps.find((p) => p.id === currentId)) setCurrentId(ps[0]?.id ?? null);
      if (!ps.length) setViewState('setup');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const project = projects.find((p) => p.id === currentId) ?? null;

  const setView = useCallback((v: View) => {
    setViewState(v);
    if (v !== 'library') localStorage.setItem('lastView', v);
  }, []);

  const scheduleSave = useCallback((p: Project) => {
    const timers = saveTimers.current;
    clearTimeout(timers.get(p.id));
    timers.set(
      p.id,
      window.setTimeout(() => {
        timers.delete(p.id);
        const cur = latest.current.find((x) => x.id === p.id);
        if (cur) void saveProject(cur);
      }, 400),
    );
  }, []);

  // Flush pending saves when the tab is hidden/closed.
  useEffect(() => {
    const flush = () => {
      saveTimers.current.forEach((t, id) => {
        clearTimeout(t);
        const cur = latest.current.find((x) => x.id === id);
        if (cur) void saveProject(cur);
      });
      saveTimers.current.clear();
    };
    const onVis = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  const updateProject = useCallback<Store['updateProject']>(
    (id, patch) => {
      setProjects((ps) =>
        ps.map((p) => {
          if (p.id !== id) return p;
          const next = { ...p, ...(typeof patch === 'function' ? patch(p) : patch), updatedAt: Date.now() };
          scheduleSave(next);
          return next;
        }),
      );
    },
    [scheduleSave],
  );

  const update = useCallback<Store['update']>((patch) => currentId && updateProject(currentId, patch), [currentId, updateProject]);

  const setLines = useCallback(
    (lines: Line[], record = true) => {
      if (!project) return;
      if (record) setPast((h) => [...h.slice(-99), project.lines]);
      else setPast([]); // lyric edits change line structure; old snapshots no longer apply
      setFuture([]);
      update({ lines });
    },
    [project, update],
  );

  const undo = useCallback(() => {
    if (!project || !past.length) return;
    const prev = past[past.length - 1];
    setPast((h) => h.slice(0, -1));
    setFuture((f) => [project.lines, ...f]);
    update({ lines: prev });
  }, [project, past, update]);

  const redo = useCallback(() => {
    if (!project || !future.length) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((h) => [...h, project.lines]);
    update({ lines: next });
  }, [project, future, update]);

  const open = useCallback(
    (id: string) => {
      setCurrentId(id);
      localStorage.setItem('lastProject', id);
      setPast([]);
      setFuture([]);
      setLearning((l) => ({ ...l, active: false }));
      if (view === 'library') setView('practice');
    },
    [view, setView],
  );

  const create = useCallback(async () => {
    const p = newProject();
    await saveProject(p);
    setProjects((ps) => [p, ...ps]);
    setCurrentId(p.id);
    localStorage.setItem('lastProject', p.id);
    setPast([]);
    setFuture([]);
    setView('setup');
    return p;
  }, [setView]);

  const remove = useCallback(
    async (p: Project) => {
      await deleteProject(p);
      setProjects((ps) => {
        const rest = ps.filter((x) => x.id !== p.id);
        if (p.id === currentId) setCurrentId(rest[0]?.id ?? null);
        return rest;
      });
    },
    [currentId],
  );

  // ---- keep the engine loaded with the current project's audio ----
  const sources = useMemo(() => sourcesOf(project), [project]);
  const backingKey = sources.backing ? project!.audio[sources.backing]!.blobKey : null;
  const guideKey = sources.guide ? project!.audio[sources.guide]!.blobKey : null;
  const guideOffset = sources.guide && project ? project.offsets[sources.guide] : 0;

  useEffect(() => {
    let cancel = false;
    (async () => {
      const blob = backingKey ? await getBlob(backingKey) : null;
      if (!cancel) engine.loadBacking(blob ?? null);
    })();
    return () => {
      cancel = true;
    };
  }, [backingKey]);

  useEffect(() => {
    let cancel = false;
    (async () => {
      const blob = guideKey ? await getBlob(guideKey) : null;
      if (!cancel) engine.loadGuide(blob ?? null, guideOffset);
    })();
    return () => {
      cancel = true;
    };
    // offset changes are applied separately without reloading
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideKey]);

  useEffect(() => engine.setGuideOffset(guideOffset), [guideOffset]);

  // Apply saved practice settings when switching songs.
  useEffect(() => {
    if (!project) return;
    const s = project.settings;
    engine.setRate(s.rate);
    engine.setGuide(s.guideOn, s.guideVolume);
    engine.setBackingVolume(s.backingVolume);
    engine.setTakeVolume(s.takeVolume);
    engine.setLoop(null);
    engine.loadTake(null, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  useEffect(() => {
    engine.bpm = project?.bpm || 100;
  }, [project?.bpm]);

  const value: Store = {
    projects,
    project,
    view,
    setView,
    lyricsOpen,
    setLyricsOpen,
    open,
    create,
    remove,
    update,
    updateProject,
    setLines,
    undo,
    redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    learning,
    setLearning,
    sources,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function lineRange(lines: Line[], from: number, to: number) {
  const a = lines[Math.max(0, Math.min(from, to))];
  const b = lines[Math.min(lines.length - 1, Math.max(from, to))];
  if (!a || !b) return null;
  return { start: Math.max(0, lineStart(a) - 0.6), end: lineEnd(b) + 0.4 };
}
