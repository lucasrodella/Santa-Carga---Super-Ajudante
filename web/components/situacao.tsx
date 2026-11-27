'use client';
import { cn } from '@/lib/utils';

/** Situação da tomada: bolinha colorida e o texto. */
const TONS = {
  verde: ['bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', 'bg-emerald-500'],
  vermelho: ['bg-rose-500/10 text-rose-700 dark:text-rose-300', 'bg-rose-500'],
  cinza: ['bg-muted text-muted-foreground', 'bg-slate-400'],
};
export const Situacao = ({ tom, title, children }: { tom: keyof typeof TONS; title?: string; children: React.ReactNode }) => (
  <span title={title} className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium', TONS[tom][0])}>
    <i className={cn('size-1.5 shrink-0 rounded-full', TONS[tom][1])} />
    {children}
  </span>
);
