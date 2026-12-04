import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { engine } from '../audio/engine';
import { PEAKS_PER_SEC } from '../audio/analysis';
import { flatten, moveSyllables, resizeSyllable } from '../lib/editOps';
import { lineEnd, lineStart } from '../lib/lines';
import type { Line } from '../lib/types';
import { useEngine, useTime } from '../state/store';

export const LANE = 24;
export const WAVE_H = 120;
const H = LANE + WAVE_H + 18;

interface Props {
  lines: Line[];
  duration: number;
  pps: number;
  peaks: Float32Array | null;
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onDraft: (lines: Line[] | null) => void;
  onCommit: (lines: Line[]) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  follow: boolean;
}

function Wave({ peaks, duration, pps, width, scrollRef }: { peaks: Float32Array; duration: number; pps: number; width: number; scrollRef: RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  const ws = useRef<WaveSurfer | null>(null);
  const ppsRef = useRef(pps);
  ppsRef.current = pps;

  useEffect(() => {
    if (!box.current) return;
    const w = WaveSurfer.create({
      container: box.current,
      height: WAVE_H,
      waveColor: '#535353',
      progressColor: '#535353',
      cursorWidth: 0,
      interact: false,
      hideScrollbar: true,
      autoScroll: false,
      autoCenter: false,
      normalize: true,
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      minPxPerSec: ppsRef.current,
      peaks: [peaks],
      duration,
    });
    const sync = () => w.setScroll(scrollRef.current?.scrollLeft ?? 0);
    w.on('ready', sync);
    w.on('redraw', sync);
    ws.current = w;
    const sc = scrollRef.current;
    sc?.addEventListener('scroll', sync, { passive: true });
    return () => {
      sc?.removeEventListener('scroll', sync);
      w.destroy();
      ws.current = null;
    };
  }, [peaks, duration, scrollRef]);

  useEffect(() => {
    const w = ws.current;
    if (!w) return;
    try {
      w.zoom(pps);
      w.setScroll(scrollRef.current?.scrollLeft ?? 0);
    } catch {
      /* not ready yet; created with the right zoom */
    }
  }, [pps, scrollRef]);

  return <div ref={box} style={{ position: 'sticky', left: 0, top: LANE, width, height: WAVE_H, pointerEvents: 'none', marginTop: LANE }} />;
}

function Playhead({ pps, scrollRef, follow }: { pps: number; scrollRef: RefObject<HTMLDivElement | null>; follow: boolean }) {
  const t = useTime();
  const { playing } = useEngine();
  const x = t * pps;
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc || !playing || !follow) return;
    if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth * 0.8) sc.scrollLeft = x - sc.clientWidth * 0.2;
  }, [x, playing, follow, scrollRef]);
  return <div style={{ position: 'absolute', left: x, top: 0, bottom: 0, width: 2, background: '#fff', pointerEvents: 'none', zIndex: 5, boxShadow: '0 0 6px rgba(0,0,0,.6)' }} />;
}

type Drag = { kind: 'move' | 'start' | 'end'; id: string; ids: Set<string>; x0: number; base: Line[]; moved: boolean; additive: boolean; range: boolean; result?: Line[] };

const Blocks = memo(function Blocks({ lines, pps, selected, onDown }: { lines: Line[]; pps: number; selected: Set<string>; onDown: (e: React.PointerEvent, id: string, kind: Drag['kind']) => void }) {
  return (
    <>
      {lines.map((l, li) => {
        const ls = lineStart(l);
        const le = lineEnd(l);
        const tone = l.noOriginal ? '#f87171' : l.mismatch ? '#fbbf24' : '#b3b3b3';
        return (
          <div key={l.id}>
            <div
              data-line={li}
              title={l.text}
              style={{
                position: 'absolute',
                left: ls * pps,
                width: Math.max(8, (le - ls) * pps),
                top: 3,
                height: LANE - 6,
                borderLeft: `2px solid ${tone}`,
                background: 'rgba(255,255,255,0.06)',
                color: tone,
                fontSize: 11,
                fontWeight: 700,
                lineHeight: `${LANE - 6}px`,
                padding: '0 6px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                borderRadius: '0 4px 4px 0',
                cursor: 'pointer',
              }}
            >
              {li + 1}. {l.text}
            </div>
            {l.syllables.map((s) => {
              const sel = selected.has(s.id);
              const w = Math.max(3, (s.end - s.start) * pps);
              const border = s.uncertain ? '#f87171' : l.mismatch ? '#fbbf24' : s.timed ? '#1ed760' : '#6a6a6a';
              return (
                <div
                  key={s.id}
                  data-syl={s.id}
                  onPointerDown={(e) => onDown(e, s.id, 'move')}
                  style={{
                    position: 'absolute',
                    left: s.start * pps,
                    width: w,
                    top: LANE,
                    height: WAVE_H + 16,
                    background: sel ? 'rgba(30,215,96,0.38)' : s.timed ? 'rgba(30,215,96,0.13)' : 'rgba(255,255,255,0.06)',
                    borderLeft: `1px solid ${border}`,
                    borderRight: `1px solid ${border}55`,
                    outline: sel ? '1px solid #1ed760' : undefined,
                    touchAction: 'none',
                    cursor: 'grab',
                    zIndex: sel ? 3 : 2,
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      left: 3,
                      right: 2,
                      fontSize: 12,
                      fontWeight: 700,
                      color: sel ? '#fff' : s.uncertain ? '#fca5a5' : '#e5e5e5',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      pointerEvents: 'none',
                    }}
                  >
                    {s.text}
                  </span>
                  {w > 10 && (
                    <>
                      <div onPointerDown={(e) => onDown(e, s.id, 'start')} style={{ position: 'absolute', left: -3, top: 0, bottom: 0, width: 8, cursor: 'ew-resize', touchAction: 'none' }} />
                      <div onPointerDown={(e) => onDown(e, s.id, 'end')} style={{ position: 'absolute', right: -3, top: 0, bottom: 0, width: 8, cursor: 'ew-resize', touchAction: 'none' }} />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
});

export function Timeline({ lines, duration, pps, peaks, selected, onSelect, onDraft, onCommit, scrollRef, follow }: Props) {
  const [viewW, setViewW] = useState(800);
  const drag = useRef<Drag | null>(null);
  const width = Math.max(viewW, duration * pps);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, [scrollRef]);

  const live = useRef({ lines, selected });
  live.current = { lines, selected };
  const onDown = useCallback((e: React.PointerEvent, id: string, kind: Drag['kind']) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { lines: ls, selected: sel } = live.current;
    const additive = e.metaKey || e.ctrlKey;
    const range = e.shiftKey;
    const ids = kind === 'move' && sel.has(id) && !additive && !range ? new Set(sel) : new Set([id]);
    drag.current = { kind, id, ids, x0: e.clientX, base: ls, moved: false, additive, range };
  }, []);

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    if (!d.moved && Math.abs(dx) < 4) return;
    d.moved = true;
    const dt = dx / pps;
    const next = d.kind === 'move' ? moveSyllables(d.base, d.ids, dt, duration) : resizeSyllable(d.base, d.id, d.kind, dt, duration);
    d.result = next;
    onDraft(next);
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved && d.result) {
      onCommit(d.result);
      onDraft(null);
      if (!selected.has(d.id)) onSelect(d.ids);
      return;
    }
    // Click: select
    if (d.range && selected.size) {
      const flat = flatten(lines).map((f) => f.s.id);
      const idxs = [...selected].map((x) => flat.indexOf(x)).concat(flat.indexOf(d.id));
      const a = Math.min(...idxs);
      const b = Math.max(...idxs);
      onSelect(new Set(flat.slice(a, b + 1)));
    } else if (d.additive) {
      const n = new Set(selected);
      if (n.has(d.id)) n.delete(d.id);
      else n.add(d.id);
      onSelect(n);
    } else onSelect(new Set([d.id]));
  };

  const onBackgroundClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-syl]')) return;
    const lineEl = target.closest('[data-line]') as HTMLElement | null;
    if (lineEl) {
      const l = lines[Number(lineEl.dataset.line)];
      if (l) onSelect(new Set(l.syllables.map((s) => s.id)));
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    engine.seek((e.clientX - r.left) / pps);
    onSelect(new Set());
  };

  return (
    <div ref={scrollRef} className="relative overflow-x-auto overflow-y-hidden rounded-lg bg-[#0d0d0d]" style={{ height: H + 14 }}>
      <div style={{ position: 'relative', width, height: H }} onClick={onBackgroundClick} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {peaks ? (
          <Wave peaks={peaks} duration={peaks.length / PEAKS_PER_SEC} pps={pps} width={viewW} scrollRef={scrollRef} />
        ) : (
          <div style={{ position: 'sticky', left: 0, width: viewW, top: LANE, marginTop: LANE, height: WAVE_H }} className="flex items-center justify-center text-xs text-dim">
            Loading waveform…
          </div>
        )}
        <Blocks lines={lines} pps={pps} selected={selected} onDown={onDown} />
        <Playhead pps={pps} scrollRef={scrollRef} follow={follow} />
      </div>
    </div>
  );
}
