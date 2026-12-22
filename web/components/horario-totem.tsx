'use client';
import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { TimePicker, TimePickerContent, TimePickerInput } from '@/components/ui/time-picker';
import { Segmented } from '@/components/ui/segmented';
import { api, data } from '@/lib/api';

/** ['08:00', '12:00'] = liga às 8h e desliga às 12h. Desliga menor ou igual ao liga = vai até o dia seguinte. */
type Intervalo = [string, string];
type Horarios = { dias: Intervalo[][]; feriado: Intervalo[] | null }; // dias[0] = domingo
export type TotemComHorario = {
  id: number;
  nome: string;
  horarios: Horarios | null;
  horarios_presets: { ativo: number; lista: (Horarios | null)[] } | null;
  cidade_ibge: number | null;
  cidade: string | null;
  uf: string | null;
};

const UFS = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');
const DIAS: [number, string][] = [[1, 'Segunda'], [2, 'Terça'], [3, 'Quarta'], [4, 'Quinta'], [5, 'Sexta'], [6, 'Sábado'], [0, 'Domingo']];
const PADRAO: Intervalo = ['08:00', '18:00'];

// Digita (1800, 18:00, 930) ou abre as colunas de hora e minuto no relógio; no celular o <input type="time"> é ruim de usar
function CampoHora({ valor, aoMudar, rotulo }: { valor: string; aoMudar: (v: string) => void; rotulo: string }) {
  return (
    <TimePicker aria-label={rotulo} required value={valor || null} onValueChange={(v) => aoMudar(v ?? '')}>
      <TimePickerInput inputMode="numeric" placeholder="--:--" className="num" />
      <TimePickerContent align="end" />
    </TimePicker>
  );
}

/** Os horários de liga/desliga de um dia (ou do feriado): quantos quiser. */
function Lista({ nome, lista, aoMudar }: { nome: string; lista: Intervalo[]; aoMudar: (l: Intervalo[]) => void }) {
  const trocar = (i: number, pos: 0 | 1, valor: string) =>
    aoMudar(lista.map((x, j) => (j !== i ? x : pos === 0 ? [valor, x[1]] : [x[0], valor])));
  return (
    <div className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[84px_minmax(0,1fr)_auto] sm:items-start">
      <div className="text-sm font-medium sm:pt-2">{nome}</div>
      {/* grid-cols-1: sem ele o campo de texto (20 letras de largura padrão) estica a coluna e o X sai da tela */}
      <div className="grid grid-cols-1 gap-1.5">
        {!lista.length && <p className="m-0 text-[13px] text-muted-foreground sm:py-2">Desligada o dia todo</p>}
        {lista.map(([liga, desliga], i) => (
          <div key={i}>
            {/* Sem quebra de linha: no celular os dois campos encolhem e o X fica sempre ao lado */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="relative min-w-0 flex-1 sm:w-[112px] sm:flex-none">
                <CampoHora rotulo={`${nome}: liga às`} valor={liga} aoMudar={(v) => trocar(i, 0, v)} />
              </div>
              <span className="text-[13px] text-muted-foreground">até</span>
              <div className="relative min-w-0 flex-1 sm:w-[112px] sm:flex-none">
                <CampoHora rotulo={`${nome}: desliga às`} valor={desliga} aoMudar={(v) => trocar(i, 1, v)} />
              </div>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Tirar este horário de ${nome}`} onClick={() => aoMudar(lista.filter((_, j) => j !== i))}><X /></Button>
            </div>
            {liga && desliga && desliga <= liga && <p className="m-0 mt-1 text-xs text-muted-foreground">Desliga no dia seguinte</p>}
          </div>
        ))}
      </div>
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={() => aoMudar([...lista, lista.length ? ['', ''] : PADRAO])}><Plus /> Horário</Button>
      </div>
    </div>
  );
}

/** Janela do horário de funcionamento de um totem: a tomada inteligente do totem segue este horário. */
export function HorarioTotem({ aberto, totem: tela, aoFechar, aoSalvar }: { aberto: boolean; totem: TotemComHorario | null; aoFechar: () => void; aoSalvar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [ativo, setAtivo] = useState(0); // preset na tela: é o que passa a valer ao salvar
  const [presets, setPresets] = useState<(Horarios | null)[]>([]); // os outros dois; o da tela está nos campos
  const [seguir, setSeguir] = useState(false);
  const [dias, setDias] = useState<Intervalo[][]>([]);
  const [feriado, setFeriado] = useState<Intervalo[] | null>(null); // null = feriado segue o dia normal
  const [uf, setUf] = useState('');
  const [ibge, setIbge] = useState<number | null>(null);
  const [cidades, setCidades] = useState<{ id: number; nome: string }[]>([]);
  const [proximos, setProximos] = useState<{ data: string; nome: string; tipo: string }[] | null>(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const mostrar = (h: Horarios | null) => {
    setSeguir(!!h);
    setDias(h?.dias ?? Array.from({ length: 7 }, () => [PADRAO]));
    setFeriado(h?.feriado ?? null);
  };
  // O preset da tela volta para a lista com o que foi mexido, para salvar os três juntos
  const comEdicao = () => presets.map((p, i) => (i === ativo ? (seguir ? { dias, feriado } : null) : p));
  function trocarPreset(i: number, form: HTMLFormElement | null) {
    if (i === ativo || !form?.reportValidity()) return; // hora em branco: aponta o campo antes de ele sumir da tela
    const lista = comEdicao();
    setPresets(lista);
    setAtivo(i);
    mostrar(lista[i]);
  }

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!aberto || !tela) { if (d.open) d.close(); return; }
    // Nunca usou presets: os três começam iguais ao horário de hoje
    setPresets(tela.horarios_presets?.lista ?? [tela.horarios, tela.horarios, tela.horarios]);
    setAtivo(tela.horarios_presets?.ativo ?? 0);
    mostrar(tela.horarios);
    setUf(tela.uf ?? '');
    setIbge(tela.cidade_ibge);
    setErro('');
    if (!d.open) d.showModal();
  }, [aberto, tela]);

  // Cidades do estado, direto do IBGE (público, sem chave)
  useEffect(() => {
    setCidades([]);
    if (!uf) return;
    let vale = true;
    fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios?orderBy=nome`)
      .then((r) => r.json())
      .then((l) => vale && setCidades(l.map((c: any) => ({ id: c.id, nome: c.nome }))))
      .catch(() => vale && setErro('Não foi possível carregar as cidades (site do IBGE fora do ar). Tente de novo em instantes.'));
    return () => { vale = false; };
  }, [uf]);

  // Mostra os próximos feriados que o sistema conhece, para conferir
  const comFeriado = aberto && seguir && feriado !== null;
  useEffect(() => {
    if (!comFeriado) return;
    let vale = true;
    setProximos(null);
    api(`/admin/feriados?${new URLSearchParams({ ...(uf && { uf }), ...(ibge && { ibge: String(ibge) }) })}`)
      .then((l) => vale && setProximos(l))
      .catch(() => vale && setProximos([]));
    return () => { vale = false; };
  }, [comFeriado, uf, ibge]);

  // Enquanto a lista do IBGE carrega, a cidade já salva continua aparecendo
  const opcoes = cidades.length ? cidades : tela?.cidade && tela.cidade_ibge === ibge && ibge ? [{ id: ibge, nome: tela.cidade }] : [];

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!tela) return;
    setErro('');
    setSalvando(true);
    const lista = comEdicao();
    try {
      await api(`/admin/totens/${tela.id}/horarios`, {
        method: 'PUT',
        json: { horarios: lista[ativo], presets: { ativo, lista }, cidade_ibge: ibge, cidade: opcoes.find((c) => c.id === ibge)?.nome ?? null, uf: uf || null },
      });
      aoSalvar();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={aoFechar}
      onClick={(e) => e.target === ref.current && aoFechar()}
      className="m-auto w-[min(720px,calc(100vw-32px))] rounded-[22px] border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={salvar} className="flex max-h-[min(820px,calc(100vh-48px))] flex-col">
        <div className="grid gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 className="m-0 text-base font-semibold tracking-[-0.02em]">Horário de funcionamento: {tela?.nome}</h2>
            <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">A tomada inteligente do totem liga e desliga a TV e a box nestes horários. O horário também fica gravado na Tuya e na própria tomada: segue valendo com o PC desligado ou sem internet. Fora do horário, o totem aparece “Fora do horário” no painel.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <div role="group" aria-label="Preset de horário" className="flex items-center gap-1.5">
              <span className="mr-1 text-[13px] font-medium">Preset</span>
              {presets.map((_, i) => (
                <Button key={i} type="button" size="icon-sm" variant="outline" aria-label={`Preset ${i + 1}`} aria-pressed={i === ativo} onClick={(e) => trocarPreset(i, e.currentTarget.form)}
                  className={i === ativo ? 'num border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-700' : 'num'}>
                  {i + 1}
                </Button>
              ))}
            </div>
            <span className="text-[13px] text-muted-foreground">O verde é o que vale ao salvar. Os outros ficam guardados.</span>
          </div>
          <Segmented label="Modo de funcionamento" value={seguir ? 1 : 0} onChange={(i) => setSeguir(i === 1)} items={['Sempre ligada', 'Com horário']} className="justify-self-start" />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          {erro && <p role="alert" className="m-0 my-2 rounded-xl bg-rose-500/10 px-3 py-2 text-[13px] text-rose-700 dark:text-rose-300">{erro}</p>}
          {!seguir ? (
            <p className="m-0 py-6 text-center text-sm text-muted-foreground">A tomada fica sempre ligada: a TV e a box não desligam.</p>
          ) : (
            <>
              <div key={ativo} className="divide-y divide-border">
                {DIAS.map(([d, nome]) => (
                  <Lista
                    key={d}
                    nome={nome}
                    lista={dias[d] ?? []}
                    aoMudar={(l) => setDias(dias.map((x, i) => (i === d ? l : x)))}
                  />
                ))}
              </div>

              <div className="mt-1 border-t border-border py-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4 accent-emerald-600" checked={feriado !== null} onChange={(e) => setFeriado(e.target.checked ? [] : null)} />
                  Horário diferente nos feriados
                </label>
                <p className="m-0 mt-1 text-[13px] text-muted-foreground">
                  {feriado === null ? 'Desmarcado: no feriado o totem segue o horário normal do dia da semana.' : 'No dia de feriado valem só os horários abaixo, no lugar dos do dia da semana.'}
                </p>
                {feriado !== null && (
                  <>
                    <Lista nome="Feriado" lista={feriado} aoMudar={setFeriado} />
                    <div className="grid gap-2 sm:grid-cols-[120px_minmax(0,1fr)]">
                      <Select aria-label="Estado" value={uf} onChange={(e) => { setUf(e.target.value); setIbge(null); }}>
                        <option value="">Estado</option>
                        {UFS.map((s) => <option key={s} value={s}>{s}</option>)}
                      </Select>
                      <Select aria-label="Cidade" value={ibge ?? ''} disabled={!uf} onChange={(e) => setIbge(Number(e.target.value) || null)}>
                        <option value="">{uf ? (cidades.length ? 'Cidade' : 'Carregando cidades…') : 'Escolha o estado primeiro'}</option>
                        {opcoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                      </Select>
                    </div>
                    <p className="m-0 mt-2 text-[13px] text-muted-foreground">Os feriados nacionais valem sempre. Escolha o estado e a cidade do totem para incluir os estaduais e municipais.</p>
                    <div className="mt-3 rounded-2xl bg-muted/50 px-3.5 py-3">
                      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Próximos feriados</div>
                      {proximos === null ? <p className="m-0 mt-1.5 text-[13px] text-muted-foreground">Carregando…</p>
                        : !proximos.length ? <p className="m-0 mt-1.5 text-[13px] text-muted-foreground">Nenhum feriado baixado ainda. O sistema busca sozinho uma vez por dia.</p>
                        : (
                          <ul className="m-0 mt-1.5 grid max-h-48 list-none grid-cols-1 gap-1 overflow-y-auto overscroll-contain p-0 pr-1 text-[13px]">
                            {proximos.map((f) => (
                              <li key={f.data + f.tipo} className="flex items-baseline gap-2">
                                <span className="num w-[78px] shrink-0 text-muted-foreground">{data(f.data)}</span>
                                <span className="min-w-0 flex-1 truncate">{f.nome}</span>
                                <span className="shrink-0 text-xs text-muted-foreground">{f.tipo}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button type="button" variant="ghost" onClick={aoFechar}>Cancelar</Button>
          <Button type="submit" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar horário'}</Button>
        </div>
      </form>
    </dialog>
  );
}
