// Fluxo completo contra um banco de TESTE novo a cada rodada (arquivo temporário), nunca o principal.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.ADMIN_PASSWORD ??= 'senha-teste';
process.env.SEGREDO ??= 'segredo-teste';
process.env.BANCO = path.join(mkdtempSync(path.join(tmpdir(), 'superajudante-teste-')), 'teste.sqlite');
const { abrirBanco } = await import('../src/banco.ts');
const { criarApp } = await import('../src/app.ts');
const { relatorioFalso } = await import('./pdf-falso.ts');
// shortcut: o Node no Windows às vezes aborta ao sair ("UV_HANDLE_CLOSING ... async.c") com testes já aprovados;
// uma pausa curta no fim evita. Tirar quando atualizar o Node e o teste passar sem ela (ver Bug 18 do Visulora).
after(() => new Promise((r) => setTimeout(r, 300)));

/** App + login do .env + atalho de requisição. */
async function abrir(t: any) {
  const app: any = await criarApp();
  t.after(() => app.close());
  const req = async (method: string, url: string, opts: { token?: string; json?: unknown } = {}) => {
    const r = await app.inject({ method, url, headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {}, ...(opts.json !== undefined && { payload: opts.json }) });
    return { status: r.statusCode, body: r.body ? r.json() : null };
  };
  return { app, req };
}

test('login e cadastro de totens', async (t) => {
  const { req } = await abrir(t);
  assert.equal((await req('POST', '/api/login', { json: { usuario: 'admin', senha: 'errada' } })).status, 401);
  const { token } = (await req('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  assert.equal((await req('GET', '/api/admin/totens')).status, 401);
  // "Manter conectado": o token vale 30 dias em vez de 12 h
  const validade = (tk: string) => (Number(tk.split('.')[1]) - Date.now()) / 3600_000;
  assert.ok(validade(token) > 11 && validade(token) <= 12);
  const lembrado = (await req('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD, lembrar: true } })).body.token;
  assert.ok(validade(lembrado) > 30 * 24 - 1 && validade(lembrado) <= 30 * 24);
  assert.equal((await req('GET', '/api/admin/totens', { token: token + 'x' })).status, 401);

  assert.equal((await req('POST', '/api/admin/totens', { token, json: { nome: '' } })).status, 400);
  const { id } = (await req('POST', '/api/admin/totens', { token, json: { nome: 'Academia Atletic', local: 'Av. Brasil, 100' } })).body;
  const criado = (await req('GET', '/api/admin/totens', { token })).body.find((x: any) => x.id === id);
  assert.deepEqual([criado.nome, criado.local, criado.uf, criado.cidade, criado.cidade_ibge, criado.limite_w, criado.tomada, criado.fora_do_horario],
    ['Academia Atletic', 'Av. Brasil, 100', 'SP', 'Presidente Prudente', 3541406, 20, null, false]);
  assert.equal((await req('PUT', `/api/admin/totens/${id}`, { token, json: { nome: 'Academia Atletic Centro', limite_w: 8 } })).status, 200);
  const editado = (await req('GET', '/api/admin/totens', { token })).body.find((x: any) => x.id === id);
  assert.deepEqual([editado.nome, editado.local, editado.limite_w], ['Academia Atletic Centro', null, 8]);
  assert.equal((await req('DELETE', `/api/admin/totens/${id}`, { token })).status, 200);
  assert.equal((await req('PUT', `/api/admin/totens/${id}`, { token, json: { nome: 'x' } })).status, 404);
});

test('administradores: o primeiro cadastrado desativa a senha do .env', async (t) => {
  const { req } = await abrir(t);
    const sql = abrirBanco(process.env.BANCO!);
  // O banco de teste começa e termina sem administradores (os outros testes entram pela senha do .env)
  const limpar = () => sql`delete from administradores`;
  await limpar();
  t.after(async () => { await limpar(); await sql.end(); });
  const entrar = async (usuario: string, senha: string) => (await req('POST', '/api/login', { json: { usuario, senha } })).body?.token;

  const env = await entrar('admin', process.env.ADMIN_PASSWORD!);
  assert.ok(env);
  assert.equal((await req('POST', '/api/admin/administradores', { token: env, json: { nome: 'Ana', usuario: 'ana', senha: '123' } })).status, 400); // senha curta
  assert.equal((await req('POST', '/api/admin/administradores', { token: env, json: { nome: 'Ana', usuario: 'ana', senha: 'segredo1' } })).status, 200);
  // Com um administrador no banco, a senha do .env e o login aberto com ela deixam de valer
  assert.equal(await entrar('admin', process.env.ADMIN_PASSWORD!), undefined);
  assert.equal((await req('GET', '/api/admin/totens', { token: env })).status, 401);
  assert.equal(await entrar('ana', 'errada'), undefined);
  const ana = await entrar('ANA', 'segredo1'); // usuário sem diferença de maiúsculas
  const lista = (await req('GET', '/api/admin/administradores', { token: ana })).body;
  assert.deepEqual(lista.map((a: any) => [a.usuario, a.eu, 'senha_hash' in a]), [['ana', true, false]]);
  const anaId = lista[0].id;
  assert.equal((await req('POST', '/api/admin/administradores', { token: ana, json: { nome: 'Outra', usuario: 'Ana', senha: 'segredo2' } })).status, 409);
  assert.equal((await req('DELETE', `/api/admin/administradores/${anaId}`, { token: ana })).status, 409); // último
  const { id: beto } = (await req('POST', '/api/admin/administradores', { token: ana, json: { nome: 'Beto', usuario: 'beto', senha: 'segredo2' } })).body;
  // Editar sem senha mantém a atual; com senha nova, troca
  assert.equal((await req('PUT', `/api/admin/administradores/${beto}`, { token: ana, json: { nome: 'Beto S.', usuario: 'beto', senha: '' } })).status, 200);
  const betoAntigo = await entrar('beto', 'segredo2');
  assert.equal((await req('GET', '/api/admin/totens', { token: betoAntigo })).status, 200);
  await req('PUT', `/api/admin/administradores/${beto}`, { token: ana, json: { nome: 'Beto S.', usuario: 'beto', senha: 'nova-senha' } });
  assert.equal(await entrar('beto', 'segredo2'), undefined);
  assert.equal((await req('GET', '/api/admin/totens', { token: betoAntigo })).status, 401); // senha trocada derruba o login aberto com a antiga
  const tokenBeto = await entrar('beto', 'nova-senha');
  assert.equal((await req('DELETE', `/api/admin/administradores/${beto}`, { token: ana })).status, 200);
  assert.equal((await req('GET', '/api/admin/totens', { token: tokenBeto })).status, 401); // excluído perde o acesso na hora
});

test('horário de funcionamento: dias, madrugada e feriado', async () => {
  const { ligada } = await import('../src/horarios.ts');
  const em = (s: string) => Date.parse(s + '-03:00');
  const so = (dia: number, lista: [string, string][]) => Array.from({ length: 7 }, (_, i) => (i === dia ? lista : []));
  // 2026-11-09 é segunda-feira (dia 1)
  const comercial = { dias: so(1, [['08:00', '12:00'], ['14:00', '18:00']]), feriado: null };
  assert.equal(ligada(null, new Set(), em('2026-11-09T03:00')), true); // sem horário: sempre ligada
  for (const [hora, esperado] of [['07:59', false], ['08:00', true], ['11:59', true], ['12:00', false], ['15:00', true], ['18:00', false]] as const)
    assert.equal(ligada(comercial, new Set(), em(`2026-11-09T${hora}`)), esperado, hora);
  assert.equal(ligada(comercial, new Set(), em('2026-11-10T09:00')), false); // terça sem horário: desligada o dia todo
  // Passa da meia-noite: liga segunda 22:00 e desliga terça 02:00
  const bar = { dias: so(1, [['22:00', '02:00']]), feriado: null };
  assert.equal(ligada(bar, new Set(), em('2026-11-09T23:00')), true);
  assert.equal(ligada(bar, new Set(), em('2026-11-10T01:59')), true);
  assert.equal(ligada(bar, new Set(), em('2026-11-10T02:00')), false);
  assert.equal(ligada(bar, new Set(), em('2026-11-09T01:00')), false); // a madrugada de segunda pertence ao domingo
  // Feriado: vale a lista do feriado no lugar da do dia; sem lista de feriado, segue o dia normal
  const feriado = new Set(['2026-11-09']);
  assert.equal(ligada({ ...comercial, feriado: [] }, feriado, em('2026-11-09T09:00')), false);
  assert.equal(ligada({ ...comercial, feriado: [['09:00', '10:00']] }, feriado, em('2026-11-09T09:30')), true);
  assert.equal(ligada({ ...comercial, feriado: [['09:00', '10:00']] }, feriado, em('2026-11-09T11:00')), false);
  assert.equal(ligada(comercial, feriado, em('2026-11-09T09:00')), true);
});

test('cópia de segurança: grava, restaura num banco vazio e continua os ids', async (t) => {
  await abrir(t); // cria as tabelas
  const { copiarBanco, restaurarBanco, TABELAS, SEM_DADOS } = await import('../src/backup.ts');
  const origem = abrirBanco(process.env.BANCO!);
  const pasta = mkdtempSync(path.join(tmpdir(), 'superajudante-copia-'));
  const destino = path.join(pasta, 'restaurado.sqlite');
  let copiaAberta: any;
  t.after(async () => { await origem.end(); await copiaAberta?.end(); });

  // Tabela nova sem entrar em TABELAS (ou em SEM_DADOS) reprova aqui
  const todas = (await origem`select name from sqlite_master where type = 'table'`).map((r) => r.name).sort();
  assert.deepEqual(todas, [...TABELAS, ...SEM_DADOS].sort());
  const [totem] = await origem`insert into totens (nome, horarios) values ('Totem da cópia', ${origem.json({ dias: [], feriado: null })}) returning id`;
  await origem`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem) values (${totem.id}, 'copia1', ${new Date()}, true, 'painel')`;

  const arquivo = await copiarBanco(origem, pasta);
  assert.ok(arquivo && existsSync(arquivo));
  assert.equal(await copiarBanco(origem, pasta), null); // a de hoje já existe: não repete

  await restaurarBanco(arquivo!, destino);
  copiaAberta = abrirBanco(destino);
  const tudo = (sql: any) => Promise.all(TABELAS.map((tb) => sql`select * from ${sql(tb)} order by rowid`));
  assert.deepEqual(await tudo(copiaAberta), await tudo(origem)); // mesmas linhas, com os mesmos valores (e tipos)
  // O próximo id continua depois do maior restaurado
  const [{ maior }] = await copiaAberta`select max(id) as maior from totens`;
  const [{ id }] = await copiaAberta`insert into totens (nome) values ('Restaurado') returning id`;
  assert.equal(id, maior + 1);
  await assert.rejects(restaurarBanco(arquivo!, destino), /já tem dados/); // nunca por cima de dados
  await origem`delete from tomada_eventos where tomada_id = 'copia1'`;
  await origem`delete from totens where id = ${totem.id}`;
});

test('baixar: para de ler ao passar do limite', async (t) => {
  const { baixar } = await import('../src/horarios.ts');
  // Sem content-length (resposta em pedaços): só dá para saber o tamanho lendo
  const grande = createServer((_, res) => { res.write(Buffer.alloc(600_000)); res.end(Buffer.alloc(600_000)); });
  await new Promise<void>((ok) => grande.listen(0, '127.0.0.1', ok));
  t.after(() => grande.close());
  const url = `http://127.0.0.1:${(grande.address() as any).port}/`;
  await assert.rejects(baixar(url, 1_000_000), /grande demais/);
  assert.equal((await baixar(url, 2_000_000)).buf.length, 1_200_000);
});

test('tomadas: horário liga e desliga, painel, tomada offline e histórico da Tuya', async (t) => {
  const { segundosAteDesligar } = await import('../src/horarios.ts');
  const em = (s: string) => Date.parse(s + '-03:00');
  const so = (dia: number, lista: [string, string][]) => Array.from({ length: 7 }, (_, i) => (i === dia ? lista : []));
  const semana = (lista: [string, string][]) => Array.from({ length: 7 }, () => lista);
  const comercial = { dias: so(1, [['08:00', '12:00']]), feriado: null }; // 2026-11-09 é segunda
  assert.equal(segundosAteDesligar(comercial, new Set(), em('2026-11-09T11:59:30')), 30);
  assert.equal(segundosAteDesligar(comercial, new Set(), em('2026-11-09T09:00:00')), 3 * 3600);
  assert.equal(segundosAteDesligar({ dias: semana([['00:00', '00:00']]), feriado: null }, new Set()), null); // 24 h: não desliga

  // Tuya falsa: uma tomada e uma fechadura na conta; a fechadura nunca aparece para o painel
  const comandos: any[] = [];
  let ligadaAgora = false, offline = false, ignora = false, logs: any[] = [], leituras = 0, pedidosDeLog = 0; // ignora: a Tuya aceita, mas a tomada não obedece
  const tuya = createServer((rq, res) => {
    let corpo = '';
    rq.on('data', (c) => (corpo += c));
    rq.on('end', () => {
      const ok = (result: unknown) => res.end(JSON.stringify({ success: true, result }));
      const u = new URL(rq.url!, 'http://x');
      if (!rq.headers.sign || rq.headers.client_id !== 'id-teste') return res.end(JSON.stringify({ success: false, code: 1004, msg: 'sign invalid' }));
      if (u.pathname === '/v1.0/token') return ok({ access_token: 'tk', expire_time: 7200 });
      if (rq.headers.access_token !== 'tk') return res.end(JSON.stringify({ success: false, code: 1010, msg: 'token invalid' }));
      if (u.pathname === '/v1.0/iot-01/associated-users/devices')
        return ok({ devices: [{ id: 'tomada1', name: 'Tomada loja', category: 'cz', online: true }, { id: 'fechadura1', name: 'Porta', category: 'ms', online: true }] });
      if (u.pathname === '/v1.0/devices' && ++leituras)
        return ok({ devices: u.searchParams.get('device_ids')!.split(',').filter((id) => id === 'tomada1').map((id) => ({ id, online: !offline,
          status: [{ code: 'switch_1', value: ligadaAgora }, { code: 'cur_power', value: 123 }, { code: 'cur_voltage', value: 1270 }] })) });
      if (u.pathname === '/v1.0/devices/tomada1/commands') {
        if (offline) return res.end(JSON.stringify({ success: false, code: 2001, msg: 'device is offline' }));
        const { commands } = JSON.parse(corpo);
        comandos.push(Object.fromEntries(commands.map((c: any) => [c.code, c.value])));
        if (!ignora) ligadaAgora = commands[0].value;
        return ok(true);
      }
      if (u.pathname === '/v2.0/cloud/thing/tomada1/logs' && ++pedidosDeLog) return ok({ logs: logs.filter((l) => l.event_time >= Number(u.searchParams.get('start_time'))) });
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise<void>((r) => tuya.listen(0, r));
  const antes = { TUYA_ID: process.env.TUYA_ID, TUYA_SEGREDO: process.env.TUYA_SEGREDO, TUYA_URL: process.env.TUYA_URL };
  delete process.env.TUYA_ID;
  delete process.env.TUYA_SEGREDO;
  // A tomada falsa tem sempre o mesmo id: sem limpar, sobras de rodadas anteriores atrapalham (evento de ~30 min atrás conta como já copiado)
    const banco = abrirBanco(process.env.BANCO!);
  await banco`delete from tomada_eventos where tomada_id = 'tomada1'`;
  await banco`update totens set tomada_id = null where tomada_id = 'tomada1'`; // rodada interrompida
  await banco.end();
  const app: any = await criarApp();
  t.after(async () => {
    for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await app.close();
    tuya.close();
  });
  const admin = (await app.inject({ method: 'POST', url: '/api/login', payload: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).json().token;
  const req = async (method: string, url: string, json?: unknown) => {
    const r = await app.inject({ method, url, headers: { authorization: `Bearer ${admin}` }, ...(json !== undefined && { payload: json }) });
    return { status: r.statusCode, body: r.body ? r.json() : null };
  };
  const parear = async (nome: string) => (await req('POST', '/api/admin/totens', { nome })).body;
  const tela = await parear('Loja da tomada');

  assert.equal((await req('GET', '/api/admin/tomadas')).status, 503); // sem as chaves no .env
  Object.assign(process.env, { TUYA_ID: 'id-teste', TUYA_SEGREDO: 'segredo-teste', TUYA_URL: `http://127.0.0.1:${(tuya.address() as any).port}` });
  assert.deepEqual((await req('GET', '/api/admin/tomadas')).body, [{ id: 'tomada1', nome: 'Tomada loja', online: true, totem: null }]);
  assert.equal((await req('PUT', `/api/admin/totens/${tela.id}/tomada`, { tomada_id: 'fechadura1' })).status, 400);
  assert.equal((await req('PUT', `/api/admin/totens/${tela.id}/tomada`, { tomada_id: 'tomada1' })).status, 200);
  assert.equal((await req('GET', '/api/admin/tomadas')).body[0].totem, 'Loja da tomada');

  // Sem horário = sempre ligada: liga uma vez, sem temporizador, e não repete
  await app.seguirHorarios();
  await app.seguirHorarios();
  assert.deepEqual(comandos, [{ switch_1: true, countdown_1: 0 }]);
  // Desligada o dia todo
  await req('PUT', `/api/admin/totens/${tela.id}/horarios`, { horarios: { dias: semana([]), feriado: null } });
  await app.seguirHorarios();
  assert.deepEqual(comandos.at(-1), { switch_1: false, countdown_1: 0 });
  // Tomada offline na virada: tenta de novo a cada ciclo até chegar
  offline = true;
  await req('PUT', `/api/admin/totens/${tela.id}/horarios`, { horarios: { dias: semana([['00:00', '00:00']]), feriado: null } });
  await app.seguirHorarios();
  assert.equal(comandos.length, 2);
  offline = false;
  await app.monitorar(); // quem vê que voltou é o monitor (3 min): o ciclo não fica lendo tomada sem conexão
  await app.seguirHorarios();
  assert.deepEqual(comandos.at(-1), { switch_1: true, countdown_1: 0 }); // 24 h ligada: sem temporizador

  // Desligar pelo painel vale até a próxima virada: o ciclo não religa
  assert.equal((await req('POST', `/api/admin/totens/${tela.id}/tomada`, { ligar: false })).status, 200);
  await app.seguirHorarios();
  assert.deepEqual(comandos.at(-1), { switch_1: false, countdown_1: 0 });
  assert.equal(comandos.length, 4);

  // Histórico da Tuya: o desligar do painel já está gravado (não repete); o botão da tomada entra como 'tomada'
  logs = [{ code: 'switch_1', value: 'false', event_time: Date.now() }, { code: 'switch_1', value: 'true', event_time: Date.now() - 30 * 60_000 }];
  await app.copiarHistoricoTomadas();
  await app.copiarHistoricoTomadas(); // de novo: nada em dobro
  const info = (await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body;
  assert.deepEqual([info.online, info.ligada, info.potencia_w, info.tensao_v, info.erro], [true, false, 12.3, 127, null]);
  // Lista de totens: consumo da tomada (os totens sem tomada vêm com null)
  const lista = (await req('GET', '/api/admin/totens')).body;
  assert.deepEqual(lista.find((x: any) => x.id === tela.id).tomada, { online: true, ligada: false, potencia_w: 12.3, tensao_v: 127, retorno: null, contagem: null });
  assert.ok(lista.filter((x: any) => x.id !== tela.id).every((x: any) => x.tomada === null));
  // Pedida de novo logo em seguida, a lista sai com o estado já lido, sem esperar a Tuya
  ligadaAgora = true;
  assert.equal((await req('GET', '/api/admin/totens')).body.find((x: any) => x.id === tela.id).tomada.ligada, false);
  ligadaAgora = false;
  // Quota da Tuya: o monitor lê as tomadas e o painel (lista e página do totem) usa essa leitura, sem chamar de novo
  await app.monitorar();
  const lidas = leituras;
  for (let i = 0; i < 3; i++) { await req('GET', '/api/admin/totens'); await req('GET', `/api/admin/totens/${tela.id}/tomada`); }
  assert.equal(leituras, lidas);
  // Botão Atualizar (?nova=1): lê a tomada de novo, menos se a leitura tem menos de 10 s (clique duplo)
  await req('GET', '/api/admin/totens?nova=1');
  assert.equal(leituras, lidas);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 11_000 });
  await req('GET', '/api/admin/totens?nova=1');
  await req('GET', `/api/admin/totens/${tela.id}/tomada?nova=1`); // a da lista acabou de ser lida
  assert.equal(leituras, lidas + 1);
  t.mock.timers.setTime(Date.now() + 11_000);
  await req('GET', `/api/admin/totens/${tela.id}/tomada?nova=1`);
  t.mock.timers.reset();
  assert.equal(leituras, lidas + 2);
  assert.equal((await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body.ligada, false);
  assert.deepEqual(info.eventos.map((e: any) => [e.origem, e.ligada, e.quem]), [['painel', false, 'admin'], ['horario', true, null], ['horario', false, null], ['horario', true, null], ['tomada', true, null]]);

  // A Tuya aceitou, mas a tomada não obedeceu (Wi-Fi ruim): o sistema confere e manda de novo, sem repetir no histórico
  const aguardando = async () => (await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body.aguardando;
  const envelhecer = async () => { // finge que o comando foi aceito há mais de 45 s
    const b = abrirBanco(process.env.BANCO!);
    await b`update totens set tomada_pedido = json_set(tomada_pedido, '$.aceito_em', 1) where id = ${tela.id}`;
    await b.end();
  };
  ignora = true;
  assert.deepEqual((await req('POST', `/api/admin/totens/${tela.id}/tomada`, { ligar: true })).body, { ok: true, aguardando: false });
  const n = comandos.length;
  await app.seguirHorarios(); // menos de 45 s: ainda dá tempo para a tomada obedecer
  assert.equal(comandos.length, n);
  assert.equal((await aguardando()).ligar, true);
  ignora = false;
  await envelhecer();
  await app.seguirHorarios();
  assert.deepEqual([comandos.length, ligadaAgora], [n + 1, true]);
  await app.seguirHorarios();
  assert.equal(await aguardando(), null); // conferida
  // Loja sem energia: a tomada some e volta desligada; o sistema liga de novo quando ela volta
  offline = true;
  await app.seguirHorarios(); // tudo conferido: não chama a Tuya, espera a leitura do monitor
  assert.equal(await aguardando(), null);
  await app.monitorar();
  await app.seguirHorarios();
  assert.equal((await aguardando()).ligar, true);
  ligadaAgora = false;
  offline = false;
  await app.monitorar();
  await app.seguirHorarios();
  assert.deepEqual([comandos.length, ligadaAgora], [n + 2, true]);
  // Pelo painel com a tomada sem conexão: o pedido fica guardado e vai quando ela voltar
  offline = true;
  assert.deepEqual((await req('POST', `/api/admin/totens/${tela.id}/tomada`, { ligar: false })).body, { ok: true, aguardando: true });
  await app.seguirHorarios();
  assert.equal(comandos.length, n + 2);
  offline = false;
  await app.monitorar();
  await app.seguirHorarios();
  assert.deepEqual([comandos.at(-1), ligadaAgora], [{ switch_1: false, countdown_1: 0 }, false]);
  await app.seguirHorarios();
  assert.equal(await aguardando(), null);
  const eventos = (await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body.eventos.slice(0, 4).map((e: any) => [e.origem, e.ligada]);
  assert.deepEqual(eventos, [['painel', false], ['painel', true], ['painel', true], ['painel', false]]); // a volta da falta de energia aparece

  // PC desligado na virada (há 2 h): a contagem regressiva da tomada desligou na hora certa. Ao abrir, o servidor copia
  // o histórico do tempo parado (o desligar entra como do horário) e não grava outro desligar na hora em que abriu
  const hm = (ms: number) => new Date(ms - 3 * 3600_000).toISOString().slice(11, 16); // hora de Brasília
  const virada = Math.floor(Date.now() / 60_000) * 60_000 - 2 * 3600_000;
  const bd = abrirBanco(process.env.BANCO!);
  await bd`delete from tomada_eventos where tomada_id = 'tomada1'`;
  await bd`insert into tomada_eventos (totem_id, tomada_id, em, ligada, origem) values (${tela.id}, 'tomada1', ${new Date(virada - 3 * 3600_000)}, true, 'horario')`;
  await bd`update totens set tomada_alvo = true, horarios = ${bd.json({ dias: semana([[hm(virada - 3 * 3600_000), hm(virada)]]), feriado: null })} where id = ${tela.id}`;
  await bd.end();
  logs = [{ code: 'switch_1', value: 'false', event_time: virada + 2000 }];
  await app.copiarHistoricoTomadas(true);
  await app.seguirHorarios();
  const parado = (await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body.eventos.map((e: any) => [e.origem, e.ligada, Date.parse(e.em)]);
  assert.deepEqual(parado, [['horario', false, virada + 2000], ['horario', true, virada - 3 * 3600_000]]);

  // Tomada ainda sem nenhum evento gravado: ao abrir, copia mais que 1 h. O ligar da virada (há 2 h) aparece na hora
  // certa, e não na hora em que o servidor abriu
  const bd2 = abrirBanco(process.env.BANCO!);
  await bd2`delete from tomada_eventos where tomada_id = 'tomada1'`;
  await bd2`update totens set tomada_alvo = false, horarios = ${bd2.json({ dias: semana([[hm(virada), hm(virada + 3 * 3600_000)]]), feriado: null })} where id = ${tela.id}`;
  await bd2.end();
  logs = [{ code: 'switch_1', value: 'true', event_time: virada + 1000 }];
  ligadaAgora = true;
  await app.copiarHistoricoTomadas(true);
  await app.seguirHorarios();
  const semHistorico = (await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body.eventos.map((e: any) => [e.origem, e.ligada, Date.parse(e.em)]);
  assert.deepEqual(semHistorico, [['horario', true, virada + 1000]]);

  // Desligou pelo app Smart Life: o monitor (a cada 3 min) vê o estado diferente do histórico e copia na hora, sem
  // esperar a cópia de 15 min. Na leitura seguinte, sem mudança, não pede o histórico de novo (quota da Tuya)
  ligadaAgora = false;
  logs = [{ code: 'switch_1', value: 'false', event_time: Date.now() - 60_000 }, { code: 'switch_1', value: 'true', event_time: virada + 1000 }];
  const pedidosAntes = pedidosDeLog;
  await app.monitorar();
  await app.monitorar();
  assert.equal(pedidosDeLog, pedidosAntes + 1);
  const peloApp = (await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body.eventos.map((e: any) => [e.origem, e.ligada]);
  assert.deepEqual(peloApp, [['tomada', false], ['horario', true]]);

  // Uma tomada, um totem
  const outra = await parear('Outra');
  assert.equal((await req('PUT', `/api/admin/totens/${outra.id}/tomada`, { tomada_id: 'tomada1' })).status, 409);
  assert.equal((await req('PUT', `/api/admin/totens/${tela.id}/tomada`, { tomada_id: null })).status, 200);
  assert.deepEqual((await req('GET', `/api/admin/totens/${tela.id}/tomada`)).body, { tomada_id: null });
  await req('DELETE', `/api/admin/totens/${tela.id}`);
  await req('DELETE', `/api/admin/totens/${outra.id}`);
});

/** Tuya falsa com uma tomada: comandos, timers na nuvem e relay_status. */
async function tuyaFalsa(t: any) {
  const f = { ligada: false, online: true, falhar: false, potencia: 620, relay: 'power_on', contagem: undefined as number | undefined, comandos: [] as any[], lidas: 0, sumiu: false, logs: [] as any[], timers: [] as any[], timersFalham: false, proximoTimer: 1, apagados: [] as string[] };
  const tuya = createServer((rq, res) => {
    let corpo = '';
    rq.on('data', (c) => (corpo += c));
    rq.on('end', () => {
      const ok = (result: unknown) => res.end(JSON.stringify({ success: true, result }));
      const u = new URL(rq.url!, 'http://x');
      if (u.pathname === '/v1.0/token') return ok({ access_token: 'tk', expire_time: 7200 });
      if (u.pathname === '/v1.0/iot-01/associated-users/devices') return ok({ devices: [{ id: 'tomada2', name: 'Tomada totem', category: 'cz', online: true }] });
      if (u.pathname === '/v1.0/devices' && f.falhar) { res.statusCode = 500; return res.end('{}'); } // Tuya fora do ar
      if (u.pathname === '/v1.0/devices' && ++f.lidas)
        return ok({ devices: f.sumiu ? [] : [{ id: 'tomada2', online: f.online, status: [{ code: 'switch_1', value: f.ligada }, { code: 'cur_power', value: f.potencia }, { code: 'relay_status', value: f.relay }, { code: 'countdown_1', value: f.contagem }] }] });
      if (u.pathname === '/v1.0/devices/tomada2/commands') {
        const c = Object.fromEntries(JSON.parse(corpo).commands.map((x: any) => [x.code, x.value]));
        f.comandos.push(c);
        if ('switch_1' in c) f.ligada = c.switch_1;
        if ('relay_status' in c) f.relay = c.relay_status;
        if ('countdown_1' in c) f.contagem = c.countdown_1;
        return ok(true);
      }
      if (u.pathname.startsWith('/v2.0/cloud/timer/device/tomada2')) {
        if (f.timersFalham) return res.end(JSON.stringify({ success: false, code: 28841105, msg: 'No permissions. This project is not authorized to call this API.' }));
        if (rq.method === 'GET') return ok(f.timers);
        if (rq.method === 'POST') { f.timers.push({ timer_id: String(f.proximoTimer++), ...JSON.parse(corpo) }); return ok(true); }
        if (rq.method === 'DELETE' && u.pathname.endsWith('/batch')) {
          const ids = u.searchParams.get('timer_ids')!.split(',');
          f.apagados.push(...ids);
          f.timers = f.timers.filter((x) => !ids.includes(x.timer_id));
          return ok(true);
        }
      }
      if (u.pathname === '/v2.0/cloud/thing/tomada2/logs') return ok({ logs: f.logs });
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise<void>((r) => tuya.listen(0, '127.0.0.1', r));
  const antes = { TUYA_ID: process.env.TUYA_ID, TUYA_SEGREDO: process.env.TUYA_SEGREDO, TUYA_URL: process.env.TUYA_URL };
  Object.assign(process.env, { TUYA_ID: 'id-teste', TUYA_SEGREDO: 'segredo-teste', TUYA_URL: `http://127.0.0.1:${(tuya.address() as any).port}` });
    const banco = abrirBanco(process.env.BANCO!);
  await banco`delete from tomada_eventos where tomada_id = 'tomada2'`;
  await banco`update totens set tomada_id = null where tomada_id = 'tomada2'`; // rodada interrompida
  t.after(async () => {
    for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    tuya.close();
    await banco.end();
  });
  return { f, banco };
}

/** "HH:MM" e dia da semana (0 = domingo) em Brasília daqui a `min` minutos. */
const horaDaqui = (min: number) => new Date(Date.now() + min * 60_000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const diaDaqui = (min: number) => new Date(Date.now() + min * 60_000 - 3 * 36e5).getUTCDay();
/** Horário de um dia só: abre daqui a `min` minutos e fica 1 h aberto. */
const abreDaqui = (min: number) => ({ dias: Array.from({ length: 7 }, (_, i) => (i === diaDaqui(min) ? [[horaDaqui(min), horaDaqui(min + 60)]] : [])), feriado: null });
const loops = (d: number) => '0000000'.slice(0, d) + '1' + '0000000'.slice(d + 1);

test('tomadas: uma sem conexão não faz o ciclo ler a Tuya a cada minuto (limite de chamadas do plano)', async (t) => {
  const { f } = await tuyaFalsa(t);
  const { app, req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });
  const { id } = (await req('POST', '/api/admin/totens', { nome: 'Mochileiros' })).body;
  assert.equal((await req('PUT', `/api/admin/totens/${id}/tomada`, { tomada_id: 'tomada2' })).status, 200);
  f.online = false;
  await app.seguirHorarios(); // manda ligar (24 h): sem conexão, fica por conferir
  await app.monitorar();
  const n = f.lidas;
  await app.seguirHorarios();
  await app.seguirHorarios();
  assert.equal(f.lidas, n);
  f.sumiu = true; // saiu da conta do Smart Life: a Tuya nem devolve
  await app.monitorar();
  const m = f.lidas;
  await app.seguirHorarios();
  assert.equal(f.lidas, m);
  f.sumiu = false;
  // Voltou: o monitor vê, e o ciclo seguinte lê de novo e manda o que faltava
  f.online = true;
  await app.monitorar();
  await app.seguirHorarios();
  assert.equal(f.ligada, true);
  await req('DELETE', `/api/admin/totens/${id}`);
});

test('tomadas: temporizador de religar, timers na nuvem, reinício e retorno de energia', async (t) => {
  const { f, banco } = await tuyaFalsa(t);
  const { app, req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });
  const { id } = (await req('POST', '/api/admin/totens', { nome: 'Academia Atletic' })).body;
  assert.equal((await req('PUT', `/api/admin/totens/${id}/tomada`, { tomada_id: 'tomada2' })).status, 200);

  // Fechado agora e abre daqui a 10 h: o desligar já programa o religar na própria tomada (vale sem internet)
  assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: abreDaqui(600) })).status, 200);
  await app.seguirHorarios();
  const desligar = f.comandos.at(-1);
  assert.equal(desligar.switch_1, false);
  assert.ok(desligar.countdown_1 > 35_900 && desligar.countdown_1 <= 36_000, String(desligar.countdown_1));
  // Timers na nuvem (valem com o PC desligado): um para ligar e outro para desligar, no fuso de Brasília
  const timers = () => f.timers.map((x) => [x.alias_name, x.time, x.loops, x.functions[0].code, x.functions[0].value, x.timezone_id].join()).sort();
  assert.deepEqual(timers(), [
    ['superajudante', horaDaqui(600), loops(diaDaqui(600)), 'switch_1', true, 'America/Sao_Paulo'].join(),
    ['superajudante', horaDaqui(660), loops(diaDaqui(660)), 'switch_1', false, 'America/Sao_Paulo'].join(),
  ].sort());

  // Horário trocado com a tomada desligada: sem virada, mas o ciclo manda de novo com o temporizador novo.
  // Os timers do sistema são trocados; um timer criado no app pelo usuário fica
  f.timers.push({ timer_id: 'do-app', alias_name: 'Meu timer', time: '05:00', loops: '1111111', functions: [{ code: 'switch_1', value: true }] });
  assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: abreDaqui(300) })).status, 200);
  await app.seguirHorarios();
  const religar = f.comandos.at(-1);
  assert.equal(religar.switch_1, false);
  assert.ok(religar.countdown_1 > 17_900 && religar.countdown_1 <= 18_000, String(religar.countdown_1));
  assert.deepEqual(f.apagados, ['1', '2']);
  assert.deepEqual(f.timers.map((x) => x.timer_id).sort(), ['3', '4', 'do-app']);
  // 24 h: nenhum timer do sistema, e liga sem temporizador
  const sempre = { dias: Array.from({ length: 7 }, () => [['00:00', '00:00']]), feriado: null };
  assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: sempre })).status, 200);
  assert.deepEqual(f.timers.map((x) => x.timer_id), ['do-app']);
  let n = f.comandos.length;
  await app.seguirHorarios();
  assert.deepEqual(f.comandos.slice(n), [{ switch_1: true, countdown_1: 0 }]);
  let info = (await req('GET', `/api/admin/totens/${id}/tomada`)).body;
  assert.deepEqual([info.retorno, info.timers_erro, typeof info.timers_em], ['power_on', null, 'string']);

  // Presets de horário: o ativo vai para `horarios` (é ele que a tomada segue) e os 3 ficam guardados
  const lerTotem = async () => (await req('GET', '/api/admin/totens')).body.find((t: any) => t.id === id);
  assert.equal((await lerTotem()).horarios_presets, null);
  const lista = [sempre, abreDaqui(300), null];
  for (const ruim of [{ ativo: 3, lista }, { ativo: 1, lista: lista.slice(1) }, { ativo: 1, lista: [sempre, { dias: [] }, null] }])
    assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: sempre, presets: ruim })).status, 400);
  assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: sempre, presets: { ativo: 1, lista } })).status, 200);
  let comPresets = await lerTotem();
  assert.deepEqual([comPresets.horarios, comPresets.horarios_presets], [lista[1], { ativo: 1, lista }]);
  assert.equal(f.timers.length, 3); // os timers da Tuya são os do preset ativo (e o do usuário)
  assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: null, presets: { ativo: 2, lista } })).status, 200);
  comPresets = await lerTotem();
  assert.deepEqual([comPresets.horarios, comPresets.horarios_presets.ativo], [null, 2]);
  assert.deepEqual(f.timers.map((x) => x.timer_id), ['do-app']);

  // Conta sem o serviço de timers: o horário salva e o painel mostra o erro
  f.timersFalham = true;
  assert.equal((await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: null })).status, 200);
  info = (await req('GET', `/api/admin/totens/${id}/tomada`)).body;
  assert.match(info.timers_erro, /No permissions/);
  f.timersFalham = false;

  // Reiniciar: desliga com o temporizador de 15 s (a tomada religa sozinha); o ciclo não religa antes da hora
  await app.seguirHorarios();
  n = f.comandos.length;
  assert.deepEqual((await req('POST', `/api/admin/totens/${id}/reiniciar`)).body, { ok: true });
  assert.deepEqual(f.comandos.slice(n), [{ switch_1: false, countdown_1: 15 }]);
  await app.seguirHorarios();
  assert.equal(f.comandos.length, n + 1);
  await banco`update totens set tomada_pedido = json_set(tomada_pedido, '$.desde', 1) where id = ${id}`; // os 15 s passaram
  await app.seguirHorarios();
  assert.deepEqual(f.comandos.slice(n + 1), [{ switch_1: true, countdown_1: 0 }]);
  const eventos = (await req('GET', `/api/admin/totens/${id}/tomada`)).body.eventos.slice(0, 2).map((e: any) => [e.origem, e.ligada, e.quem]);
  assert.deepEqual(eventos, [['painel', true, 'admin'], ['painel', false, 'admin']]);
  assert.equal((await req('POST', '/api/admin/totens/999999/reiniciar')).status, 404);

  // Quando a energia voltar: ligar, ficar desligada ou o último estado
  assert.equal((await req('PUT', `/api/admin/totens/${id}/retorno`, { valor: 'last' })).status, 200);
  assert.deepEqual(f.comandos.at(-1), { relay_status: 'last' });
  assert.equal((await req('PUT', `/api/admin/totens/${id}/retorno`, { valor: 'x; drop' })).status, 400);

  // Tomada solta do totem: os timers do sistema saem dela (senão ela seguiria ligando e desligando sozinha)
  await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: abreDaqui(300) });
  assert.equal(f.timers.length, 3);
  assert.equal((await req('PUT', `/api/admin/totens/${id}/tomada`, { tomada_id: null })).status, 200);
  assert.deepEqual(f.timers.map((x) => x.timer_id), ['do-app']);
  await req('DELETE', `/api/admin/totens/${id}`);
});


/** Telegram falso: guarda as mensagens; com `falhar` responde 500. */
async function telegramFalso(t: any) {
  const tg = { msgs: [] as string[], falhar: false };
  const s = createServer((rq, res) => {
    let corpo = '';
    rq.on('data', (c) => (corpo += c));
    rq.on('end', () => {
      if (tg.falhar || rq.url !== '/bottoken-teste/sendMessage') { res.statusCode = 500; return res.end(JSON.stringify({ ok: false, description: 'Internal Server Error' })); }
      const b = JSON.parse(corpo);
      assert.deepEqual([b.chat_id, b.disable_web_page_preview], ['-100123', true]);
      tg.msgs.push(b.text);
      res.end(JSON.stringify({ ok: true, result: {} }));
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const chaves = ['TELEGRAM_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_URL', 'PAINEL_URL'];
  const antes = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
  Object.assign(process.env, { TELEGRAM_TOKEN: 'token-teste', TELEGRAM_CHAT_ID: '-100123', TELEGRAM_URL: `http://127.0.0.1:${(s.address() as any).port}`, PAINEL_URL: 'https://pc.ts.net' });
  t.after(() => {
    for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    s.close();
  });
  return tg;
}

test('monitor: estado, consumo, alertas no Telegram, Tuya fora do ar e vencimento da conta', async (t) => {
  const { f, banco } = await tuyaFalsa(t);
  const tg = await telegramFalso(t);
  // Banco de teste: só os totens deste teste têm tomada (sobras de outras rodadas dariam alertas a mais)
  await banco`update totens set tomada_id = null where tomada_id is not null`;
  await banco`delete from config where chave like 'tuya_%'`;
  const { app, req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });
  const { id } = (await req('POST', '/api/admin/totens', { nome: 'Churrascaria Guaíba' })).body;
  const { id: semTomada } = (await req('POST', '/api/admin/totens', { nome: 'Sem tomada' })).body;
  await req('PUT', `/api/admin/totens/${id}/tomada`, { tomada_id: 'tomada2' });
  const T = Date.now(), M = 60_000;

  // Sempre ligado e a tomada caiu: grava o problema na hora, avisa aos 10 min, uma vez só, e lembra a cada 2 h
  f.online = false;
  await app.monitorar(T);
  assert.deepEqual((await banco`select problema from totens where id = ${id}`)[0].problema, 'offline');
  assert.deepEqual(tg.msgs, []);
  await app.monitorar(T + 10 * M);
  assert.deepEqual(tg.msgs, ['⚠ Churrascaria Guaíba — tomada OFFLINE há 10 min\nDeveria estar ligada (24 h). Provável: sem energia ou sem Wi‑Fi no local.\nAbrir painel: https://pc.ts.net/totens/totem/?id=' + id]);
  await app.monitorar(T + 11 * M);
  assert.equal(tg.msgs.length, 1);
  await app.monitorar(T + 131 * M);
  assert.ok(tg.msgs.at(-1)!.startsWith('⏰ Continua: Churrascaria Guaíba — tomada OFFLINE há 131 min'), tg.msgs.at(-1));
  // Voltou: ✅ com quanto tempo durou
  Object.assign(f, { online: true, ligada: true, potencia: 620 });
  await app.monitorar(T + 132 * M);
  assert.ok(tg.msgs.at(-1)!.startsWith('✅ Churrascaria Guaíba voltou ao normal (problema durou 132 min)'), tg.msgs.at(-1));
  // Eventos só quando muda; consumo a cada leitura com a tomada conectada
  const eventos = await banco`select online, ligada, no_ar from estado_eventos where totem_id = ${id} order by em`;
  assert.deepEqual(eventos.map((e) => [e.online, e.ligada, e.no_ar]), [[false, null, false], [true, true, true]]);
  assert.deepEqual((await banco`select potencia_w from consumo where totem_id = ${id}`).map((c) => c.potencia_w), [62]);

  // Telegram fora do ar: o alerta fica aberto sem aviso e a mensagem sai quando ele volta
  f.online = false;
  tg.falhar = true;
  await app.monitorar(T + 140 * M);
  await app.monitorar(T + 150 * M);
  const [aberto] = await banco`select tipo, avisado_em from alertas where totem_id = ${id} and fechado_em is null`;
  assert.deepEqual([aberto.tipo, aberto.avisado_em], ['offline', null]);
  tg.falhar = false;
  const n = tg.msgs.length;
  await app.monitorar(T + 151 * M);
  assert.equal(tg.msgs.length, n + 1);
  assert.ok(tg.msgs.at(-1)!.startsWith('⚠ Churrascaria Guaíba — tomada OFFLINE há 11 min'), tg.msgs.at(-1));
  f.online = true;
  await app.monitorar(T + 152 * M);
  assert.equal((await banco`select count(*) as n from alertas where totem_id = ${id} and fechado_em is null`)[0].n, 0);

  // Tuya fora do ar: nenhum totem vira "offline"; um aviso só, depois de 3 leituras seguidas; e o aviso de volta
  f.falhar = true;
  const antesTuya = tg.msgs.length;
  await app.monitorar(T + 160 * M);
  await app.monitorar(T + 162 * M);
  assert.equal(tg.msgs.length, antesTuya);
  await app.monitorar(T + 164 * M);
  await app.monitorar(T + 166 * M);
  assert.deepEqual(tg.msgs.slice(antesTuya), ['⚠ A Tuya não está respondendo há 3 leituras seguidas. As tomadas continuam seguindo o horário gravado nelas, mas o painel e os alertas estão parados.']);
  assert.equal((await banco`select problema from totens where id = ${id}`)[0].problema, null);
  f.falhar = false;
  await app.monitorar(T + 168 * M);
  assert.equal(tg.msgs.at(-1), '✅ A Tuya voltou a responder.');

  // Conta de desenvolvedor da Tuya vencendo: um aviso por dia nos últimos 15 dias
  const Tv = T + 170 * M;
  const dia = (ms: number) => new Date(ms - 3 * 36e5).toISOString().slice(0, 10);
  const vence = dia(Tv + 10 * 864e5);
  await banco`insert into config (chave, valor) values ('tuya_expira_em', ${banco.json(vence)})`;
  const antesConta = tg.msgs.length;
  await app.monitorar(Tv);
  await app.monitorar(Tv);
  await app.monitorar(Tv + 864e5);
  assert.deepEqual(tg.msgs.slice(antesConta), [
    `🔑 A conta de desenvolvedor da Tuya vence em 10 dias (${vence.split('-').reverse().join('/')}). Peça a extensão em platform.tuya.com.`,
    `🔑 A conta de desenvolvedor da Tuya vence em 9 dias (${vence.split('-').reverse().join('/')}). Peça a extensão em platform.tuya.com.`,
  ]);

  // Totem sem tomada fica de fora; consumo com mais de 90 dias é apagado
  assert.equal((await banco`select count(*) as n from estado_eventos where totem_id = ${semTomada}`)[0].n, 0);
  assert.ok(!tg.msgs.some((m) => m.includes('Sem tomada')));
  await banco`insert into consumo (totem_id, em, potencia_w) values (${id}, ${new Date(Tv - 91 * 864e5)}, 50)`;
  await app.monitorar(Tv + 864e5 + M);
  assert.equal((await banco`select count(*) as n from consumo where totem_id = ${id} and potencia_w = 50`)[0].n, 0);

  await banco`delete from config where chave like 'tuya_%'`;
  await req('DELETE', `/api/admin/totens/${id}`);
  await req('DELETE', `/api/admin/totens/${semTomada}`);
});

test('tomadas: ligada fora do horário volta a desligar; TV apagada no horário reinicia a tomada sozinha', async (t) => {
  const { f, banco } = await tuyaFalsa(t);
  const tg = await telegramFalso(t);
  await banco`update totens set tomada_id = null where tomada_id is not null`;
  const { app, req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });
  const { id } = (await req('POST', '/api/admin/totens', { nome: 'Totem Vigia' })).body;
  await req('PUT', `/api/admin/totens/${id}/tomada`, { tomada_id: 'tomada2' });
  await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: abreDaqui(600) }); // fechado agora
  await app.seguirHorarios();
  await app.seguirHorarios(); // conferida desligada
  assert.equal(f.ligada, false);

  // Fora do horário alguém liga (botão da tomada, app, automação): na leitura seguinte o sistema desliga de novo e avisa
  f.ligada = true;
  f.logs = [{ code: 'switch_1', value: 'true', event_time: Date.now() - 5 }]; // depois do desligar do horário
  let n = f.comandos.length;
  await app.monitorar();
  await app.seguirHorarios();
  assert.deepEqual(f.comandos.slice(n).map((c) => c.switch_1), [false]);
  assert.equal(f.ligada, false);
  assert.equal(tg.msgs.at(-1), `🔌 Totem Vigia foi ligado fora do horário (botão da tomada ou app). O sistema desligou de novo.
Abrir painel: https://pc.ts.net/totens/totem/?id=${id}`);
  const eventos = (await req('GET', `/api/admin/totens/${id}/tomada`)).body.eventos.slice(0, 2).map((e: any) => [e.origem, e.ligada, e.quem]);
  assert.deepEqual(eventos, [['horario', false, 'Ligada fora do horário'], ['tomada', true, null]]);
  await app.seguirHorarios();
  assert.equal(f.comandos.length, n + 1); // conferida: não manda de novo

  // Ligou e desligou pelo app: a tomada zera a contagem de religar. O sistema põe de novo, sem avisar
  f.contagem = 0;
  n = f.comandos.length;
  const msgs = tg.msgs.length;
  await app.monitorar();
  await app.seguirHorarios();
  assert.equal(f.comandos.length, n + 1);
  assert.equal(f.comandos.at(-1).switch_1, false);
  assert.ok(f.comandos.at(-1).countdown_1 > 35_900, String(f.comandos.at(-1).countdown_1));
  assert.equal(tg.msgs.length, msgs);
  await app.seguirHorarios();
  assert.equal(f.comandos.length, n + 1);

  // A energia do local caiu e voltou: a tomada reconecta (evento 1 da Tuya) e volta ligada. Desliga e avisa da queda
  f.ligada = true;
  f.logs = [{ event_id: 1, event_time: Date.now() }, { code: 'switch_1', value: 'true', event_time: Date.now() }];
  n = f.comandos.length;
  await app.monitorar();
  await app.seguirHorarios();
  assert.deepEqual(f.comandos.slice(n).map((c) => c.switch_1), [false]);
  assert.equal(tg.msgs.at(-1), `⚡ Totem Vigia: a energia do local caiu e voltou fora do horário, e a tomada religou sozinha. O sistema desligou de novo.
Abrir painel: https://pc.ts.net/totens/totem/?id=${id}`);
  f.logs = [];

  // Vigiar desligado no painel: o sistema só liga e desliga na virada do horário; ligada fora do horário fica ligada
  assert.equal((await req('GET', `/api/admin/totens/${id}/tomada`)).body.vigiar, true);
  assert.equal((await req('PUT', `/api/admin/totens/${id}/vigiar`, { vigiar: false })).status, 200);
  assert.equal((await req('PUT', `/api/admin/totens/${id}/vigiar`, { vigiar: 'x' })).status, 400);
  assert.equal((await req('GET', `/api/admin/totens/${id}/tomada`)).body.vigiar, false);
  f.ligada = true;
  f.logs = [{ code: 'switch_1', value: 'true', event_time: Date.now() }];
  n = f.comandos.length;
  const avisos = tg.msgs.length;
  await app.monitorar();
  await app.seguirHorarios();
  await app.seguirHorarios();
  assert.deepEqual([f.comandos.length, f.ligada, tg.msgs.length], [n, true, avisos]);
  f.logs = [];

  // Tolerância de 10 min: ligada por fora (ainda ligada aqui) fica ligada 10 min, contados de quando o sistema vê, e aí desliga
  for (const minutos of [0, 'x', 300]) assert.equal((await req('PUT', `/api/admin/totens/${id}/vigiar`, { vigiar: true, minutos })).status, 400);
  assert.equal((await req('PUT', `/api/admin/totens/${id}/vigiar`, { vigiar: true, minutos: 10 })).status, 200);
  assert.equal((await req('GET', `/api/admin/totens/${id}/tomada`)).body.vigiar_minutos, 10);
  f.ligada = false;
  await app.monitorar();
  await app.seguirHorarios(); // desligada e conferida
  f.ligada = true; // alguém liga pelo botão
  await app.monitorar();
  n = f.comandos.length;
  const T0 = Date.now();
  await app.seguirHorarios(T0);
  await app.seguirHorarios(T0 + 9 * 60_000);
  assert.deepEqual([f.comandos.length, f.ligada], [n, true]);
  await app.seguirHorarios(T0 + 10 * 60_000);
  assert.deepEqual(f.comandos.slice(n).map((c) => c.switch_1), [false]);
  assert.equal((await req('PUT', `/api/admin/totens/${id}/vigiar`, { vigiar: true, minutos: null })).status, 200);
  assert.equal((await req('GET', `/api/admin/totens/${id}/tomada`)).body.vigiar_minutos, null);

  // Ligar pelo painel fora do horário é de propósito: fica ligada
  assert.equal((await req('POST', `/api/admin/totens/${id}/tomada`, { ligar: true })).status, 200);
  n = f.comandos.length;
  await app.seguirHorarios();
  await app.monitorar();
  await app.seguirHorarios();
  assert.deepEqual([f.comandos.length, f.ligada], [n, true]);

  // No horário (24 h), TV em standby (7 W, abaixo dos 20 W do totem): aos 10 min o sistema reinicia a tomada (corta 15 s)
  // para acordar a TV, no máximo 2 vezes, 5 min uma da outra; depois disso só o alerta
  await req('PUT', `/api/admin/totens/${id}/horarios`, { horarios: null });
  await app.seguirHorarios();
  f.potencia = 70;
  const T = Date.now(), M = 60_000;
  const reinicios = () => f.comandos.filter((c) => c.switch_1 === false && c.countdown_1 === 15).length;
  await app.monitorar(T);
  await app.monitorar(T + 5 * M);
  assert.equal(reinicios(), 0);
  await app.monitorar(T + 10 * M);
  assert.equal(reinicios(), 1);
  assert.equal(tg.msgs.at(-1), `🔄 Totem Vigia — TV apagada há 10 min (7 W, abaixo de 20 W). Reiniciei a tomada (energia cortada por 15 s) para acordar a TV. Tentativa 1 de 2.
Abrir painel: https://pc.ts.net/totens/totem/?id=${id}`);
  f.ligada = true; // a própria tomada religa depois dos 15 s
  await app.monitorar(T + 13 * M);
  assert.equal(reinicios(), 1);
  await app.monitorar(T + 15 * M);
  assert.equal(reinicios(), 2);
  f.ligada = true;
  const antes = tg.msgs.length;
  await app.monitorar(T + 18 * M);
  assert.equal(tg.msgs.length, antes); // espera o segundo reinício fazer efeito
  await app.monitorar(T + 20 * M);
  assert.equal(reinicios(), 2);
  assert.ok(tg.msgs.at(-1)!.startsWith('⚠ Totem Vigia — TV SEM CONSUMO há 20 min'), tg.msgs.at(-1));

  // TV de volta: fecha o alerta; um problema novo começa a contagem de novo
  f.potencia = 620;
  await app.monitorar(T + 33 * M);
  assert.ok(tg.msgs.at(-1)!.startsWith('✅ Totem Vigia voltou ao normal'), tg.msgs.at(-1));
  f.potencia = 70;
  await app.monitorar(T + 40 * M);
  await app.monitorar(T + 50 * M);
  assert.equal(reinicios(), 3);
  // O reinício resolveu: avisa que a TV voltou
  f.ligada = true;
  f.potencia = 620;
  await app.monitorar(T + 53 * M);
  assert.equal(tg.msgs.at(-1), `✅ Totem Vigia: a TV voltou depois do reinício automático.
Abrir painel: https://pc.ts.net/totens/totem/?id=${id}`);
  await req('DELETE', `/api/admin/totens/${id}`);
});

test('principal: resumo dos totens, consumo do dia e alertas recentes', async (t) => {
  const { req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });
    const banco = abrirBanco(process.env.BANCO!);
  t.after(() => banco.end());

  const antes = (await req('GET', '/api/admin/resumo')).body;
  // Os dois sempre no horário (sem horário = sempre ligado): um sem problema, um offline
  const ok = (await req('POST', '/api/admin/totens', { nome: 'Totem resumo ok' })).body.id;
  const ruim = (await req('POST', '/api/admin/totens', { nome: 'Totem resumo offline' })).body.id;
  await banco`update totens set tomada_id = 'tomada-resumo-ok' where id = ${ok}`;
  await banco`update totens set tomada_id = 'tomada-resumo-ruim', problema = 'offline', problema_desde = ${new Date()} where id = ${ruim}`;
  // 600 W: uma leitura vale 2 min (até a próxima), a última até agora, no máximo 5 min → 7 min ≈ 0,07 kWh
  const agora = Date.now();
  await banco`insert into consumo (totem_id, em, potencia_w) values (${ok}, ${new Date(agora - 10 * 60_000)}, 600), (${ok}, ${new Date(agora - 8 * 60_000)}, 600)`;

  const depois = (await req('GET', '/api/admin/resumo')).body;
  assert.deepEqual(
    { no_ar: depois.no_ar - antes.no_ar, com_problema: depois.com_problema - antes.com_problema, fora_do_horario: depois.fora_do_horario - antes.fora_do_horario, sem_tomada: depois.sem_tomada - antes.sem_tomada },
    { no_ar: 1, com_problema: 1, fora_do_horario: 0, sem_tomada: 0 },
  );
  assert.ok(Math.abs(depois.kwh_mes - antes.kwh_mes - 0.07) < 0.011, `kwh_mes ${antes.kwh_mes} → ${depois.kwh_mes}`);

  // Consumo do dia pelo fuso de Brasília: 23:59 de 20/11 é dia 20, 00:01 de 21/11 já não é
  const em = (s: string) => new Date(s + '-03:00');
  await banco`insert into consumo (totem_id, em, potencia_w) values
    (${ok}, ${em('2026-11-20T00:00:00')}, 50), (${ok}, ${em('2026-11-20T23:59:00')}, 60), (${ok}, ${em('2026-11-21T00:01:00')}, 70)`;
  assert.equal((await req('GET', `/api/admin/totens/${ok}/consumo?dia=2026-11-2`)).status, 400);
  const dia = (await req('GET', `/api/admin/totens/${ok}/consumo?dia=2026-11-20`)).body;
  assert.deepEqual(dia.map((l: any) => [Date.parse(l.em), l.potencia_w]), [[+em('2026-11-20T00:00:00'), 50], [+em('2026-11-20T23:59:00'), 60]]);

  // Alertas recentes: os mais novos primeiro
  await banco`insert into alertas (totem_id, tipo, aberto_em, fechado_em) values
    (${ruim}, 'desligada', ${em('2026-11-20T09:00:00')}, ${em('2026-11-20T09:30:00')}), (${ruim}, 'offline', ${em('2026-11-21T10:00:00')}, null)`;
  const alertas = (await req('GET', `/api/admin/totens/${ruim}/alertas`)).body;
  assert.deepEqual(alertas.map((a: any) => [a.tipo, Date.parse(a.aberto_em), a.fechado_em && Date.parse(a.fechado_em)]),
    [['offline', +em('2026-11-21T10:00:00'), null], ['desligada', +em('2026-11-20T09:00:00'), +em('2026-11-20T09:30:00')]]);

  await banco`delete from totens where id in ${banco([ok, ruim])}`;
});

test('configurações: vencimento da conta Tuya e mensagem de teste no Telegram', async (t) => {
  const { req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });

  assert.equal((await req('PUT', '/api/admin/config', { tuya_expira_em: '2027-3-1' })).status, 400);
  assert.equal((await req('PUT', '/api/admin/config', { tuya_expira_em: '2027-03-01' })).status, 200);
  const tuya = Boolean(process.env.TUYA_ID && process.env.TUYA_SEGREDO);
  assert.deepEqual((await req('GET', '/api/admin/config')).body, { tuya, telegram: Boolean(process.env.TELEGRAM_TOKEN && process.env.TELEGRAM_CHAT_ID), tuya_expira_em: '2027-03-01' });
  await req('PUT', '/api/admin/config', { tuya_expira_em: null });
  assert.equal((await req('GET', '/api/admin/config')).body.tuya_expira_em, null);

  // Sem as chaves do Telegram (o .env pode ter as de verdade): 503 com o que falta
  const antes = { TELEGRAM_TOKEN: process.env.TELEGRAM_TOKEN, TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID };
  delete process.env.TELEGRAM_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  const sem = await req('POST', '/api/admin/config/telegram-teste');
  for (const [k, v] of Object.entries(antes)) if (v !== undefined) process.env[k] = v;
  assert.equal(sem.status, 503);
  assert.equal(sem.body.erro, 'Telegram não configurado: falta TELEGRAM_TOKEN e TELEGRAM_CHAT_ID no .env do servidor.');

  const tg = await telegramFalso(t);
  assert.equal((await req('GET', '/api/admin/config')).body.telegram, true);
  assert.equal((await req('POST', '/api/admin/config/telegram-teste')).status, 200);
  assert.deepEqual(tg.msgs, ['✅ Teste do Super Ajudante: os alertas chegam aqui.']);
  // Telegram recusou: o erro dele volta para a tela
  tg.falhar = true;
  const falhou = await req('POST', '/api/admin/config/telegram-teste');
  assert.equal(falhou.status, 502);
  assert.match(falhou.body.erro, /^Telegram: /);
});

/** Login + envio de PDF (corpo cru, como o painel manda). */
async function abrirVeiculacao(t: any) {
  const { app, req: r } = await abrir(t);
  const { token } = (await r('POST', '/api/login', { json: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).body;
  const req = (m: string, u: string, json?: unknown) => r(m, u, { token, json });
  const enviar = async (rota: string, pdf: Uint8Array, comToken = true) => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/veiculacao/' + rota, payload: Buffer.from(pdf),
      headers: { 'content-type': 'application/pdf', ...(comToken && { authorization: `Bearer ${token}` }) } });
    return { status: res.statusCode, body: res.json() };
  };
  const gravar = (pdf: Uint8Array, escolhas: unknown) => enviar(`gravar?arquivo=teste.pdf&escolhas=${encodeURIComponent(JSON.stringify(escolhas))}`, pdf);
  return { app, req, enviar, gravar };
}
const somaExibicoes = async (campanha: string) => {
  const b = abrirBanco(process.env.BANCO!);
  try { return (await b`select coalesce(sum(quantidade), 0) as s from exibicoes where campanha_id = ${campanha}`)[0].s; } finally { await b.end(); }
};

test('veiculação: ler, gravar, terminal novo, substituir e totem com exibições', async (t) => {
  const { req, enviar, gravar } = await abrirVeiculacao(t);
  const ID = 'AAAAAAAA-0000-0000-0000-000000000001';
  const A: [string, string] = ['0648/91', 'Veic Totem A'], B: [string, string] = ['0648/92', 'Veic Totem B'];
  const mes = relatorioFalso({ id: ID, campanha: 'Veic Cliente - Anúncio', dias: [
    { dia: '01/10/2026', linhas: [[...A, 10], [...B, 20]] },
    { dia: '20/10/2026', linhas: [[...A, 30]] },
  ] });

  assert.equal((await enviar('ler', mes, false)).status, 401);
  const outro = await enviar('ler', relatorioFalso({ titulo: 'Fatura', dias: [{ dia: '01/10/2026', linhas: [[...A, 1]] }] }));
  assert.equal(outro.status, 422);
  assert.match(outro.body.erro, /não é um Relatório de Inserções/);

  const { id: totemA } = (await req('POST', '/api/admin/totens', { nome: 'Veic Totem A' })).body;
  const lido = (await enviar('ler', mes)).body;
  assert.deepEqual([lido.campanha.id, lido.inicio, lido.fim, lido.total, lido.ja_importado], [ID, '2026-10-01', '2026-10-31', 60, false]);
  assert.deepEqual(lido.cliente, { id: null, nome: 'Veic Cliente' });
  assert.deepEqual(lido.terminais, [
    { terminal: '0648/91', nome: 'Veic Totem A', quantidade: 40, totem_id: totemA },
    { terminal: '0648/92', nome: 'Veic Totem B', quantidade: 20, totem_id: null },
  ]);

  // Terminal desconhecido sem escolha: recusa (nunca soma em outro totem)
  const semEscolha = await gravar(mes, { cliente: 'Veic Cliente', terminais: {} });
  assert.equal(semEscolha.status, 400);
  assert.equal(semEscolha.body.erro, 'Escolha o totem do terminal 0648/92 (Veic Totem B).');
  const gravado = await gravar(mes, { cliente: 'Veic Cliente', terminais: { '0648/92': 'novo' } });
  assert.equal(gravado.status, 200);
  assert.equal(gravado.body.total, 60);
  const totemB = (await req('GET', '/api/admin/totens')).body.find((x: any) => x.nome === 'Veic Totem B');
  assert.ok(totemB);
  assert.equal(await somaExibicoes(ID), 60);

  // O mesmo PDF de novo: substitui, não dobra; agora já sabe o cliente e os dois terminais
  assert.equal((await gravar(mes, { cliente: 'Veic Cliente', terminais: {} })).status, 200);
  assert.equal(await somaExibicoes(ID), 60);
  const deNovo = (await enviar('ler', mes)).body;
  assert.deepEqual([deNovo.ja_importado, deNovo.cliente], [true, { id: gravado.body.anunciante_id, nome: 'Veic Cliente' }]);
  assert.deepEqual(deNovo.terminais.map((x: any) => x.totem_id), [totemA, totemB.id]);

  // PDF de meio de mês (01 a 15/10) depois: troca só esses dias; o dia 20 continua
  const metade = relatorioFalso({ id: ID, campanha: 'Veic Cliente - Anúncio', inicio: '01/10/2026', fim: '15/10/2026', dias: [{ dia: '01/10/2026', linhas: [[...A, 5]] }] });
  assert.equal((await gravar(metade, { cliente: 'Veic Cliente', terminais: {} })).status, 200);
  assert.equal(await somaExibicoes(ID), 35);

  // Campanha nova do mesmo cliente: sugere o cliente que já existe
  const anuncio2 = relatorioFalso({ id: 'AAAAAAAA-0000-0000-0000-000000000002', campanha: 'Veic Cliente - Anúncio 2', dias: [{ dia: '01/10/2026', linhas: [[...A, 7]] }] });
  assert.deepEqual((await enviar('ler', anuncio2)).body.cliente, { id: gravado.body.anunciante_id, nome: 'Veic Cliente' });

  // Totem com exibições guardadas não sai (o relatório perderia o nome)
  const excluir = await req('DELETE', `/api/admin/totens/${totemA}`);
  assert.equal(excluir.status, 409);
  assert.equal(excluir.body.erro, 'Este totem tem exibições guardadas nos relatórios e não pode ser excluído.');
});

test('veiculação: página do cliente', async (t) => {
  const { req, enviar, gravar } = await abrirVeiculacao(t);
  const C: [string, string] = ['0648/93', 'Rel Totem C'], D: [string, string] = ['0648/94', 'Rel Totem D'];
  const id = (n: number) => `BBBBBBBB-0000-0000-0000-00000000000${n}`;
  const setembro = { inicio: '01/09/2026', fim: '30/09/2026' };
  const x1 = relatorioFalso({ ...setembro, id: id(1), campanha: 'Rel Cliente X - Anúncio', dias: [
    { dia: '01/09/2026', linhas: [[...C, 10], [...D, 20]] }, { dia: '02/09/2026', linhas: [[...C, 5]] }] });
  assert.equal((await gravar(x1, { cliente: 'Rel Cliente X', terminais: { '0648/93': 'novo', '0648/94': 'novo' } })).status, 200);
  const x2 = relatorioFalso({ ...setembro, id: id(2), campanha: 'Rel Cliente X - Anúncio 2', dias: [{ dia: '01/09/2026', linhas: [[...C, 1]] }] });
  const gx = (await gravar(x2, { cliente: 'Rel Cliente X', terminais: {} })).body;
  const gy = (await gravar(relatorioFalso({ ...setembro, id: id(3), campanha: 'Rel Cliente Y - Anúncio', dias: [{ dia: '02/09/2026', linhas: [[...D, 7]] }] }), { cliente: 'Rel Cliente Y', terminais: {} })).body;
  await gravar(relatorioFalso({ inicio: '01/08/2026', fim: '31/08/2026', id: id(1), campanha: 'Rel Cliente X - Anúncio', dias: [{ dia: '31/08/2026', linhas: [[...C, 100]] }] }), { cliente: 'Rel Cliente X', terminais: {} });
  const totens = (await req('GET', '/api/admin/totens')).body;
  const tc = totens.find((x: any) => x.nome === 'Rel Totem C').id, td = totens.find((x: any) => x.nome === 'Rel Totem D').id;

  assert.ok((await req('GET', '/api/admin/clientes')).body.some((c: any) => c.id === gy.anunciante_id && c.nome === 'Rel Cliente Y'));

  const cx = (await req('GET', `/api/admin/clientes/${gx.anunciante_id}?mes=2026-09`)).body;
  assert.deepEqual([cx.nome, cx.total, cx.imagens], ['Rel Cliente X', 36, []]);
  assert.deepEqual(cx.por_dia, [{ dia: '2026-09-01', quantidade: 31 }, { dia: '2026-09-02', quantidade: 5 }]);
  assert.deepEqual(cx.por_totem, [{ totem_id: td, nome: 'Rel Totem D', quantidade: 20 }, { totem_id: tc, nome: 'Rel Totem C', quantidade: 16 }]);
  assert.deepEqual(cx.campanhas, [{ id: id(1), nome: 'Rel Cliente X - Anúncio', total: 35 }, { id: id(2), nome: 'Rel Cliente X - Anúncio 2', total: 1 }]);
  assert.deepEqual(cx.historico, [{ mes: '2026-08', total: 100 }, { mes: '2026-09', total: 36 }]);
  assert.equal((await req('GET', '/api/admin/clientes/999999?mes=2026-09')).status, 404);

  // Renomear: o nome novo vale para os próximos PDFs das campanhas dele; nome de outro cliente é recusado
  assert.equal((await req('PUT', `/api/admin/clientes/${gx.anunciante_id}`, { nome: 'Rel Cliente X Ltda', cliente: true, parceiro: false })).status, 200);
  assert.equal((await enviar('ler', x1)).body.cliente.nome, 'Rel Cliente X Ltda');
  const repetido = await req('PUT', `/api/admin/clientes/${gy.anunciante_id}`, { nome: 'rel cliente x ltda', cliente: true, parceiro: false });
  assert.equal(repetido.status, 409);
  assert.equal(repetido.body.erro, 'Já existe um cadastro com esse nome.');
});

test('cadastro de empresas: criar, editar, marcas e excluir', async (t) => {
  const { req, gravar } = await abrirVeiculacao(t);
  const p = await req('POST', '/api/admin/clientes', { nome: 'Emp Parceira', cliente: false, parceiro: true });
  assert.equal(p.status, 200);
  const c = await req('POST', '/api/admin/clientes', { nome: ' Emp Cliente ', cliente: true, parceiro: false, whatsapp: '(18) 99999-0000', email: 'a@b.com', documento: '' });
  assert.equal(c.status, 200);
  const lista = (await req('GET', '/api/admin/clientes')).body;
  assert.deepEqual(lista.find((x: any) => x.id === c.body.id), { id: c.body.id, nome: 'Emp Cliente', cliente: true, parceiro: false, documento: null, responsavel: null,
    whatsapp: '(18) 99999-0000', email: 'a@b.com', endereco: null, observacoes: null, totens: 0, total: 0 });
  assert.deepEqual(['cliente', 'parceiro'].map((k) => lista.find((x: any) => x.id === p.body.id)[k]), [false, true]);

  const repetido = await req('POST', '/api/admin/clientes', { nome: 'emp clientê', cliente: true, parceiro: false });
  assert.equal(repetido.status, 409);
  assert.equal(repetido.body.erro, 'Já existe um cadastro com esse nome.');
  const semMarca = await req('POST', '/api/admin/clientes', { nome: 'Emp Sem Marca', cliente: false, parceiro: false });
  assert.equal(semMarca.status, 400);
  assert.equal(semMarca.body.erro, 'Escolha se é cliente ou parceiro.');
  // Ou é cliente ou é parceiro: os dois juntos não
  const osDois = await req('POST', '/api/admin/clientes', { nome: 'Emp Os Dois', cliente: true, parceiro: true });
  assert.deepEqual([osDois.status, osDois.body.erro], [400, 'Escolha se é cliente ou parceiro.']);

  // Editar substitui o cadastro inteiro
  assert.equal((await req('PUT', `/api/admin/clientes/${c.body.id}`, { nome: 'Emp Cliente', cliente: true, parceiro: false, endereco: 'Rua A, 1', observacoes: 'Paga em dia' })).status, 200);
  const ed = (await req('GET', `/api/admin/clientes/${c.body.id}?mes=2026-10`)).body;
  assert.deepEqual([ed.endereco, ed.observacoes, ed.whatsapp, ed.totens], ['Rua A, 1', 'Paga em dia', null, []]);
  assert.equal((await req('PUT', `/api/admin/clientes/${p.body.id}`, { nome: 'EMP CLIENTE', cliente: false, parceiro: true })).status, 409);
  assert.equal((await req('PUT', '/api/admin/clientes/999999', { nome: 'Emp Ninguém', cliente: true, parceiro: false })).status, 404);

  assert.equal((await req('DELETE', `/api/admin/clientes/${c.body.id}`)).status, 200);
  assert.ok(!(await req('GET', '/api/admin/clientes')).body.some((x: any) => x.id === c.body.id));

  // Com campanha gravada: aparece o total do mês e não pode ser excluída
  const g = (await gravar(relatorioFalso({ id: 'CCCCCCCC-0000-0000-0000-000000000001', campanha: 'Emp Anunciante - Anúncio', dias: [{ dia: '01/10/2026', linhas: [['0648/81', 'Emp Totem', 5]] }] }),
    { cliente: 'Emp Anunciante', terminais: { '0648/81': 'novo' } })).body;
  assert.equal((await req('GET', '/api/admin/clientes?mes=2026-10')).body.find((x: any) => x.id === g.anunciante_id).total, 5);
  const excluir = await req('DELETE', `/api/admin/clientes/${g.anunciante_id}`);
  assert.equal(excluir.status, 409);
  assert.equal(excluir.body.erro, 'Esta empresa tem campanhas gravadas nos relatórios e não pode ser excluída.');
});

test('parceiro do totem e cliente escolhido no envio', async (t) => {
  const { req, gravar } = await abrirVeiculacao(t);
  const criar = async (nome: string, cliente: boolean, parceiro: boolean) => (await req('POST', '/api/admin/clientes', { nome, cliente, parceiro })).body.id;
  const parceira = await criar('Par Parceira', false, true), soCliente = await criar('Par Só Cliente', true, false);
  const { id: totem } = (await req('POST', '/api/admin/totens', { nome: 'Par Totem' })).body;

  const ligar = (parceiro_id: unknown) => req('PUT', `/api/admin/totens/${totem}`, { nome: 'Par Totem', parceiro_id });
  assert.equal((await ligar(parceira)).status, 200);
  assert.deepEqual((({ parceiro_id, parceiro_nome }) => [parceiro_id, parceiro_nome])((await req('GET', '/api/admin/totens')).body.find((x: any) => x.id === totem)), [parceira, 'Par Parceira']);
  assert.deepEqual((await req('GET', `/api/admin/clientes/${parceira}?mes=2026-10`)).body.totens, [{ id: totem, nome: 'Par Totem' }]);
  assert.equal((await req('GET', '/api/admin/clientes')).body.find((x: any) => x.id === parceira).totens, 1);
  // Editar o totem sem o campo mantém o parceiro
  assert.equal((await req('PUT', `/api/admin/totens/${totem}`, { nome: 'Par Totem', local: 'Entrada' })).status, 200);
  assert.equal((await req('GET', '/api/admin/totens')).body.find((x: any) => x.id === totem).parceiro_id, parceira);
  for (const errado of [soCliente, 999999]) {
    const r = await ligar(errado);
    assert.equal(r.status, 400);
    assert.equal(r.body.erro, 'Escolha um parceiro do cadastro.');
  }
  // Desmarcar parceiro com totem: recusa; excluir o parceiro: o totem fica sem parceiro
  const desmarcar = await req('PUT', `/api/admin/clientes/${parceira}`, { nome: 'Par Parceira', cliente: true, parceiro: false });
  assert.equal(desmarcar.status, 409);
  assert.equal(desmarcar.body.erro, 'Esta empresa tem totens. Tire os totens dela antes.');
  assert.equal((await req('DELETE', `/api/admin/clientes/${parceira}`)).status, 200);
  assert.equal((await req('GET', '/api/admin/totens')).body.find((x: any) => x.id === totem).parceiro_id, null);
  assert.equal((await ligar(null)).status, 200);

  // Envio: cliente escolhido pelo id; campanha já conhecida passa para a empresa escolhida
  const pdf = relatorioFalso({ id: 'EEEEEEEE-0000-0000-0000-000000000001', campanha: 'Par Anúncio - Vídeo', dias: [{ dia: '01/10/2026', linhas: [['0648/82', 'Par Totem 2', 3]] }] });
  const g = await gravar(pdf, { cliente: 'Par Anúncio', terminais: { '0648/82': 'novo' } });
  assert.equal(g.status, 200);
  const criado = (await req('GET', '/api/admin/clientes')).body.find((x: any) => x.id === g.body.anunciante_id);
  assert.deepEqual([criado.nome, criado.cliente, criado.parceiro], ['Par Anúncio', true, false]);
  const mudou = await gravar(pdf, { cliente_id: soCliente, terminais: {} });
  assert.deepEqual([mudou.status, mudou.body.anunciante_id], [200, soCliente]);
  assert.equal((await req('GET', `/api/admin/clientes/${soCliente}?mes=2026-10`)).body.total, 3);
  const naoExiste = await gravar(pdf, { cliente_id: 999999, terminais: {} });
  assert.equal(naoExiste.status, 400);
  assert.equal(naoExiste.body.erro, 'O cadastro escolhido não existe.');
});

test('envio: terminal ignorado (totem de teste) fica fora das exibições', async (t) => {
  const { req, gravar } = await abrirVeiculacao(t);
  const pdf = relatorioFalso({ id: 'EEEEEEEE-0000-0000-0000-000000000002', campanha: 'Ign Anúncio - Vídeo',
    dias: [{ dia: '01/10/2026', linhas: [['0648/83', 'Ign Totem', 50], ['0648/84', '', 4]] }] });
  const g = await gravar(pdf, { cliente: 'Ign Anúncio', terminais: { '0648/83': 'novo', '0648/84': 'ignorar' } });
  assert.equal(g.status, 200);
  const pagina = (await req('GET', `/api/admin/clientes/${g.body.anunciante_id}?mes=2026-10`)).body;
  assert.equal(pagina.total, 50);
  assert.deepEqual(pagina.por_totem.map((x: any) => x.nome), ['Ign Totem']);
  // Nenhum totem foi criado nem ligado ao terminal ignorado
  assert.ok(!(await req('GET', '/api/admin/totens')).body.some((x: any) => x.terminal === '0648/84'));
});

test('imagens: enviar, baixar, trocar o logo e apagar', async (t) => {
  const { app, req, gravar } = await abrirVeiculacao(t);
  const { token } = (await app.inject({ method: 'POST', url: '/api/login', payload: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).json();
  const pdf = relatorioFalso({ id: 'CCCCCCCC-0000-0000-0000-000000000001', campanha: 'Img Cliente - Anúncio', dias: [{ dia: '01/10/2026', linhas: [['0648/95', 'Img Totem', 3]] }] });
  const cliente = (await gravar(pdf, { cliente: 'Img Cliente', terminais: { '0648/95': 'novo' } })).body.anunciante_id;
  const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('resto da imagem')]);
  const subir = async (query: string, corpo: Buffer, tipo = 'image/png') => {
    const r = await app.inject({ method: 'POST', url: '/api/admin/imagens?' + query, payload: corpo, headers: { 'content-type': tipo, authorization: `Bearer ${token}` } });
    return { status: r.statusCode, body: r.json() };
  };
  const baixar = (id: number) => app.inject({ method: 'GET', url: `/api/admin/imagens/${id}`, headers: { authorization: `Bearer ${token}` } });
  const pasta = path.join(path.dirname(process.env.BANCO!), 'imagens');

  const logo = await subir(`tipo=logo&nome=${encodeURIComponent('Logo Img Ção')}&anunciante_id=${cliente}`, PNG);
  assert.equal(logo.status, 200);
  assert.ok(existsSync(path.join(pasta, `${logo.body.id}.png`)));
  const r = await baixar(logo.body.id);
  assert.deepEqual([r.statusCode, r.headers['content-type'], r.rawPayload.equals(PNG)], [200, 'image/png', true]);
  assert.equal(r.headers['content-disposition'], `attachment; filename*=UTF-8''${encodeURIComponent('Logo Img Ção')}.png`);
  assert.deepEqual((await req('GET', `/api/admin/clientes/${cliente}?mes=2026-10`)).body.imagens, [{ id: logo.body.id, tipo: 'logo', nome: 'Logo Img Ção' }]);

  // Logo novo substitui o anterior (registro e arquivo)
  const logo2 = await subir(`tipo=logo&nome=Logo2&anunciante_id=${cliente}`, PNG);
  assert.equal(existsSync(path.join(pasta, `${logo.body.id}.png`)), false);
  assert.equal((await baixar(logo.body.id)).statusCode, 404);

  // Regras: mascote e referência são gerais; logo é de um cliente; só imagem de verdade
  assert.equal((await subir(`tipo=mascote&nome=M&anunciante_id=${cliente}`, PNG)).status, 400);
  assert.equal((await subir('tipo=logo&nome=L', PNG)).status, 400);
  assert.equal((await subir(`tipo=outra&nome=X&anunciante_id=${cliente}`, Buffer.from('não é png'))).status, 415);
  assert.equal((await subir(`tipo=outra&nome=X&anunciante_id=${cliente}`, Buffer.from('texto'), 'text/plain')).status, 415);
  const mascote = await subir('tipo=mascote&nome=Mascote', PNG);
  assert.ok((await req('GET', '/api/admin/imagens')).body.some((i: any) => i.id === mascote.body.id && i.tipo === 'mascote'));

  assert.equal((await req('DELETE', `/api/admin/imagens/${logo2.body.id}`)).status, 200);
  assert.equal(existsSync(path.join(pasta, `${logo2.body.id}.png`)), false);
  assert.deepEqual((await req('GET', `/api/admin/clientes/${cliente}?mes=2026-10`)).body.imagens, []);
});

test('prompt do Google Flow: números do mês do cliente e anexos na ordem', async (t) => {
  const { app, req, gravar } = await abrirVeiculacao(t);
  const { token } = (await app.inject({ method: 'POST', url: '/api/login', payload: { usuario: 'admin', senha: process.env.ADMIN_PASSWORD } })).json();
  const camp = (n: number, dias: any[]) => relatorioFalso({ inicio: '01/07/2026', fim: '31/07/2026', id: `DDDDDDDD-0000-0000-0000-00000000000${n}`, campanha: `Prompt Cliente - Anúncio ${n}`, dias });
  const g = (await gravar(camp(1, [{ dia: '01/07/2026', linhas: [['0648/96', 'Prompt Totem E', 1500], ['0648/97', 'Prompt Totem F', 200]] }]),
    { cliente: 'Prompt Cliente', terminais: { '0648/96': 'novo', '0648/97': 'novo' } })).body;
  await gravar(camp(2, [{ dia: '02/07/2026', linhas: [['0648/97', 'Prompt Totem F', 2000]] }]), { cliente: 'Prompt Cliente', terminais: {} });
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
  const subir = async (q: string) => (await app.inject({ method: 'POST', url: '/api/admin/imagens?' + q, payload: PNG, headers: { 'content-type': 'image/png', authorization: `Bearer ${token}` } })).json().id;
  const outra = await subir(`tipo=outra&nome=Fachada&anunciante_id=${g.anunciante_id}`);
  const logo = await subir(`tipo=logo&nome=Logo&anunciante_id=${g.anunciante_id}`);
  const mascote = await subir('tipo=mascote&nome=Mascote');
  const ref = await subir('tipo=referencia&nome=Estilo');

  const r = (await req('GET', `/api/admin/clientes/${g.anunciante_id}/prompt?mes=2026-07`)).body;
  assert.deepEqual(r.anexos.map((a: any) => a.id), [ref, logo, mascote, outra]);
  assert.ok(r.prompt.includes('"Prompt Totem F – 2.200 EXIBIÇÕES"') && r.prompt.includes('"Total Geral: 3.700 EXIBIÇÕES"') && r.prompt.includes('"JULHO 2026"'));
  assert.ok(r.prompt.indexOf('Prompt Totem F –') < r.prompt.indexOf('Prompt Totem E –'));
  assert.equal((await req('GET', '/api/admin/clientes/999999/prompt?mes=2026-07')).status, 404);
});
