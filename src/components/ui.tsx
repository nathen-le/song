import type { ButtonHTMLAttributes, ReactNode, SVGProps } from 'react';

const P = (d: string) => (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden {...props}>
    <path d={d} />
  </svg>
);

export const Icon = {
  play: P('M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z'),
  pause: P('M6 4h4v16H6zM14 4h4v16h-4z'),
  prev: P('M6 4h2v16H6zM20 5.2v13.6a1 1 0 0 1-1.53.85L9 12.85a1 1 0 0 1 0-1.7l9.47-6.8A1 1 0 0 1 20 5.2z'),
  next: P('M16 4h2v16h-2zM4 5.2v13.6a1 1 0 0 0 1.53.85L15 12.85a1 1 0 0 0 0-1.7L5.53 4.35A1 1 0 0 0 4 5.2z'),
  loop: P('M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z'),
  mic: P('M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z'),
  volume: P('M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.47 4.47 0 0 0 2.5-4zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z'),
  lyrics: P('M4 5h16v2H4zm0 4h10v2H4zm0 4h16v2H4zm0 4h10v2H4z'),
  plus: P('M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z'),
  library: P('M4 3h2v18H4zm5 0h2v18H9zm5.1 1.1 1.93-.52 4.66 17.39-1.93.52z'),
  edit: P('M3 17.25V21h3.75L17.81 9.94l-3.75-3.75zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z'),
  upload: P('M5 20h14v-2H5zm7-16-5 5h3v6h4V9h3z'),
  trash: P('M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z'),
  undo: P('M12.5 8c-2.65 0-5.05 1-6.9 2.6L2 7v9h9l-3.62-3.62A7.95 7.95 0 0 1 20.36 16l2.37-.78A10.5 10.5 0 0 0 12.5 8z'),
  redo: P('M18.4 10.6A10.46 10.46 0 0 0 11.5 8 10.5 10.5 0 0 0 1.27 15.22l2.37.78A7.95 7.95 0 0 1 16.62 12.38L13 16h9V7z'),
  close: P('M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'),
  download: P('M5 20h14v-2H5zM19 9h-4V3H9v6H5l7 7z'),
  warn: P('M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z'),
  check: P('M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'),
  music: P('M12 3v10.55A4 4 0 1 0 14 17V7h4V3z'),
  tap: P('M9 11.24V7.5a2.5 2.5 0 0 1 5 0v3.74a4.5 4.5 0 1 0-5 0zm9.84 4.63-4.54-2.26a1.5 1.5 0 0 0-.65-.15H13v-6a1.5 1.5 0 0 0-3 0v10.74l-3.43-.72a1.07 1.07 0 0 0-.98 1.8l4.13 4.13a2 2 0 0 0 1.41.59h6.11a1.75 1.75 0 0 0 1.73-1.5l.75-5.27a1.75 1.75 0 0 0-.88-1.36z'),
  sparkle: P('M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z'),
  school: P('M5 13.18v4L12 21l7-3.82v-4L12 17zM12 3 1 9l11 6 9-4.91V17h2V9z'),
  expand: P('M7 14H5v5h5v-2H7zm-2-4h2V7h3V5H5zm12 7h-3v2h5v-5h-2zM14 5v2h3v3h2V5z'),
  scissors: P('M9.64 7.64A3.99 3.99 0 0 0 6 2a4 4 0 1 0 1.76 7.59L10 12l-2.24 2.41A4 4 0 1 0 9.64 16.36L12 14l7 7h3v-1zM6 8a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm0 12a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm6-7.5a.5.5 0 1 1 0-1 .5.5 0 0 1 0 1zM19 3l-6 6 2 2 7-7V3z'),
  merge: P('M17 20.41 18.41 19 15 15.59 13.59 17zM7.5 8H11v5.59L5.59 19 7 20.41l6-6V8h3.5L12 3.5z'),
  more: P('M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'),
};

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg' };

export function Button({ variant = 'secondary', size = 'md', className = '', ...rest }: BtnProps) {
  const v = {
    primary: 'bg-accent text-black hover:bg-accent-hi hover:scale-[1.03] font-bold',
    secondary: 'border border-white/30 text-white hover:border-white hover:scale-[1.02] font-semibold',
    ghost: 'text-sub hover:text-white font-semibold',
    danger: 'border border-red-400/50 text-red-300 hover:border-red-300 font-semibold',
  }[variant];
  const s = { sm: 'h-8 px-3 text-xs', md: 'h-10 px-5 text-sm', lg: 'h-12 px-8 text-base' }[size];
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-full transition disabled:opacity-40 disabled:pointer-events-none select-none ${v} ${s} ${className}`}
      {...rest}
    />
  );
}

export function IconButton({ active, className = '', label, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={`relative inline-flex items-center justify-center rounded-full w-9 h-9 text-lg transition disabled:opacity-30 ${
        active ? 'text-accent' : 'text-sub hover:text-white'
      } ${className}`}
      {...rest}
    />
  );
}

export function Card({ title, children, className = '', action }: { title?: ReactNode; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={`rounded-xl bg-card p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-base font-bold text-white">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Slider({ value, min, max, step = 0.01, onChange, label, className = '' }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; className?: string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      aria-label={label}
      className={`range ${className}`}
      style={{ ['--pct' as string]: `${pct}%` }}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-accent' : 'bg-white/25'}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );
}

export function Pill({ children, tone = 'gray' }: { children: ReactNode; tone?: 'gray' | 'green' | 'amber' | 'red' }) {
  const t = { gray: 'bg-white/10 text-sub', green: 'bg-accent/15 text-accent', amber: 'bg-amber-400/15 text-amber-300', red: 'bg-red-400/15 text-red-300' }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${t}`}>{children}</span>;
}

export function fmt(t: number) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function fmtMs(t: number) {
  const sign = t < 0 ? '−' : '+';
  return `${sign}${Math.abs(t * 1000).toFixed(0)} ms`;
}
