// Horário de funcionamento do totem e feriados.
// Quem segue o horário é a tomada inteligente do totem (tomadas.ts): o servidor liga e desliga nos horários.

/** ['08:00', '12:00'] = liga às 8h e desliga às 12h. Desliga menor ou igual ao liga = vai até esse horário do dia seguinte. */
export type Intervalo = [string, string];
/** dias[0] = domingo ... dias[6] = sábado; dia sem horário = desligada o dia todo. feriado null = feriado segue o dia normal. */
export type Horarios = { dias: Intervalo[][]; feriado: Intervalo[] | null };

const intervalos = { type: 'array', items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' } } };
/** Validação do corpo da API. null = sempre ligada. */
export const esquemaHorarios = {
  type: 'object', nullable: true, required: ['dias'], additionalProperties: false,
  properties: { dias: { type: 'array', minItems: 7, maxItems: 7, items: intervalos }, feriado: { ...intervalos, nullable: true } },
};

const DIA = 864e5;
// shortcut: Brasília fixo em UTC-3 (sem horário de verão desde 2019). Se o horário de verão voltar, usar Intl com America/Sao_Paulo
const FUSO_MS = -3 * 36e5;
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

/** O totem deve estar ligado em `agora`? `feriados` são as datas ('AAAA-MM-DD') que valem para o totem. */
export function ligada(h: Horarios | null, feriados: Set<string>, agora = Date.now()) {
  if (!h) return true;
  const hoje = Math.floor((agora + FUSO_MS) / DIA); // dia de Brasília, contado desde 1970
  // Ontem também: um horário que passa da meia-noite (22:00 às 02:00) ainda vale de madrugada
  for (const dia of [hoje - 1, hoje]) {
    const data = new Date(dia * DIA);
    const lista = feriados.has(data.toISOString().slice(0, 10)) && h.feriado ? h.feriado : h.dias[data.getUTCDay()];
    const meiaNoite = dia * DIA - FUSO_MS;
    for (const [liga, desliga] of lista) {
      const a = minutos(liga), b = minutos(desliga);
      if (agora >= meiaNoite + a * 6e4 && agora < meiaNoite + (b > a ? b : b + 1440) * 6e4) return true;
    }
  }
  return false;
}

/** Segundos até o totem sair do horário (procura nas próximas 24 h, de minuto em minuto). null = não desliga nesse período. */
export function segundosAteDesligar(h: Horarios | null, feriados: Set<string>, agora = Date.now()) {
  const minuto = Math.ceil(agora / 6e4) * 6e4;
  for (let m = 0; m <= 1440; m++) if (!ligada(h, feriados, minuto + m * 6e4)) return Math.round((minuto + m * 6e4 - agora) / 1000);
  return null;
}

/** Segundos até o totem entrar no horário (próximas 24 h). null = já está ligado ou não liga nesse período. */
export function segundosAteLigar(h: Horarios | null, feriados: Set<string>, agora = Date.now()) {
  if (!h || ligada(h, feriados, agora)) return null;
  const minuto = Math.ceil(agora / 6e4) * 6e4;
  for (let m = 0; m <= 1440; m++) if (ligada(h, feriados, minuto + m * 6e4)) return Math.round((minuto + m * 6e4 - agora) / 1000);
  return null;
}

/** Início do período ligado atual (volta até 24 h). null = desligado agora; sem horário ou 24 h = agora - 24 h. */
export function ligadaDesde(h: Horarios | null, feriados: Set<string>, agora = Date.now()) {
  if (!ligada(h, feriados, agora)) return null;
  const minuto = Math.floor(agora / 6e4) * 6e4;
  for (let m = 1; m <= 1440; m++) if (!ligada(h, feriados, minuto - m * 6e4)) return minuto - (m - 1) * 6e4;
  return agora - DIA;
}

/** Fora do horário e ainda antes de `limite` ('HH:MM'), contado desde o último fechamento (até 24 h atrás); '00:00' = meia-noite seguinte. */
export function antesDoLimite(h: Horarios | null, feriados: Set<string>, limite: string, agora = Date.now()) {
  if (!h || ligada(h, feriados, agora)) return false;
  const minuto = Math.floor(agora / 6e4) * 6e4;
  for (let m = 1; m <= 1440; m++) {
    if (!ligada(h, feriados, minuto - m * 6e4)) continue;
    const fechou = minuto - (m - 1) * 6e4;
    let ate = Math.floor((fechou + FUSO_MS) / DIA) * DIA - FUSO_MS + minutos(limite) * 6e4; // limite no dia do fechamento
    if (ate <= fechou) ate += DIA;
    return agora < ate;
  }
  return false;
}

const hhmm = (ms: number) => new Date(ms + FUSO_MS).toISOString().slice(11, 16);
/** Período ligado de agora ('08:00–18:00'; '24 h' se não desliga). null = fora do horário. Vai no texto do alerta. */
export function faixaDoHorario(h: Horarios | null, feriados: Set<string>, agora = Date.now()) {
  const desde = ligadaDesde(h, feriados, agora);
  if (desde === null) return null;
  const seg = segundosAteDesligar(h, feriados, agora);
  return seg === null ? '24 h' : `${hhmm(desde)}–${hhmm(agora + seg * 1000)}`;
}

export type Timer = { hora: string; loops: string; ligar: boolean };
/** Timers semanais para a nuvem da Tuya: um por hora e ação, com os dias juntos em `loops` (índice 0 = domingo).
 *  Feriados ficam de fora: neles quem corrige é o ciclo do PC. */
export function timersDoHorario(h: Horarios | null): Timer[] {
  if (!h) return [];
  const domingo = Date.parse('2026-11-08T00:00:00-03:00'), N = 7 * 1440;
  const on = Array.from({ length: N }, (_, i) => ligada(h, new Set(), domingo + i * 6e4));
  const timers = new Map<string, Timer>();
  for (let i = 0; i < N; i++) {
    if (on[i] === on[(i + N - 1) % N]) continue;
    const m = i % 1440, hora = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const t = timers.get(hora + on[i]) ?? { hora, loops: '0000000', ligar: on[i] };
    const d = Math.floor(i / 1440);
    t.loops = t.loops.slice(0, d) + '1' + t.loops.slice(d + 1);
    timers.set(hora + on[i], t);
  }
  return [...timers.values()].sort((a, b) => a.hora.localeCompare(b.hora) || Number(a.ligar) - Number(b.ligar));
}

export type TipoFeriado = 'nacional' | 'estadual' | 'municipal';
/** escopo: 'BR', a sigla do estado ('SP') ou o código IBGE da cidade ('3550308'). */
export type Feriado = { data: string; nome: string; escopo: string };

// Sem chave de API. Nacionais: BrasilAPI (calcula qualquer ano). Estaduais e municipais: dados abertos (MIT) em
// github.com/joaopbini/feriados-brasil, um arquivo por ano (o do ano seguinte só existe quando eles publicam).
const FONTES: Record<TipoFeriado, string> = {
  nacional: 'https://brasilapi.com.br/api/feriados/v1/{ano}',
  estadual: 'https://raw.githubusercontent.com/joaopbini/feriados-brasil/master/dados/feriados/estadual/json/{ano}.json',
  municipal: 'https://raw.githubusercontent.com/joaopbini/feriados-brasil/master/dados/feriados/municipal/json/{ano}.json',
};

/** Baixa os feriados de um ano numa fonte. O endereço pode ser trocado por FERIADOS_URL_NACIONAL/ESTADUAL/MUNICIPAL (o teste usa). */
export async function buscarFeriados(tipo: TipoFeriado, ano: number): Promise<Feriado[]> {
  const url = (process.env[`FERIADOS_URL_${tipo.toUpperCase()}`] ?? FONTES[tipo]).replace('{ano}', String(ano));
  const lista = JSON.parse((await baixar(url, 20 * 1024 ** 2)).buf.toString('utf8'));
  if (!Array.isArray(lista)) throw new Error('Resposta inesperada da fonte de feriados.');
  return lista.flatMap((f: any): Feriado[] => {
    // BrasilAPI: { date: 'AAAA-MM-DD', name }. feriados-brasil: { data: 'DD/MM/AAAA', nome, uf, codigo_ibge }
    const data = tipo === 'nacional' ? String(f.date) : String(f.data).split('/').reverse().join('-');
    const escopo = tipo === 'nacional' ? 'BR' : String((tipo === 'estadual' ? f.uf : f.codigo_ibge) ?? '');
    const nome = String((tipo === 'nacional' ? f.name : f.nome) ?? 'Feriado');
    return /^\d{4}-\d\d-\d\d$/.test(data) && escopo ? [{ data, nome, escopo }] : [];
  });
}

/** Baixa um endereço com limite de tamanho (para de ler ao passar dele). */
export async function baixar(url: string, maxBytes: number) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Endereço precisa começar com http:// ou https://');
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'SuperAjudante/1.0' } }).catch((e) => {
    throw new Error(e.name === 'TimeoutError' ? 'O site demorou demais para responder.' : 'Não foi possível acessar o endereço.');
  });
  if (!r.ok) throw new Error(`O site respondeu ${r.status}.`);
  // Para de ler ao passar do limite: antes o arquivo inteiro ia para a memória e só depois o tamanho era conferido
  if (Number(r.headers.get('content-length')) > maxBytes) throw new Error('Arquivo grande demais.');
  const partes: Uint8Array[] = [];
  let total = 0;
  for await (const parte of r.body ?? []) {
    if ((total += parte.length) > maxBytes) throw new Error('Arquivo grande demais.'); // sair do laço cancela o download
    partes.push(parte);
  }
  return { buf: Buffer.concat(partes), tipo: r.headers.get('content-type') ?? '' };
}
