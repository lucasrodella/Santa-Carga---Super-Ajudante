import * as React from 'react';
import { cn } from '@/lib/utils';

const variantes = {
  default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
  outline: 'border border-border bg-card shadow-sm hover:bg-muted',
  ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground',
  destrutivo: 'text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400',
};
const tamanhos = { default: 'h-9 px-4', sm: 'h-8 px-3 text-xs', icon: 'size-9', 'icon-sm': 'size-8' };

export type ButtonProps = React.ComponentProps<'button'> & { variant?: keyof typeof variantes; size?: keyof typeof tamanhos };

export function Button({ className, variant = 'default', size = 'default', ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium tracking-[-0.01em] outline-none',
        'transition-[color,background-color,transform] duration-200 focus-visible:ring-2 focus-visible:ring-ring active:scale-[.97]',
        'disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        variantes[variant], tamanhos[size], className,
      )}
      {...props}
    />
  );
}
