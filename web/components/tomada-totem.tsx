'use client';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CloudCheck, Hourglass, Plug, Power, PowerOff, RefreshCw, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirmar';
import { Card, CardDescription, CardTitle, Erro } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Por que a energia mudou, numa frase. */
const motivo = (e: { origem: string; quem: string | null }) =>
  e.origem === 'horario' ? (e.quem ? `pelo sistema: ${e.quem.toLowerCase()}` : 'pelo horário de funcionamento do totem')
    : e.origem === 'painel' ? `pelo painel${e.quem ? `, por ${e.quem}` : ''}`
    : 'no botão da própria tomada ou no app Smart Life';

/** "Hoje", "Ontem" ou "seg., 16/11": o dia de cada evento do histórico. */
function nomeDoDia(d: Date) {
  const dia = (x: Date) => x.toLocaleDateString('pt-BR');
  const ontem = new Date(Date.now() - 864e5);
  return dia(d) === dia(new Date()) ? 'Hoje' : dia(d) === dia(ontem) ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

/** Um dado do estado da tomada: o nome em cima e o valor embaixo. */
const Dado = ({ nome, children, className }: { nome: string; children: React.ReactNode; className?: string }) => (
  <div className="rounded-xl bg-muted/50 px-3 py-2">
    <div className="text-[11px] text-muted-foreground">{nome}</div>
    <div className={cn('text-sm font-semibold', className)}>{children}</div>
  </div>
);

/** O que a tomada faz quando a energia volta (relay_status). */
const RETORNOS: Record<string, string> = { power_on: 'Ligar', power_off: 'Ficar desligada', last: 'Último estado' };
const TOLERANCIAS: Record<number, string> = { 5: '5 min', 10: '10 min', 15: '15 min', 30: '30 min', 60: '1 hora' };
const diaHora = (s: string) => new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Tomada inteligente do totem: escolher qual é, ver o estado, ligar/desligar/reiniciar e o histórico. */
export function TomadaTotem({ totemId: telaId, tomadaId, aoMudar }: { totemId: string; tomadaId: string | null; aoMudar: () => void }) {
  const [info, setInfo] = useState<any>(null);
  const [tomadas, setTomadas] = useState<any[] | null>(null); // lista aberta = escolhendo a tomada
  const [escolhida, setEscolhida] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [pagina, setPagina] = useState(0); // histórico: 10 por página

  const carregar = () => tomadaId ? api(`/admin/totens/${telaId}/tomada`).then(setInfo).catch((e) => setErro(e.message)) : setInfo(null);
  const [lendo, setLendo] = useState(false);
  const [lidaEm, setLidaEm] = useState<Date | null>(null);
  // Botão Atualizar: pede à Tuya uma leitura nova da tomada (a automática é a cada 3 min)
  const atualizar = () => {
    setLendo(true);
    setErro('');
    api(`/admin/totens/${telaId}/tomada?nova=1`).then((i) => { setInfo(i); setLidaEm(new Date()); }).catch((e) => setErro(e.message)).finally(() => setLendo(false));
  };
  useEffect(() => {
    carregar();
    setPagina(0);
    const t = setInterval(carregar, 30_000);
    return () => clearInterval(t);
  }, [telaId, tomadaId]);

  async function tentar(fn: () => Promise<unknown>) {
    setErro('');
    setOcupado(true);
    try { await fn(); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
  }

  const escolher = () => tentar(async () => {
    setTomadas(await api('/admin/tomadas'));
    setEscolhida(tomadaId ?? '');
  });

  const salvar = () => tentar(async () => {
    await api(`/admin/totens/${telaId}/tomada`, { method: 'PUT', json: { tomada_id: escolhida === 'nenhuma' ? null : escolhida || null } });
    setTomadas(null);
    aoMudar();
  });

  const comandar = async (ligar: boolean) => {
    if (!ligar && !(await confirmar({ titulo: 'Desligar a tomada?', mensagem: 'A TV e a box ficam sem energia até alguém ligar de novo ou até o próximo horário de ligar.', botao: 'Desligar' }))) return;
    await tentar(async () => {
      const r = await api(`/admin/totens/${telaId}/tomada`, { method: 'POST', json: { ligar } });
      // Sem conexão: o pedido ficou guardado (o aviso aparece já). Chegou: a Tuya demora uns segundos, então mostra o novo estado e confere depois
      if (r.aguardando) return carregar();
      setInfo((i: any) => ({ ...i, ligada: ligar }));
      setTimeout(carregar, 4000);
    });
  };

  const reiniciar = async () => {
    if (!(await confirmar({ titulo: 'Reiniciar o totem?', mensagem: 'A TV e a box ficam 15 s sem energia e voltam sozinhas.', botao: 'Reiniciar', perigo: false }))) return;
    await tentar(async () => {
      await api(`/admin/totens/${telaId}/reiniciar`, { method: 'POST' });
      setInfo((i: any) => ({ ...i, ligada: false }));
      setTimeout(carregar, 20_000); // 15 s desligada + o tempo da Tuya
    });
  };

  const mudarRetorno = (valor: string) => tentar(async () => {
    await api(`/admin/totens/${telaId}/retorno`, { method: 'PUT', json: { valor } });
    setInfo((i: any) => ({ ...i, retorno: valor }));
  });

  const mudarVigiar = (vigiar: boolean) => tentar(async () => {
    await api(`/admin/totens/${telaId}/vigiar`, { method: 'PUT', json: { vigiar } });
    setInfo((i: any) => ({ ...i, vigiar }));
  });
  const mudarTolerancia = (minutos: number | null) => tentar(async () => {
    await api(`/admin/totens/${telaId}/vigiar`, { method: 'PUT', json: { vigiar: true, minutos } });
    setInfo((i: any) => ({ ...i, vigiar: true, vigiar_minutos: minutos }));
  });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2"><Plug className="size-4" aria-hidden /> Tomada inteligente</CardTitle>
          <CardDescription className="mt-1">
            {tomadaId ? 'Liga e desliga a TV e a box no horário de funcionamento. Ligar ou desligar aqui vale até o próximo horário. Reiniciar desliga por 15 s.'
              : 'Escolha a tomada (Smart Life) que liga este totem: o sistema liga e desliga no horário de funcionamento.'}
          </CardDescription>
        </div>
        {!tomadas && (
          <div className="flex items-center gap-2">
            {tomadaId && lidaEm && !lendo && <span className="num text-xs text-muted-foreground" aria-live="polite">Lida às {lidaEm.toLocaleTimeString('pt-BR')}</span>}
            {tomadaId && (
              <Button variant="ghost" size="sm" onClick={atualizar} disabled={lendo} aria-label="Ler a tomada agora" title="Ler a tomada agora">
                <RefreshCw className={cn(lendo && 'animate-spin')} />
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={escolher} disabled={ocupado}>{tomadaId ? 'Trocar tomada' : 'Escolher tomada'}</Button>
          </div>
        )}
      </div>

      <div className="mt-3"><Erro>{erro}</Erro></div>

      {tomadas && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select aria-label="Tomada" value={escolhida} onChange={(e) => setEscolhida(e.target.value)} className="sm:w-80">
            <option value="">Escolha a tomada</option>
            {tomadaId && <option value="nenhuma">Nenhuma (tirar a tomada deste totem)</option>}
            {tomadas.map((t) => (
              <option key={t.id} value={t.id}>{t.nome}{t.online ? '' : ' (offline)'}{t.totem && t.id !== tomadaId ? ` · em ${t.totem}` : ''}</option>
            ))}
          </Select>
          <div className="flex gap-2">
            <Button size="sm" onClick={salvar} disabled={ocupado || !escolhida}>Salvar</Button>
            <Button size="sm" variant="ghost" onClick={() => setTomadas(null)}>Cancelar</Button>
          </div>
          {!tomadas.length && <p className="m-0 text-[13px] text-muted-foreground">Nenhuma tomada na conta do Smart Life ligada ao sistema.</p>}
        </div>
      )}

      {tomadaId && info && !tomadas && (
        <div className="mt-4 grid gap-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Dado nome="Conexão da tomada" className={info.online ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}>
              {info.online ? 'Conectada' : 'Sem conexão'}
            </Dado>
            <Dado nome="Energia da TV e da box" className={info.ligada ? 'text-sky-700 dark:text-sky-300' : ''}>
              {info.ligada === null ? '—' : info.ligada ? 'Ligada' : 'Desligada'}
            </Dado>
            <Dado nome="Consumo agora" className="num">{info.potencia_w === null ? '—' : `${info.potencia_w.toLocaleString('pt-BR')} W`}</Dado>
            <Dado nome="Tensão da rede" className="num">{info.tensao_v === null ? '—' : `${info.tensao_v.toLocaleString('pt-BR')} V`}</Dado>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => comandar(true)} disabled={ocupado || info.ligada === true}><Power /> Ligar</Button>
            <Button size="sm" variant="outline" onClick={() => comandar(false)} disabled={ocupado || info.ligada === false}><PowerOff /> Desligar</Button>
            <Button size="sm" variant="outline" onClick={reiniciar} disabled={ocupado || !info.online || info.ligada !== true} title="Desliga a TV e a box por 15 s (só com a energia ligada)"><RotateCw /> Reiniciar</Button>
          </div>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <span className="text-[13px] text-muted-foreground">Quando a energia voltar</span>
            <Select aria-label="Quando a energia voltar" value={info.retorno ?? ''} onChange={(e) => mudarRetorno(e.target.value)} disabled={ocupado || !info.online} className="sm:w-56">
              {!info.retorno && <option value="">—</option>}
              {/* Valor que a tomada usa e o sistema não conhece: aparece como está */}
              {info.retorno && !RETORNOS[info.retorno] && <option value={info.retorno}>{info.retorno}</option>}
              {Object.entries(RETORNOS).map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
            </Select>
          </div>
          <div>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 accent-emerald-600" checked={info.vigiar ?? true} onChange={(e) => mudarVigiar(e.target.checked)} disabled={ocupado} />
              Desligar de novo se ligar fora do horário
            </label>
            <p className="m-0 mt-1 text-[13px] text-muted-foreground">
              {info.vigiar === false
                ? 'Desmarcado: o sistema só liga e desliga na hora do horário. Se ligar fora do horário (botão, app ou queda de energia), fica ligada.'
                : info.vigiar_minutos
                  ? `Ligou fora do horário (botão, app ou queda de energia): fica ligada ${TOLERANCIAS[info.vigiar_minutos] ?? `${info.vigiar_minutos} min`}, e aí o sistema desliga e avisa no Telegram.`
                  : 'Ligou fora do horário (botão, app ou queda de energia): o sistema desliga de novo e avisa no Telegram.'}
            </p>
            {info.vigiar !== false && (
              <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <span className="text-[13px] text-muted-foreground">Se ligar fora do horário, desligar</span>
                <Select aria-label="Se ligar fora do horário, desligar" value={String(info.vigiar_minutos ?? 0)} onChange={(e) => mudarTolerancia(Number(e.target.value) || null)} disabled={ocupado} className="sm:w-56">
                  {/* 0 e não '': o Select (Radix) não aceita opção de valor vazio, ela vira só o texto de "nada escolhido" */}
                  <option value="0">Na mesma hora</option>
                  {/* Valor gravado fora da lista: aparece como está */}
                  {info.vigiar_minutos && !TOLERANCIAS[info.vigiar_minutos] && <option value={info.vigiar_minutos}>Depois de {info.vigiar_minutos} min</option>}
                  {Object.entries(TOLERANCIAS).map(([m, nome]) => <option key={m} value={m}>Depois de {nome}</option>)}
                </Select>
              </div>
            )}
          </div>
          {info.timers_erro ? (
            <p className="m-0 text-[13px] text-rose-700 dark:text-rose-300">O horário não foi gravado na Tuya: {info.timers_erro} Com o PC ligado, o sistema segue o horário mesmo assim.</p>
          ) : info.timers_em && (
            <p className="m-0 text-xs text-muted-foreground">
              <CloudCheck className="mr-1.5 inline size-3.5 align-[-2px]" aria-hidden />Horário gravado na Tuya em <span className="num whitespace-nowrap">{diaHora(info.timers_em)}</span>: a tomada segue mesmo com o PC desligado.
            </p>
          )}
          {info.erro && <p className="m-0 text-[13px] text-rose-700 dark:text-rose-300">Sem resposta da tomada agora: {info.erro}</p>}
          {info.aguardando && (
            <p className="m-0 flex items-start gap-2 text-[13px] text-amber-700 dark:text-amber-300">
              <Hourglass className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {info.online
                  ? `Conferindo se a tomada ${info.aguardando.ligar ? 'ligou' : 'desligou'}. Se ela não obedecer, o sistema manda de novo a cada minuto.`
                  : `A tomada está sem conexão (Wi-Fi ruim ou falta de energia na loja). O sistema vai ${info.aguardando.ligar ? 'ligar' : 'desligar'} a energia assim que ela voltar.`}
                <span className="text-muted-foreground"> Pedido às {new Date(info.aguardando.desde).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</span>
              </span>
            </p>
          )}

          <div>
            <h3 className="m-0 text-[13px] font-semibold">Histórico de liga e desliga</h3>
            <p className="m-0 mb-2 mt-0.5 text-xs text-muted-foreground">O que for feito no botão da tomada ou no app Smart Life (na mão ou por automação) aparece aqui em até 3 minutos.</p>
            {!info.eventos?.length ? (
              <p className="m-0 text-[13px] text-muted-foreground">Nada ainda.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {/* O dia fica numa coluna (só na 1ª linha de cada dia): toda página tem 10 linhas da mesma altura, sem sobra nem pulo */}
                <ul className={cn('m-0 grid list-none content-start gap-1.5 p-0 text-[13px]', info.eventos.length > 10 && 'min-h-[254px]')}>
                  {(info.eventos as any[]).slice(pagina * 10, pagina * 10 + 10).map((e: any, i: number, lista: any[]) => {
                    const dia = nomeDoDia(new Date(e.em));
                    return (
                      <li key={i} className="flex items-baseline gap-3 leading-5">
                        <span className="w-20 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{i === 0 || dia !== nomeDoDia(new Date(lista[i - 1].em)) ? dia : ''}</span>
                        <span className="num w-11 shrink-0 text-muted-foreground">{new Date(e.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                        <span>
                          <span className={cn('font-medium', e.ligada ? 'text-sky-700 dark:text-sky-300' : '')}>{e.ligada ? 'Energia ligada' : 'Energia desligada'}</span>
                          <span className="text-muted-foreground"> {motivo(e)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {info.eventos.length > 10 && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Button variant="outline" size="icon-sm" aria-label="Página anterior" onClick={() => setPagina(pagina - 1)} disabled={pagina === 0}><ChevronLeft /></Button>
                    <span className="num">Página {pagina + 1} de {Math.ceil(info.eventos.length / 10)}</span>
                    <Button variant="outline" size="icon-sm" aria-label="Próxima página" onClick={() => setPagina(pagina + 1)} disabled={(pagina + 1) * 10 >= info.eventos.length}><ChevronRight /></Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
