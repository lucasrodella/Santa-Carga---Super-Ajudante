'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Building2, ChevronRight, FileUp, Plus } from 'lucide-react';
import { EmpresaForm, type Empresa } from '@/components/empresa-form';
import { EnvioPdfs } from '@/components/envio-pdfs';
import { Situacao } from '@/components/situacao';
import { Button } from '@/components/ui/button';
import { Card, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { Field, Select } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { api } from '@/lib/api';
import { meses, nomeMes } from '@/lib/meses';

type Linha = Empresa & { totens: number; total: number };
const ABAS = ['Todos', 'Clientes', 'Parceiros'];

export default function Clientes() {
  const router = useRouter();
  // Os PDFs saem no começo do mês seguinte: abre no mês passado
  const [mes, setMes] = useState(meses[1]);
  const [aba, setAba] = useState(0);
  const [lista, setLista] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState('');
  const [painel, setPainel] = useState<'' | 'pdfs' | 'novo'>('');
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    setErro('');
    api<Linha[]>(`/admin/clientes?mes=${mes}`).then(setLista).catch((e) => setErro(e.message));
  }, [mes, versao]);

  const vistos = lista?.filter((e) => aba === 0 || (aba === 1 ? e.cliente : e.parceiro)) ?? [];

  return (
    <div className="grid gap-4">
      <Card className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px] sm:items-end">
        <Segmented label="Mostrar" items={ABAS} value={aba} onChange={setAba} className="justify-self-start" />
        <Field label="Exibições no mês">
          <Select value={mes} onChange={(e) => setMes(e.target.value)}>
            {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="button" onClick={() => setPainel('novo')}><Plus /> Novo cadastro</Button>
          <Button type="button" variant="outline" onClick={() => setPainel('pdfs')}><FileUp /> Enviar PDFs</Button>
        </div>
      </Card>

      {painel === 'pdfs' && (
        <EnvioPdfs onFechar={() => setPainel('')}
          onGravado={(m) => { if (meses.includes(m) && m !== mes) setMes(m); else setVersao((v) => v + 1); }} />
      )}
      {painel === 'novo' && (
        <Card>
          <CardTitle>Novo cadastro</CardTitle>
          <div className="mt-4"><EmpresaForm onCancelar={() => setPainel('')} onSalvo={(id) => router.push(`/clientes/empresa?id=${id}&mes=${mes}`)} /></div>
        </Card>
      )}

      <Erro>{erro}</Erro>

      {lista && (
        <Card className="overflow-hidden p-0 sm:p-0">
          {!vistos.length ? (
            <Vazio icone={<Building2 />} titulo={lista.length ? 'Ninguém nesta aba' : 'Nenhum cadastro ainda'}>
              Cadastre os clientes que anunciam e os parceiros onde ficam os totens.
            </Vazio>
          ) : (
            <ul className="m-0 list-none divide-y divide-border p-0">
              {vistos.map((e) => (
                <li key={e.id}>
                  <Link href={`/clientes/empresa?id=${e.id}&mes=${mes}`}
                    className="flex items-center gap-3 px-5 py-3.5 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 sm:px-6">
                    <span className="grid min-w-0 flex-1 gap-1">
                      <span className="truncate text-sm font-medium">{e.nome}</span>
                      <span className="flex flex-wrap gap-1.5">
                        {e.cliente && <Situacao tom="verde">Cliente</Situacao>}
                        {e.parceiro && <Situacao tom="cinza">Parceiro{e.totens ? ` · ${e.totens} ${e.totens === 1 ? 'totem' : 'totens'}` : ''}</Situacao>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="num block text-sm font-medium">{e.total ? e.total.toLocaleString('pt-BR') : '—'}</span>
                      <span className="block text-xs text-muted-foreground">exibições</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
