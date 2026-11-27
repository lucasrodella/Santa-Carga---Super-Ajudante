import * as React from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      className={cn('relative min-w-0 rounded-[28px] border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-6', className)}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return <h2 className={cn('m-0 text-[17px] font-semibold tracking-[-0.02em]', className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p className={cn('m-0 text-[13px] tracking-[-0.01em] text-muted-foreground', className)} {...props} />;
}

/** Aviso de erro abaixo de formulários e listas. */
export function Erro({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="m-0 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
      {children}
    </p>
  );
}

/** Estado vazio de listas. */
export function Vazio({ icone, titulo, children }: { icone: React.ReactNode; titulo: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <div className="mb-1 grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-5">{icone}</div>
      <div className="text-[15px] font-semibold tracking-[-0.02em]">{titulo}</div>
      {children && <div className="max-w-sm text-[13px] text-muted-foreground">{children}</div>}
    </div>
  );
}
