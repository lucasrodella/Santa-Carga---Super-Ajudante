import { cn } from '@/lib/utils';

/** Traço vertical fino entre informações da mesma linha (no lugar de "·" e "—" no texto). */
export function Divisoria({ className }: { className?: string }) {
  return <span aria-hidden className={cn('mx-2 inline-block h-3 w-px shrink-0 bg-foreground/20 align-[-1px]', className)} />;
}
