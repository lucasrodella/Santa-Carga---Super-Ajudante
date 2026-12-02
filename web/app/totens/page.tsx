'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Building2, ChevronRight, MapPin, MonitorPlay, Moon, Pencil, Plug, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirmar';
import { Card, CardDescription, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { Field, Input, SearchInput } from '@/components/ui/input';
import { Contagem, Segmented } from '@/components/ui/segmented';
import { Situacao } from '@/components/situacao';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const online = (t: any) => !!t.tomada?.online;
const offline = (t: any) => !!t.tomada && !t.tomada.online;

export default function Totens() {
  const [totens, setTotens] = useState<any[]>([]);
  const [filtro, setFiltro] = useState(0);
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<any>(null);
  const [erro, setErro] = useState('');
  const router = useRouter();
  const [carregou, setCarregou] = useState(false); // antes da 1ª resposta a lista vazia não quer dizer "nenhum totem"
  const carregar = () => api('/admin/totens').then(setTotens).catch((e) => setErro(e.message)).finally(() => setCarregou(true));
  const [lendo, setLendo] = useState(false);
  const [lidaEm, setLidaEm] = useState<Date | null>(null);
  // Botão Atualizar: pede à Tuya uma leitura nova de todas as tomadas (a automática é a cada 3 min)
  const atualizar = () => {
    setLendo(true);
    setErro('');
    api('/admin/totens?nova=1').then((t) => { setTotens(t); setLidaEm(new Date()); }).catch((e) => setErro(e.message)).finally(() => setLendo(false));
  };

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 30_000); // estado das tomadas
    return () => clearInterval(t);
  }, []);

  async function acao(fn: () => Promise<unknown>) {
    setErro('');
    try { await fn(); await carregar(); return true; } catch (e: any) { setErro(e.message); return false; }
  }

  async function criar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro('');
    try {
      const { id } = await api('/admin/totens', { method: 'POST', json: Object.fromEntries(new FormData(e.currentTarget)) });
      router.push(`/totens/totem?id=${id}`); // próximo passo: escolher a tomada e o horário
    } catch (e: any) {
      setErro(e.message);
    }
  }

  async function salvarEdicao(e: React.FormEvent) {
    e.preventDefault();
    if (await acao(() => api(`/admin/totens/${editando.id}`, { method: 'PUT', json: { nome: editando.nome, local: editando.local ?? '' } }))) setEditando(null);
  }

  const termo = busca.trim().toLowerCase();
  const lista = totens
    .filter((t) => filtro === 0 || (filtro === 1 ? online(t) : offline(t)))
    .filter((t) => !termo || `${t.nome} ${t.local ?? ''} ${t.parceiro_nome ?? ''}`.toLowerCase().includes(termo));

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button className="w-full sm:w-auto" onClick={() => setNovo(!novo)}><Plus /> Novo totem</Button>
        <Button variant="outline" className="flex-1 sm:flex-none" onClick={atualizar} disabled={lendo}><RefreshCw className={cn(lendo && 'animate-spin')} /> {lendo ? 'Lendo…' : 'Atualizar'}</Button>
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Segmented
            label="Filtrar totens"
            className="w-full auto-cols-fr sm:w-auto sm:auto-cols-auto"
            value={filtro}
            onChange={setFiltro}
            items={[
              <>Todos <Contagem n={totens.length} /></>,
              <>Online <Contagem n={totens.filter(online).length} tom="verde" /></>,
              <>Offline <Contagem n={totens.filter(offline).length} tom="vermelho" /></>,
            ]}
          />
          <SearchInput placeholder="Buscar totem" value={busca} onChange={(e) => setBusca(e.target.value)} className="w-full sm:w-56" />
        </div>
      </div>

      {novo && (
        <Card>
          <CardTitle>Novo totem</CardTitle>
          <CardDescription className="mt-1">Depois de criar, escolha a tomada inteligente e o horário de funcionamento.</CardDescription>
          <form onSubmit={criar} className="mt-5 grid gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-[1fr_1fr_auto]">
            <Field label="Nome"><Input name="nome" required maxLength={100} placeholder="Academia Centro" autoFocus /></Field>
            <Field label="Local"><Input name="local" maxLength={200} placeholder="Rua, bairro" /></Field>
            <div className="flex gap-2">
              <Button type="submit">Criar</Button>
              <Button type="button" variant="ghost" onClick={() => setNovo(false)}>Cancelar</Button>
            </div>
          </form>
        </Card>
      )}

      <Erro>{erro}</Erro>

      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-6">
          <CardTitle>Totens</CardTitle>
          <span className="num text-xs text-muted-foreground" aria-live="polite">{lidaEm ? `Lidas agora às ${lidaEm.toLocaleTimeString('pt-BR')}` : 'Tomadas lidas a cada 3 min'}</span>
        </div>
        {!carregou ? null : !lista.length ? (
          <Vazio icone={<MonitorPlay />} titulo={totens.length ? 'Nenhum totem neste filtro' : 'Nenhum totem cadastrado'}>
            {!totens.length && 'Clique em “Novo totem” e depois escolha a tomada inteligente dele.'}
          </Vazio>
        ) : (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {lista.map((t) => (
              <li key={t.id} onClick={() => editando?.id !== t.id && router.push(`/totens/totem?id=${t.id}`)} className="cursor-pointer grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-muted/30 sm:flex sm:gap-x-5 sm:px-6">
                <span className="relative grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-5">
                  <MonitorPlay aria-hidden />
                  <i className={cn('absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-card',
                    !t.tomada ? 'bg-slate-300 dark:bg-slate-600' : !t.tomada.online ? 'bg-rose-500' : t.tomada.ligada ? 'bg-emerald-500' : 'bg-slate-400')} />
                </span>

                {editando?.id === t.id ? (
                  <form onSubmit={salvarEdicao} className="col-span-2 grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <Input aria-label="Nome" required maxLength={100} value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} autoFocus />
                    <Input aria-label="Local" placeholder="Local" maxLength={200} value={editando.local ?? ''} onChange={(e) => setEditando({ ...editando, local: e.target.value })} />
                    <div className="flex gap-1">
                      <Button type="submit" size="sm">Salvar</Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(null)}>Cancelar</Button>
                    </div>
                  </form>
                ) : (
                  <div className="min-w-0 flex-1">
                    <Link href={`/totens/totem?id=${t.id}`} onClick={(e) => e.stopPropagation()} className="block truncate rounded-md text-[15px] font-semibold tracking-[-0.02em] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{t.nome}</Link>
                    {t.parceiro_nome && <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground"><Building2 className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{t.parceiro_nome}</span></div>}
                    {t.local && <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground"><MapPin className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{t.local}</span></div>}
                  </div>
                )}

                <div className="col-span-2 flex items-center justify-between gap-3 sm:contents">
                  <div className="flex flex-col items-start gap-1 sm:min-w-[190px] sm:items-end">
                    {!t.tomada_id ? (
                      <Situacao tom="cinza" title="Escolha a tomada na página do totem"><Plug className="size-3" aria-hidden /> Sem tomada</Situacao>
                    ) : !t.tomada ? (
                      <Situacao tom="cinza" title="Sem resposta da Tuya agora"><Plug className="size-3" aria-hidden /> Tomada sem leitura</Situacao>
                    ) : (
                      <Situacao tom={!t.tomada.online ? 'vermelho' : t.tomada.ligada === false ? 'cinza' : 'verde'}
                        title={!t.tomada.online ? 'A tomada não responde: Wi-Fi ruim ou falta de energia no local.' : 'Energia da TV e da box, pela tomada inteligente'}>
                        <Plug className="size-3" aria-hidden />
                        {!t.tomada.online ? 'Tomada sem conexão' : t.tomada.ligada === false ? 'Energia desligada'
                          : <>Ligada · <span className="num">{(t.tomada.potencia_w ?? 0).toLocaleString('pt-BR')} W</span></>}
                      </Situacao>
                    )}
                    {t.fora_do_horario && <Situacao tom="cinza"><Moon className="size-3" aria-hidden /> Fora do horário</Situacao>}
                  </div>

                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={`Editar ${t.nome}`} onClick={(e) => { e.stopPropagation(); setEditando({ ...t }); }}><Pencil /></Button>
                    <Button variant="destrutivo" size="icon-sm" aria-label={`Excluir ${t.nome}`}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (await confirmar({ titulo: `Excluir o totem "${t.nome}"?`, mensagem: 'A tomada deixa de seguir o horário deste totem. O histórico de liga e desliga continua guardado.' }))
                          acao(() => api(`/admin/totens/${t.id}`, { method: 'DELETE' }));
                      }}>
                      <Trash2 />
                    </Button>
                    <ChevronRight className="hidden size-4 self-center text-muted-foreground sm:block" aria-hidden />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
