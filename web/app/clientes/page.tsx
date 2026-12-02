'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Building2, ChevronRight, Plus } from 'lucide-react';
import { EmpresaForm, type Empresa } from '@/components/empresa-form';
import { Situacao } from '@/components/situacao';
import { Button } from '@/components/ui/button';
import { Card, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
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
  const [novo, setNovo] = useState(false);

  useEffect(() => {
    setErro('');
    api<Linha[]>(`/admin/clientes?mes=${mes}`).then(setLista).catch((e) => setErro(e.message));
  }, [mes]);

  const vistos = lista?.filter((e) => aba === 0 || (aba === 1 ? e.cliente : e.parceiro)) ?? [];

  return (
    <div className="grid gap-4">
      {/* Mesma barra da página de Totens: botão à esquerda, filtros à direita */}
      <div className="flex flex-wrap items-center gap-2">
        <Button className="w-full sm:w-auto" onClick={() => setNovo(true)}><Plus /> Novo cadastro</Button>
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Segmented label="Mostrar" items={ABAS} value={aba} onChange={setAba} className="w-full auto-cols-fr sm:w-auto sm:auto-cols-auto" />
          <Select aria-label="Exibições no mês" title="Mês das exibições" value={mes} onChange={(e) => setMes(e.target.value)} className="w-full sm:w-52">
            {meses.map((m) => <option key={m} value={m}>Exibições de {nomeMes(m).toLowerCase()}</option>)}
          </Select>
        </div>
      </div>

      {novo && (
        <Card>
          <CardTitle>Novo cadastro</CardTitle>
          <div className="mt-4"><EmpresaForm onCancelar={() => setNovo(false)} onSalvo={(id) => router.push(`/clientes/empresa?id=${id}&mes=${mes}`)} /></div>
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
