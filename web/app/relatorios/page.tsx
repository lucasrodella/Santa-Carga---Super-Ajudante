'use client';
import { useEffect, useState } from 'react';
import { FileChartColumn, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, Erro, Vazio } from '@/components/ui/card';
import { Field, Select } from '@/components/ui/input';
import { api } from '@/lib/api';

type Linha = { totem_id: number; nome: string; percentual: number | null; horas_no_ar: number; horas_horario: number; horas_sem_dados: number; kwh: number };

// Os últimos 12 meses, do atual para trás (AAAA-MM no horário de Brasília)
const meses = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.now() - 3 * 36e5);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - i);
  return d.toISOString().slice(0, 7);
});
const nomeMes = (m: string) => {
  const s = new Date(m + '-15T12:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return s[0].toUpperCase() + s.slice(1);
};
const num = (n: number, casas = 1) => n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

export default function Relatorios() {
  const [mes, setMes] = useState(meses[0]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    setErro('');
    setLinhas(null);
    api<Linha[]>(`/admin/relatorio?mes=${mes}`).then(setLinhas).catch((e) => setErro(e.message));
  }, [mes]);

  const comHorario = linhas?.filter((l) => l.horas_horario > 0) ?? [];
  const horario = comHorario.reduce((s, l) => s + l.horas_horario, 0);
  const noAr = comHorario.reduce((s, l) => s + l.horas_no_ar, 0);
  const kwh = linhas?.reduce((s, l) => s + l.kwh, 0) ?? 0;

  return (
    <div className="grid gap-4">
      <Card className="sem-impressao">
        <div className="grid gap-3 sm:grid-cols-[240px_auto] sm:items-end">
          <Field label="Mês">
            <Select value={mes} onChange={(e) => setMes(e.target.value)}>
              {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
            </Select>
          </Field>
          <div>
            <Button type="button" variant="outline" disabled={!linhas?.length} onClick={() => print()}><Printer /> Imprimir / PDF</Button>
          </div>
        </div>
      </Card>

      <Erro>{erro}</Erro>

      {linhas && (
        <Card>
          <div className="text-[13px] text-muted-foreground">Relatório de funcionamento dos totens</div>
          <h2 className="m-0 mt-1 text-[26px] font-semibold tracking-[-0.03em]">{nomeMes(mes)}</h2>
          {mes === meses[0] && <div className="mt-1 text-[13px] text-muted-foreground">Mês em andamento: conta até agora.</div>}

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ['No ar no horário', horario ? `${num((noAr / horario) * 100)}%` : '—'],
              ['Horas no ar', `${num(noAr)} h`],
              ['Consumo', `${num(kwh, 2)} kWh`],
            ].map(([rotulo, valor]) => (
              <div key={rotulo} className="rounded-[18px] border border-border bg-muted/40 p-4">
                <div className="text-[13px] text-muted-foreground">{rotulo}</div>
                <div className="num mt-2 text-[28px] font-medium leading-none sm:text-[36px]">{valor}</div>
              </div>
            ))}
          </div>

          {!linhas.length ? (
            <Vazio icone={<FileChartColumn />} titulo="Nenhum totem cadastrado" />
          ) : (
            <div className="mt-6 overflow-x-auto print:overflow-visible">
              <table className="w-full min-w-[640px] border-collapse text-sm print:min-w-0 print:text-xs">
                <thead>
                  <tr>
                    {['Totem', '% no ar', 'Horas no ar', 'Horas de funcionamento', 'Sem dados', 'kWh'].map((h, i) => (
                      <th key={h} className={`bg-card pb-2 text-xs font-medium tracking-[-0.01em] text-muted-foreground ${i ? 'text-right' : 'text-left'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.totem_id} className="border-t border-border">
                      <td className="py-[11px] font-medium">{l.nome}</td>
                      <td className="num py-[11px] text-right font-medium">
                        {l.percentual === null ? <span className="font-normal text-muted-foreground">{l.horas_sem_dados ? 'Sem dados' : 'Sem horário'}</span> : `${num(l.percentual)}%`}
                      </td>
                      <td className="num py-[11px] text-right">{num(l.horas_no_ar)} h</td>
                      <td className="num py-[11px] text-right text-muted-foreground">{num(l.horas_horario)} h</td>
                      <td className="num py-[11px] text-right text-muted-foreground">{l.horas_sem_dados ? `${num(l.horas_sem_dados)} h` : '—'}</td>
                      <td className="num py-[11px] text-right">{num(l.kwh, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mb-0 mt-4 text-[13px] text-muted-foreground">
            % no ar: parte das horas de funcionamento em que o totem estava ligado e conectado.
            {' '}Sem dados: horas em que o sistema estava desligado (não entram no %).
            {' '}O consumo conta só as leituras feitas com o sistema ligado.
          </p>
        </Card>
      )}
    </div>
  );
}
