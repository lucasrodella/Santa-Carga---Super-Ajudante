'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FileChartColumn, FileUp, Printer } from 'lucide-react';
import { EnvioPdfs } from '@/components/envio-pdfs';
import { GraficoLinha } from '@/components/ui/analytics-bento';
import { Button } from '@/components/ui/button';
import { Card, Erro, Vazio } from '@/components/ui/card';
import { Field, Select } from '@/components/ui/input';
import { api } from '@/lib/api';
import { meses, nomeMes } from '@/lib/meses';

type Mes = {
  total: number; dias: number;
  por_dia: { dia: string; quantidade: number }[];
  clientes: { id: number; nome: string; total: number; por_totem: Record<string, number> }[];
  totens: { id: number; nome: string; total: number; clientes: number }[];
};

const num = (n: number) => n.toLocaleString('pt-BR');
const diaCurto = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const th = 'bg-card pb-2 text-xs font-medium tracking-[-0.01em] text-muted-foreground';

export default function Relatorios() {
  // Os PDFs saem no começo do mês seguinte: abre no mês passado
  const [mes, setMes] = useState(meses[1]);
  const [dados, setDados] = useState<Mes | null>(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    setErro('');
    setDados(null);
    api<Mes>(`/admin/veiculacao?mes=${mes}`).then(setDados).catch((e) => setErro(e.message));
  }, [mes, versao]);

  const mediaDia = dados?.dias ? Math.round(dados.total / dados.dias) : 0;

  return (
    <div className="grid gap-4">
      <Card className="sem-impressao">
        <div className="grid gap-3 sm:grid-cols-[240px_auto] sm:items-end">
          <Field label="Mês">
            <Select value={mes} onChange={(e) => setMes(e.target.value)}>
              {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
            </Select>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setEnviando(true)}><FileUp /> Enviar PDFs</Button>
            <Button type="button" variant="outline" disabled={!dados?.total} onClick={() => print()}><Printer /> Imprimir / PDF</Button>
          </div>
        </div>
      </Card>

      {enviando && (
        <EnvioPdfs onFechar={() => setEnviando(false)}
          onGravado={(m) => { if (meses.includes(m) && m !== mes) setMes(m); else setVersao((v) => v + 1); }} />
      )}

      <Erro>{erro}</Erro>

      {dados && (
        <Card>
          <div className="text-[13px] text-muted-foreground">Relatório de veiculação dos anúncios</div>
          <h2 className="m-0 mt-1 text-[26px] font-semibold tracking-[-0.03em]">{nomeMes(mes)}</h2>

          {!dados.total ? (
            <Vazio icone={<FileChartColumn />} titulo="Nenhuma exibição neste mês">
              Envie os PDFs de inserções baixados no sistema da Santa Carga.
            </Vazio>
          ) : (
            <>
              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  ['Exibições no mês', num(dados.total)],
                  ['Clientes com veiculação', num(dados.clientes.length)],
                  ['Média por dia', num(mediaDia)],
                ].map(([rotulo, valor]) => (
                  <div key={rotulo} className="rounded-[18px] border border-border bg-muted/40 p-4">
                    <div className="text-[13px] text-muted-foreground">{rotulo}</div>
                    <div className="num mt-2 text-[28px] font-medium leading-none sm:text-[36px]">{valor}</div>
                  </div>
                ))}
              </div>

              {dados.por_dia.length > 1 && (
                <GraficoLinha className="mt-6 h-[220px] print:hidden" name="Exibições" caption="Exibições por dia, todos os clientes"
                  series={dados.por_dia.map((d) => ({ label: diaCurto(d.dia), value: d.quantidade }))} />
              )}

              <h3 className="m-0 mt-8 text-[15px] font-semibold tracking-[-0.02em]">Por cliente</h3>
              <div className="mt-3 overflow-x-auto print:overflow-visible">
                <table className="w-full min-w-[560px] border-collapse text-sm print:min-w-0 print:text-xs">
                  <thead>
                    <tr>
                      <th className={`${th} text-left`}>Cliente</th>
                      {dados.totens.map((t) => <th key={t.id} className={`${th} text-right`}>{t.nome}</th>)}
                      <th className={`${th} text-right`}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.clientes.map((c) => (
                      <tr key={c.id} className="border-t border-border">
                        <td className="py-[11px] font-medium">
                          <Link href={`/relatorios/cliente?id=${c.id}&mes=${mes}`} className="rounded-md outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{c.nome}</Link>
                        </td>
                        {dados.totens.map((t) => (
                          <td key={t.id} className="num py-[11px] text-right text-muted-foreground">{c.por_totem[t.id] ? num(c.por_totem[t.id]) : '—'}</td>
                        ))}
                        <td className="num py-[11px] text-right font-medium">{num(c.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="m-0 mt-8 text-[15px] font-semibold tracking-[-0.02em]">Por totem</h3>
              <div className="mt-3 overflow-x-auto print:overflow-visible">
                <table className="w-full min-w-[360px] border-collapse text-sm print:min-w-0 print:text-xs">
                  <thead>
                    <tr>
                      <th className={`${th} text-left`}>Totem</th>
                      <th className={`${th} text-right`}>Clientes</th>
                      <th className={`${th} text-right`}>Exibições</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.totens.map((t) => (
                      <tr key={t.id} className="border-t border-border">
                        <td className="py-[11px] font-medium">{t.nome}</td>
                        <td className="num py-[11px] text-right text-muted-foreground">{num(t.clientes)}</td>
                        <td className="num py-[11px] text-right font-medium">{num(t.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
