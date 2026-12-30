import Fastify, { LogController } from 'fastify';
import fstatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buscarFeriados, esquemaHorarios, faixaDoHorario, ligada, ligadaDesde, segundosAteDesligar, segundosAteLigar, type Horarios } from './horarios.ts';
import { LIMIAR_MIN, TOLERANCIA_ABRIR_MIN, decidirAlerta, mensagem, problemaDa, type Problema } from './alertas.ts';
import { enviarTelegram, telegramConfigurado } from './telegram.ts';
import { kwhDoPeriodo } from './relatorio.ts';
import { comandar, definirRetorno, ehTomada, estadoDa, estadosDas, type EstadoTomada, eventosDa, gravarTimers, listarTomadas, reconectouDesde, tuyaConfigurada } from './tomadas.ts';
import { abrirBanco } from './banco.ts';
import { clienteDaCampanha, lerRelatorioPdf, type RelatorioLido } from './veiculacao.ts';
import { promptDaImagem } from './prompt.ts';
import { copiarBanco } from './backup.ts';

const FUSO = 'America/Sao_Paulo';

const sha = (s: string) => createHash('sha256').update(s).digest();
const iguais = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));
/** Usuário repetido (índice único) vira 409 com mensagem clara. */
const repetido = (mensagem: string) => (e: any) => {
  throw e.code === '23505' ? Object.assign(new Error(mensagem), { statusCode: 409 }) : e;
};

// Senha de administrador: scrypt com sal aleatório, guardada como "sal:hash" (hex)
const scryptAsync = promisify(scrypt) as (senha: string, sal: Buffer, tamanho: number) => Promise<Buffer>;
const gerarHash = async (senha: string) => {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${(await scryptAsync(senha, sal, 64)).toString('hex')}`;
};
const senhaConfere = async (senha: string, guardada: string) => {
  const [sal, hash] = guardada.split(':');
  return timingSafeEqual(await scryptAsync(senha, Buffer.from(sal, 'hex'), 64), Buffer.from(hash, 'hex'));
};

/** Logs internos do Fastify em português (o padrão é "incoming request", "request completed"...). */
class LogsEmPortugues extends LogController {
  incomingRequest() {} // uma linha por requisição basta: a de "concluída" já traz método, endereço e tempo
  requestCompleted(err: any, req: any, reply: any) {
    const dados = { metodo: req.method, url: req.url, status: reply.statusCode, ms: Math.round(reply.elapsedTime) };
    if (err) reply.log.error({ ...dados, err }, 'requisição com erro');
    else reply.log.info(dados, 'requisição atendida');
  }
  defaultErrorLog() {} // o nosso setErrorHandler registra os erros 5xx
  serviceUnavailable(logger: any) { logger.info('servidor desligando: requisição recusada (503)'); }
}

export async function criarApp() {
  const { ADMIN_USER = 'admin', ADMIN_PASSWORD, SEGREDO } = process.env;
  if (!ADMIN_PASSWORD || !SEGREDO) throw new Error('Defina ADMIN_PASSWORD e SEGREDO no .env');
  // Os valores do .env.example estão no git: com eles qualquer pessoa fabricaria um login de administrador
  if (SEGREDO === 'troque-por-um-texto-aleatorio-longo' || ADMIN_PASSWORD === 'troque-esta-senha')
    throw new Error('Troque ADMIN_PASSWORD e SEGREDO no .env: os valores de exemplo não são aceitos.');
  const PAINEL_DIR = path.resolve(process.env.PAINEL_DIR ?? '../web/out');

  const sql = abrirBanco(process.env.BANCO ?? 'superajudante.sqlite');
  await sql.unsafe(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  // Coluna que veio depois do banco criado: código do terminal na Santa Carga ('0648/02'), um por totem
  if (!(await sql`select 1 from pragma_table_info('totens') where name = 'terminal'`).length) await sql.unsafe('alter table totens add column terminal text');
  await sql.unsafe('create unique index if not exists totens_terminal on totens (terminal)');
  // Cadastro de empresas (cliente ou parceiro, só contato) e o parceiro onde fica cada totem
  const colunas = async (t: string) => new Set((await sql`select name from pragma_table_info(${t})`).map((c) => c.name));
  const emAnunciantes = await colunas('anunciantes');
  for (const [c, tipo] of [['cliente', 'int not null default 1'], ['parceiro', 'int not null default 0'], ['documento', 'text'], ['responsavel', 'text'],
    ['whatsapp', 'text'], ['email', 'text'], ['endereco', 'text'], ['observacoes', 'text']])
    if (!emAnunciantes.has(c)) await sql.unsafe(`alter table anunciantes add column ${c} ${tipo}`);
  const emTotens = await colunas('totens');
  if (!emTotens.has('parceiro_id')) await sql.unsafe('alter table totens add column parceiro_id int references anunciantes(id) on delete set null');
  if (!emTotens.has('vigiar')) await sql.unsafe('alter table totens add column vigiar integer not null default 1');
  if (emTotens.has('vigiar_apos')) await sql.unsafe('alter table totens drop column vigiar_apos'); // trocada por vigiar_minutos
  if (!emTotens.has('vigiar_minutos')) await sql.unsafe('alter table totens add column vigiar_minutos integer');
  if (!emTotens.has('horarios_presets')) await sql.unsafe('alter table totens add column horarios_presets text');

  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', logController: new LogsEmPortugues() });
  app.addHook('onClose', () => sql.end());

  // ---------- Cópia de segurança do banco: uma por dia, 7 guardadas (ver backup.ts) ----------
  const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR ?? 'backups');
  const copia = () => copiarBanco(sql, BACKUP_DIR)
    .then((arquivo) => { if (arquivo) app.log.info({ arquivo }, 'cópia de segurança do banco gravada'); })
    .catch((e) => app.log.error({ err: e }, 'cópia de segurança do banco falhou'));
  const primeiraCopia = process.env.NODE_ENV === 'test' ? undefined : setTimeout(copia, 30_000);
  const cicloCopia = setInterval(copia, 3600_000); // confere de hora em hora; só grava quando a de hoje ainda não existe
  app.addHook('onClose', async () => { clearTimeout(primeiraCopia); clearInterval(cicloCopia); });

  // ---------- Feriados: baixa o ano atual e o próximo, e refaz a cada 30 dias ----------
  async function atualizarFeriados(forcar = false) {
    const anoAtual = Number(new Date().toLocaleDateString('en-CA', { timeZone: FUSO }).slice(0, 4));
    for (const ano of [anoAtual, anoAtual + 1]) for (const tipo of ['nacional', 'estadual', 'municipal'] as const) {
      const [feita] = forcar ? [] : await sql`select 1 from feriados_buscas where ano = ${ano} and tipo = ${tipo} and em > ${new Date(Date.now() - 30 * 864e5)}`;
      if (feita) continue;
      try {
        const lista = await buscarFeriados(tipo, ano);
        if (!lista.length) continue;
        await sql.begin(async (tx) => {
          await tx`delete from feriados where tipo = ${tipo} and data between ${`${ano}-01-01`} and ${`${ano}-12-31`}`;
          for (let i = 0; i < lista.length; i += 1000) // em lotes: o SQLite aceita até 32766 valores por comando
            await tx`insert into feriados ${tx(lista.slice(i, i + 1000).map((f) => ({ ...f, tipo })))} on conflict do nothing`;
          await tx`insert into feriados_buscas (ano, tipo, em) values (${ano}, ${tipo}, ${new Date()}) on conflict (ano, tipo) do update set em = excluded.em`;
        });
      } catch (e: any) {
        // Normal para o ano que vem enquanto a fonte não publica (404); tenta de novo no próximo ciclo
        app.log.info({ ano, tipo, motivo: e.message }, 'feriados: ainda não foi possível baixar');
      }
    }
  }
  app.decorate('atualizarFeriados', atualizarFeriados); // o teste chama na mão
  const buscaFeriados = () => atualizarFeriados().catch((e) => app.log.error({ err: e }, 'busca de feriados falhou'));
  const primeirosFeriados = process.env.NODE_ENV === 'test' ? undefined : setTimeout(buscaFeriados, 10_000);
  const cicloFeriados = setInterval(buscaFeriados, 864e5);
  app.addHook('onClose', async () => { clearTimeout(primeirosFeriados); clearInterval(cicloFeriados); });
  /** Onde procurar os feriados de um totem: Brasil, o estado e a cidade dele. */
  const escoposDa = (t: { uf?: string | null; cidade_ibge?: number | null }) =>
    ['BR', ...(t.uf ? [t.uf] : []), ...(t.cidade_ibge ? [String(t.cidade_ibge)] : [])];

  // ---------- Tomadas inteligentes: seguem o horário de funcionamento do totem ----------
  /** Feriados de ontem a amanhã que valem para o totem (amanhã: o temporizador da tomada olha até 24 h à frente). */
  /** Dia de Brasília (UTC-3, como horarios.ts), deslocado `dias` dias: 'AAAA-MM-DD'. */
  const diaBR = (dias = 0) => new Date(Date.now() - 3 * 36e5 + dias * 864e5).toISOString().slice(0, 10);
  const feriadosProximos = () => sql`select data, escopo from feriados where data between ${diaBR(-1)} and ${diaBR(1)}`;
  const feriadosDoTotem = (t: { uf?: string | null; cidade_ibge?: number | null }, lista: { data: string; escopo: string }[]) =>
    new Set(lista.filter((f) => escoposDa(t).includes(f.escopo)).map((f) => f.data));
  // Cada totem guarda o que o sistema quer da tomada (tomada_pedido) e se o estado real já foi conferido.
  // O ciclo de 1 minuto manda o pedido e depois confere a tomada: sem conexão (Wi-Fi ruim, loja sem energia) ela fica
  // aguardando e recebe o comando de novo quando volta; online no estado errado, recebe de novo. Conferido o estado, o
  // sistema para de insistir (o botão da tomada e o app continuam valendo); se ela cair e voltar, confere de novo.
  // Na virada do horário o novo estado vira o pedido. Ligar ou desligar pelo painel não mexe em tomada_alvo: vale até a próxima virada.
  type Pedido = { ligar: boolean; origem: 'horario' | 'painel'; quem: string | null; desde: number; aceito_em: number | null };
  let seguindo = false; // um ciclo lento (tomadas sem resposta) não pode se sobrepor ao seguinte e mandar comando em dobro

  // Última leitura de cada tomada. O monitor lê todas a cada 3 min; o painel e o ciclo do horário usam essa leitura em
  // vez de chamar a Tuya de novo (a conta da Tuya tem quota mensal de chamadas). Depois de um comando, a leitura é descartada.
  const LEITURA_VALE = 4 * 60_000; // monitor a cada 3 min + folga
  const leituras = new Map<string, { em: number; estado: EstadoTomada }>();
  const sumidas = new Set<string>(); // tomadas que a Tuya não devolveu (saíram da conta)
  async function lerEstados(ids: string[]) {
    const mapa = await estadosDas(ids);
    for (const [id, estado] of mapa) leituras.set(id, { em: Date.now(), estado });
    for (const id of ids) mapa.has(id) ? sumidas.delete(id) : sumidas.add(id);
    return mapa;
  }
  /** Estado lido nos últimos 4 min (ou `vale` ms) de cada tomada, ou null se falta alguma. */
  function leituraRecente(ids: string[], vale = LEITURA_VALE) {
    const mapa = new Map<string, EstadoTomada>();
    for (const id of ids) {
      const l = leituras.get(id);
      if (!l || Date.now() - l.em > vale) return null;
      mapa.set(id, l.estado);
    }
    return mapa;
  }
  // nova: botão Atualizar do painel; lê a tomada de novo (a leitura dos últimos 10 s vale: clique duplo não gasta 2 chamadas)
  const NOVA_VALE = 10_000;
  async function estadoDe(id: string, nova = false) {
    const lida = leituraRecente([id], nova ? NOVA_VALE : LEITURA_VALE)?.get(id);
    if (lida) return lida;
    const estado = await estadoDa(id);
    leituras.set(id, { em: Date.now(), estado });
    return estado;
  }
  // shortcut: guardado só na memória; se o servidor reabrir, a tolerância conta de novo do zero (no máximo o dobro)
  const ligadaForaDesde = new Map<string, number>(); // tomada → quando o ciclo a viu ligada fora do horário
  async function seguirHorarios(agora = Date.now()) {
    if (!tuyaConfigurada() || seguindo) return;
    seguindo = true;
    try { await historicoAoAbrir; await seguirHorariosAgora(agora); } finally { seguindo = false; }
  }
  const temporizador = (h: Horarios | null, fer: Set<string>, ligar: boolean) => (ligar ? (ligada(h, fer) ? segundosAteDesligar(h, fer) : null) : segundosAteLigar(h, fer));
  /** Manda o pedido para a tomada. O histórico registra a primeira vez que a Tuya aceita; recusou (offline), tenta no próximo ciclo. */
  async function enviarPedido(t: { id: number; tomada_id: string; horarios: unknown }, p: Pedido, fer: Set<string>) {
    const h = t.horarios as Horarios | null;
    leituras.delete(t.tomada_id);
    try {
      // O temporizador da própria tomada segue o horário mesmo sem internet: ligou dentro do horário, desliga no
      // fechamento; desligou, religa na próxima abertura (pelo painel no meio do expediente, não religa sozinha)
      await comandar(t.tomada_id, p.ligar, temporizador(h, fer, p.ligar));
      // Virada perdida com o PC desligado: se o histórico copiado da Tuya já mostra a tomada nesse estado (o temporizador
      // dela virou na hora certa), não grava de novo na hora em que o servidor abriu
      const [ultimo] = p.origem === 'horario' ? await sql`select ligada from tomada_eventos where tomada_id = ${t.tomada_id} order by em desc limit 1` : [];
      if (!p.aceito_em && (!ultimo || Boolean(ultimo.ligada) !== p.ligar))
        await sql`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem, quem) values (${t.id}, ${t.tomada_id}, ${new Date()}, ${p.ligar}, ${p.origem}, ${p.quem}) on conflict do nothing`;
      p.aceito_em = Date.now();
    } catch (e: any) {
      if (e.statusCode === 503) throw e; // chaves da Tuya faltando no .env: não adianta tentar de novo
      app.log.warn({ totem: t.id, motivo: e.message }, 'tomada: comando não chegou, tenta de novo quando ela responder');
    }
    await sql`update totens set tomada_pedido = ${sql.json(p)}, tomada_conferida = false where id = ${t.id}`;
    return p.aceito_em !== null;
  }
  async function seguirHorariosAgora(agora: number) {
    const feriados = await feriadosProximos();
    const totens = await sql`select id, nome, tomada_id, tomada_alvo, tomada_pedido, tomada_conferida, vigiar, vigiar_minutos, horarios, uf, cidade_ibge from totens where tomada_id is not null`;
    for (const t of totens) {
      const fer = feriadosDoTotem(t, feriados);
      const deveLigar = ligada(t.horarios as Horarios | null, fer); // sem horário = sempre ligada
      if (deveLigar === t.tomada_alvo) continue;
      await sql`update totens set tomada_alvo = ${deveLigar} where id = ${t.id}`;
      t.tomada_pedido = { ligar: deveLigar, origem: 'horario', quem: null, desde: Date.now(), aceito_em: null };
      await enviarPedido(t as any, t.tomada_pedido, fer);
      t.tomada_conferida = false;
      t.recemEnviado = true;
    }
    // Confere o estado real. Tudo conferido: usa a leitura do monitor (a cada 3 min), o bastante para notar a tomada que caiu.
    // Sem conexão também: ler a cada minuto uma tomada desligada da parede gasta o limite mensal de chamadas do plano da Tuya
    const comPedido = totens.filter((t) => t.tomada_pedido);
    if (!comPedido.length) return;
    const ids = comPedido.map((t) => t.tomada_id);
    const pressa = comPedido.some((t) => !t.tomada_conferida && !sumidas.has(t.tomada_id) && leituras.get(t.tomada_id)?.estado.online !== false);
    const estados = pressa ? await lerEstados(ids).catch(() => null) : leituraRecente(ids);
    if (!estados) return; // Tuya fora do ar (ou o monitor ainda não leu): confere no próximo ciclo
    for (const t of comPedido) {
      const e = estados.get(t.tomada_id), p = t.tomada_pedido as Pedido;
      if (p.desde > Date.now()) continue; // reinício: a tomada religa sozinha em 15 s; antes disso não é estado errado
      if (!e?.online) {
        // Caiu: quando voltar, confere de novo; se precisar mandar outra vez, o histórico registra
        if (t.tomada_conferida || p.aceito_em) await sql`update totens set tomada_conferida = false, tomada_pedido = ${sql.json({ ...p, aceito_em: null })} where id = ${t.id}`;
        continue;
      }
      if (e.ligada === p.ligar) {
        ligadaForaDesde.delete(t.tomada_id); // desligou de novo: a próxima vez conta do zero
        if (!t.tomada_conferida) await sql`update totens set tomada_conferida = true where id = ${t.id}`;
        // Liga/desliga pelo app ou botão zera a contagem da tomada: põe de novo (é ela que segue o horário sem o PC)
        else if (e.contagem === 0 && temporizador(t.horarios as Horarios | null, feriadosDoTotem(t, feriados), p.ligar)) {
          leituras.delete(t.tomada_id);
          await comandar(t.tomada_id, p.ligar, temporizador(t.horarios as Horarios | null, feriadosDoTotem(t, feriados), p.ligar)).catch(() => {});
        }
        continue;
      }
      // Fora do horário, já desligada e conferida, e alguém ligou por fora (botão, app, automação): desliga de novo e avisa.
      // Ligar pelo painel fora do horário é de propósito (o pedido é ligar) e fica ligada. Vigiar desligado no painel: fica ligada
      const fer = feriadosDoTotem(t, feriados);
      if (t.vigiar && t.tomada_conferida && e.ligada && !p.ligar && !ligada(t.horarios as Horarios | null, fer)) {
        // Tolerância (vigiar_minutos): fica ligada esses minutos, contados de quando o ciclo a viu ligada, antes de desligar
        if (!ligadaForaDesde.has(t.tomada_id)) ligadaForaDesde.set(t.tomada_id, agora);
        if (t.vigiar_minutos && agora - ligadaForaDesde.get(t.tomada_id)! < t.vigiar_minutos * 60_000) continue;
        ligadaForaDesde.delete(t.tomada_id);
        // Reconectou há pouco: a energia caiu e voltou e a tomada religou sozinha (ela ignora o "ficar desligada")
        const queda = await reconectouDesde(t.tomada_id, Math.max(p.aceito_em ?? p.desde, Date.now() - 10 * 60_000)).catch(() => false);
        const novo: Pedido = { ligar: false, origem: 'horario', quem: queda ? 'Queda de energia fora do horário' : 'Ligada fora do horário', desde: Date.now(), aceito_em: null };
        if (await enviarPedido(t as any, novo, fer))
          await avisar(queda
            ? `⚡ ${t.nome}: a energia do local caiu e voltou fora do horário, e a tomada religou sozinha. O sistema desligou de novo.\nAbrir painel: ${linkDoTotem(t.id)}`
            : `🔌 ${t.nome} foi ligado fora do horário (botão da tomada ou app). O sistema desligou de novo.\nAbrir painel: ${linkDoTotem(t.id)}`);
        continue;
      }
      // Online no estado errado e ainda não conferida: o comando se perdeu ou ela voltou da falta de energia.
      // Depois de aceito, dá 45 s para a tomada obedecer antes de mandar de novo.
      if (!t.tomada_conferida && !t.recemEnviado && (!p.aceito_em || Date.now() - p.aceito_em > 45_000)) await enviarPedido(t as any, p, feriadosDoTotem(t, feriados));
    }
  }
  // Copia o histórico da Tuya (botão da tomada, app, temporizador). O que o próprio sistema mandou já está gravado:
  // o mesmo liga/desliga até 2 min antes ou depois do nosso comando (o temporizador da tomada desliga na hora exata,
  // o ciclo do horário alguns segundos depois) é o mesmo evento, não entra de novo. A virada feita pela própria tomada
  // (temporizador ou timer da nuvem, com o PC desligado) entra como do horário.
  // `abrindo`: o servidor acabou de abrir; copia desde 1 h antes do último evento gravado (até 7 dias), o tempo parado.
  // `so`: só essas tomadas (o monitor viu que mudaram)
  async function copiarHistoricoTomadas(abrindo = false, so?: string[]) {
    if (!tuyaConfigurada()) return;
    const feriados = await feriadosProximos();
    for (const t of await sql`select id, tomada_id, horarios, uf, cidade_ibge from totens where tomada_id is not null`) {
      if (so && !so.includes(t.tomada_id)) continue;
      try {
        const [ultimo] = abrindo ? await sql`select max(em) as em from tomada_eventos where tomada_id = ${t.tomada_id}` : [];
        // a cada 1 h: 2 h cobrem ciclos atrasados. Abrindo com a tomada ainda sem nenhum evento: as últimas 24 h
        const desde = ultimo?.em ? Math.max(Date.now() - 7 * 86400_000, new Date(ultimo.em).getTime() - 3600_000) : Date.now() - (abrindo ? 86400_000 : 2 * 3600_000);
        const h = t.horarios as Horarios | null, fer = feriadosDoTotem(t, feriados);
        for (const ev of await eventosDa(t.tomada_id, desde))
          await sql`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem)
            select ${t.id}, ${t.tomada_id}, ${new Date(ev.em)}, ${ev.ligada},
              ${h && ligada(h, fer, ev.em) === ev.ligada && ligada(h, fer, ev.em - 60_000) !== ev.ligada ? 'horario' : 'tomada'}
            where not exists (select 1 from tomada_eventos where tomada_id = ${t.tomada_id} and ligada = ${ev.ligada} and origem <> 'tomada'
              and em between ${new Date(ev.em - 120_000)} and ${new Date(ev.em + 120_000)})
            on conflict do nothing`;
      } catch (e: any) {
        app.log.warn({ totem: t.id, motivo: e.message }, 'tomada: não foi possível copiar o histórico');
      }
    }
  }
  /** Timers do horário na nuvem da Tuya (valem com o PC desligado). Falhou: o painel mostra o erro; o ciclo do PC segue valendo. */
  async function atualizarTimers(totemId: number, tomadaId: string, h: Horarios | null) {
    try {
      await gravarTimers(tomadaId, h);
      await sql`update totens set timers_em = ${new Date()}, timers_erro = null where id = ${totemId}`;
    } catch (e: any) {
      app.log.warn({ totem: totemId, motivo: e.message }, 'tomada: timers da nuvem não gravados');
      await sql`update totens set timers_erro = ${e.message} where id = ${totemId}`;
    }
  }
  /** Tomada que saiu do totem: sem os timers do sistema (senão seguiria ligando e desligando sozinha). */
  const soltarTomada = (tomadaId: string) =>
    gravarTimers(tomadaId, null).catch((e) => app.log.warn({ tomada: tomadaId, motivo: e.message }, 'tomada: timers antigos não apagados'));
  const reinicios = new Set<ReturnType<typeof setTimeout>>();
  /** Reiniciar (TV + box + Neonews): desliga com o temporizador de 15 s, então a própria tomada religa mesmo se o PC cair agora.
   *  Depois dos 15 s o sistema manda o ligar com o temporizador do fechamento. */
  async function reiniciarTomada(totem: { id: number; tomada_id: string }, origem: Pedido['origem'], quem: string | null) {
    leituras.delete(totem.tomada_id);
    await comandar(totem.tomada_id, false, 15);
    await sql`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem, quem) values (${totem.id}, ${totem.tomada_id}, ${new Date()}, false, ${origem}, ${quem}) on conflict do nothing`;
    const p: Pedido = { ligar: true, origem, quem, desde: Date.now() + 15_000, aceito_em: null };
    await sql`update totens set tomada_pedido = ${sql.json(p)}, tomada_conferida = false where id = ${totem.id}`;
    const r = setTimeout(async () => {
      reinicios.delete(r);
      try {
        const [t] = await sql`select id, tomada_id, horarios, uf, cidade_ibge, tomada_pedido from totens where id = ${totem.id}`;
        // Só se o pedido ainda for este (ninguém apertou Ligar/Desligar nem virou o horário nesses 15 s)
        if (t?.tomada_id === totem.tomada_id && t.tomada_pedido?.desde === p.desde && !t.tomada_pedido.aceito_em)
          await enviarPedido(t as any, t.tomada_pedido as Pedido, feriadosDoTotem(t, await feriadosProximos()));
      } catch (e: any) {
        app.log.warn({ totem: totem.id, motivo: e.message }, 'tomada: religar do reinício falhou; o ciclo tenta de novo');
      }
    }, 15_000);
    reinicios.add(r);
  }
  app.addHook('onClose', async () => { for (const r of reinicios) clearTimeout(r); });
  app.decorate('seguirHorarios', seguirHorarios); // o teste chama na mão
  app.decorate('copiarHistoricoTomadas', copiarHistoricoTomadas);
  // Antes do primeiro ciclo do horário: copia o que a tomada fez enquanto o servidor esteve fechado
  const historicoAoAbrir = process.env.NODE_ENV === 'test' ? undefined
    : copiarHistoricoTomadas(true).catch((e) => app.log.error({ err: e }, 'tomadas: cópia do histórico ao abrir falhou'));
  const cicloHorarios = process.env.NODE_ENV === 'test' ? undefined : setInterval(() => seguirHorarios().catch((e) => app.log.error({ err: e }, 'tomadas: ciclo do horário falhou')), 60_000);
  const cicloHistorico = process.env.NODE_ENV === 'test' ? undefined : setInterval(() => copiarHistoricoTomadas().catch((e) => app.log.error({ err: e }, 'tomadas: cópia do histórico falhou')), 60 * 60_000); // mudança de estado o monitor copia na hora
  app.addHook('onClose', async () => { clearInterval(cicloHorarios); clearInterval(cicloHistorico); });

  // ---------- Monitor (a cada 3 min): estado e consumo das tomadas, alertas no Telegram ----------
  /** Manda no Telegram. false = não configurado ou falhou: quem chamou tenta de novo no próximo ciclo (nada se perde). */
  async function avisar(texto: string) {
    if (!telegramConfigurado()) return false;
    try {
      await enviarTelegram(texto);
      return true;
    } catch (e: any) {
      app.log.warn({ motivo: e.message }, 'telegram: aviso não enviado, tenta no próximo ciclo');
      return false;
    }
  }
  const painelUrl = () => process.env.PAINEL_URL || `http://127.0.0.1:${process.env.PORT ?? 2222}`;
  const linkDoTotem = (id: number) => `${painelUrl().replace(/\/+$/, '')}/totens/totem/?id=${id}`;
  const diaDe = (ms: number) => new Date(ms - 3 * 36e5).toISOString().slice(0, 10); // dia de Brasília (UTC-3, como horarios.ts)
  const tuyaMonitor = { falhas: 0, avisada: false };
  let monitorando = false;
  const copiadoNoMonitor = new Map<string, string>(); // tomada → estado@último evento já procurado no histórico
  const REINICIOS_MAX = 2, REINICIO_INTERVALO = 5 * 60_000;
  const reiniciosAuto = new Map<number, { vezes: number; em: number }>(); // totem → reinícios desde que a TV apagou
  async function monitorar(agora = Date.now()) {
    if (!tuyaConfigurada() || monitorando) return;
    monitorando = true;
    try { await monitorarAgora(agora); } finally { monitorando = false; }
  }

  /** Aviso diário nos últimos 15 dias da conta de desenvolvedor da Tuya (config tuya_expira_em = 'AAAA-MM-DD'). */
  async function avisarVencimentoTuya(agora: number) {
    const [exp] = await sql`select valor from config where chave = 'tuya_expira_em'`;
    if (typeof exp?.valor !== 'string') return;
    const hoje = diaDe(agora);
    const dias = Math.round((Date.parse(exp.valor) - Date.parse(hoje)) / 864e5);
    if (dias > 15 || (await sql`select 1 from config where chave = 'tuya_aviso_em' and valor = ${sql.json(hoje)}`).length) return;
    const data = exp.valor.split('-').reverse().join('/');
    const quando = dias > 1 ? `vence em ${dias} dias (${data})` : dias === 1 ? `vence amanhã (${data})` : dias === 0 ? `vence hoje (${data})` : `venceu em ${data}`;
    if (await avisar(`🔑 A conta de desenvolvedor da Tuya ${quando}. Peça a extensão em platform.tuya.com.`))
      await sql`insert into config (chave, valor) values ('tuya_aviso_em', ${sql.json(hoje)}) on conflict (chave) do update set valor = excluded.valor`;
  }

  async function monitorarAgora(agora: number) {
    const em = new Date(agora);
    await avisarVencimentoTuya(agora);
    await sql`delete from consumo where em < ${new Date(agora - 90 * 864e5)}`;
    const totens = await sql`select id, nome, tomada_id, horarios, uf, cidade_ibge, limite_w, problema, problema_desde from totens where tomada_id is not null`;
    if (!totens.length) return;
    const estados = await lerEstados(totens.map((t) => t.tomada_id)).catch((e) => { app.log.warn({ motivo: e.message }, 'monitor: a Tuya não respondeu'); return null; });
    if (!estados) {
      // Sem a Tuya não dá para saber o estado de nenhum totem: nada de alerta "offline" para todos, só este aviso
      if (++tuyaMonitor.falhas >= 3 && !tuyaMonitor.avisada)
        tuyaMonitor.avisada = await avisar('⚠ A Tuya não está respondendo há 3 leituras seguidas. As tomadas continuam seguindo o horário gravado nelas, mas o painel e os alertas estão parados.');
      return;
    }
    tuyaMonitor.falhas = 0;
    if (tuyaMonitor.avisada) tuyaMonitor.avisada = !(await avisar('✅ A Tuya voltou a responder.'));

    // Ligada ou desligada fora do sistema (app Smart Life, automação, botão): o estado lido não bate com o último do
    // histórico. Copia o histórico dessa tomada agora, sem esperar a cópia de 1 h; uma vez por mudança (quota da Tuya)
    const ultimosEv = await sql`select tomada_id, ligada, max(em) as em from tomada_eventos where tomada_id in ${sql(totens.map((t) => t.tomada_id))} group by tomada_id`;
    const mudaram = totens.filter((t) => {
      const e = estados.get(t.tomada_id), u = ultimosEv.find((x) => x.tomada_id === t.tomada_id);
      if (!e?.online || (u && Boolean(u.ligada) === e.ligada)) return false;
      const marca = `${e.ligada}@${u?.em}`;
      if (copiadoNoMonitor.get(t.tomada_id) === marca) return false;
      copiadoNoMonitor.set(t.tomada_id, marca);
      return true;
    }).map((t) => t.tomada_id);
    if (mudaram.length) await copiarHistoricoTomadas(false, mudaram);

    const ids = totens.map((t) => t.id);
    const feriados = await feriadosProximos();
    const ultimos = await sql`select totem_id, online, ligada, no_ar, max(em) as em from estado_eventos where totem_id in ${sql(ids)} group by totem_id`;
    const abertos = await sql`select id, totem_id, tipo, aberto_em, avisado_em from alertas where fechado_em is null and totem_id in ${sql(ids)}`;
    for (const t of totens) {
      // Tomada sem conexão: a Tuya devolve o último estado conhecido, que não vale como leitura
      const e = estados.get(t.tomada_id);
      const l = { online: !!e?.online, ligada: e?.online ? e.ligada : null, potencia_w: e?.online ? e.potencia_w : null };
      const noAr = l.online && l.ligada === true;
      const u = ultimos.find((x) => x.totem_id === t.id);
      if (!u || u.online !== l.online || u.ligada !== l.ligada || u.no_ar !== noAr)
        await sql`insert into estado_eventos (totem_id, em, online, ligada, no_ar) values (${t.id}, ${em}, ${l.online}, ${l.ligada}, ${noAr})`;
      if (l.potencia_w !== null) await sql`insert into consumo (totem_id, em, potencia_w) values (${t.id}, ${em}, ${l.potencia_w}) on conflict do nothing`;

      const problema = problemaDa(l, t.limite_w);
      let desde: number | null = t.problema_desde ? +t.problema_desde : null;
      if (problema !== t.problema) {
        desde = problema ? agora : null;
        await sql`update totens set problema = ${problema}, problema_desde = ${desde === null ? null : new Date(desde)} where id = ${t.id}`;
      }
      const h = t.horarios as Horarios | null, fer = feriadosDoTotem(t, feriados);
      const a = abertos.find((x) => x.totem_id === t.id);
      const horarioDesde = ligadaDesde(h, fer, agora);

      // TV apagada (standby, abaixo do limite) no horário: reinicia a tomada para acordá-la, como o botão Reiniciar.
      // Até 2 vezes, 10 min uma da outra; sem resolver, segue o alerta de sempre. A conta zera quando a TV volta.
      const rr = reiniciosAuto.get(t.id);
      if (rr && (!horarioDesde || !problema)) {
        reiniciosAuto.delete(t.id);
        if (horarioDesde && !a) await avisar(`✅ ${t.nome}: a TV voltou depois do reinício automático.\nAbrir painel: ${linkDoTotem(t.id)}`);
      }
      if (problema === 'sem_consumo' && horarioDesde !== null && desde !== null) {
        const r = reiniciosAuto.get(t.id) ?? { vezes: 0, em: 0 };
        const passou = agora - desde >= LIMIAR_MIN.sem_consumo * 60_000 && agora - horarioDesde >= TOLERANCIA_ABRIR_MIN * 60_000;
        if (passou && r.vezes < REINICIOS_MAX && agora - r.em >= REINICIO_INTERVALO) {
          try {
            await reiniciarTomada(t as any, 'horario', 'Reinício automático (TV apagada)');
            reiniciosAuto.set(t.id, { vezes: r.vezes + 1, em: agora });
            const w = (n: number) => n.toLocaleString('pt-BR');
            await avisar(`🔄 ${t.nome} — TV apagada há ${Math.round((agora - desde) / 60_000)} min (${w(l.potencia_w!)} W, abaixo de ${w(t.limite_w)} W). `
              + `Reiniciei a tomada (energia cortada por 15 s) para acordar a TV. Tentativa ${r.vezes + 1} de ${REINICIOS_MAX}.\nAbrir painel: ${linkDoTotem(t.id)}`);
            continue;
          } catch (e: any) {
            app.log.warn({ totem: t.id, motivo: e.message }, 'monitor: reinício automático falhou; segue o alerta');
          }
        } else if (r.vezes && agora - r.em < REINICIO_INTERVALO) continue; // dá tempo para o reinício fazer efeito
      }

      const acao = decidirAlerta({ problema, problemaDesde: desde, horarioDesde, aberto: a ? { tipo: a.tipo, avisadoEm: a.avisado_em ? +a.avisado_em : null } : null, agora });
      if (!acao) continue;
      const dados = { nome: t.nome, id: t.id, faixa: faixaDoHorario(h, fer, agora) ?? '', limite_w: t.limite_w };
      const minutosDesde = (ms: number) => Math.round((agora - ms) / 60_000);
      const fechar = (alertaId: number) => sql`update alertas set fechado_em = ${em} where id = ${alertaId}`;
      if (acao === 'abrir') {
        if (a) await fechar(a.id); // o problema mudou de tipo
        const [novo] = await sql`insert into alertas (totem_id, tipo, aberto_em) values (${t.id}, ${problema}, ${new Date(desde!)}) returning id`;
        if (await avisar(mensagem('abrir', dados, problema as Problema, minutosDesde(desde!), painelUrl()))) await sql`update alertas set avisado_em = ${em} where id = ${novo.id}`;
      } else if (acao === 'lembrar') {
        // O primeiro aviso não chegou (Telegram fora): manda o de abrir
        if (await avisar(mensagem(a!.avisado_em ? 'lembrar' : 'abrir', dados, a!.tipo, minutosDesde(+a!.aberto_em), painelUrl()))) await sql`update alertas set avisado_em = ${em} where id = ${a!.id}`;
      } else if (acao === 'fechar' && a!.avisado_em) {
        // Só fecha depois que o ✅ chegou: com o Telegram fora, tenta no próximo ciclo
        if (await avisar(mensagem('fechar', dados, a!.tipo, minutosDesde(+a!.aberto_em), painelUrl()))) await fechar(a!.id);
      } else {
        await fechar(a!.id); // fora do horário, ou voltou antes de o aviso chegar
      }
    }
  }
  app.decorate('monitorar', monitorar); // o teste chama na mão, com o relógio
  const cicloMonitor = process.env.NODE_ENV === 'test' ? undefined : setInterval(() => monitorar().catch((e) => app.log.error({ err: e }, 'monitor: ciclo falhou')), 3 * 60_000);
  // Primeira leitura logo ao abrir (depois do histórico): sem ela, o horário fica 3 min sem saber o estado das tomadas
  const primeiraLeitura = process.env.NODE_ENV === 'test' ? undefined
    : setTimeout(() => Promise.resolve(historicoAoAbrir).then(() => monitorar()).catch((e) => app.log.error({ err: e }, 'monitor: ciclo falhou')), 5_000);
  app.addHook('onClose', async () => { clearTimeout(primeiraLeitura); clearInterval(cicloMonitor); });

  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => ({ statusCode: 429, message: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' }),
  });
  if (existsSync(PAINEL_DIR)) await app.register(fstatic, { root: PAINEL_DIR, prefix: '/' });

  app.setErrorHandler((err: any, req, reply) => {
    if (err.validation) return reply.code(400).send({ erro: 'Dados inválidos. Confira os campos e tente de novo.' });
    if (err.statusCode && err.statusCode < 500)
      return reply.code(err.statusCode).send({ erro: err.code?.startsWith('FST_') ? 'Requisição inválida.' : err.message });
    // Erro da Tuya (tomada offline, chaves faltando): a mensagem diz o que houve, e não é bug nosso
    if (err.publico) { req.log.warn({ motivo: err.message }, 'tomada: a Tuya recusou'); return reply.code(err.statusCode).send({ erro: err.message }); }
    req.log.error(err, 'erro interno ao atender a requisição');
    return reply.code(500).send({ erro: 'Erro interno' });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ erro: 'Não encontrado' })); // o log fica por conta do requestCompleted
  // PDF de inserções e imagens do relatório chegam como corpo cru (o arquivo inteiro), até 10 MB
  app.addContentTypeParser(['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], { parseAs: 'buffer', bodyLimit: 10 * 1024 * 1024 },
    (_req, corpo, pronto) => pronto(null, corpo));

  // ---------- Login (token HMAC "id.validade.assinatura") ----------
  // id 0 = usuário do .env (ADMIN_USER/ADMIN_PASSWORD): só vale enquanto não há administrador cadastrado no banco
  // A assinatura leva a senha guardada: trocar a senha derruba na hora os logins abertos com a antiga
  const assinar = (id: number | string, exp: string, senha: string) => createHmac('sha256', SEGREDO).update(`${id}.${exp}.${senha}`).digest('hex');
  const temAdministrador = async () => (await sql`select exists (select 1 from administradores) as tem`)[0].tem as boolean;

  app.post('/api/login', {
    config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
    schema: { body: { type: 'object', required: ['usuario', 'senha'], properties: { usuario: { type: 'string' }, senha: { type: 'string' }, lembrar: { type: 'boolean' } } } },
  }, async (req, reply) => {
    const { usuario, senha, lembrar } = req.body as { usuario: string; senha: string; lembrar?: boolean };
    let quem: { id: number; nome: string; senha: string } | null = null;
    if (await temAdministrador()) {
      const [a] = await sql`select id, nome, senha_hash from administradores where lower(usuario) = lower(${usuario.trim()})`;
      if (a && (await senhaConfere(senha, a.senha_hash))) quem = { id: a.id, nome: a.nome, senha: a.senha_hash };
    } else if (iguais(usuario, ADMIN_USER) && iguais(senha, ADMIN_PASSWORD)) {
      quem = { id: 0, nome: 'Administrador', senha: ADMIN_PASSWORD };
    }
    if (!quem) return reply.code(401).send({ erro: 'Usuário ou senha inválidos' });
    // "Manter conectado" marcado no login: 30 dias; senão 12 h
    const exp = String(Date.now() + (lembrar ? 30 * 24 : 12) * 3600_000);
    return { token: `${quem.id}.${exp}.${assinar(quem.id, exp, quem.senha)}`, nome: quem.nome };
  });

  // ---------- Painel (exige login) ----------
  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      const [id = '', exp = '', sig = ''] = (req.headers.authorization?.replace(/^Bearer /, '') ?? '').split('.');
      const adminId = Number(id);
      // Administrador excluído perde o acesso na hora; o login do .env cai assim que o primeiro administrador é cadastrado
      const senha: string | undefined = !/^\d{1,9}$/.test(id) || !(Number(exp) > Date.now()) ? undefined
        : adminId === 0 ? ((await temAdministrador()) ? undefined : ADMIN_PASSWORD)
        : (await sql`select senha_hash from administradores where id = ${adminId}`)[0]?.senha_hash;
      if (!senha || !iguais(sig, assinar(id, exp, senha))) return reply.code(401).send({ erro: 'Não autorizado' });
      (req as any).adminId = adminId;
    });
    const id = { type: 'object', properties: { id: { type: 'integer' } } };
    // Totens
    admin.get('/totens', async (req) => {
      const totens = await sql`select t.id, t.nome, t.local, t.horarios, t.horarios_presets, t.uf, t.cidade, t.cidade_ibge, t.tomada_id, t.limite_w, t.problema, t.problema_desde,
          t.parceiro_id, a.nome as parceiro_nome
        from totens t left join anunciantes a on a.id = t.parceiro_id order by t.nome`;
      const feriados = await sql`select data, escopo from feriados where data between ${diaBR(-1)} and ${diaBR()}`;
      // Consumo das tomadas: uma chamada para todas
      const ids = totens.map((t) => t.tomada_id).filter(Boolean);
      let tomadas = new Map<string, EstadoTomada>();
      // Sem resposta da Tuya, a lista sai sem o consumo (não trava o painel)
      if (ids.length && tuyaConfigurada()) tomadas = leituraRecente(ids, (req.query as any).nova ? NOVA_VALE : LEITURA_VALE) ?? await lerEstados(ids).catch(() => new Map());
      return totens.map((t) => ({
        ...t,
        tomada: tomadas.get(t.tomada_id) ?? null,
        fora_do_horario: !ligada(t.horarios as Horarios | null, new Set(feriados.filter((f) => escoposDa(t).includes(f.escopo)).map((f) => f.data))),
      }));
    });

    const totem = {
      type: 'object', required: ['nome'], additionalProperties: false,
      properties: { nome: { type: 'string', minLength: 1, maxLength: 100 }, local: { type: 'string', maxLength: 200 }, limite_w: { type: 'number', minimum: 0, maximum: 1000 },
        parceiro_id: { type: ['integer', 'null'] } },
    };
    admin.post('/totens', { schema: { body: totem } }, async (req) => {
      const b = req.body as { nome: string; local?: string; limite_w?: number };
      const [t] = await sql`insert into totens (nome, local, limite_w) values (${b.nome.trim()}, ${b.local?.trim() || null}, ${b.limite_w ?? 20}) returning id`;
      return { id: t.id };
    });
    admin.put('/totens/:id', { schema: { params: id, body: totem } }, async (req, reply) => {
      const b = req.body as { nome: string; local?: string; limite_w?: number; parceiro_id?: number | null };
      if (b.parceiro_id != null && !(await sql`select 1 from anunciantes where id = ${b.parceiro_id} and parceiro`).length)
        return reply.code(400).send({ erro: 'Escolha um parceiro do cadastro.' });
      // Sem o campo, o parceiro continua o mesmo
      if (b.parceiro_id !== undefined) await sql`update totens set parceiro_id = ${b.parceiro_id} where id = ${(req.params as any).id}`;
      const r = await sql`update totens set nome = ${b.nome.trim()}, local = ${b.local?.trim() || null}, limite_w = coalesce(${b.limite_w ?? null}, limite_w)
        where id = ${(req.params as any).id} returning id`;
      return r.length ? { ok: true } : reply.code(404).send({ erro: 'Totem não encontrado' });
    });
    admin.delete('/totens/:id', { schema: { params: id } }, async (req, reply) => {
      if ((await sql`select 1 from exibicoes where totem_id = ${(req.params as any).id} limit 1`).length)
        return reply.code(409).send({ erro: 'Este totem tem exibições guardadas nos relatórios e não pode ser excluído.' });
      const [t] = await sql`delete from totens where id = ${(req.params as any).id} returning tomada_id`; // o histórico da tomada fica, sem o totem
      if (t?.tomada_id && tuyaConfigurada()) await soltarTomada(t.tomada_id);
      return { ok: true };
    });

    // Horário de funcionamento (null = sempre ligada) e cidade do totem, usada para achar os feriados
    admin.put('/totens/:id/horarios', {
      schema: {
        params: id,
        body: {
          type: 'object', required: ['horarios'],
          properties: {
            horarios: esquemaHorarios,
            // Os 3 horários guardados e qual vale. Com ele, `horarios` é ignorado: vale o ativo da lista
            presets: {
              type: 'object', required: ['ativo', 'lista'], additionalProperties: false,
              properties: { ativo: { type: 'integer', minimum: 0, maximum: 2 }, lista: { type: 'array', minItems: 3, maxItems: 3, items: esquemaHorarios } },
            },
            cidade_ibge: { type: 'integer', nullable: true }, cidade: { type: 'string', nullable: true, maxLength: 100 }, uf: { type: 'string', nullable: true, pattern: '^[A-Z]{2}$' },
          },
        },
      },
    }, async (req, reply) => {
      const b = req.body as { horarios: Horarios | null; presets?: { ativo: number; lista: (Horarios | null)[] }; cidade_ibge?: number | null; cidade?: string | null; uf?: string | null };
      const horarios = b.presets ? b.presets.lista[b.presets.ativo] : b.horarios;
      // tomada_alvo = null: o próximo ciclo manda o estado de novo, com o temporizador do horário novo
      const [totem] = await sql`update totens set horarios = ${horarios ? sql.json(horarios) : null},
        horarios_presets = coalesce(${b.presets ? sql.json(b.presets) : null}, horarios_presets),
        cidade_ibge = ${b.cidade_ibge ?? null}, cidade = ${b.cidade ?? null}, uf = ${b.uf ?? null}, tomada_alvo = null
        where id = ${(req.params as any).id} returning id, tomada_id`;
      if (!totem) return reply.code(404).send({ erro: 'Totem não encontrado' });
      if (totem.tomada_id && tuyaConfigurada()) await atualizarTimers(totem.id, totem.tomada_id, horarios);
      return { ok: true };
    });

    // Tomadas inteligentes: as da conta do Smart Life (só tomadas), a do totem, o estado dela e o histórico
    admin.get('/tomadas', async () => {
      const tomadas = await listarTomadas();
      const usadas = await sql`select id, nome, tomada_id from totens where tomada_id is not null`;
      return tomadas.map((t) => ({ ...t, totem: usadas.find((u) => u.tomada_id === t.id)?.nome ?? null }));
    });

    admin.put('/totens/:id/tomada', {
      schema: { params: id, body: { type: 'object', required: ['tomada_id'], properties: { tomada_id: { type: 'string', nullable: true, pattern: '^[0-9a-zA-Z]{1,64}$' } } } },
    }, async (req, reply) => {
      const tomadaId = (req.body as { tomada_id: string | null }).tomada_id;
      if (tomadaId && !(await ehTomada(tomadaId))) return reply.code(400).send({ erro: 'Essa tomada não está na conta do Smart Life ligada ao sistema.' });
      // Uma tomada liga um totem só: dois totens mandando nela brigariam pelo horário
      if (tomadaId && (await sql`select 1 from totens where tomada_id = ${tomadaId} and id <> ${(req.params as any).id}`).length)
        return reply.code(409).send({ erro: 'Essa tomada já está ligada a outro totem.' });
      const [antes] = await sql`select tomada_id from totens where id = ${(req.params as any).id}`;
      if (!antes) return reply.code(404).send({ erro: 'Totem não encontrado' });
      // tomada_alvo e o pedido voltam a null: em até 1 minuto o ciclo do horário manda o estado certo para a tomada nova
      const [totem] = await sql`update totens set tomada_id = ${tomadaId}, tomada_alvo = null, tomada_pedido = null, tomada_conferida = false,
        timers_em = null, timers_erro = null where id = ${(req.params as any).id} returning id, horarios`;
      if (antes.tomada_id && antes.tomada_id !== tomadaId) await soltarTomada(antes.tomada_id);
      if (tomadaId) await atualizarTimers(totem.id, tomadaId, totem.horarios as Horarios | null);
      return { ok: true };
    });

    admin.get('/totens/:id/tomada', { schema: { params: id } }, async (req, reply) => {
      const [totem] = await sql`select id, tomada_id, tomada_pedido, tomada_conferida, vigiar, vigiar_minutos, timers_em, timers_erro from totens where id = ${(req.params as any).id}`;
      if (!totem) return reply.code(404).send({ erro: 'Totem não encontrado' });
      if (!totem.tomada_id) return { tomada_id: null };
      const eventos = await sql`select em, ligada, origem, quem from tomada_eventos where totem_id = ${totem.id} order by em desc limit 100`; // 10 páginas de 10 no painel; os mais antigos somem
      // Sem resposta da Tuya o histórico ainda aparece; o estado vem como erro
      const estado = await estadoDe(totem.tomada_id, Boolean((req.query as any).nova)).then((e) => ({ ...e, erro: null }), (e: Error) => ({ online: false, ligada: null, potencia_w: null, tensao_v: null, retorno: null, erro: e.message }));
      // Pedido ainda não conferido na tomada: o painel mostra que o sistema está de olho
      const p = totem.tomada_pedido as Pedido | null;
      const aguardando = p && !totem.tomada_conferida ? { ligar: p.ligar, desde: new Date(p.desde).toISOString() } : null;
      return { tomada_id: totem.tomada_id, ...estado, aguardando, vigiar: Boolean(totem.vigiar), vigiar_minutos: totem.vigiar_minutos, timers_em: totem.timers_em, timers_erro: totem.timers_erro, eventos };
    });

    // Desligar de novo o que for ligado fora do horário (botão, app, queda de energia), ou só ligar e desligar na virada
    admin.put('/totens/:id/vigiar', {
      // minutos: quanto tempo a tomada ligada fora do horário fica ligada antes de o sistema desligar; null = na hora; sem o campo = mantém
      schema: { params: id, body: { type: 'object', required: ['vigiar'], properties: { vigiar: { type: 'boolean' },
        minutos: { type: 'integer', nullable: true, minimum: 1, maximum: 240 } } } },
    }, async (req, reply) => {
      const b = req.body as { vigiar: boolean; minutos?: number | null };
      const [totem] = await sql`update totens set vigiar = ${b.vigiar} where id = ${(req.params as any).id} returning id`;
      if (!totem) return reply.code(404).send({ erro: 'Totem não encontrado' });
      if (b.minutos !== undefined) await sql`update totens set vigiar_minutos = ${b.minutos} where id = ${totem.id}`;
      return { ok: true };
    });

    const quemPediu = async (req: any): Promise<string | null> =>
      req.adminId === 0 ? ADMIN_USER : (await sql`select nome from administradores where id = ${req.adminId}`)[0]?.nome ?? null;
    admin.post('/totens/:id/tomada', {
      schema: { params: id, body: { type: 'object', required: ['ligar'], properties: { ligar: { type: 'boolean' } } } },
    }, async (req, reply) => {
      const [totem] = await sql`select id, tomada_id, horarios, uf, cidade_ibge from totens where id = ${(req.params as any).id}`;
      if (!totem?.tomada_id) return reply.code(404).send({ erro: 'Este totem não tem tomada.' });
      const { ligar } = req.body as { ligar: boolean };
      // Tomada sem conexão: o pedido fica guardado e o ciclo manda quando ela voltar
      const chegou = await enviarPedido(totem as any, { ligar, origem: 'painel', quem: await quemPediu(req), desde: Date.now(), aceito_em: null }, feriadosDoTotem(totem, await feriadosProximos()));
      return { ok: true, aguardando: !chegou };
    });

    // Reiniciar (TV + box + Neonews): desliga com o temporizador de 15 s, então a própria tomada religa mesmo se o PC cair agora.
    // Depois dos 15 s o sistema manda o ligar com o temporizador do fechamento.
    admin.post('/totens/:id/reiniciar', { schema: { params: id } }, async (req, reply) => {
      const [totem] = await sql`select id, tomada_id from totens where id = ${(req.params as any).id}`;
      if (!totem?.tomada_id) return reply.code(404).send({ erro: 'Este totem não tem tomada.' });
      await reiniciarTomada(totem as any, 'painel', await quemPediu(req)); // sem conexão: o erro vai para o painel
      return { ok: true };
    });

    // O que a tomada faz quando a energia volta (falta de luz na loja)
    admin.put('/totens/:id/retorno', {
      schema: { params: id, body: { type: 'object', required: ['valor'], properties: { valor: { type: 'string', enum: ['power_on', 'power_off', 'last'] } } } },
    }, async (req, reply) => {
      const [totem] = await sql`select tomada_id from totens where id = ${(req.params as any).id}`;
      if (!totem?.tomada_id) return reply.code(404).send({ erro: 'Este totem não tem tomada.' });
      leituras.delete(totem.tomada_id);
      await definirRetorno(totem.tomada_id,(req.body as { valor: 'power_on' | 'power_off' | 'last' }).valor);
      return { ok: true };
    });

    // ---------- Veiculação: PDF "Relatório de Inserções Analítico" do sistema da Santa Carga ----------
    // Dois passos: ler (não grava nada) e gravar (manda o PDF de novo com as escolhas; o número gravado sai sempre do PDF)
    const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const pdfDoCorpo = (corpo: unknown) => {
      if (!Buffer.isBuffer(corpo)) throw Object.assign(new Error('Envie o arquivo PDF.'), { statusCode: 415 });
      return lerRelatorioPdf(new Uint8Array(corpo));
    };
    /** Exibições do PDF somadas por terminal, com o totem que já está ligado a ele (ou o de mesmo nome, ainda sem terminal). */
    async function terminaisDo(r: RelatorioLido) {
      const soma = new Map<string, { terminal: string; nome: string; quantidade: number; totem_id: number | null }>();
      for (const l of r.linhas) {
        const t = soma.get(l.terminal) ?? { terminal: l.terminal, nome: l.nome, quantidade: 0, totem_id: null };
        t.quantidade += l.quantidade;
        t.nome ||= l.nome;
        soma.set(l.terminal, t);
      }
      const totens = await sql`select id, nome, terminal from totens`;
      for (const t of soma.values())
        t.totem_id = (totens.find((x) => x.terminal === t.terminal) ?? (t.nome ? totens.find((x) => !x.terminal && semAcento(x.nome) === semAcento(t.nome)) : undefined))?.id ?? null;
      return [...soma.values()];
    }
    /** Cliente da campanha já gravada; senão o de outra campanha com o mesmo começo de nome; senão o nome sugerido. */
    async function clienteDoPdf(r: RelatorioLido): Promise<{ id: number | null; nome: string }> {
      const [conhecida] = await sql`select a.id, a.nome from campanhas c join anunciantes a on a.id = c.anunciante_id where c.id = ${r.campanha.id}`;
      if (conhecida) return conhecida as any;
      const nome = clienteDaCampanha(r.campanha.nome);
      const outras = await sql`select c.nome as campanha, a.id, a.nome from campanhas c join anunciantes a on a.id = c.anunciante_id`;
      const mesma = outras.find((c) => semAcento(clienteDaCampanha(c.campanha)) === semAcento(nome));
      if (mesma) return { id: mesma.id, nome: mesma.nome };
      const [porNome] = (await sql`select id, nome from anunciantes`).filter((a) => semAcento(a.nome) === semAcento(nome));
      return porNome ? { id: porNome.id, nome: porNome.nome } : { id: null, nome };
    }
    admin.post('/veiculacao/ler', async (req) => {
      const r = await pdfDoCorpo(req.body);
      const [ja] = await sql`select 1 from exibicoes where campanha_id = ${r.campanha.id} and dia between ${r.inicio} and ${r.fim} limit 1`;
      return { campanha: r.campanha, inicio: r.inicio, fim: r.fim, emissao: r.emissao, total: r.total, cliente: await clienteDoPdf(r), ja_importado: Boolean(ja), terminais: await terminaisDo(r) };
    });
    admin.post('/veiculacao/gravar', {
      schema: { querystring: { type: 'object', required: ['escolhas'], properties: { escolhas: { type: 'string', maxLength: 5000 }, arquivo: { type: 'string', maxLength: 300 } } } },
    }, async (req, reply) => {
      const r = await pdfDoCorpo(req.body);
      const q = req.query as { escolhas: string; arquivo?: string };
      let e: { cliente?: unknown; cliente_id?: unknown; terminais?: Record<string, unknown> } = {};
      try { e = JSON.parse(q.escolhas) ?? {}; } catch { /* escolhas inválidas: cai na validação abaixo */ }
      // Cadastro escolhido pelo id, ou o nome de um cadastro novo (ou de mesmo nome)
      const escolhido = e.cliente_id === undefined ? null : Number.isInteger(e.cliente_id) ? e.cliente_id as number : NaN;
      if (escolhido !== null && !(await sql`select 1 from anunciantes where id = ${escolhido}`).length)
        return reply.code(400).send({ erro: 'O cadastro escolhido não existe.' });
      const cliente = typeof e.cliente === 'string' ? e.cliente.trim() : '';
      if (escolhido === null && (!cliente || cliente.length > 100)) return reply.code(400).send({ erro: 'Informe o nome do cliente (até 100 letras).' });
      const terminais = await terminaisDo(r);
      const totens = await sql`select id, nome, terminal from totens`;
      const novos = new Set<string>(), ignorados = new Set<string>();
      for (const t of terminais) {
        const escolha = e.terminais?.[t.terminal];
        if (escolha === 'novo') { novos.add(t.terminal); continue; }
        if (escolha === 'ignorar') { ignorados.add(t.terminal); continue; } // totem de teste ou errado: as exibições dele ficam de fora
        if (escolha !== undefined) {
          const x = totens.find((y) => y.id === escolha);
          if (!x) return reply.code(400).send({ erro: `O totem escolhido para o terminal ${t.terminal} não existe.` });
          if (x.terminal && x.terminal !== t.terminal) return reply.code(409).send({ erro: `O totem ${x.nome} já está ligado ao terminal ${x.terminal}.` });
          t.totem_id = x.id;
        }
        if (!t.totem_id) return reply.code(400).send({ erro: `Escolha o totem do terminal ${t.terminal}${t.nome ? ` (${t.nome})` : ''}.` });
      }
      const quem = await quemPediu(req);
      const gravado = await sql.begin(async (tx) => {
        // Cadastro escolhido manda (corrige campanha gravada na empresa errada); pelo nome, campanha já conhecida continua com a dela
        // e a nova vai para o cadastro com esse nome (criado como cliente se não existe)
        let [{ anunciante_id: anuncianteId } = { anunciante_id: null }] = escolhido !== null ? [{ anunciante_id: escolhido }]
          : await tx`select anunciante_id from campanhas where id = ${r.campanha.id}`;
        if (!anuncianteId) {
          const existente = (await tx`select id, nome from anunciantes`).find((a) => semAcento(a.nome) === semAcento(cliente));
          anuncianteId = existente?.id ?? (await tx`insert into anunciantes (nome) values (${cliente}) returning id`)[0].id;
        }
        await tx`insert into campanhas (id, anunciante_id, nome, tipo) values (${r.campanha.id}, ${anuncianteId}, ${r.campanha.nome}, ${r.campanha.tipo})
          on conflict (id) do update set anunciante_id = excluded.anunciante_id, nome = excluded.nome, tipo = excluded.tipo`;
        const totemDo = new Map<string, number>();
        for (const t of terminais) {
          if (ignorados.has(t.terminal)) continue;
          if (novos.has(t.terminal)) {
            totemDo.set(t.terminal, (await tx`insert into totens (nome, terminal) values (${t.nome || `Terminal ${t.terminal}`}, ${t.terminal}) returning id`)[0].id);
          } else {
            await tx`update totens set terminal = ${t.terminal} where id = ${t.totem_id} and terminal is null`;
            totemDo.set(t.terminal, t.totem_id!);
          }
        }
        await tx`delete from exibicoes where campanha_id = ${r.campanha.id} and dia between ${r.inicio} and ${r.fim}`;
        const linhas = r.linhas.filter((l) => !ignorados.has(l.terminal)).map((l) => ({ campanha_id: r.campanha.id, totem_id: totemDo.get(l.terminal), dia: l.dia, quantidade: l.quantidade }));
        for (let i = 0; i < linhas.length; i += 1000) // dois terminais no mesmo totem: soma
          await tx`insert into exibicoes ${tx(linhas.slice(i, i + 1000))} on conflict (campanha_id, totem_id, dia) do update set quantidade = exibicoes.quantidade + excluded.quantidade`;
        await tx`insert into importacoes (campanha_id, inicio, fim, emissao, total, arquivo, quem) values (${r.campanha.id}, ${r.inicio}, ${r.fim}, ${r.emissao}, ${r.total}, ${q.arquivo ?? null}, ${quem})`;
        return { anunciante_id: anuncianteId as number, campanha_id: r.campanha.id };
      });
      return { ok: true, ...gravado, total: r.total };
    });

    const formatoMes = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' };
    const mesValido = { type: 'object', required: ['mes'], properties: { mes: formatoMes } };
    const diasDoMes = (mes: string) => [`${mes}-01`, `${mes}-31`]; // dia é texto AAAA-MM-DD: o dia 31 cobre qualquer mês

    // Cadastro de empresas (tabela anunciantes): cliente que anuncia ou parceiro onde ficam os totens; só contato
    const texto = (max: number) => ({ type: 'string', maxLength: max });
    const empresa = {
      type: 'object', required: ['nome', 'cliente', 'parceiro'], additionalProperties: false,
      properties: { nome: { type: 'string', minLength: 1, maxLength: 100 }, cliente: { type: 'boolean' }, parceiro: { type: 'boolean' }, documento: texto(200),
        responsavel: texto(200), whatsapp: texto(200), email: texto(200), endereco: texto(200), observacoes: texto(2000) },
    };
    type Empresa = { nome: string; cliente: boolean; parceiro: boolean } & Record<'documento' | 'responsavel' | 'whatsapp' | 'email' | 'endereco' | 'observacoes', string | undefined>;
    /** Confere o cadastro (marca e nome sem repetir) e devolve os valores a gravar, ou o erro já respondido. */
    async function conferirEmpresa(b: Empresa, reply: any, outroQue: number | null) {
      const nome = b.nome.trim();
      if (!nome) return reply.code(400).send({ erro: 'Informe o nome.' });
      if (b.cliente === b.parceiro) return reply.code(400).send({ erro: 'Escolha se é cliente ou parceiro.' }); // um ou outro, nunca os dois
      if ((await sql`select nome from anunciantes where id is not ${outroQue}`).some((a) => semAcento(a.nome) === semAcento(nome)))
        return reply.code(409).send({ erro: 'Já existe um cadastro com esse nome.' });
      const v = (k: keyof Empresa) => (b[k] as string | undefined)?.trim() || null;
      return { nome, cliente: b.cliente, parceiro: b.parceiro, documento: v('documento'), responsavel: v('responsavel'), whatsapp: v('whatsapp'),
        email: v('email'), endereco: v('endereco'), observacoes: v('observacoes') };
    }
    admin.get('/clientes', { schema: { querystring: { type: 'object', properties: { mes: formatoMes } } } }, async (req) => {
      const mes = (req.query as { mes?: string }).mes;
      const [de, ate] = mes ? diasDoMes(mes) : ['', ''];
      return sql`select a.id, a.nome, a.cliente, a.parceiro, a.documento, a.responsavel, a.whatsapp, a.email, a.endereco, a.observacoes,
          (select count(*) from totens t where t.parceiro_id = a.id) as totens,
          (select coalesce(sum(e.quantidade), 0) from exibicoes e join campanhas c on c.id = e.campanha_id where c.anunciante_id = a.id and e.dia between ${de} and ${ate}) as total
        from anunciantes a order by nome`;
    });
    admin.post('/clientes', { schema: { body: empresa } }, async (req, reply) => {
      const e = await conferirEmpresa(req.body as Empresa, reply, null);
      if (reply.sent) return e;
      const [nova] = await sql`insert into anunciantes ${sql([e])} returning id`;
      return { id: nova.id };
    });
    admin.get('/clientes/:id', { schema: { params: id, querystring: mesValido } }, async (req, reply) => {
      const clienteId = (req.params as any).id;
      const [de, ate] = diasDoMes((req.query as { mes: string }).mes);
      const [cliente] = await sql`select id, nome, cliente, parceiro, documento, responsavel, whatsapp, email, endereco, observacoes from anunciantes where id = ${clienteId}`;
      if (!cliente) return reply.code(404).send({ erro: 'Cliente não encontrado' });
      cliente.totens = await sql`select id, nome from totens where parceiro_id = ${clienteId} order by nome`;
      const [linhas, historico, imagens] = await Promise.all([
        sql`select e.dia, e.quantidade, e.totem_id, t.nome as totem, c.id as campanha_id, c.nome as campanha
          from exibicoes e join campanhas c on c.id = e.campanha_id join totens t on t.id = e.totem_id
          where c.anunciante_id = ${clienteId} and e.dia between ${de} and ${ate}`,
        sql`select substr(e.dia, 1, 7) as mes, sum(e.quantidade) as total from exibicoes e join campanhas c on c.id = e.campanha_id
          where c.anunciante_id = ${clienteId} group by 1 order by 1`,
        sql`select id, tipo, nome from imagens where anunciante_id = ${clienteId} order by id`,
      ]);
      const somar = <K>(chave: (l: any) => K, extra: (l: any) => object) => {
        const m = new Map<K, any>();
        for (const l of linhas) { const x = m.get(chave(l)) ?? { ...extra(l), q: 0 }; x.q += l.quantidade; m.set(chave(l), x); }
        return [...m.values()];
      };
      return {
        ...cliente, total: linhas.reduce((s, l) => s + l.quantidade, 0),
        por_dia: somar((l) => l.dia, (l) => ({ dia: l.dia })).sort((a, b) => a.dia.localeCompare(b.dia)).map(({ q, ...x }) => ({ ...x, quantidade: q })),
        por_totem: somar((l) => l.totem_id, (l) => ({ totem_id: l.totem_id, nome: l.totem })).sort((a, b) => b.q - a.q).map(({ q, ...x }) => ({ ...x, quantidade: q })),
        campanhas: somar((l) => l.campanha_id, (l) => ({ id: l.campanha_id, nome: l.campanha })).sort((a, b) => b.q - a.q).map(({ q, ...x }) => ({ ...x, total: q })),
        historico, imagens,
      };
    });
    // Prompt do Google Flow do mês: exibições por totem somando todas as campanhas do cliente, e as imagens a anexar, na ordem
    admin.get('/clientes/:id/prompt', { schema: { params: id, querystring: mesValido } }, async (req, reply) => {
      const clienteId = (req.params as any).id, mes = (req.query as { mes: string }).mes;
      const [de, ate] = diasDoMes(mes);
      const [cliente] = await sql`select nome from anunciantes where id = ${clienteId}`;
      if (!cliente) return reply.code(404).send({ erro: 'Cliente não encontrado' });
      const totens = await sql`select t.nome, sum(e.quantidade) as quantidade from exibicoes e join campanhas c on c.id = e.campanha_id join totens t on t.id = e.totem_id
        where c.anunciante_id = ${clienteId} and e.dia between ${de} and ${ate} group by t.id`;
      const imagens = await sql`select id, tipo, nome from imagens where anunciante_id = ${clienteId} or anunciante_id is null order by id`;
      const ordem = ['referencia', 'logo', 'mascote', 'outra'];
      const anexos = imagens.sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo) || a.id - b.id);
      return { prompt: promptDaImagem({ cliente: cliente.nome, mes, totens: totens as any, anexos: anexos as any }), anexos };
    });
    admin.put('/clientes/:id', { schema: { params: id, body: empresa } }, async (req, reply) => {
      const clienteId = (req.params as any).id;
      if (!(await sql`select 1 from anunciantes where id = ${clienteId}`).length) return reply.code(404).send({ erro: 'Cliente não encontrado' });
      const e = await conferirEmpresa(req.body as Empresa, reply, clienteId);
      if (reply.sent) return e;
      if (!e.parceiro && (await sql`select 1 from totens where parceiro_id = ${clienteId} limit 1`).length)
        return reply.code(409).send({ erro: 'Esta empresa tem totens. Tire os totens dela antes.' });
      await sql`update anunciantes set ${sql(e)} where id = ${clienteId}`;
      return { ok: true };
    });
    admin.delete('/clientes/:id', { schema: { params: id } }, async (req, reply) => {
      const clienteId = (req.params as any).id;
      if ((await sql`select 1 from campanhas where anunciante_id = ${clienteId} limit 1`).length)
        return reply.code(409).send({ erro: 'Esta empresa tem campanhas gravadas nos relatórios e não pode ser excluída.' });
      const imagens = await sql`select id, arquivo from imagens where anunciante_id = ${clienteId}`;
      await sql`delete from anunciantes where id = ${clienteId}`; // os totens dela ficam sem parceiro
      for (const img of imagens) rmSync(path.join(PASTA_IMAGENS, img.arquivo), { force: true });
      return { ok: true };
    });

    // Imagens do prompt do Google Flow: o arquivo fica em <pasta do banco>/imagens (o Drive faz o backup), o registro no banco.
    // Logo (por cliente), mascote e referência de estilo (gerais) são uma de cada: a nova substitui a anterior.
    const PASTA_IMAGENS = path.join(path.dirname(sql.arquivo), 'imagens');
    const FORMATOS: Record<string, { ext: string; confere: (b: Buffer) => boolean }> = {
      'image/png': { ext: 'png', confere: (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) },
      'image/jpeg': { ext: 'jpg', confere: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
      'image/webp': { ext: 'webp', confere: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
    };
    const formatoDa = (arquivo: string) => Object.entries(FORMATOS).find(([, f]) => arquivo.endsWith('.' + f.ext))?.[0] ?? 'application/octet-stream';
    const apagarImagem = async (img: { id: number; arquivo: string }) => {
      await sql`delete from imagens where id = ${img.id}`;
      rmSync(path.join(PASTA_IMAGENS, img.arquivo), { force: true });
    };
    admin.post('/imagens', {
      schema: { querystring: { type: 'object', required: ['tipo', 'nome'], properties: {
        tipo: { enum: ['logo', 'mascote', 'referencia', 'outra'] }, nome: { type: 'string', minLength: 1, maxLength: 100 }, anunciante_id: { type: 'integer' } } } },
    }, async (req, reply) => {
      const q = req.query as { tipo: string; nome: string; anunciante_id?: number };
      const formato = FORMATOS[String(req.headers['content-type'])];
      if (!formato || !Buffer.isBuffer(req.body) || !formato.confere(req.body)) return reply.code(415).send({ erro: 'Envie uma imagem PNG, JPEG ou WebP.' });
      const geral = q.tipo === 'mascote' || q.tipo === 'referencia';
      if (geral && q.anunciante_id !== undefined) return reply.code(400).send({ erro: 'Mascote e referência de estilo são imagens gerais, sem cliente.' });
      if (!geral && q.anunciante_id === undefined) return reply.code(400).send({ erro: 'Escolha o cliente da imagem.' });
      if (!geral && !(await sql`select 1 from anunciantes where id = ${q.anunciante_id}`).length) return reply.code(404).send({ erro: 'Cliente não encontrado' });
      const antigas = q.tipo === 'outra' ? [] : await sql`select id, arquivo from imagens where tipo = ${q.tipo} and anunciante_id is ${q.anunciante_id ?? null}`;
      const [nova] = await sql`insert into imagens (anunciante_id, tipo, nome, arquivo) values (${q.anunciante_id ?? null}, ${q.tipo}, ${q.nome.trim()}, '') returning id`;
      const arquivo = `${nova.id}.${formato.ext}`;
      try {
        mkdirSync(PASTA_IMAGENS, { recursive: true });
        writeFileSync(path.join(PASTA_IMAGENS, arquivo), req.body);
      } catch (e) {
        await sql`delete from imagens where id = ${nova.id}`; // sem o arquivo, o registro não fica
        throw e;
      }
      await sql`update imagens set arquivo = ${arquivo} where id = ${nova.id}`;
      for (const a of antigas) await apagarImagem(a as any);
      return { id: nova.id };
    });
    admin.get('/imagens', async () => sql`select id, tipo, nome from imagens where anunciante_id is null order by id`);
    admin.get('/imagens/:id', { schema: { params: id } }, async (req, reply) => {
      const [img] = await sql`select nome, arquivo from imagens where id = ${(req.params as any).id}`;
      const arquivo = img?.arquivo && path.join(PASTA_IMAGENS, img.arquivo);
      if (!arquivo || !existsSync(arquivo)) return reply.code(404).send({ erro: 'Imagem não encontrada' });
      return reply.header('content-type', formatoDa(img.arquivo))
        .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(img.nome)}${path.extname(img.arquivo)}`)
        .send(readFileSync(arquivo));
    });
    admin.delete('/imagens/:id', { schema: { params: id } }, async (req) => {
      const [img] = await sql`select id, arquivo from imagens where id = ${(req.params as any).id}`;
      if (img) await apagarImagem(img as any);
      return { ok: true };
    });

    // Principal: quantos totens estão no ar, com problema, fora do horário e sem tomada; kWh do mês até agora
    admin.get('/resumo', async () => {
      const agora = Date.now();
      const mes = new Date(agora - 3 * 36e5).toISOString().slice(0, 7);
      const inicio = Date.parse(`${mes}-01T00:00:00-03:00`);
      const [totens, feriados, consumo] = await Promise.all([
        sql`select id, tomada_id, horarios, uf, cidade_ibge, problema from totens`,
        feriadosProximos(),
        sql`select totem_id, em, potencia_w from consumo where em >= ${new Date(inicio)}`,
      ]);
      const r = { no_ar: 0, com_problema: 0, fora_do_horario: 0, sem_tomada: 0, kwh_mes: 0 };
      for (const t of totens) {
        if (!t.tomada_id) r.sem_tomada++;
        else if (!ligada(t.horarios as Horarios | null, feriadosDoTotem(t, feriados), agora)) r.fora_do_horario++;
        else if (t.problema) r.com_problema++;
        else r.no_ar++;
        r.kwh_mes += kwhDoPeriodo(consumo.filter((c) => c.totem_id === t.id).map((c) => ({ em: +c.em, w: c.potencia_w })), inicio, agora);
      }
      r.kwh_mes = Math.round(r.kwh_mes * 100) / 100;
      return r;
    });

    // Leituras de consumo de um dia (horário de Brasília), para o gráfico da página do totem
    admin.get('/totens/:id/consumo', {
      schema: { params: id, querystring: { type: 'object', required: ['dia'], properties: { dia: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } } } },
    }, async (req) => {
      const { dia } = req.query as { dia: string };
      const inicio = new Date(`${dia}T00:00:00-03:00`);
      return sql`select em, potencia_w from consumo where totem_id = ${(req.params as any).id}
        and em >= ${inicio} and em < ${new Date(+inicio + 864e5)} order by em`;
    });

    // Últimos 20 alertas do totem, os mais novos primeiro
    admin.get('/totens/:id/alertas', { schema: { params: id } }, async (req) =>
      sql`select tipo, aberto_em, fechado_em from alertas where totem_id = ${(req.params as any).id} order by aberto_em desc limit 20`);

    // Configurações: o que está ligado no .env (as chaves não saem do servidor) e o vencimento da conta da Tuya
    admin.get('/config', async () => {
      const [exp] = await sql`select valor from config where chave = 'tuya_expira_em'`;
      return { tuya: tuyaConfigurada(), telegram: telegramConfigurado(), tuya_expira_em: typeof exp?.valor === 'string' ? exp.valor : null };
    });
    admin.put('/config', {
      schema: { body: { type: 'object', required: ['tuya_expira_em'], additionalProperties: false, properties: { tuya_expira_em: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' } } } },
    }, async (req) => {
      const { tuya_expira_em } = req.body as { tuya_expira_em: string | null };
      if (tuya_expira_em === null) await sql`delete from config where chave = 'tuya_expira_em'`;
      else await sql`insert into config (chave, valor) values ('tuya_expira_em', ${sql.json(tuya_expira_em)}) on conflict (chave) do update set valor = excluded.valor`;
      await sql`delete from config where chave = 'tuya_aviso_em'`; // data nova: o aviso do dia pode sair de novo
      return { ok: true };
    });
    admin.post('/config/telegram-teste', async () => {
      if (!telegramConfigurado())
        throw Object.assign(new Error('Telegram não configurado: falta TELEGRAM_TOKEN e TELEGRAM_CHAT_ID no .env do servidor.'), { statusCode: 503, publico: true });
      await enviarTelegram('✅ Teste do Super Ajudante: os alertas chegam aqui.').catch((e) => { throw Object.assign(e, { statusCode: 502, publico: true }); });
      return { ok: true };
    });

    // Próximos feriados que valem para um estado e uma cidade (o painel mostra para conferência)
    admin.get('/feriados', {
      schema: { querystring: { type: 'object', properties: { uf: { type: 'string', pattern: '^[A-Z]{2}$' }, ibge: { type: 'integer' } } } },
    }, async (req) => {
      const q = req.query as { uf?: string; ibge?: number };
      const lista = await sql`select data, nome, tipo from feriados where escopo in ${sql(escoposDa({ uf: q.uf, cidade_ibge: q.ibge }))} and data >= ${diaBR()}
        order by data, case tipo when 'nacional' then 1 when 'estadual' then 2 else 3 end`;
      // Mesmo dia em mais de uma lista (ex.: 20/11 nacional e municipal): mostra uma vez, a de maior alcance
      return lista.filter((f, i) => i === 0 || lista[i - 1].data !== f.data).slice(0, 20);
    });

    // Administradores (quem entra no painel). A senha nunca sai da API.
    const administrador = (senhaObrigatoria: boolean) => ({
      type: 'object', required: senhaObrigatoria ? ['nome', 'usuario', 'senha'] : ['nome', 'usuario'], additionalProperties: false,
      properties: {
        nome: { type: 'string', minLength: 1, maxLength: 100 },
        usuario: { type: 'string', minLength: 3, maxLength: 50, pattern: '^\\S+$' },
        // Na edição, senha vazia = mantém a atual
        senha: { type: 'string', maxLength: 200, ...(senhaObrigatoria ? { minLength: 6 } : { anyOf: [{ maxLength: 0 }, { minLength: 6 }] }) },
      },
    });
    const usuarioRepetido = repetido('Já existe um administrador com esse usuário.');
    admin.get('/administradores', async (req) =>
      (await sql`select id, nome, usuario, criado_em from administradores order by nome`)
        .map((a) => ({ ...a, eu: a.id === (req as any).adminId })));
    admin.post('/administradores', { schema: { body: administrador(true) } }, async (req) => {
      const b = req.body as any;
      const [a] = await sql`insert into administradores (nome, usuario, senha_hash)
        values (${b.nome.trim()}, ${b.usuario.trim()}, ${await gerarHash(b.senha)}) returning id`.catch(usuarioRepetido);
      return { id: a.id };
    });
    admin.put('/administradores/:id', { schema: { params: id, body: administrador(false) } }, async (req, reply) => {
      const b = req.body as any;
      const cols: Record<string, string> = { nome: b.nome.trim(), usuario: b.usuario.trim() };
      if (b.senha) cols.senha_hash = await gerarHash(b.senha);
      const r = await sql`update administradores set ${sql(cols)} where id = ${(req.params as any).id} returning id`.catch(usuarioRepetido);
      return r.length ? { ok: true } : reply.code(404).send({ erro: 'Administrador não encontrado' });
    });
    admin.delete('/administradores/:id', { schema: { params: id } }, async (req, reply) => {
      // Sem nenhum administrador a senha padrão do .env voltaria a valer: o último não pode ser excluído
      const r = await sql`delete from administradores where id = ${(req.params as any).id}
        and (select count(*) from administradores) > 1 returning id`;
      return r.length ? { ok: true } : reply.code(409).send({ erro: 'Não é possível excluir o último administrador.' });
    });
  }, { prefix: '/api/admin' });

  return app;
}
