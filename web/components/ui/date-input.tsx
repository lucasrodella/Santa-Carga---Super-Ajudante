'use client';
import * as React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { campo } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const doisDigitos = (n: number) => String(n).padStart(2, '0');
const paraValor = (d: Date) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
const lerValor = (v: string) => {
  const [a, m, d] = v.slice(0, 10).split('-').map(Number);
  return a && m && d ? new Date(a, m - 1, d) : null;
};
const formatar = (v: string) => lerValor(v)?.toLocaleDateString('pt-BR') ?? '';
/** Texto digitado (só números, a máscara põe as barras) → AAAA-MM-DD; '' se apagou tudo; null se ainda incompleta ou inválida. */
export function lerDigitado(t: string) {
  const n = t.replace(/\D/g, '').slice(0, 8);
  if (!n) return '';
  if (n.length < 8) return null;
  const d = +n.slice(0, 2), m = +n.slice(2, 4), a = +n.slice(4);
  const data = new Date(a, m - 1, d);
  return a >= 1900 && data.getDate() === d && data.getMonth() === m - 1 ? paraValor(data) : null; // 31/02 não vira 03/03
}
const mesAno = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const porExtenso = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' });

/**
 * Campo de data no visual do painel, no lugar do <input type="date">: mesmo valor (AAAA-MM-DD),
 * value/onChange com e.target.value, name e required.
 */
export function DateInput({ value, onChange, name, required, className, 'aria-label': ariaLabel }: {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  name?: string;
  required?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const escolhida = lerValor(value ?? '');
  const hoje = new Date();
  const [aberto, setAberto] = React.useState(false);
  const [mes, setMes] = React.useState(() => escolhida ?? hoje);
  const [texto, setTexto] = React.useState(() => formatar(value ?? ''));
  React.useEffect(() => setTexto(formatar(value ?? '')), [value]);
  const mudar = (v: string) => { onChange({ target: { value: v } }); setAberto(false); };
  function digitar(t: string) {
    const n = t.replace(/\D/g, '').slice(0, 8);
    setTexto([n.slice(0, 2), n.slice(2, 4), n.slice(4)].filter(Boolean).join('/'));
    const v = lerDigitado(n);
    if (v !== null && v !== value) onChange({ target: { value: v } });
  }

  const ano = mes.getFullYear(), m = mes.getMonth();
  const vazios = new Date(ano, m, 1).getDay(); // semana começa no domingo
  const dias = new Date(ano, m + 1, 0).getDate();
  const igual = (a: Date | null, d: number) => !!a && a.getFullYear() === ano && a.getMonth() === m && a.getDate() === d;

  return (
    <Popover open={aberto} onOpenChange={(a) => { setAberto(a); if (a) setMes(escolhida ?? hoje); }}>
      <div className="relative min-w-0">
        <PopoverAnchor data-campo-data className={cn(campo, 'flex items-center gap-1 pr-0.5 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40', className)}>
          <input
            aria-label={ariaLabel}
            inputMode="numeric"
            placeholder="dd/mm/aaaa"
            value={texto}
            onChange={(e) => digitar(e.target.value)}
            onBlur={() => setTexto(formatar(value ?? ''))} // ficou pela metade: volta para a data que vale
            className="num h-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
          />
          <PopoverTrigger aria-label="Abrir calendário" className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <CalendarDays className="size-4" aria-hidden />
          </PopoverTrigger>
        </PopoverAnchor>
        {/* Só para o navegador cobrar o campo obrigatório e o formulário levar o valor; readOnly anularia a cobrança */}
        <input tabIndex={-1} aria-hidden name={name} required={required} value={value ?? ''} onChange={() => {}} className="pointer-events-none absolute inset-0 opacity-0" />
      </div>
      <PopoverContent align="start" className="w-[17.5rem] p-3">
        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Mês anterior" onClick={() => setMes(new Date(ano, m - 1, 1))}><ChevronLeft /></Button>
          <span className="text-sm font-medium first-letter:uppercase">{mesAno.format(mes)}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Próximo mês" onClick={() => setMes(new Date(ano, m + 1, 1))}><ChevronRight /></Button>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-0.5 text-center">
          {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <span key={i} className="py-1 text-xs text-muted-foreground" aria-hidden>{d}</span>)}
          {Array.from({ length: vazios }, (_, i) => <span key={`v${i}`} />)}
          {Array.from({ length: dias }, (_, i) => {
            const d = i + 1, data = new Date(ano, m, d), sel = igual(escolhida, d);
            return (
              <button
                key={d}
                type="button"
                aria-label={porExtenso.format(data)}
                aria-pressed={sel}
                onClick={() => mudar(paraValor(data))}
                className={cn(
                  'num grid h-8 place-items-center rounded-lg text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  sel ? 'bg-primary font-medium text-primary-foreground' : 'hover:bg-muted',
                  !sel && igual(hoje, d) && 'ring-1 ring-border',
                )}
              >
                {d}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between border-t border-border pt-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => mudar('')}>Limpar</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => mudar(paraValor(hoje))}>Hoje</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
