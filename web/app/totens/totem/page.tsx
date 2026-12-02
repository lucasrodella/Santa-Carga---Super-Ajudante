'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Check, Clock, Gauge, MapPin, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirmar';
import { Card, CardDescription, CardTitle, Erro } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { AlertasTotem, ConsumoTotem } from '@/components/consumo-totem';
import { HorarioTotem } from '@/components/horario-totem';
import { TomadaTotem } from '@/components/tomada-totem';
import { api } from '@/lib/api';

/** Página de UM totem: dados, tomada inteligente (ligar, desligar, reiniciar), horário, consumo do dia e alertas. Abre com ?id=. */
export default function PaginaDoTotem() {
  const [id, setId] = useState('');
  const [totem, setTotem] = useState<any>(null);
  const [editando, setEditando] = useState<any>(null);
  const [horario, setHorario] = useState(false);
  const [versao, setVersao] = useState(0); // horário salvo: a tomada recarrega e mostra a gravação na Tuya
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [parceiros, setParceiros] = useState<{ id: number; nome: string; parceiro: boolean }[]>([]);
  const router = useRouter();

  // A lista já traz tudo do totem (horário, cidade, tomada)
  const carregar = (totemId: string) => api('/admin/totens')
    .then((l: any[]) => { const t = l.find((x) => String(x.id) === totemId); setTotem(t ?? null); if (!t) setErro('Totem não encontrado.'); })
    .catch((e) => setErro(e.message));

  useEffect(() => {
    const totemId = new URLSearchParams(location.search).get('id') ?? '';
    setId(totemId);
    carregar(totemId);
  }, []);

  async function salvarEdicao(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    try {
      await api(`/admin/totens/${id}`, { method: 'PUT', json: { nome: editando.nome, local: editando.local ?? '', limite_w: Number(editando.limite_w), parceiro_id: editando.parceiro_id ?? null } });
      setEditando(null);
      setAviso('Dados salvos.');
      await carregar(id);
    } catch (e: any) {
      setErro(e.message);
    }
  }

  async function excluir() {
    if (!(await confirmar({ titulo: `Excluir o totem "${totem.nome}"?`, mensagem: 'A tomada deixa de seguir o horário deste totem. O histórico de liga e desliga continua guardado.' }))) return;
    try {
      await api(`/admin/totens/${id}`, { method: 'DELETE' });
      router.push('/totens');
    } catch (e: any) {
      setErro(e.message);
    }
  }

  return (
    <div className="grid gap-4">
      <div>
        <Link href="/totens" className="inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="size-3.5" aria-hidden /> Totens
        </Link>
      </div>

      <Erro>{erro}</Erro>

      {totem && (
        <Card className="overflow-hidden p-0 sm:p-0">
          <div className="px-5 py-4 sm:px-6">
            {editando ? (
              <form onSubmit={salvarEdicao} className="grid gap-3 sm:grid-cols-2 sm:items-end lg:grid-cols-[1fr_1fr_1fr_160px_auto]">
                <Field label="Nome"><Input required maxLength={100} value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} autoFocus /></Field>
                <Field label="Local"><Input maxLength={200} placeholder="Rua, bairro" value={editando.local ?? ''} onChange={(e) => setEditando({ ...editando, local: e.target.value })} /></Field>
                <Field label="Parceiro (onde fica)">
                  <Select value={editando.parceiro_id ? String(editando.parceiro_id) : ''} onChange={(e) => setEditando({ ...editando, parceiro_id: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Nenhum</option>
                    {parceiros.filter((x) => x.parceiro).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                  </Select>
                </Field>
                <Field label="Limite de consumo (W)">
                  <Input type="number" required min={0} max={1000} step={0.1} inputMode="decimal" className="num" value={editando.limite_w} onChange={(e) => setEditando({ ...editando, limite_w: e.target.value })} />
                </Field>
                <div className="flex gap-2">
                  <Button type="submit">Salvar</Button>
                  <Button type="button" variant="ghost" onClick={() => setEditando(null)}>Cancelar</Button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>{totem.nome}</CardTitle>
                  {totem.parceiro_id && (
                    <Link href={`/clientes/empresa?id=${totem.parceiro_id}`} className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground hover:underline">
                      <Building2 className="size-3.5" aria-hidden />{totem.parceiro_nome}
                    </Link>
                  )}
                  {totem.local && <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground"><MapPin className="size-3.5" aria-hidden />{totem.local}</span>}
                  <div className="ml-auto flex gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label="Editar o totem" onClick={() => { setAviso(''); setEditando({ ...totem }); api('/admin/clientes').then(setParceiros).catch((e) => setErro(e.message)); }}><Pencil /></Button>
                    <Button variant="destrutivo" size="icon-sm" aria-label="Excluir o totem" onClick={excluir}><Trash2 /></Button>
                  </div>
                </div>
                {/* No celular: texto numa linha e o botão embaixo, ocupando a largura toda */}
                <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <CardDescription className="m-0 min-w-0 sm:flex-1">
                    <Gauge className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
                    Limite de consumo: <span className="num">{Number(totem.limite_w).toLocaleString('pt-BR')} W</span>. Com a tomada ligada e o consumo abaixo disso, a TV pode estar desligada ou com defeito.
                  </CardDescription>
                  <Button variant="outline" className="w-full sm:w-auto" onClick={() => setHorario(true)} title="Horário que a tomada inteligente segue">
                    <Clock /> {totem.horarios ? 'Horário definido' : 'Sempre ligado'}
                  </Button>
                </div>
              </>
            )}
          </div>
          {aviso && (
            <div className="border-t border-border px-5 py-3 sm:px-6">
              <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-emerald-700 dark:text-emerald-300"><Check className="size-3.5" aria-hidden />{aviso}</span>
            </div>
          )}
        </Card>
      )}

      {totem && <TomadaTotem key={versao} totemId={id} tomadaId={totem.tomada_id} aoMudar={() => { setAviso('Tomada escolhida. Em até 1 minuto ela segue o horário deste totem.'); carregar(id); }} />}

      {totem?.tomada_id && <ConsumoTotem totemId={id} />}
      {totem && <AlertasTotem totemId={id} />}

      <HorarioTotem aberto={horario} totem={totem} aoFechar={() => setHorario(false)}
        aoSalvar={() => { setHorario(false); setAviso('Horário salvo. A tomada segue o novo horário em até 1 minuto.'); setVersao((v) => v + 1); carregar(id); }} />
    </div>
  );
}
