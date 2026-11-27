import Fastify, { LogController } from 'fastify';
import fstatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import postgres from 'postgres';
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buscarFeriados, esquemaHorarios, ligada, segundosAteDesligar, segundosAteLigar, type Horarios } from './horarios.ts';
import { comandar, definirRetorno, ehTomada, estadoDa, estadosDas, type EstadoTomada, eventosDa, gravarTimers, listarTomadas, tuyaConfigurada } from './tomadas.ts';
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

  const sql = postgres(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5434/superajudante', {
    onnotice: () => {}, // silencia "já existe, pulando" do schema
  });
  const [{ server_encoding }] = await sql`show server_encoding`;
  if (server_encoding !== 'UTF8')
    throw new Error(`O banco está em ${server_encoding}; precisa ser UTF8. Crie com: create database superajudante encoding 'UTF8' template template0`);
  await sql.unsafe(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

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
      const [feita] = forcar ? [] : await sql`select 1 from feriados_buscas where ano = ${ano} and tipo = ${tipo} and em > now() - interval '30 days'`;
      if (feita) continue;
      try {
        const lista = await buscarFeriados(tipo, ano);
        if (!lista.length) continue;
        await sql.begin(async (tx) => {
          await tx`delete from feriados where tipo = ${tipo} and data between ${`${ano}-01-01`} and ${`${ano}-12-31`}`;
          for (let i = 0; i < lista.length; i += 5000) // em lotes: o Postgres aceita até 65535 valores por comando
            await tx`insert into feriados ${tx(lista.slice(i, i + 5000).map((f) => ({ ...f, tipo })))} on conflict do nothing`;
          await tx`insert into feriados_buscas (ano, tipo, em) values (${ano}, ${tipo}, now()) on conflict (ano, tipo) do update set em = now()`;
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
  const feriadosProximos = () => sql`select data::text as data, escopo from feriados
    where data between (now() at time zone ${FUSO})::date - 1 and (now() at time zone ${FUSO})::date + 1`;
  const feriadosDoTotem = (t: { uf?: string | null; cidade_ibge?: number | null }, lista: { data: string; escopo: string }[]) =>
    new Set(lista.filter((f) => escoposDa(t).includes(f.escopo)).map((f) => f.data));
  // Cada totem guarda o que o sistema quer da tomada (tomada_pedido) e se o estado real já foi conferido.
  // O ciclo de 1 minuto manda o pedido e depois confere a tomada: sem conexão (Wi-Fi ruim, loja sem energia) ela fica
  // aguardando e recebe o comando de novo quando volta; online no estado errado, recebe de novo. Conferido o estado, o
  // sistema para de insistir (o botão da tomada e o app continuam valendo); se ela cair e voltar, confere de novo.
  // Na virada do horário o novo estado vira o pedido. Ligar ou desligar pelo painel não mexe em tomada_alvo: vale até a próxima virada.
  type Pedido = { ligar: boolean; origem: 'horario' | 'painel'; quem: string | null; desde: number; aceito_em: number | null };
  let seguindo = false; // um ciclo lento (tomadas sem resposta) não pode se sobrepor ao seguinte e mandar comando em dobro
  let ciclos = 0;
  async function seguirHorarios() {
    if (!tuyaConfigurada() || seguindo) return;
    seguindo = true;
    try { await seguirHorariosAgora(); } finally { seguindo = false; }
  }
  /** Manda o pedido para a tomada. O histórico registra a primeira vez que a Tuya aceita; recusou (offline), tenta no próximo ciclo. */
  async function enviarPedido(t: { id: number; tomada_id: string; horarios: unknown }, p: Pedido, fer: Set<string>) {
    const h = t.horarios as Horarios | null;
    try {
      // O temporizador da própria tomada segue o horário mesmo sem internet: ligou dentro do horário, desliga no
      // fechamento; desligou, religa na próxima abertura (pelo painel no meio do expediente, não religa sozinha)
      await comandar(t.tomada_id, p.ligar, p.ligar ? (ligada(h, fer) ? segundosAteDesligar(h, fer) : null) : segundosAteLigar(h, fer));
      if (!p.aceito_em) await sql`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem, quem) values (${t.id}, ${t.tomada_id}, now(), ${p.ligar}, ${p.origem}, ${p.quem}) on conflict do nothing`;
      p.aceito_em = Date.now();
    } catch (e: any) {
      if (e.statusCode === 503) throw e; // chaves da Tuya faltando no .env: não adianta tentar de novo
      app.log.warn({ totem: t.id, motivo: e.message }, 'tomada: comando não chegou, tenta de novo quando ela responder');
    }
    await sql`update totens set tomada_pedido = ${sql.json(p)}, tomada_conferida = false where id = ${t.id}`;
    return p.aceito_em !== null;
  }
  async function seguirHorariosAgora() {
    const feriados = await feriadosProximos();
    const totens = await sql`select id, tomada_id, tomada_alvo, tomada_pedido, tomada_conferida, horarios, uf, cidade_ibge from totens where tomada_id is not null`;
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
    // Confere o estado real. Tudo conferido: olha só a cada 5 ciclos (economiza chamadas da Tuya), o bastante para notar a tomada que caiu
    const comPedido = totens.filter((t) => t.tomada_pedido);
    if (!comPedido.length || (comPedido.every((t) => t.tomada_conferida) && ciclos++ % 5)) return;
    const estados = await estadosDas(comPedido.map((t) => t.tomada_id)).catch(() => null);
    if (!estados) return; // Tuya fora do ar: confere no próximo ciclo
    for (const t of comPedido) {
      const e = estados.get(t.tomada_id), p = t.tomada_pedido as Pedido;
      if (p.desde > Date.now()) continue; // reinício: a tomada religa sozinha em 15 s; antes disso não é estado errado
      if (!e?.online) {
        // Caiu: quando voltar, confere de novo; se precisar mandar outra vez, o histórico registra
        if (t.tomada_conferida || p.aceito_em) await sql`update totens set tomada_conferida = false, tomada_pedido = ${sql.json({ ...p, aceito_em: null })} where id = ${t.id}`;
        continue;
      }
      if (e.ligada === p.ligar) {
        if (!t.tomada_conferida) await sql`update totens set tomada_conferida = true where id = ${t.id}`;
        continue;
      }
      // Online no estado errado e ainda não conferida: o comando se perdeu ou ela voltou da falta de energia.
      // Depois de aceito, dá 45 s para a tomada obedecer antes de mandar de novo.
      if (!t.tomada_conferida && !t.recemEnviado && (!p.aceito_em || Date.now() - p.aceito_em > 45_000)) await enviarPedido(t as any, p, feriadosDoTotem(t, feriados));
    }
  }
  // Copia o histórico da Tuya (botão da tomada, app, temporizador). O que o próprio sistema mandou já está gravado:
  // o mesmo liga/desliga até 2 min antes ou depois do nosso comando (o temporizador da tomada desliga na hora exata,
  // o ciclo do horário alguns segundos depois) é o mesmo evento, não entra de novo.
  async function copiarHistoricoTomadas() {
    if (!tuyaConfigurada()) return;
    for (const t of await sql`select id, tomada_id from totens where tomada_id is not null`) {
      try {
        for (const ev of await eventosDa(t.tomada_id, Date.now() - 3600_000))
          await sql`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem)
            select ${t.id}, ${t.tomada_id}, ${new Date(ev.em)}, ${ev.ligada}, 'tomada'
            where not exists (select 1 from tomada_eventos where tomada_id = ${t.tomada_id} and ligada = ${ev.ligada} and origem <> 'tomada'
              and em between ${new Date(ev.em)}::timestamptz - interval '2 minutes' and ${new Date(ev.em)}::timestamptz + interval '2 minutes')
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
      await sql`update totens set timers_em = now(), timers_erro = null where id = ${totemId}`;
    } catch (e: any) {
      app.log.warn({ totem: totemId, motivo: e.message }, 'tomada: timers da nuvem não gravados');
      await sql`update totens set timers_erro = ${e.message} where id = ${totemId}`;
    }
  }
  /** Tomada que saiu do totem: sem os timers do sistema (senão seguiria ligando e desligando sozinha). */
  const soltarTomada = (tomadaId: string) =>
    gravarTimers(tomadaId, null).catch((e) => app.log.warn({ tomada: tomadaId, motivo: e.message }, 'tomada: timers antigos não apagados'));
  const reinicios = new Set<ReturnType<typeof setTimeout>>();
  app.addHook('onClose', async () => { for (const r of reinicios) clearTimeout(r); });
  app.decorate('seguirHorarios', seguirHorarios); // o teste chama na mão
  app.decorate('copiarHistoricoTomadas', copiarHistoricoTomadas);
  const cicloHorarios = process.env.NODE_ENV === 'test' ? undefined : setInterval(() => seguirHorarios().catch((e) => app.log.error({ err: e }, 'tomadas: ciclo do horário falhou')), 60_000);
  const cicloHistorico = process.env.NODE_ENV === 'test' ? undefined : setInterval(() => copiarHistoricoTomadas().catch((e) => app.log.error({ err: e }, 'tomadas: cópia do histórico falhou')), 5 * 60_000);
  app.addHook('onClose', async () => { clearInterval(cicloHorarios); clearInterval(cicloHistorico); });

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
    // Estado das tomadas na lista: a Tuya leva 0,3 a 0,7 s, então a lista sai com o último lido e atualiza por trás
    // (a página pede de novo a cada 30 s). Só espera a Tuya na 1ª vez, quando muda a lista de tomadas ou o lido ficou velho
    let tomadasLidas = { em: 0, ids: '', mapa: new Map<string, EstadoTomada>() };
    let lendoTomadas: Promise<void> | null = null;
    const lerTomadas = (ids: string[]) => (lendoTomadas ??= estadosDas(ids)
      .then((mapa) => { tomadasLidas = { em: Date.now(), ids: ids.join(), mapa }; })
      .catch(() => {}) // sem resposta da Tuya, a lista sai sem o consumo (não trava o painel)
      .finally(() => { lendoTomadas = null; }));

    // Totens
    admin.get('/totens', async () => {
      const totens = await sql`select id, nome, local, horarios, uf, cidade, cidade_ibge, tomada_id, limite_w, problema, problema_desde
        from totens order by nome`;
      const feriados = await sql`select data::text as data, escopo from feriados
        where data between (now() at time zone ${FUSO})::date - 1 and (now() at time zone ${FUSO})::date`;
      // Consumo das tomadas: uma chamada para todas
      const ids = totens.map((t) => t.tomada_id).filter(Boolean);
      let tomadas = new Map<string, EstadoTomada>();
      if (ids.length && tuyaConfigurada()) {
        const idade = Date.now() - tomadasLidas.em;
        if (tomadasLidas.ids !== ids.join() || idade > 10 * 60_000) await lerTomadas(ids);
        else if (idade > 20_000) lerTomadas(ids);
        if (Date.now() - tomadasLidas.em < 10 * 60_000) tomadas = tomadasLidas.mapa;
      }
      return totens.map((t) => ({
        ...t,
        tomada: tomadas.get(t.tomada_id) ?? null,
        fora_do_horario: !ligada(t.horarios as Horarios | null, new Set(feriados.filter((f) => escoposDa(t).includes(f.escopo)).map((f) => f.data))),
      }));
    });

    const totem = {
      type: 'object', required: ['nome'], additionalProperties: false,
      properties: { nome: { type: 'string', minLength: 1, maxLength: 100 }, local: { type: 'string', maxLength: 200 }, limite_w: { type: 'number', minimum: 0, maximum: 1000 } },
    };
    admin.post('/totens', { schema: { body: totem } }, async (req) => {
      const b = req.body as { nome: string; local?: string; limite_w?: number };
      const [t] = await sql`insert into totens (nome, local, limite_w) values (${b.nome.trim()}, ${b.local?.trim() || null}, ${b.limite_w ?? 5}) returning id`;
      return { id: t.id };
    });
    admin.put('/totens/:id', { schema: { params: id, body: totem } }, async (req, reply) => {
      const b = req.body as { nome: string; local?: string; limite_w?: number };
      const r = await sql`update totens set nome = ${b.nome.trim()}, local = ${b.local?.trim() || null}, limite_w = coalesce(${b.limite_w ?? null}::real, limite_w)
        where id = ${(req.params as any).id} returning id`;
      return r.length ? { ok: true } : reply.code(404).send({ erro: 'Totem não encontrado' });
    });
    admin.delete('/totens/:id', { schema: { params: id } }, async (req) => {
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
            cidade_ibge: { type: 'integer', nullable: true }, cidade: { type: 'string', nullable: true, maxLength: 100 }, uf: { type: 'string', nullable: true, pattern: '^[A-Z]{2}$' },
          },
        },
      },
    }, async (req, reply) => {
      const b = req.body as { horarios: Horarios | null; cidade_ibge?: number | null; cidade?: string | null; uf?: string | null };
      // tomada_alvo = null: o próximo ciclo manda o estado de novo, com o temporizador do horário novo
      const [totem] = await sql`update totens set horarios = ${b.horarios ? sql.json(b.horarios) : null},
        cidade_ibge = ${b.cidade_ibge ?? null}, cidade = ${b.cidade ?? null}, uf = ${b.uf ?? null}, tomada_alvo = null
        where id = ${(req.params as any).id} returning id, tomada_id`;
      if (!totem) return reply.code(404).send({ erro: 'Totem não encontrado' });
      if (totem.tomada_id && tuyaConfigurada()) await atualizarTimers(totem.id, totem.tomada_id, b.horarios);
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
      const [totem] = await sql`select id, tomada_id, tomada_pedido, tomada_conferida, timers_em, timers_erro from totens where id = ${(req.params as any).id}`;
      if (!totem) return reply.code(404).send({ erro: 'Totem não encontrado' });
      if (!totem.tomada_id) return { tomada_id: null };
      const eventos = await sql`select em, ligada, origem, quem from tomada_eventos where totem_id = ${totem.id} order by em desc limit 100`; // 10 páginas de 10 no painel; os mais antigos somem
      // Sem resposta da Tuya o histórico ainda aparece; o estado vem como erro
      const estado = await estadoDa(totem.tomada_id).then((e) => ({ ...e, erro: null }), (e: Error) => ({ online: false, ligada: null, potencia_w: null, tensao_v: null, retorno: null, erro: e.message }));
      // Pedido ainda não conferido na tomada: o painel mostra que o sistema está de olho
      const p = totem.tomada_pedido as Pedido | null;
      const aguardando = p && !totem.tomada_conferida ? { ligar: p.ligar, desde: new Date(p.desde).toISOString() } : null;
      return { tomada_id: totem.tomada_id, ...estado, aguardando, timers_em: totem.timers_em, timers_erro: totem.timers_erro, eventos };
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
      const quem = await quemPediu(req);
      await comandar(totem.tomada_id, false, 15); // sem conexão: o erro vai para o painel (não dá para reiniciar)
      await sql`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem, quem) values (${totem.id}, ${totem.tomada_id}, now(), false, 'painel', ${quem}) on conflict do nothing`;
      const p: Pedido = { ligar: true, origem: 'painel', quem, desde: Date.now() + 15_000, aceito_em: null };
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
      return { ok: true };
    });

    // O que a tomada faz quando a energia volta (falta de luz na loja)
    admin.put('/totens/:id/retorno', {
      schema: { params: id, body: { type: 'object', required: ['valor'], properties: { valor: { type: 'string', enum: ['power_on', 'power_off', 'last'] } } } },
    }, async (req, reply) => {
      const [totem] = await sql`select tomada_id from totens where id = ${(req.params as any).id}`;
      if (!totem?.tomada_id) return reply.code(404).send({ erro: 'Este totem não tem tomada.' });
      await definirRetorno(totem.tomada_id, (req.body as { valor: 'power_on' | 'power_off' | 'last' }).valor);
      return { ok: true };
    });

    // Próximos feriados que valem para um estado e uma cidade (o painel mostra para conferência)
    admin.get('/feriados', {
      schema: { querystring: { type: 'object', properties: { uf: { type: 'string', pattern: '^[A-Z]{2}$' }, ibge: { type: 'integer' } } } },
    }, (req) => {
      const q = req.query as { uf?: string; ibge?: number };
      // Mesmo dia em mais de uma lista (ex.: 20/11 nacional e municipal): mostra uma vez, a de maior alcance
      return sql`select distinct on (data) data::text as data, nome, tipo from feriados
        where escopo = any(${escoposDa({ uf: q.uf, cidade_ibge: q.ibge })}::text[]) and data >= (now() at time zone ${FUSO})::date
        order by data, array_position(array['nacional', 'estadual', 'municipal'], tipo) limit 20`;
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
