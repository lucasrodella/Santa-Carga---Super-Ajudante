'use client';
import * as React from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

export const campo =
  'h-9 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base shadow-xs sm:text-sm outline-none transition-[border-color,box-shadow] ' +
  'placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50';

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input className={cn(campo, className)} {...props} />;
}

type Opcao = { value: string; label: React.ReactNode };
type Grupo = { label?: string; opcoes: Opcao[] };

/** Lê os <option> e <optgroup> do jeito que as páginas já escrevem para o <select> nativo. */
function lerOpcoes(children: React.ReactNode) {
  const grupos: Grupo[] = [{ opcoes: [] }];
  let vazio: React.ReactNode;
  const opcao = (el: React.ReactElement<any>, g: Grupo) => {
    const value = String(el.props.value ?? '');
    if (value === '') vazio = el.props.children; // o Radix não aceita item com valor vazio: vira o texto de "nada escolhido"
    else g.opcoes.push({ value, label: el.props.children });
  };
  React.Children.forEach(children, (el: any) => {
    if (!React.isValidElement<any>(el)) return;
    if (el.type === 'optgroup') {
      const g: Grupo = { label: el.props.label, opcoes: [] };
      React.Children.forEach(el.props.children, (o) => React.isValidElement(o) && opcao(o, g));
      grupos.push(g);
    } else {
      if (grupos.at(-1)!.label) grupos.push({ opcoes: [] }); // option solta depois de um optgroup fica no fim, na mesma ordem do nativo
      opcao(el, grupos.at(-1)!);
    }
  });
  return { grupos: grupos.filter((g) => g.opcoes.length), vazio };
}

/**
 * Lista de escolha no visual do painel (Radix). Mesmas props do <select> nativo: <option>/<optgroup> como filhos,
 * value/defaultValue, name, required, disabled e onChange com e.target.value.
 */
export function Select({ className, children, value, defaultValue, onChange, name, required, disabled, id, 'aria-label': ariaLabel }: React.ComponentProps<'select'>) {
  const { grupos, vazio } = lerOpcoes(children);
  return (
    <SelectPrimitive.Root
      value={value === undefined ? undefined : String(value ?? '')}
      defaultValue={defaultValue === undefined ? undefined : String(defaultValue)}
      onValueChange={(v) => onChange?.({ target: { value: v }, currentTarget: { value: v } } as any)}
      name={name}
      required={required}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(campo, 'flex items-center justify-between gap-2 text-left text-foreground data-placeholder:text-muted-foreground', className)}
      >
        <span className="min-w-0 truncate"><SelectPrimitive.Value placeholder={vazio} /></span>
        <SelectPrimitive.Icon asChild><ChevronDown className="size-4 shrink-0 opacity-50" aria-hidden /></SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      {/* Sem Portal de propósito: dentro de um <dialog> modal, o que vai para o <body> fica atrás do diálogo */}
      <SelectPrimitive.Content
        position="popper"
        sideOffset={6}
        collisionPadding={8}
        className="z-50 max-h-[min(320px,var(--radix-select-content-available-height))] min-w-(--radix-select-trigger-width) overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-lg"
      >
        <SelectPrimitive.Viewport className="p-1">
          {grupos.map((g, i) => (
            <SelectPrimitive.Group key={i}>
              {g.label && <SelectPrimitive.Label className="px-2.5 pb-1 pt-2 text-xs text-muted-foreground">{g.label}</SelectPrimitive.Label>}
              {g.opcoes.map((o) => (
                <SelectPrimitive.Item
                  key={o.value}
                  value={o.value}
                  className="relative flex min-h-8 cursor-default select-none items-center rounded-lg py-1.5 pl-2.5 pr-8 text-sm outline-none data-highlighted:bg-muted data-disabled:opacity-50"
                >
                  <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-2.5"><Check className="size-4" aria-hidden /></SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Group>
          ))}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Root>
  );
}

/** Rótulo pequeno acima do campo. */
export function Field({ label, className, children }: { label: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn('grid min-w-0 content-start gap-1.5 text-[13px] tracking-[-0.01em] text-muted-foreground', className)}>
      {label}
      {children}
    </label>
  );
}

export function SearchInput({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" className="pl-9" {...props} />
    </div>
  );
}
