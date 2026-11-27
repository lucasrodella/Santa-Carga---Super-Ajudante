import * as React from 'react';
import { cn } from '@/lib/utils';

/** Campo com botão dentro (ex.: o relógio do seletor de horário). Mesmo visual do Input. */
export function InputGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex h-9 w-full min-w-0 items-center rounded-xl border border-input bg-card shadow-xs transition-[border-color,box-shadow]',
        'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40 data-disabled:opacity-50',
        'has-[[aria-invalid=true]]:border-rose-500',
        className,
      )}
      {...props}
    />
  );
}

export function InputGroupInput({ className, ...props }: React.ComponentProps<'input'>) {
  return <input className={cn('h-full min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground', className)} {...props} />;
}

export function InputGroupAddon({ className, align: _align, ...props }: React.ComponentProps<'div'> & { align?: 'inline-start' | 'inline-end' }) {
  return <div className={cn('flex shrink-0 items-center pr-1', className)} {...props} />;
}

export function InputGroupButton({ className, size: _size, ...props }: React.ComponentProps<'button'> & { size?: string }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors',
        'hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none [&_svg]:size-4',
        className,
      )}
      {...props}
    />
  );
}
