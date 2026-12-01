'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, Pencil } from 'lucide-react';
import { GraficoLinha } from '@/components/ui/analytics-bento';
import { Imagens, ROTULO, type Imagem } from '@/components/imagens';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle, Erro } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { api, baixar } from '@/lib/api';
import { meses, nomeMes } from '@/lib/meses';

type Cliente = {
  id: number; nome: string; total: number;
  por_dia: { dia: string; quantidade: number }[];
  por_totem: { totem_id: number; nome: string; quantidade: number }[];
  campanhas: { id: string; nome: string; total: number }[];
  historico: { mes: string; total: number }[];
  imagens: Imagem[];
};
const num = (n: number) => n.toLocaleString('pt-BR');
const diaCurto = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const mesCurto = (m: string) => `${m.slice(5, 7)}/${m.slice(2, 4)}`;

export default function PaginaDoCliente() {
  const [id, setId] = useState('');
  const [mes, setMes] = useState(meses[1]);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [prompt, setPrompt] = useState<{ prompt: string; anexos: Imagem[] } | null>(null);
  const [texto, setTexto] = useState('');
  const [gerais, setGerais] = useState<Imagem[]>([]);
  const [nome, setNome] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setId(q.get('id') ?? '');
    if (meses.includes(q.get('mes') ?? '')) setMes(q.get('mes')!);
  }, []);
  useEffect(() => {
    if (!id) return;
    setErro('');
    api<Cliente>(`/admin/clientes/${id}?mes=${mes}`).then(setCliente).catch((e) => setErro(e.message));
    api(`/admin/clientes/${id}/prompt?mes=${mes}`).then((p) => { setPrompt(p); setTexto(p.prompt); }).catch((e) => setErro(e.message));
    api<Imagem[]>('/admin/imagens').then(setGerais).catch(() => {});
  }, [id, mes, versao]);

  async function renomear(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(`/admin/clientes/${id}`, { method: 'PUT', json: { nome } });
      setNome(null);
      setVersao((v) => v + 1);
    } catch (e: any) { setErro(e.message); }
  }
  async function copiar() {
    await navigator.clipboard.writeText(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  const faltam = [
    !cliente?.imagens.some((i) => i.tipo === 'logo') && 'o logo do cliente (aqui embaixo)',
    !gerais.some((i) => i.tipo === 'mascote') && 'o mascote (em Configurações)',
    !gerais.some((i) => i.tipo === 'referencia') && 'a referência de estilo (em Configurações)',
  ].filter(Boolean);

  return (
    <div className="grid gap-4">
      <div><Link href="/relatorios" className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" aria-hidden /> Relatórios</Link></div>
      <Erro>{erro}</Erro>

      {cliente && (
        <>
          <Card>
            {nome === null ? (
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-[26px] font-semibold tracking-[-0.03em]">{cliente.nome}</h2>
                <Button variant="ghost" size="icon-sm" aria-label="Renomear cliente" onClick={() => setNome(cliente.nome)}><Pencil /></Button>
              </div>
            ) : (
              <form onSubmit={renomear} className="flex flex-wrap items-end gap-2">
                <Field label="Nome do cliente (vai na imagem)" className="min-w-0 flex-1 sm:max-w-md">
                  <Input value={nome} required maxLength={100} autoFocus onChange={(e) => setNome(e.target.value)} />
                </Field>
                <Button type="submit">Salvar</Button>
                <Button type="button" variant="ghost" onClick={() => setNome(null)}>Cancelar</Button>
              </form>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-[240px_auto] sm:items-end">
              <Field label="Mês">
                <Select value={mes} onChange={(e) => setMes(e.target.value)}>
                  {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
                </Select>
              </Field>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-[18px] border border-border bg-muted/40 p-4">
                <div className="text-[13px] text-muted-foreground">Exibições em {nomeMes(mes).toLowerCase()}</div>
                <div className="num mt-2 text-[28px] font-medium leading-none sm:text-[36px]">{num(cliente.total)}</div>
              </div>
              {cliente.por_totem.slice(0, 2).map((t) => (
                <div key={t.totem_id} className="rounded-[18px] border border-border bg-muted/40 p-4">
                  <div className="truncate text-[13px] text-muted-foreground">{t.nome}</div>
                  <div className="num mt-2 text-[28px] font-medium leading-none sm:text-[36px]">{num(t.quantidade)}</div>
                </div>
              ))}
            </div>

            {cliente.por_dia.length > 1 && (
              <GraficoLinha className="mt-6 h-[220px]" name="Exibições" caption="Exibições por dia"
                series={cliente.por_dia.map((d) => ({ label: diaCurto(d.dia), value: d.quantidade }))} />
            )}

            {!!cliente.total && (
              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="m-0 text-[15px] font-semibold tracking-[-0.02em]">Por totem</h3>
                  <ul className="m-0 mt-2 list-none divide-y divide-border p-0 text-sm">
                    {cliente.por_totem.map((t) => <li key={t.totem_id} className="flex justify-between gap-3 py-2"><span>{t.nome}</span><span className="num font-medium">{num(t.quantidade)}</span></li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="m-0 text-[15px] font-semibold tracking-[-0.02em]">Campanhas</h3>
                  <ul className="m-0 mt-2 list-none divide-y divide-border p-0 text-sm">
                    {cliente.campanhas.map((c) => <li key={c.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{c.nome}</span><span className="num font-medium">{num(c.total)}</span></li>)}
                  </ul>
                </div>
              </div>
            )}

            {cliente.historico.length > 1 && (
              <>
                <h3 className="m-0 mt-8 text-[15px] font-semibold tracking-[-0.02em]">Mês a mês</h3>
                <GraficoLinha className="mt-2 h-[200px]" name="Exibições" caption="Total de exibições por mês"
                  series={cliente.historico.map((h) => ({ label: mesCurto(h.mes), value: h.total }))} />
              </>
            )}
          </Card>

          <Card>
            <CardTitle>Imagem para o cliente</CardTitle>
            <CardDescription className="mt-1">
              Copie o prompt, abra o Google Flow, anexe as imagens nesta ordem e gere a arte. Os números já são os de {nomeMes(mes).toLowerCase()}.
            </CardDescription>
            {!cliente.total && <p className="mb-0 mt-3 text-[13px] font-medium text-rose-600 dark:text-rose-400">Sem exibições neste mês: envie os PDFs antes de gerar a imagem.</p>}
            {!!faltam.length && <p className="mb-0 mt-3 text-[13px] text-amber-700 dark:text-amber-300">Falta enviar {faltam.join(', ')}.</p>}
            {prompt && (
              <>
                <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={14} aria-label="Prompt do Google Flow"
                  className="mt-4 w-full resize-y rounded-[14px] border border-border bg-muted/30 p-3 font-mono text-[12.5px] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button onClick={() => copiar().catch(() => setErro('Não foi possível copiar: selecione o texto e copie com Ctrl+C.'))}>
                    {copiado ? <Check /> : <Copy />} {copiado ? 'Copiado' : 'Copiar prompt'}
                  </Button>
                  {texto !== prompt.prompt && <Button variant="ghost" onClick={() => setTexto(prompt.prompt)}>Desfazer mudanças</Button>}
                </div>
                {!!prompt.anexos.length && (
                  <ol className="m-0 mt-4 grid list-none gap-2 p-0">
                    {prompt.anexos.map((a, i) => (
                      <li key={a.id} className="flex items-center gap-3 text-sm">
                        <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{ROTULO[a.tipo]} <span className="text-muted-foreground">· {a.nome}</span></span>
                        <Button variant="outline" size="sm" onClick={() => baixar(`/admin/imagens/${a.id}`, `${i + 1} - ${a.nome}`).catch((e) => setErro(e.message))}><Download /> Baixar</Button>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </Card>

          <Card>
            <CardTitle>Imagens do cliente</CardTitle>
            <CardDescription className="mt-1">O logo vai em todo prompt deste cliente. Outras imagens (fachada, produto) entram como apoio.</CardDescription>
            <div className="mt-4"><Imagens anunciante={cliente.id} tipos={['logo', 'outra']} imagens={cliente.imagens} onMudou={() => setVersao((v) => v + 1)} /></div>
          </Card>
        </>
      )}
    </div>
  );
}
