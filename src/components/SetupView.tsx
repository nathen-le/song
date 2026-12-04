import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { detectOffsets } from '../audio/analysis';
import { deleteBlob, putBlob } from '../lib/db';
import { parseLyricLines, reconcileLines } from '../lib/lines';
import { countSyllables } from '../lib/syllables';
import type { Project, SourceKind } from '../lib/types';
import { useStore } from '../state/store';
import { remap, syncJob } from '../state/syncJob';
import { Cover } from './PlayerBar';
import { Button, Card, fmt, fmtMs, Icon, Pill, Toggle } from './ui';

function mediaDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      resolve(isFinite(a.duration) ? a.duration : 0);
      URL.revokeObjectURL(url);
    };
    a.onerror = () => {
      resolve(0);
      URL.revokeObjectURL(url);
    };
    a.src = url;
  });
}

const SLOTS: { kind: SourceKind; label: string; hint: string }[] = [
  { kind: 'original', label: 'Original song', hint: 'Full song with vocals' },
  { kind: 'instrumental', label: 'Instrumental', hint: 'What you sing over' },
  { kind: 'acapella', label: 'Acapella', hint: 'Optional · vocals only, improves sync' },
];

function AudioSlot({ kind, label, hint, onUploaded }: { kind: SourceKind; label: string; hint: string; onUploaded: () => void }) {
  const { project, update } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const ref = project?.audio[kind];

  const accept = async (file: File | undefined) => {
    if (!file || !project) return;
    if (!file.type.startsWith('audio') && !file.type.startsWith('video') && !/\.(mp3|wav|m4a|aac|ogg|flac|webm|opus|aiff?)$/i.test(file.name)) {
      alert('That doesn’t look like an audio file.');
      return;
    }
    setBusy(true);
    try {
      const [blobKey, duration] = await Promise.all([putBlob(file), mediaDuration(file)]);
      const old = project.audio[kind];
      update((p) => ({
        audio: { ...p.audio, [kind]: { blobKey, name: file.name, duration } },
        title: p.title === 'Untitled song' && kind !== 'acapella' ? file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s*\((instrumental|official.*|lyrics?|audio)\)\s*/gi, ' ').trim() || p.title : p.title,
      }));
      if (old) void deleteBlob(old.blobKey);
      onUploaded();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void accept(e.dataTransfer.files[0]);
      }}
      className={`flex min-w-0 items-center gap-2 rounded-lg p-3 transition sm:gap-3 ${over ? 'bg-accent/15 ring-2 ring-accent' : 'bg-raised hover:bg-hover'}`}
    >
      <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-xl ${ref ? 'bg-accent text-black' : 'bg-white/10 text-sub'}`}>
        {ref ? <Icon.check /> : <Icon.music />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{label}</div>
        <div className="truncate text-xs text-sub">{busy ? 'Saving…' : ref ? `${ref.name} · ${fmt(ref.duration)}` : hint}</div>
      </div>
      <input ref={input} type="file" accept="audio/*,video/*" className="hidden" onChange={(e) => accept(e.target.files?.[0])} />
      {ref && (
        <button
          aria-label={`Remove ${label}`}
          className="rounded-full p-2 text-sub hover:text-white"
          onClick={() => {
            if (!confirm(`Remove the ${label.toLowerCase()}?`)) return;
            void deleteBlob(ref.blobKey);
            update((p) => {
              const audio = { ...p.audio };
              delete audio[kind];
              return { audio };
            });
          }}
        >
          <Icon.trash />
        </button>
      )}
      <Button size="sm" variant={ref ? 'ghost' : 'secondary'} onClick={() => input.current?.click()} disabled={busy}>
        {ref ? 'Replace' : 'Choose'}
      </Button>
    </div>
  );
}

function LyricsCard() {
  const { project, update, setLines } = useStore();
  const [mine, setMine] = useState(project?.newLyrics ?? '');
  const [orig, setOrig] = useState(project?.originalLyrics ?? '');
  const pid = project?.id;
  useEffect(() => {
    setMine(project?.newLyrics ?? '');
    setOrig(project?.originalLyrics ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  // Debounced: save text, then bring timed lines in line with the edited lyrics.
  const projRef = useRef(project);
  projRef.current = project;
  useEffect(() => {
    const p = projRef.current;
    if (!p || (mine === p.newLyrics && orig === p.originalLyrics)) return;
    const t = setTimeout(() => {
      const cur = projRef.current!;
      if (mine !== cur.newLyrics) {
        update({ newLyrics: mine });
        setLines(reconcileLines(cur.lines, parseLyricLines(mine)), false);
      }
      if (orig !== cur.originalLyrics) update({ originalLyrics: orig });
    }, 500);
    return () => clearTimeout(t);
  }, [mine, orig, update, setLines]);

  const myLines = parseLyricLines(mine);
  const origLines = parseLyricLines(orig);
  return (
    <Card title="Lyrics">
      <div className="grid gap-4 lg:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="flex items-center justify-between text-sm font-semibold">
            My new lyrics <span className="text-xs font-normal text-sub">{myLines.length} lines · one bar per line</span>
          </span>
          <div className="flex gap-0 overflow-hidden rounded-lg bg-raised">
            <textarea
              value={mine}
              onChange={(e) => setMine(e.target.value)}
              placeholder={'One bar per line, e.g.\nGoodbye sadness my bad friend\nYou came to walk with me again'}
              rows={Math.max(12, mine.split('\n').length + 1)}
              wrap="off"
              spellCheck
              className="flex-1 resize-none overflow-y-hidden !rounded-none !border-0 p-3 font-medium leading-6"
            />
            <SyllableGutter text={mine} />
          </div>
          <span className="text-xs text-sub">
            Numbers on the right are syllable counts. Type <code className="rounded bg-white/10 px-1">|</code> inside a word to force a syllable split (fi|re).
          </span>
        </label>
        <label className="flex flex-col gap-2">
          <span className="flex items-center justify-between text-sm font-semibold">
            Original lyrics <span className="text-xs font-normal text-sub">optional · {origLines.length} lines</span>
          </span>
          <div className="flex gap-0 overflow-hidden rounded-lg bg-raised">
            <textarea
              value={orig}
              onChange={(e) => setOrig(e.target.value)}
              placeholder="Paste the original lyrics to correct the automatic transcription. Same line breaks as yours works best."
              rows={Math.max(12, orig.split('\n').length + 1)}
              wrap="off"
              className="flex-1 resize-none overflow-y-hidden !rounded-none !border-0 p-3 leading-6 text-sub"
            />
            <SyllableGutter text={orig} compare={mine} />
          </div>
        </label>
      </div>
    </Card>
  );
}

/** Per-line syllable counts aligned with the textarea rows (works while lines don't wrap). */
function SyllableGutter({ text, compare }: { text: string; compare?: string }) {
  const rows = text.split(/\r?\n/);
  const other = compare !== undefined ? parseLyricLines(compare).map(countSyllables) : null;
  let li = -1;
  return (
    <div className="w-9 shrink-0 select-none border-l border-white/5 py-3 text-right font-mono text-[11px] leading-6 text-dim" aria-hidden>
      {rows.map((r, i) => {
        if (!/[\p{L}\p{N}]/u.test(r)) return <div key={i}>&nbsp;</div>;
        li++;
        const n = countSyllables(r);
        const diff = other && other[li] !== undefined && other[li] !== n;
        return (
          <div key={i} className={`pr-2 ${diff ? 'text-amber-300' : ''}`}>
            {n}
          </div>
        );
      })}
    </div>
  );
}

const LANGS = ['auto', 'english', 'spanish', 'french', 'german', 'italian', 'portuguese', 'vietnamese', 'japanese', 'korean', 'chinese', 'tagalog', 'dutch', 'polish', 'russian', 'hindi', 'indonesian', 'thai', 'turkish'];

function SyncCard() {
  const { project, update, updateProject, setLines, setView } = useStore();
  const job = useSyncExternalStore(syncJob.subscribe, syncJob.get);
  const [now, setNow] = useState(Date.now());
  const running = syncJob.running() && job.projectId === project?.id;
  const otherRunning = syncJob.running() && job.projectId !== project?.id;
  useEffect(() => {
    if (!running) return;
    const i = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(i);
  }, [running]);
  if (!project) return null;
  const elapsed = Math.round((now - job.startedAt) / 1000);
  const source = project.audio.acapella ? 'acapella' : project.audio.original ? 'original' : null;
  const hasLyrics = parseLyricLines(project.newLyrics).length > 0;
  const flagged = project.lines
    .map((l, i) => ({ l, i, unc: l.syllables.filter((s) => s.uncertain).length }))
    .filter((x) => x.l.mismatch || x.unc || x.l.noOriginal);
  const timed = project.lines.length > 0 && project.lines.every((l) => l.syllables.every((s) => s.timed));
  const mine = job.projectId === project.id;

  const start = () => {
    if (project.lines.some((l) => l.syllables.some((s) => s.timed)) && !confirm('Auto-sync will replace the current timing. Continue?')) return;
    void syncJob.start(project, updateProject);
  };

  const stageText =
    job.stage === 'preparing'
      ? 'Reading audio…'
      : job.stage === 'loading'
        ? `Downloading speech model (first time only, ~80 MB) · ${Math.round(job.progress * 100)}%`
        : `Listening to the ${source === 'acapella' ? 'acapella' : 'vocals'} · ${Math.round(job.progress * 100)}%`;

  return (
    <Card
      title="Sync"
      action={timed ? <Pill tone="green"><Icon.check /> Synced</Pill> : project.lines.length ? <Pill>Not synced yet</Pill> : null}
    >
      <p className="mb-4 text-sm text-sub">
        Auto-sync listens to the {source === 'acapella' ? 'acapella' : 'original song'} on this device, finds when each word is sung, and maps your lines onto that timing syllable by syllable. Your words are never changed.
      </p>
      {running ? (
        <div className="rounded-lg bg-raised p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold">{stageText}</span>
            <span className="tabular-nums text-sub">{elapsed}s</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(3, job.progress * 100)}%` }} />
          </div>
          {job.heard && <p className="mt-3 line-clamp-2 text-xs italic text-sub">“…{job.heard.trim().slice(-160)}”</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => syncJob.cancel()}>
              Cancel
            </Button>
            {elapsed > 60 && (
              <>
                <span className="text-xs text-sub">Taking a while?</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    syncJob.cancel();
                    setView('edit');
                  }}
                >
                  Sync manually instead
                </Button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={!source || !hasLyrics || otherRunning} onClick={start}>
            <Icon.sparkle /> {project.analysis ? 'Re-analyse' : 'Auto-sync'}
          </Button>
          {project.analysis && (
            <Button
              onClick={() => {
                const r = remap(project);
                setLines(r.lines);
                update((p) => ({ analysis: { ...p.analysis!, corrected: r.corrected, segmentation: r.segmentation, usedLyrics: p.originalLyrics.trim().length > 0 } }));
              }}
              disabled={!hasLyrics}
              title="Map your current lyrics onto the saved analysis without re-listening"
            >
              Re-map lyrics
            </Button>
          )}
          <Button variant="ghost" onClick={() => setView('edit')} disabled={!hasLyrics}>
            <Icon.tap /> Sync manually
          </Button>
          <label className="ml-auto flex items-center gap-2 text-xs text-sub">
            Language
            <select
              value={project.settings.language}
              onChange={(e) => update((p) => ({ settings: { ...p.settings, language: e.target.value } }))}
              className="h-8 px-2 text-xs"
            >
              {LANGS.map((l) => (
                <option key={l} value={l}>
                  {l === 'auto' ? 'Detect' : l[0].toUpperCase() + l.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {!source && <p className="mt-3 text-xs text-amber-300">Add the original song or an acapella to auto-sync.</p>}
      {source && !hasLyrics && <p className="mt-3 text-xs text-amber-300">Add your lyrics above first.</p>}
      {otherRunning && <p className="mt-3 text-xs text-sub">Another song is being analysed. Wait for it to finish.</p>}
      {mine && job.stage === 'error' && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-200">
          <Icon.warn /> <span className="flex-1">Auto-sync failed: {job.error}</span>
          <Button size="sm" onClick={() => setView('edit')}>
            Sync manually
          </Button>
        </div>
      )}
      {project.analysis && !running && (
        <div className="mt-4 border-t border-white/10 pt-4">
          <div className="mb-2 flex flex-wrap gap-2 text-xs">
            <Pill>Heard {project.analysis.words.length} words</Pill>
            <Pill>{project.analysis.usedLyrics ? 'Corrected with pasted lyrics' : 'No original lyrics pasted'}</Pill>
            <Pill>{project.analysis.segmentation === 'pasted-lines' ? 'Matched to original lines' : 'Lines fitted to your syllable counts'}</Pill>
          </div>
          {flagged.length ? (
            <>
              <p className="mb-2 text-sm font-semibold">
                {flagged.length} line{flagged.length > 1 ? 's' : ''} to check
              </p>
              <ul className="max-h-56 space-y-1 overflow-y-auto pr-1 text-sm">
                {flagged.map(({ l, i, unc }) => (
                  <li key={l.id}>
                    <button
                      onClick={() => {
                        localStorage.setItem('editorFocusLine', l.id);
                        setView('edit');
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/5"
                    >
                      <span className="w-6 shrink-0 text-right text-xs tabular-nums text-dim">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{l.text}</span>
                      {l.mismatch && (
                        <Pill tone="amber">
                          {l.mismatch.mine} vs {l.mismatch.original} syl
                        </Pill>
                      )}
                      {unc > 0 && <Pill tone="red">{unc} uncertain</Pill>}
                      {l.noOriginal && <Pill tone="red">no original line</Pill>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="flex items-center gap-2 text-sm text-accent">
              <Icon.check /> Every line matched the original’s syllable count.
            </p>
          )}
          <details className="mt-3 text-xs text-sub">
            <summary className="cursor-pointer hover:text-white">What the model heard</summary>
            <p className="mt-2 max-h-40 overflow-y-auto leading-relaxed">{project.analysis.words.map((w) => w.text).join(' ')}</p>
          </details>
        </div>
      )}
    </Card>
  );
}

function OffsetCard({ detecting, detect }: { detecting: boolean; detect: () => void }) {
  const { project, update } = useStore();
  const [follow, setFollow] = useState(true);
  if (!project) return null;
  const rows = (['original', 'acapella'] as const).filter((k) => project.audio[k] && project.audio.instrumental);
  if (!rows.length) return null;

  const nudge = (kind: 'original' | 'acapella', delta: number) => {
    const moveLyrics = follow && (project.analysis ? project.analysis.source === kind : kind === (project.audio.acapella ? 'acapella' : 'original'));
    update((p) => ({
      offsets: { ...p.offsets, [kind]: Math.round((p.offsets[kind] + delta) * 1000) / 1000 },
      ...(moveLyrics
        ? { lines: p.lines.map((l) => ({ ...l, syllables: l.syllables.map((s) => ({ ...s, start: s.start + delta, end: s.end + delta })) })) }
        : {}),
    }));
  };

  return (
    <Card
      title="Alignment with the instrumental"
      action={
        <Button size="sm" onClick={detect} disabled={detecting}>
          {detecting ? 'Detecting…' : 'Detect again'}
        </Button>
      }
    >
      <p className="mb-3 text-sm text-sub">If the vocal guide sounds early or late against the instrumental, nudge it here.</p>
      <div className="space-y-3">
        {rows.map((k) => {
          const conf = project.offsetConfidence?.[k];
          return (
            <div key={k} className="flex flex-wrap items-center gap-2 rounded-lg bg-raised p-3">
              <div className="min-w-[9rem] flex-1">
                <div className="text-sm font-semibold">{k === 'original' ? 'Original song' : 'Acapella'}</div>
                <div className="text-xs text-sub">
                  {fmtMs(project.offsets[k])}{' '}
                  {conf !== undefined && (conf >= 6 ? <span className="text-accent">· confident</span> : <span className="text-amber-300">· low confidence, check by ear</span>)}
                </div>
              </div>
              {[-0.05, -0.01, 0.01, 0.05].map((d) => (
                <button key={d} onClick={() => nudge(k, d)} className="h-8 rounded-full bg-white/10 px-3 text-xs font-semibold tabular-nums hover:bg-white/20">
                  {d > 0 ? '+' : '−'}
                  {Math.abs(d * 1000)}
                </button>
              ))}
              <input
                type="number"
                step={0.01}
                aria-label={`${k} offset in seconds`}
                value={project.offsets[k]}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (isFinite(v)) nudge(k, v - project.offsets[k]);
                }}
                className="h-8 w-24 px-2 text-xs tabular-nums"
              />
              <span className="text-xs text-sub">s</span>
            </div>
          );
        })}
      </div>
      <label className="mt-3 flex items-center gap-3 text-sm text-sub">
        <Toggle on={follow} onChange={setFollow} label="Move lyrics too" /> Move lyric timing along with the vocal it was analysed from
      </label>
    </Card>
  );
}

export function SetupView() {
  const { project, update, create } = useStore();
  const [detecting, setDetecting] = useState(false);
  const projRef = useRef<Project | null>(project);
  projRef.current = project;

  const detect = async () => {
    const p = projRef.current;
    if (!p) return;
    setDetecting(true);
    try {
      const r = await detectOffsets(p);
      const cur = projRef.current!;
      const delta = (k: 'original' | 'acapella') => r[k] - cur.offsets[k];
      // Lyrics were analysed from a source: keep them stuck to it when its offset changes.
      const src = cur.analysis?.source;
      const shift = src ? delta(src) : 0;
      update((pp) => ({
        offsets: { original: r.original, acapella: r.acapella },
        offsetConfidence: r.confidence,
        bpm: r.bpm ?? pp.bpm,
        ...(shift ? { lines: pp.lines.map((l) => ({ ...l, syllables: l.syllables.map((s) => ({ ...s, start: s.start + shift, end: s.end + shift })) })) } : {}),
      }));
    } catch (e) {
      console.error(e);
      alert('Could not analyse the audio: ' + (e instanceof Error ? e.message : e));
    } finally {
      setDetecting(false);
    }
  };

  if (!project)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <Icon.music className="text-5xl text-sub" />
        <p className="text-sub">No songs yet.</p>
        <Button variant="primary" size="lg" onClick={() => create()}>
          <Icon.plus /> New song
        </Button>
      </div>
    );

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <header className="flex items-end gap-5 pb-2">
        <div className="hidden sm:block">
          <Cover title={project.title} large />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-sub">Song</div>
          <input
            type="text"
            value={project.title}
            onChange={(e) => update({ title: e.target.value })}
            aria-label="Song title"
            className="w-full !border-0 !bg-transparent !p-0 text-3xl font-black tracking-tight sm:text-5xl"
          />
          <div className="mt-2 text-sm text-sub">
            {project.lines.length} lines{project.bpm ? ` · ~${Math.round(project.bpm)} BPM` : ''}
          </div>
        </div>
      </header>
      <Card title="Audio">
        <div className="grid gap-2 2xl:grid-cols-3">
          {SLOTS.map((s) => (
            <AudioSlot
              key={s.kind}
              {...s}
              onUploaded={() => {
                // Wait for the project state to include the new file, then align.
                setTimeout(() => {
                  const p = projRef.current;
                  if (p && (p.audio.instrumental || p.audio.original)) void detect();
                }, 50);
              }}
            />
          ))}
        </div>
        {detecting && <p className="mt-3 text-xs text-sub">Lining up the tracks and detecting tempo…</p>}
        <p className="mt-3 text-xs text-dim">Files stay on this device in your browser’s storage.</p>
      </Card>
      <LyricsCard />
      <SyncCard />
      <OffsetCard detecting={detecting} detect={detect} />
    </div>
  );
}
