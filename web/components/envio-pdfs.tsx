'use client';
// Envio dos PDFs "Relatório de Inserções Analítico": cada PDF é lido no servidor (sem gravar) e vira um cartão para
// conferir cliente, período, total e o totem de cada terminal; Gravar manda o PDF de novo com as escolhas.
import { useEffect, useRef, useState } from 'react';
import { FileUp, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, Erro } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { api, data } from '@/lib/api';
import { cn } from '@/lib/utils';

type Terminal = { terminal: string; nome: string; quantidade: number; totem_id: number | null };
type Lido = { campanha: { id: string; nome: string }; inicio: string; fim: string; total: number; cliente: { id: number | null; nome: string }; ja_importado: boolean; terminais: Terminal[] };
type Cartao = { chave: number; arquivo: File; estado: 'lendo' | 'pronto' | 'gravando' | 'gravado'; lido?: Lido; erro?: string; cliente: string; novo: string; escolhas: Record<string, string> };
// cliente: id do cadastro escolhido (texto) ou 'novo'; novo: nome do cadastro a criar

const num = (n: number) => n.toLocaleString('pt-BR');
let proxima = 0;

// empresa: aberto na página da empresa, os PDFs vão para ela (sem escolher a empresa em cada PDF)
export function EnvioPdfs({ empresa, onGravado, onFechar }: { empresa?: { id: number; nome: string }; onGravado: (mes: string) => void; onFechar: () => void }) {
  const [cartoes, setCartoes] = useState<Cartao[]>([]);
  const [totens, setTotens] = useState<{ id: number; nome: string }[]>([]);
  const [clientes, setClientes] = useState<{ id: number; nome: string }[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  const recarregarListas = () => {
    api('/admin/totens').then(setTotens).catch(() => {});
    api('/admin/clientes').then(setClientes).catch(() => {});
  };
  useEffect(recarregarListas, []);

  const mudar = (chave: number, m: Partial<Cartao>) => setCartoes((cs) => cs.map((c) => (c.chave === chave ? { ...c, ...m } : c)));

  function adicionar(arquivos: FileList | null) {
    for (const arquivo of Array.from(arquivos ?? [])) {
      const chave = ++proxima;
      setCartoes((cs) => [...cs, { chave, arquivo, estado: 'lendo', cliente: '', novo: '', escolhas: {} }]);
      if (arquivo.type !== 'application/pdf' && !arquivo.name.toLowerCase().endsWith('.pdf')) {
        mudar(chave, { estado: 'pronto', erro: 'Este arquivo não é PDF.' });
        continue;
      }
      api<Lido>('/admin/veiculacao/ler', { method: 'POST', body: new Blob([arquivo], { type: 'application/pdf' }) })
        .then((lido) => mudar(chave, { estado: 'pronto', lido, cliente: empresa ? String(empresa.id) : lido.cliente.id ? String(lido.cliente.id) : 'novo', novo: lido.cliente.nome,
          escolhas: Object.fromEntries(lido.terminais.map((t) => [t.terminal, t.totem_id ? String(t.totem_id) : ''])) }))
        .catch((e) => mudar(chave, { estado: 'pronto', erro: e.message }));
    }
  }

  async function gravar(c: Cartao) {
    if (!c.lido) return;
    mudar(c.chave, { estado: 'gravando', erro: undefined });
    const terminais = Object.fromEntries(Object.entries(c.escolhas).filter(([, v]) => v).map(([k, v]) => [k, v === 'novo' || v === 'ignorar' ? v : Number(v)]));
    const cliente = c.cliente === 'novo' ? { cliente: c.novo } : { cliente_id: Number(c.cliente) };
    const escolhas = encodeURIComponent(JSON.stringify({ ...cliente, terminais }));
    try {
      await api(`/admin/veiculacao/gravar?arquivo=${encodeURIComponent(c.arquivo.name)}&escolhas=${escolhas}`,
        { method: 'POST', body: new Blob([c.arquivo], { type: 'application/pdf' }) });
      mudar(c.chave, { estado: 'gravado' });
      recarregarListas();
      onGravado(c.lido.inicio.slice(0, 7));
    } catch (e: any) {
      mudar(c.chave, { estado: 'pronto', erro: e.message });
    }
  }
  // Exibições que entram: o total do PDF menos os terminais marcados para não contar
  const contadas = (c: Cartao) => c.lido!.total - c.lido!.terminais.filter((t) => c.escolhas[t.terminal] === 'ignorar').reduce((s, t) => s + t.quantidade, 0);
  const prontos = cartoes.filter((c) => c.estado === 'pronto' && c.lido);
  const nomeDe = (c: Cartao) => (empresa ? empresa.nome : c.cliente === 'novo' ? c.novo : clientes.find((x) => String(x.id) === c.cliente)?.nome ?? '');
  async function gravarTodos() { for (const c of prontos) await gravar(c); }

  return (
    <Card className="sem-impressao grid gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-[17px] font-semibold tracking-[-0.02em]">Enviar PDFs de inserções{empresa && ` de ${empresa.nome}`}</h2>
          <p className="m-0 mt-1 text-[13px] text-muted-foreground">O "Relatório de Inserções Analítico" baixado no sistema da Santa Carga. Pode enviar vários de uma vez.</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Fechar envio de PDFs" onClick={onFechar}><X /></Button>
      </div>

      <label
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => { e.preventDefault(); setArrastando(false); adicionar(e.dataTransfer.files); }}
        className={cn('grid cursor-pointer place-items-center gap-2 rounded-[18px] border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground transition-colors hover:bg-muted/40',
          arrastando && 'border-foreground/40 bg-muted/60')}>
        <FileUp className="size-6" aria-hidden />
        <span><strong className="font-medium text-foreground">Escolha os PDFs</strong> ou arraste para cá</span>
        <input ref={entrada} type="file" accept="application/pdf,.pdf" multiple className="sr-only"
          onChange={(e) => { adicionar(e.target.files); e.target.value = ''; }} />
      </label>

      {cartoes.map((c) => (
        <div key={c.chave} className="grid gap-3 rounded-[18px] border border-border p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{c.arquivo.name}</div>
              {c.lido && <div className="mt-0.5 text-[13px] text-muted-foreground">{c.lido.campanha.nome} · {data(c.lido.inicio)} a {data(c.lido.fim)}</div>}
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={`Tirar ${c.arquivo.name}`} onClick={() => setCartoes((cs) => cs.filter((x) => x.chave !== c.chave))}><X /></Button>
          </div>
          {c.estado === 'lendo' && <div className="text-[13px] text-muted-foreground">Lendo o PDF…</div>}
          {c.estado === 'gravado' && <div className="text-[13px] font-medium text-emerald-600 dark:text-emerald-400">Gravado: {num(contadas(c))} exibições de {nomeDe(c)}.</div>}
          <Erro>{c.erro}</Erro>
          {c.lido && c.estado !== 'gravado' && (
            <>
              {empresa && c.lido.cliente.id && c.lido.cliente.id !== empresa.id && (
                <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-[13px] text-amber-700 dark:text-amber-300">
                  Este PDF parece ser de {c.lido.cliente.nome}. Confira se é o PDF certo: gravar coloca as exibições em {empresa.nome}.
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                {!empresa && <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Empresa do anúncio">
                    <Select value={c.cliente} onChange={(e) => mudar(c.chave, { cliente: e.target.value })}>
                      {clientes.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                      <option value="novo">Cadastrar nova empresa</option>
                    </Select>
                  </Field>
                  {c.cliente === 'novo' && (
                    <Field label="Nome da empresa nova">
                      <Input value={c.novo} maxLength={100} onChange={(e) => mudar(c.chave, { novo: e.target.value })} />
                    </Field>
                  )}
                </div>}
                <div className="num text-sm">
                  <span className="text-[22px] font-medium">{num(c.lido.total)}</span> <span className="text-muted-foreground">exibições, confere com o total do PDF</span>
                  {contadas(c) !== c.lido.total && <div className="text-[13px] text-muted-foreground">Entram <span className="font-medium text-foreground">{num(contadas(c))}</span>: os terminais em “Não contar” ficam de fora.</div>}
                </div>
              </div>
              {c.lido.ja_importado && <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-[13px] text-amber-700 dark:text-amber-300">Esta campanha já tem exibições nesse período: gravar substitui pelos números deste PDF.</div>}
              <div className="grid gap-2">
                {c.lido.terminais.map((t) => (
                  <div key={t.terminal} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_90px_minmax(0,240px)] sm:items-center">
                    <div className="min-w-0 text-sm"><span className="num text-muted-foreground">{t.terminal}</span> {t.nome || <span className="text-muted-foreground">(sem nome no PDF)</span>}</div>
                    <div className="num text-sm sm:text-right">{num(t.quantidade)}</div>
                    <Select aria-label={`Totem do terminal ${t.terminal}`} value={c.escolhas[t.terminal] ?? ''}
                      onChange={(e) => mudar(c.chave, { escolhas: { ...c.escolhas, [t.terminal]: e.target.value } })}>
                      <option value="">Escolha o totem</option>
                      {totens.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                      <option value="novo">Criar totem “{t.nome || `Terminal ${t.terminal}`}”</option>
                      <option value="ignorar">Não contar (totem de teste ou errado)</option>
                    </Select>
                  </div>
                ))}
              </div>
              <div>
                <Button disabled={c.estado === 'gravando' || !nomeDe(c).trim() || c.lido.terminais.some((t) => !c.escolhas[t.terminal])} onClick={() => gravar(c)}>
                  <Save /> {c.estado === 'gravando' ? 'Gravando…' : 'Gravar'}
                </Button>
              </div>
            </>
          )}
        </div>
      ))}

      {prontos.length > 1 && <div><Button variant="outline" onClick={gravarTodos}><Save /> Gravar todos ({prontos.length})</Button></div>}
    </Card>
  );
}
