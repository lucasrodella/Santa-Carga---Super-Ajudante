'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

/** Controle segmentado com indicador deslizante (mesmo do AnalyticsBento). */
export function Segmented({ items, value, onChange, label, className }: {
  items: React.ReactNode[];
  value: number;
  onChange: (i: number) => void;
  label: string;
  className?: string;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = React.useState({ x: 0, w: 0, animar: false });
  React.useLayoutEffect(() => {
    const medir = () => {
      const b = refs.current[value];
      // Primeira medida (ou vinda de 0, com o diálogo fechado): aparece já no lugar, sem deslizar
      if (b) setThumb((t) => ({ x: b.offsetLeft, w: b.offsetWidth, animar: t.w > 0 }));
    };
    medir();
    // Mede de novo quando os botões mudam de tamanho: fonte que carrega depois, diálogo que abre (fechado mede 0), contagem que muda
    const ro = new ResizeObserver(medir);
    refs.current.forEach((b) => b && ro.observe(b));
    return () => ro.disconnect();
  }, [value, items.length]);
  return (
    <div role="tablist" aria-label={label} className={cn('relative inline-grid h-9 auto-cols-auto grid-flow-col rounded-xl bg-muted p-[3px]', className)}>
      <div
        className="absolute bottom-[3px] top-[3px] rounded-[9px] bg-background shadow-sm ring-1 ring-border transition-[transform,width] duration-300 [transition-timing-function:cubic-bezier(.2,.9,.25,1)]"
        style={{ width: thumb.w, transform: `translateX(${thumb.x - 3}px)`, left: 3, transitionDuration: thumb.animar ? undefined : '0ms' }}
      />
      {items.map((it, i) => (
        <button
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          role="tab"
          type="button"
          aria-selected={i === value}
          onClick={() => onChange(i)}
          className={cn(
            'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[9px] px-3 text-xs font-medium tracking-[-0.01em] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            i === value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {it}
        </button>
      ))}
    </div>
  );
}

/** Número pequeno ao lado do rótulo de um segmento. */
export function Contagem({ n, tom = 'neutro' }: { n: number; tom?: 'neutro' | 'verde' | 'vermelho' }) {
  return (
    <span
      className={cn(
        'num rounded-md px-1.5 py-px text-[11px]',
        tom === 'verde' && 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
        tom === 'vermelho' && 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
        tom === 'neutro' && 'bg-foreground/[.07] text-foreground/70',
      )}
    >
      {n}
    </span>
  );
}
