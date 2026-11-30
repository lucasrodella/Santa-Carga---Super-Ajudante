'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AlertTriangle, MonitorPlay, Moon, Plug, Power, PowerOff, RotateCw, Zap } from 'lucide-react';
import { CountUp } from '@/components/ui/analytics-bento';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirmar';
import { Card, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { Situacao } from '@/components/situacao';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

type Resumo = { no_ar: number; com_problema: number; fora_do_horario: number; sem_tomada: number; kwh_mes: number };

const PROBLEMAS: Record<string, string> = { offline: 'Tomada sem conexão', desligada: 'Energia desligada', sem_consumo: 'TV sem consumo' };
const hora = (s: string) => new Date(s).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
// Mesma ordem e regra do /resumo: com problema, no ar, fora do horário, sem tomada
const grupo = (t: any) => (!t.tomada_id ? 3 : t.fora_do_horario ? 2 : t.problema ? 0 : 1);

function Cartao({ href, icone: Icone, rotulo, valor, detalhe, tom }: { href: string; icone: typeof MonitorPlay; rotulo: string; valor: React.ReactNode; detalhe?: React.ReactNode; tom?: string }) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-4 rounded-[22px] border border-border bg-card p-4 shadow-sm outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className={cn('grid size-11 shrink-0 place-items-center rounded-2xl bg-muted', tom)}><Icone className="size-5" aria-hidden /></div>
      <div className="min-w-0">
        <div className="text-[13px] text-muted-foreground">{rotulo}</div>
        <div className="num mt-1 text-[26px] font-medium leading-none">{valor}</div>
      </div>
      {detalhe && <div className="ml-auto text-right text-xs text-muted-foreground">{detalhe}</div>}
    </Link>
  );
}

export default function Principal() {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [totens, setTotens] = useState<any[] | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [erro, setErro] = useState('');

  const carregar = () => Promise.all([api<Resumo>('/admin/resumo'), api<any[]>('/admin/totens')])
    .then(([r, t]) => { setResumo(r); setTotens(t); setErro(''); })
    .catch((e) => setErro(e.message));

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 30_000);
    return () => clearInterval(t);
  }, []);

  async function agir(t: any, acao: 'ligar' | 'desligar' | 'reiniciar') {
    if (acao === 'desligar' && !(await confirmar({ titulo: `Desligar a tomada de ${t.nome}?`, mensagem: 'A TV e a box ficam sem energia até alguém ligar de novo ou até o próximo horário de ligar.', botao: 'Desligar' }))) return;
    if (acao === 'reiniciar' && !(await confirmar({ titulo: `Reiniciar ${t.nome}?`, mensagem: 'A TV e a box ficam 15 s sem energia e voltam sozinhas.', botao: 'Reiniciar', perigo: false }))) return;
    setOcupado(t.id);
    try {
      if (acao === 'reiniciar') await api(`/admin/totens/${t.id}/reiniciar`, { method: 'POST' });
      else await api(`/admin/totens/${t.id}/tomada`, { method: 'POST', json: { ligar: acao === 'ligar' } });
      await carregar();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(null);
    }
  }

  const lista = [...(totens ?? [])].sort((a, b) => grupo(a) - grupo(b) || a.nome.localeCompare(b.nome, 'pt-BR'));

  return (
    <div className="grid gap-4">
      <Erro>{erro}</Erro>
      {resumo && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Cartao href="/totens" icone={MonitorPlay} rotulo="No ar" valor={<CountUp value={resumo.no_ar} />} tom="text-emerald-600 dark:text-emerald-400"
            detalhe={resumo.sem_tomada ? <>{resumo.sem_tomada} sem tomada</> : null} />
          <Cartao href="/totens" icone={AlertTriangle} rotulo="Com problema" valor={<CountUp value={resumo.com_problema} />}
            tom={resumo.com_problema ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400' : undefined} />
          <Cartao href="/totens" icone={Moon} rotulo="Fora do horário" valor={<CountUp value={resumo.fora_do_horario} />} />
          <Cartao href="/relatorios" icone={Zap} rotulo="kWh no mês" valor={resumo.kwh_mes.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
        </div>
      )}

      {totens && (
        <Card className="overflow-hidden p-0 sm:p-0">
          <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-6">
            <CardTitle>Totens</CardTitle>
            <span className="text-xs text-muted-foreground">Tomadas lidas a cada 3 min</span>
          </div>
          {!lista.length ? (
            <Vazio icone={<MonitorPlay />} titulo="Nenhum totem cadastrado">Cadastre em Totens e escolha a tomada inteligente de cada um.</Vazio>
          ) : (
            <ul className="m-0 list-none divide-y divide-border p-0">
              {lista.map((t) => {
                const g = grupo(t), tom = t.tomada;
                return (
                  <li key={t.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-5 sm:px-6">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <i className={cn('size-2.5 shrink-0 rounded-full', ['bg-rose-500', 'bg-emerald-500', 'bg-slate-400', 'bg-slate-300 dark:bg-slate-600'][g])} aria-hidden />
                      <div className="min-w-0">
                        <Link href={`/totens/totem?id=${t.id}`} className="block truncate rounded-md text-[15px] font-semibold tracking-[-0.02em] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{t.nome}</Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {g === 0 && <Situacao tom="vermelho">{PROBLEMAS[t.problema] ?? t.problema}{t.problema_desde && <span className="num"> desde {hora(t.problema_desde)}</span>}</Situacao>}
                          {g === 1 && <Situacao tom="verde">{tom?.online && tom.ligada ? <>No ar · <span className="num">{(tom.potencia_w ?? 0).toLocaleString('pt-BR')} W</span></> : 'No ar'}</Situacao>}
                          {g === 2 && <Situacao tom="cinza"><Moon className="size-3" aria-hidden /> Fora do horário</Situacao>}
                          {g === 3 && <Situacao tom="cinza"><Plug className="size-3" aria-hidden /> Sem tomada</Situacao>}
                        </div>
                      </div>
                    </div>
                    {t.tomada_id && (
                      <div className="flex gap-1.5 sm:shrink-0">
                        <Button size="sm" variant="outline" disabled={ocupado === t.id || tom?.ligada === true} onClick={() => agir(t, 'ligar')}><Power /> Ligar</Button>
                        <Button size="sm" variant="outline" disabled={ocupado === t.id || tom?.ligada === false} onClick={() => agir(t, 'desligar')}><PowerOff /> Desligar</Button>
                        <Button size="sm" variant="outline" disabled={ocupado === t.id || !tom?.online || tom.ligada !== true} onClick={() => agir(t, 'reiniciar')} title="Desliga a TV e a box por 15 s (só com a energia ligada)"><RotateCw /> Reiniciar</Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
