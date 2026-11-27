// Tomadas inteligentes pela nuvem da Tuya (Smart Life). As tomadas são pareadas no app Smart Life, e a conta do app
// fica ligada ao projeto da Tuya (platform.tuya.com). Chaves só no .env: TUYA_ID, TUYA_SEGREDO e TUYA_URL.
import { createHash, createHmac, randomUUID } from 'node:crypto';

/** Categorias da Tuya que são tomada: cz = tomada, pc = filtro de linha. Fechadura, câmera etc. nunca aparecem no painel. */
const CATEGORIAS = ['cz', 'pc'];

export type Tomada = { id: string; nome: string; online: boolean };
export type EstadoTomada = { online: boolean; ligada: boolean | null; potencia_w: number | null; tensao_v: number | null };
export type EventoTuya = { em: number; ligada: boolean };

export const tuyaConfigurada = () => Boolean(process.env.TUYA_ID && process.env.TUYA_SEGREDO);

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
let token = { valor: '', vence: 0 };

/** Chamada assinada (HMAC-SHA256 de id + token + hora + nonce + método, hash do corpo e caminho com os parâmetros em ordem alfabética). */
async function chamar(metodo: 'GET' | 'POST', caminho: string, corpo?: unknown, comToken = true): Promise<any> {
  const ID = process.env.TUYA_ID, SEGREDO = process.env.TUYA_SEGREDO;
  if (!ID || !SEGREDO) throw Object.assign(new Error('Tomadas não configuradas: falta TUYA_ID e TUYA_SEGREDO no .env do servidor.'), { statusCode: 503, publico: true });
  if (comToken && Date.now() > token.vence) await renovarToken();
  const t = String(Date.now()), nonce = randomUUID(), texto = corpo ? JSON.stringify(corpo) : '';
  const [rota, query] = caminho.split('?');
  const ordenado = query ? `${rota}?${[...new URLSearchParams(query)].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&')}` : rota;
  const acesso = comToken ? token.valor : '';
  const sign = createHmac('sha256', SEGREDO).update(ID + acesso + t + nonce + [metodo, sha256(texto), '', ordenado].join('\n')).digest('hex').toUpperCase();
  const r = await fetch((process.env.TUYA_URL || 'https://openapi.tuyaus.com') + caminho, {
    method: metodo,
    headers: { client_id: ID, sign, t, nonce, sign_method: 'HMAC-SHA256', access_token: acesso, 'Content-Type': 'application/json' },
    body: texto || undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const j = await r.json();
  // Token recusado (expirou antes da hora ou a chave mudou): pede outro e tenta uma vez
  if (!j.success && comToken && [1010, 1011].includes(j.code) && token.vence) { token.vence = 0; return chamar(metodo, caminho, corpo); }
  if (!j.success) throw Object.assign(new Error(`Tuya: ${j.msg ?? 'erro'} (${j.code})`), { statusCode: 502, publico: true });
  return j.result;
}

async function renovarToken() {
  const r = await chamar('GET', '/v1.0/token?grant_type=1', undefined, false);
  token = { valor: r.access_token, vence: Date.now() + (r.expire_time - 120) * 1000 }; // renova 2 min antes de vencer
}

/** Tomadas da conta do Smart Life ligada ao projeto. */
export async function listarTomadas(): Promise<Tomada[]> {
  const { devices = [] } = await chamar('GET', '/v1.0/iot-01/associated-users/devices?size=100');
  return devices.filter((d: any) => CATEGORIAS.includes(d.category)).map((d: any) => ({ id: d.id, nome: d.name, online: Boolean(d.online) }));
}

/** Confere se o id é mesmo uma tomada da conta (o painel não pode ligar o totem a uma fechadura). */
export async function ehTomada(id: string) {
  return (await listarTomadas()).some((t) => t.id === id);
}

/** Estado de várias tomadas, 20 por chamada (a lista de totens mostra o consumo de todas de uma vez). */
export async function estadosDas(ids: string[]): Promise<Map<string, EstadoTomada>> {
  const mapa = new Map<string, EstadoTomada>();
  for (let i = 0; i < ids.length; i += 20) {
    const { devices = [] } = await chamar('GET', `/v1.0/devices?device_ids=${ids.slice(i, i + 20).join(',')}`);
    for (const d of devices) {
      const valor = (code: string) => (d.status as { code: string; value: unknown }[] ?? []).find((s) => s.code === code)?.value;
      const decimo = (v: unknown) => (typeof v === 'number' ? v / 10 : null); // cur_power e cur_voltage vêm com 1 casa (scale 1)
      const ligada = valor('switch_1');
      mapa.set(d.id, { online: Boolean(d.online), ligada: typeof ligada === 'boolean' ? ligada : null, potencia_w: decimo(valor('cur_power')), tensao_v: decimo(valor('cur_voltage')) });
    }
  }
  return mapa;
}

export async function estadoDa(id: string): Promise<EstadoTomada> {
  const estado = (await estadosDas([id])).get(id);
  if (!estado) throw Object.assign(new Error('Tomada não encontrada na conta do Smart Life.'), { statusCode: 502, publico: true });
  return estado;
}

/**
 * Liga ou desliga. `desligarEmSeg`: ao ligar, programa o temporizador da própria tomada para desligar sozinha
 * (até 24 h): se a internet ou o servidor cair durante o dia, a TV ainda desliga no horário.
 */
export async function comandar(id: string, ligar: boolean, desligarEmSeg?: number | null) {
  const commands: { code: string; value: boolean | number }[] = [{ code: 'switch_1', value: ligar }];
  // Desligando, zera o temporizador; ligando sem horário de desligar, também (não sobra um temporizador antigo)
  commands.push({ code: 'countdown_1', value: ligar && desligarEmSeg ? Math.min(86400, Math.max(60, Math.round(desligarEmSeg))) : 0 });
  await chamar('POST', `/v1.0/devices/${id}/commands`, { commands });
}

/** Liga e desliga registrados pela Tuya num período (inclui o botão da tomada, o app e o temporizador). */
export async function eventosDa(id: string, desde: number, ate = Date.now()): Promise<EventoTuya[]> {
  const r = await chamar('GET', `/v2.0/cloud/thing/${id}/logs?codes=switch_1&end_time=${ate}&size=100&start_time=${desde}&type=7`);
  return (r.logs ?? []).filter((l: any) => l.code === 'switch_1').map((l: any) => ({ em: Number(l.event_time), ligada: l.value === 'true' || l.value === true }));
}
