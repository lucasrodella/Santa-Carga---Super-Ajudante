'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, FileUp, MonitorPlay, Pencil, Trash2 } from 'lucide-react';
import { EmpresaForm, type Empresa } from '@/components/empresa-form';
import { EnvioPdfs } from '@/components/envio-pdfs';
import { Imagens, ROTULO, type Imagem } from '@/components/imagens';
import { Situacao } from '@/components/situacao';
import { GraficoLinha } from '@/components/ui/analytics-bento';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle, Erro } from '@/components/ui/card';
import { confirmar } from '@/components/ui/confirmar';
import { Field, Select } from '@/components/ui/input';
import { api, baixar } from '@/lib/api';
import { meses, nomeMes } from '@/lib/meses';

type Pagina = Empresa & {
  total: number;
  totens: { id: number; nome: string }[];
  por_dia: { dia: string; quantidade: number }[];
  por_totem: { totem_id: number; nome: string; quantidade: number }[];
  campanhas: { id: string; nome: string; total: number }[];
  historico: { mes: string; total: number }[];
  imagens: Imagem[];
};
const num = (n: number) => n.toLocaleString('pt-BR');
const diaCurto = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const mesCurto = (m: string) => `${m.slice(5, 7)}/${m.slice(2, 4)}`;
/** Link do WhatsApp: só com DDD (10 dígitos ou mais); sem o 55 na frente, põe. */
function linkWhats(w: string) {
  const d = w.replace(/\D/g, '');
  return d.length < 10 ? null : `https://wa.me/${d.length <= 11 ? '55' + d : d}`;
}

export default function PaginaDaEmpresa() {
  const router = useRouter();
  const [id, setId] = useState('');
  const [mes, setMes] = useState(meses[1]);
  const [empresa, setEmpresa] = useState<Pagina | null>(null);
  const [prompt, setPrompt] = useState<{ prompt: string; anexos: Imagem[] } | null>(null);
  const [texto, setTexto] = useState('');
  const [gerais, setGerais] = useState<Imagem[]>([]);
  const [editando, setEditando] = useState(false);
  const [enviando, setEnviando] = useState(false);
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
    api<Pagina>(`/admin/clientes/${id}?mes=${mes}`).then(setEmpresa).catch((e) => setErro(e.message));
    api(`/admin/clientes/${id}/prompt?mes=${mes}`).then((p) => { setPrompt(p); setTexto(p.prompt); }).catch((e) => setErro(e.message));
    api<Imagem[]>('/admin/imagens').then(setGerais).catch(() => {});
  }, [id, mes, versao]);

  async function excluir() {
    if (!empresa || !(await confirmar({ titulo: `Excluir "${empresa.nome}"?`, mensagem: 'O cadastro e as imagens dele saem do sistema. Os totens dele ficam sem parceiro.' }))) return;
    try {
      await api(`/admin/clientes/${empresa.id}`, { method: 'DELETE' });
      router.push('/clientes');
    } catch (e: any) { setErro(e.message); }
  }
  async function copiar() {
    // Pelo Tailscale o painel abre em http: aí o navegador não libera navigator.clipboard, e o jeito é selecionar e copiar
    if (window.isSecureContext && navigator.clipboard) await navigator.clipboard.writeText(texto);
    else {
      const caixa = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt do Google Flow"]');
      caixa?.select();
      if (!caixa || !document.execCommand('copy')) throw new Error('cópia recusada');
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  const faltam = [
    !empresa?.imagens.some((i) => i.tipo === 'logo') && 'o logo (aqui embaixo)',
    !gerais.some((i) => i.tipo === 'mascote') && 'o mascote (em Configurações)',
    !gerais.some((i) => i.tipo === 'referencia') && 'a referência de estilo (em Configurações)',
  ].filter(Boolean);
  const whats = empresa?.whatsapp ? linkWhats(empresa.whatsapp) : null;
  const dados: [string, React.ReactNode][] = empresa ? ([
    ['CNPJ ou CPF', empresa.documento],
    ['Responsável', empresa.responsavel],
    ['WhatsApp', empresa.whatsapp && (whats ? <a href={whats} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{empresa.whatsapp}</a> : empresa.whatsapp)],
    ['E-mail', empresa.email && <a href={`mailto:${empresa.email}`} className="break-all underline-offset-2 hover:underline">{empresa.email}</a>],
    ['Endereço', empresa.endereco],
    ['Observações', empresa.observacoes && <span className="whitespace-pre-line">{empresa.observacoes}</span>],
  ] as [string, React.ReactNode][]).filter(([, v]) => v) : [];

  return (
    <div className="grid gap-4">
      <div><Link href="/clientes" className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" aria-hidden /> Clientes</Link></div>
      <Erro>{erro}</Erro>

      {empresa && (
        <>
          <Card>
            {editando ? (
              <>
                <CardTitle>Editar cadastro</CardTitle>
                <div className="mt-4"><EmpresaForm inicial={empresa} onCancelar={() => setEditando(false)} onSalvo={() => { setEditando(false); setVersao((v) => v + 1); }} /></div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="m-0 break-words text-[26px] font-semibold tracking-[-0.03em]">{empresa.nome}</h2>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {empresa.cliente && <Situacao tom="verde">Cliente</Situacao>}
                      {empresa.parceiro && <Situacao tom="cinza">Parceiro</Situacao>}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="outline" size="sm" onClick={() => setEditando(true)}><Pencil /> Editar</Button>
                    <Button variant="destrutivo" size="icon-sm" aria-label={`Excluir ${empresa.nome}`} onClick={excluir}><Trash2 /></Button>
                  </div>
                </div>
                {dados.length ? (
                  <dl className="m-0 mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    {dados.map(([k, v]) => (
                      <div key={k} className={k === 'Observações' || k === 'Endereço' ? 'sm:col-span-2' : undefined}>
                        <dt className="text-[13px] text-muted-foreground">{k}</dt>
                        <dd className="m-0 mt-0.5 break-words">{v}</dd>
                      </div>
                    ))}
                  </dl>
                ) : <p className="mb-0 mt-4 text-[13px] text-muted-foreground">Sem dados de contato. Use Editar para completar.</p>}
                {empresa.parceiro && (
                  <div className="mt-5 border-t border-border pt-4">
                    <h3 className="m-0 text-[15px] font-semibold tracking-[-0.02em]">Totens aqui</h3>
                    {empresa.totens.length ? (
                      <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
                        {empresa.totens.map((t) => (
                          <li key={t.id}>
                            <Link href={`/totens/totem?id=${t.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-[13px] hover:bg-muted">
                              <MonitorPlay className="size-3.5" aria-hidden /> {t.nome}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mb-0 mt-1 text-[13px] text-muted-foreground">Nenhum totem ligado. Escolha este parceiro na página do totem.</p>}
                  </div>
                )}
              </>
            )}
          </Card>

          {enviando && (
            <EnvioPdfs empresa={empresa} onFechar={() => setEnviando(false)}
              onGravado={(m) => { if (meses.includes(m) && m !== mes) setMes(m); else setVersao((v) => v + 1); }} />
          )}

          <Card>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_200px] sm:items-end">
              <div>
                <CardTitle>Relatório de veiculação</CardTitle>
                <CardDescription className="mt-1">Exibições dos anúncios de {empresa.nome}, lidas dos PDFs enviados.</CardDescription>
              </div>
              <Button variant="outline" onClick={() => setEnviando(true)} disabled={enviando}><FileUp /> Enviar PDFs</Button>
              <Field label="Mês">
                <Select value={mes} onChange={(e) => setMes(e.target.value)}>
                  {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
                </Select>
              </Field>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-[18px] border border-border bg-muted/40 p-4">
                <div className="text-[13px] text-muted-foreground">Exibições em {nomeMes(mes).toLowerCase()}</div>
                <div className="num mt-2 text-[28px] font-medium leading-none sm:text-[36px]">{num(empresa.total)}</div>
              </div>
              {empresa.por_totem.slice(0, 2).map((t) => (
                <div key={t.totem_id} className="rounded-[18px] border border-border bg-muted/40 p-4">
                  <div className="truncate text-[13px] text-muted-foreground">{t.nome}</div>
                  <div className="num mt-2 text-[28px] font-medium leading-none sm:text-[36px]">{num(t.quantidade)}</div>
                </div>
              ))}
            </div>

            {empresa.por_dia.length > 1 && (
              <GraficoLinha className="mt-6 h-[220px]" name="Exibições" caption="Exibições por dia"
                series={empresa.por_dia.map((d) => ({ label: diaCurto(d.dia), value: d.quantidade }))} />
            )}

            {!!empresa.total && (
              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="m-0 text-[15px] font-semibold tracking-[-0.02em]">Por totem</h3>
                  <ul className="m-0 mt-2 list-none divide-y divide-border p-0 text-sm">
                    {empresa.por_totem.map((t) => <li key={t.totem_id} className="flex justify-between gap-3 py-2"><span>{t.nome}</span><span className="num font-medium">{num(t.quantidade)}</span></li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="m-0 text-[15px] font-semibold tracking-[-0.02em]">Campanhas</h3>
                  <ul className="m-0 mt-2 list-none divide-y divide-border p-0 text-sm">
                    {empresa.campanhas.map((c) => <li key={c.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{c.nome}</span><span className="num font-medium">{num(c.total)}</span></li>)}
                  </ul>
                </div>
              </div>
            )}

            {empresa.historico.length > 1 && (
              <>
                <h3 className="m-0 mt-8 text-[15px] font-semibold tracking-[-0.02em]">Mês a mês</h3>
                <GraficoLinha className="mt-2 h-[200px]" name="Exibições" caption="Total de exibições por mês"
                  series={empresa.historico.map((h) => ({ label: mesCurto(h.mes), value: h.total }))} />
              </>
            )}
          </Card>

          <Card>
            <CardTitle>Imagem para o cliente</CardTitle>
            <CardDescription className="mt-1">
              Copie o prompt, abra o Google Flow, anexe as imagens nesta ordem e gere a arte. Os números já são os de {nomeMes(mes).toLowerCase()}.
            </CardDescription>
            {!empresa.total && <p className="mb-0 mt-3 text-[13px] font-medium text-rose-600 dark:text-rose-400">Sem exibições neste mês: envie os PDFs antes de gerar a imagem.</p>}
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
            <CardTitle>Imagens</CardTitle>
            <CardDescription className="mt-1">O logo vai em todo prompt desta empresa. Outras imagens (fachada, produto) entram como apoio.</CardDescription>
            <div className="mt-4"><Imagens anunciante={empresa.id} tipos={['logo', 'outra']} imagens={empresa.imagens} onMudou={() => setVersao((v) => v + 1)} /></div>
          </Card>
        </>
      )}
    </div>
  );
}
