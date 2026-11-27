'use client';
import * as React from 'react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

// Sem Portal de propósito: dentro de um <dialog> modal, o que vai para o <body> fica atrás do diálogo
export function PopoverContent({ className, align = 'center', sideOffset = 6, ...props }: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Content
      align={align}
      sideOffset={sideOffset}
      collisionPadding={8}
      className={cn('z-50 flex flex-col rounded-2xl border border-border bg-popover text-popover-foreground shadow-lg outline-none', className)}
      {...props}
    />
  );
}
