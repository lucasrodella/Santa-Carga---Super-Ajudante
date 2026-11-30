'use client';
import { useEffect, useState } from 'react';
import { BellOff, ChevronLeft, ChevronRight, Zap } from 'lucide-react';
import { GraficoLinha } from '@/components/ui/analytics-bento';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { api, data, dataHora } from '@/lib/api';

const hojeBR = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
const somarDia = (dia: string, n: number) => new Date(Date.parse(dia + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const hora = (s: string) => new Date(s).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

/** Consumo do dia (W, leitura a cada 3 min com o sistema ligado), com setas para os outros dias. */
export function ConsumoTotem({ totemId }: { totemId: string }) {
  const [dia, setDia] = useState(hojeBR);
  const [leituras, setLeituras] = useState<{ em: string; potencia_w: number }[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    setErro('');
    setLeituras(null);
    api(`/admin/totens/${totemId}/consumo?dia=${dia}`).then(setLeituras).catch((e) => setErro(e.message));
  }, [totemId, dia]);

  // Como no relatório: cada leitura vale até a próxima, no máximo 5 min
  const ms = leituras?.map((l) => Date.parse(l.em)) ?? [];
  const fimDoDia = Math.min(Date.parse(dia + 'T00:00:00-03:00') + 864e5, Date.now());
  const wh = leituras?.reduce((s, l, i) => s + l.potencia_w * Math.min((ms[i + 1] ?? fimDoDia) - ms[i], 5 * 60_000), 0) ?? 0;
  const media = leituras?.length ? leituras.reduce((s, l) => s + l.potencia_w, 0) / leituras.length : 0;
  const ehHoje = dia === hojeBR();

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0">
          <CardTitle>Consumo</CardTitle>
          <CardDescription className="num mt-0.5">
            {leituras?.length ? `Média ${media.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} W · ${(wh / 36e8).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWh` : 'Leitura a cada 3 minutos'}
          </CardDescription>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Dia anterior" onClick={() => setDia(somarDia(dia, -1))}><ChevronLeft /></Button>
          <span className="num min-w-[88px] text-center text-[13px] font-medium">{ehHoje ? 'Hoje' : data(dia)}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Dia seguinte" disabled={ehHoje} onClick={() => setDia(somarDia(dia, 1))}><ChevronRight /></Button>
        </div>
      </div>
      <Erro>{erro}</Erro>
      {leituras && (leituras.length < 2
        ? <Vazio icone={<Zap />} titulo="Sem leituras neste dia">A tomada estava desligada, sem conexão ou o sistema estava fora do ar.</Vazio>
        : <GraficoLinha className="mt-4 h-[220px]" name="Consumo" caption={`${hora(leituras[0].em)} às ${hora(leituras[leituras.length - 1].em)} · W`}
            series={leituras.map((l) => ({ label: hora(l.em), value: l.potencia_w }))} prefix="" />)}
    </Card>
  );
}

const TIPOS: Record<string, string> = { offline: 'Tomada sem conexão', desligada: 'Energia desligada', sem_consumo: 'TV sem consumo' };
const duracao = (de: string, ate: string) => {
  const min = Math.round((Date.parse(ate) - Date.parse(de)) / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
};

/** Os últimos 20 alertas do totem (os que foram ou iriam para o Telegram). */
export function AlertasTotem({ totemId }: { totemId: string }) {
  const [alertas, setAlertas] = useState<{ tipo: string; aberto_em: string; fechado_em: string | null }[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { api(`/admin/totens/${totemId}/alertas`).then(setAlertas).catch((e) => setErro(e.message)); }, [totemId]);

  return (
    <Card>
      <CardTitle>Alertas recentes</CardTitle>
      <Erro>{erro}</Erro>
      {alertas && (!alertas.length
        ? <Vazio icone={<BellOff />} titulo="Nenhum alerta" />
        : (
          <ul className="m-0 mt-3 grid list-none p-0">
            {alertas.map((a) => (
              <li key={a.aberto_em + a.tipo} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-border py-2.5 text-sm first:border-t-0">
                <span className={`size-2 shrink-0 rounded-full ${a.fechado_em ? 'bg-muted-foreground/40' : 'bg-rose-500'}`} aria-hidden />
                <span className="font-medium">{TIPOS[a.tipo] ?? a.tipo}</span>
                <span className="num text-[13px] text-muted-foreground">{dataHora(a.aberto_em)}</span>
                <span className="num ml-auto text-[13px] text-muted-foreground">
                  {a.fechado_em ? `durou ${duracao(a.aberto_em, a.fechado_em)}` : <span className="font-medium text-rose-600 dark:text-rose-400">Em aberto</span>}
                </span>
              </li>
            ))}
          </ul>
        ))}
    </Card>
  );
}
