# Super Ajudante — Fase 1 (Automação das tomadas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Painel web (porta 2222) que controla as tomadas Tuya dos totens da Santa Carga Prudente: horários com feriados, Ligar/Desligar/Reiniciar, alertas no Telegram, relatório mensal de tempo no ar — reaproveitando o código e o visual do Visulora.

**Architecture:** Cópia enxuta do Visulora (`D:\MEUS APPS\Visulora`): API Fastify + TypeScript rodando direto no Node (sem build) com PostgreSQL embutido, e painel Next.js exportado como site estático servido pela própria API. Lógica nova em módulos puros e testáveis (`alertas.ts`, `relatorio.ts`, funções novas em `horarios.ts`/`tomadas.ts`); ciclos periódicos em `app.ts`, no padrão do Visulora (`setInterval` + `app.decorate` para o teste chamar na mão).

**Tech Stack:** Node 26 (`node --test`, type stripping), Fastify 5, postgres (postgres.js), embedded-postgres, Next.js 16 (static export), Tailwind v4, radix-ui, lucide-react, fontes Geist.

**Spec:** `docs/superpowers/specs/2026-11-27-automacao-tomadas-design.md`

## Global Constraints

- Projeto em `D:\MEUS APPS\Santa Carga - Super Ajudante`, git novo (sem o histórico do Visulora). Estrutura igual: `package.json` na raiz, `server/`, `web/`.
- Porta do servidor: **2222**, escutando só em **127.0.0.1** (`HOST` no `.env`, padrão `127.0.0.1`).
- Banco: PostgreSQL embutido com dados em `H:\Meu Drive\Santa Carga - Presidente Prudente\BANCO DADOS - SISTEMA\pgdata` (`PGDATA_DIR`), porta **5434** (`DB_PORTA`; o Visulora usa 5433). Bancos: `superajudante` e `superajudante_teste`.
- Cópias de segurança: `H:\Meu Drive\Santa Carga - Presidente Prudente\BANCO DADOS - SISTEMA\copias` (`BACKUP_DIR`).
- Tudo em português (textos, nomes de função, mensagens de erro, logs), como no Visulora. Fuso `America/Sao_Paulo`.
- Visual idêntico ao Visulora: copiar `globals.css`, `components/ui/*`, `moldura.tsx`, `layout.tsx` sem redesenhar. Só mudam nome, logo, menu e páginas.
- Nenhum segredo fora de `server/.env` (Tuya, Telegram, `SEGREDO`, `ADMIN_PASSWORD`). `.gitignore` igual ao do Visulora + `server/logs/`.
- Feriados padrão de um totem novo: `uf = 'SP'`, `cidade = 'Presidente Prudente'`, `cidade_ibge = 3541406`.
- Limites de alerta (do spec): offline ≥ 10 min, desligada ≥ 5 min, consumo < `limite_w` (padrão 5 W) ≥ 10 min; só após 10 min do início do horário; lembrete a cada 120 min; aviso 15 dias antes de `tuya_expira_em`.
- Reiniciar: desliga, espera **15 s**, religa.
- Leitura de estado (monitor): a cada **2 min**. Consumo guardado **90 dias**.
- Testes: `npm test` (raiz) roda `server/test/*.test.ts` com `node --test` contra `superajudante_teste`, nunca o principal. Tuya e Telegram falsos com `node:http`, como no teste de tomadas do Visulora.

## Review Focus

1. **Drive ainda não montado no boot** (`H:` some ou a pasta não existe): o servidor deve esperar e tentar de novo, sem criar banco vazio em outro lugar e sem `initdb` por cima. → teste em Task 2.
2. **Horário mudado com o totem desligado** (temporizador de religar da tomada já programado para o horário antigo): salvar o horário zera `tomada_alvo` para o ciclo mandar o estado e o temporizador novos. → teste em Task 4.
3. **Tuya fora do ar ou recusando** durante o monitor: não pode abrir alerta "offline" para todos os totens; só o alerta único "Tuya não responde" depois de 3 falhas seguidas. → teste em Task 6.
4. **Telegram falhando** (sem internet, token errado): o monitor continua e o aviso é reenviado no ciclo seguinte; nada se perde. → teste em Task 6.
5. **Horário que passa da meia-noite** (22:00–02:00) e **24 h** (00:00–00:00) em `ligadaDesde`, `segundosAteLigar` e `timersDoHorario`. → testes em Tasks 4 e 5.

---

### Task 1: Servidor base a partir do Visulora (totens, horários, tomadas, login, backup)

**Files:**
- Create (copiando do Visulora e enxugando): `package.json`, `.gitignore`, `server/package.json`, `server/.env.example`, `server/src/index.ts`, `server/src/app.ts`, `server/src/schema.sql`, `server/src/tomadas.ts`, `server/src/horarios.ts`, `server/src/backup.ts`, `server/src/restaurar.ts`, `server/src/db-dev.ts`, `server/test/api.test.ts`
- Copy: `BUGS.md` → `docs/LICOES-VISULORA.md` só com as seções "Painel web", os bugs de tomada/horário e "Ambiente / ferramentas (Windows)".

**Interfaces:**
- Produces (API, todas sob `/api/admin`, com o login do Visulora):
  - `GET /totens` → `{ id, nome, local, horarios, uf, cidade, cidade_ibge, tomada_id, limite_w, problema, problema_desde, tomada: EstadoTomada | null, fora_do_horario: boolean }[]`
  - `POST /totens` `{ nome, local? }` → `{ id }`; `PUT /totens/:id` `{ nome, local?, limite_w? }`; `DELETE /totens/:id`
  - `PUT /totens/:id/horarios`, `GET /tomadas`, `PUT|GET|POST /totens/:id/tomada`, `GET /feriados`, `/administradores` (CRUD) — mesmos corpos e respostas do Visulora (`/telas/...` → `/totens/...`).
- Produces (banco): tabela `totens` (sem `codigo`, `token`, `pareada`, `rotacao`, `som`, `ultimo_contato`, `versao_app`), com:
  `id serial pk, nome text not null, local text, tomada_id text unique, horarios jsonb, uf text default 'SP', cidade text default 'Presidente Prudente', cidade_ibge int default 3541406, tomada_alvo boolean, tomada_pedido jsonb, tomada_conferida boolean not null default false, limite_w real not null default 5, problema text, problema_desde timestamptz, timers_em timestamptz, timers_erro text, criado_em timestamptz not null default now()`.
  `tomada_eventos` igual ao do Visulora com `totem_id int references totens(id) on delete set null` no lugar de `tela_id`. `feriados`, `feriados_buscas`, `administradores` iguais.
- Produces: `backup.ts` → `TABELAS = ['totens', 'administradores', 'tomada_eventos']` (tasks seguintes acrescentam as suas).

- [ ] **Step 1: Copiar e enxugar.** Do `app.ts` ficam só: setup, `LogsEmPortugues`, backup, feriados, ciclo `seguirHorarios`/`copiarHistoricoTomadas`, `setErrorHandler`, login, rotas de totens/horários/tomadas/feriados/administradores, `fstatic` do painel. Saem notícias, futebol, mercado, player, mídias, anunciantes, uploads, estatísticas, relatório de exibições e `multipart`. `baixar()` (de `noticias.ts`) passa para `horarios.ts`. `server/package.json` sem `@fastify/multipart`, `@tensorflow/tfjs`, `nsfwjs`, `satori`, `sharp`, `@fontsource/inter`. `index.ts`: `port: Number(process.env.PORT ?? 2222), host: process.env.HOST ?? '127.0.0.1'`. `.env.example` com `PORT=2222`, `HOST=127.0.0.1`, `DB_EMBUTIDO=1`, `DB_PORTA=5434`, `PGDATA_DIR`, `BACKUP_DIR`, `DATABASE_URL=postgres://postgres:postgres@localhost:5434/superajudante`, Tuya, e (para as próximas tasks) `TELEGRAM_TOKEN=`, `TELEGRAM_CHAT_ID=`, `PAINEL_URL=`. Sem `PROXY` e sem `UPLOAD_DIR`.

- [ ] **Step 2: Adaptar os testes** do Visulora que continuam valendo: login + "Manter conectado"; `administradores: o primeiro cadastrado desativa a senha do .env` (sem a parte de clientes); `horário de funcionamento: dias, madrugada e feriado`; `cópia de segurança: grava, restaura num banco vazio e continua os ids`; `tomadas: horário liga e desliga, painel, tomada offline e histórico da Tuya` — trocando o parear por `POST /api/admin/totens`. Acrescentar ao teste de totens: `POST /totens {nome:'Academia Atletic'}` devolve um totem com `uf 'SP'`, `cidade_ibge 3541406`, `limite_w 5`.

- [ ] **Step 3: Rodar** `npm install` em `server/` e `npm test` na raiz (banco local em `server/.pgdata`, como no Visulora, com `PORTA = 5434` em `db-dev.ts`, até a Task 2). Expected: todos PASS.

- [ ] **Step 4: Commit** `git init`, `git add -A`, `git commit -m "Servidor base: totens, horários, tomadas, login e backup (do Visulora)"`.

### Task 2: Banco dentro do Google Drive

**Files:**
- Modify: `server/src/db-dev.ts`
- Test: `server/test/banco.test.ts`

**Interfaces:**
- Produces: `situacaoDaPasta(pgdata: string): 'pronta' | 'criar' | 'esperar'` — `'pronta'` se existe `pgdata/PG_VERSION`; `'criar'` se a pasta-mãe de `pgdata` existe e `pgdata` não existe (ou está vazia); `'esperar'` se a pasta-mãe não existe.
- Produces: `iniciarBancoDev()` lê `PGDATA_DIR` (obrigatório; erro claro se faltar) e `DB_PORTA` (padrão 5434); cria os bancos `superajudante` e `superajudante_teste`.

- [ ] **Step 1: Teste** `situacaoDaPasta` com pastas temporárias: mãe inexistente → `'esperar'`; mãe existe e `pgdata` não → `'criar'`; `pgdata` vazia → `'criar'`; com `PG_VERSION` → `'pronta'`; `pgdata` com arquivos mas sem `PG_VERSION` → lança erro "pasta do banco com arquivos estranhos" (nunca inicializa por cima).
- [ ] **Step 2: Rodar** `node --test server/test/banco.test.ts` → FAIL (função não existe).
- [ ] **Step 3: Implementar.** Em `iniciarBancoDev`, enquanto `'esperar'`: `console.warn('Google Drive ainda não está disponível em <pasta>. Tentando de novo em 10 s.')` e espera 10 s (sem limite). `'criar'` → `initialise()`; `'pronta'` → só `start()`. `encerrarPostgresOrfao` continua filtrando pela pasta `node_modules/@embedded-postgres` deste projeto.
- [ ] **Step 4: Rodar** o teste → PASS. Rodar `npm run dev` com `PGDATA_DIR` real do Drive: a pasta `pgdata` aparece no Drive, a API sobe em `http://127.0.0.1:2222`. Ctrl+C desliga o banco.
- [ ] **Step 5: Commit** "Banco de dados na pasta do Google Drive, esperando o Drive montar".

### Task 3: Painel base com o visual do Visulora

**Files:**
- Create (cópia fiel): `web/package.json`, `web/next.config.ts` (API em `http://localhost:2222`), `web/tsconfig.json`, `web/postcss.config.mjs`, `web/components.json`, `web/app/layout.tsx`, `web/app/globals.css`, `web/app/moldura.tsx`, `web/app/login/page.tsx`, `web/app/administradores/page.tsx`, `web/components/ui/*`, `web/lib/api.ts`, `web/lib/utils.ts`, `web/lib/rolagem.ts`
- Create: `web/public/logo.png`, `web/app/icon.png`, `web/app/apple-icon.png` a partir de `H:\Meu Drive\Santa Carga - Presidente Prudente\Imagens\Icone.png`

**Interfaces:**
- Produces: `MENU` da moldura:
  `Principal (/) · Operação: Totens (/totens), Relatórios (/relatorios) · Sistema: Administradores (/administradores), Configurações (/configuracoes)`; ícones lucide `LayoutDashboard`, `MonitorPlay`, `FileChartColumn`, `ShieldCheck`, `Settings`.
- Produces: nome "Super Ajudante" na moldura, subtítulo "Santa Carga Prudente"; título da aba "Super Ajudante"; login "Entrar no Super Ajudante".

- [ ] **Step 1: Copiar** os arquivos. Não alterar classes, cores, raios, fontes ou o fundo pontilhado.
- [ ] **Step 2: Trocar** nome, logo e `MENU`. Páginas ainda inexistentes podem ficar como `page.tsx` com o título só até as próximas tasks.
- [ ] **Step 3: Verificar** `npm install && npm run build` em `web/` → sem erro; `npm run dev` na raiz e abrir `http://127.0.0.1:2222`: login, moldura, tema escuro e Administradores iguais ao Visulora (comparar lado a lado com `http://localhost:3333` se ele estiver rodando).
- [ ] **Step 4: Commit** "Painel base com o visual do Visulora".

### Task 4: Horário seguido pela tomada sem PC e sem internet (temporizador e timers na nuvem)

**Files:**
- Modify: `server/src/horarios.ts`, `server/src/tomadas.ts`, `server/src/app.ts`
- Test: `server/test/api.test.ts` (teste de tomadas), `server/test/horarios.test.ts`

**Interfaces:**
- Produces `horarios.ts`:
  - `segundosAteLigar(h: Horarios | null, feriados: Set<string>, agora = Date.now()): number | null` — segundos até `ligada()` virar `true`, procurando 24 h à frente de minuto em minuto; `null` se não liga nesse período ou se já está ligada.
  - `ligadaDesde(h: Horarios | null, feriados: Set<string>, agora = Date.now()): number | null` — início (ms) do período ligado atual, procurando até 24 h para trás; `null` fora do horário; `h === null` → `agora - 864e5`.
  - `timersDoHorario(h: Horarios | null): { hora: string; loops: string; ligar: boolean }[]` — um item por (hora, ligar), `loops` com 7 caracteres domingo→sábado (`'0111110'`). Intervalo que passa da meia-noite desliga no dia seguinte. Liga e desliga na mesma hora do mesmo dia se anulam. `null` → `[]`.
- Produces `tomadas.ts`:
  - `comandar(id, ligar, temporizadorSeg?: number | null)` — agora manda `countdown_1` também ao **desligar** (o religar da próxima abertura, até 86400).
  - `gravarTimers(id: string, h: Horarios | null): Promise<void>` — apaga os timers da tomada com `alias_name === 'superajudante'` e cria os de `timersDoHorario(h)` (`timezone_id: 'America/Sao_Paulo'`, `functions: [{ code: 'switch_1', value: ligar }]`). Endpoints: `GET /v2.0/cloud/timer/device/{id}`, `POST /v2.0/cloud/timer/device/{id}`, `DELETE /v2.0/cloud/timer/device/{id}/batch?timer_ids=…` — a confirmar na Task 10.
  - `EstadoTomada` ganha `retorno: string | null` (código `relay_status`); `definirRetorno(id, valor: string)`.
- Produces API: `POST /totens/:id/reiniciar` → `{ ok: true }`; `PUT /totens/:id/retorno` `{ valor }`. `GET /totens/:id/tomada` passa a trazer `retorno`, `timers_em`, `timers_erro`.

- [ ] **Step 1: Testes puros** em `horarios.test.ts` (2026-11-09 é segunda; `em = (s) => Date.parse(s + '-03:00')`):
  - `segundosAteLigar(seg 08:00–12:00, ∅, em('2026-11-09T07:59:00')) === 60`; às 13:00 de segunda → `null` (próxima abertura > 24 h); `22:00–02:00` todo dia às 03:00 → `19 * 3600`.
  - `ligadaDesde(seg 08:00–12:00, ∅, em('2026-11-09T09:30:00')) === em('2026-11-09T08:00:00')`; às 12:30 → `null`; `22:00–02:00` às 01:00 de terça → `em('2026-11-09T22:00:00')`.
  - `timersDoHorario({ dias: so(1, [['08:00','12:00'], ['12:00','18:00']]), feriado: null })` deep-equals `[{hora:'08:00',loops:'0100000',ligar:true},{hora:'18:00',loops:'0100000',ligar:false}]`; sexta `22:00–02:00` → liga `'0000010'` 22:00, desliga `'0000001'` 02:00; semana toda `00:00–00:00` → `[]`; seg–sex `06:00–22:00` → dois itens com `loops '0111110'`.
- [ ] **Step 2: Testes de API** no teste de tomadas (Tuya falsa ganha as rotas de timers e `relay_status`):
  - desligar pelo horário com abertura em 10 h manda `{ switch_1: false, countdown_1: 36000 }` (ajustar a asserção antiga `countdown_1: 0`);
  - salvar horário com a tomada desligada e `tomada_alvo = false` zera `tomada_alvo`, e o próximo `seguirHorarios()` manda o comando de novo com o temporizador novo;
  - `PUT /totens/:id/horarios` chama `gravarTimers` (a Tuya falsa recebe 1 DELETE dos timers `superajudante` antigos e os POSTs esperados); Tuya recusando timers → resposta 200 e `timers_erro` preenchido;
  - `POST /totens/:id/reiniciar` manda `{ switch_1: false, countdown_1: 15 }`, e um `seguirHorarios()` antes de 15 s **não** manda ligar; com o pedido "envelhecido" (desde no passado) manda `{ switch_1: true, … }`; eventos `['painel', false]` e `['painel', true]` com `quem`.
- [ ] **Step 3: Rodar** → FAIL.
- [ ] **Step 4: Implementar.** `enviarPedido`: temporizador = ligar ? (`ligada` ? `segundosAteDesligar` : `null`) : `segundosAteLigar`. Reiniciar: `comandar(tomada, false, 15)`, grava `tomada_pedido = { ligar: true, origem: 'painel', quem, desde: Date.now() + 15_000, aceito_em: null }` e `tomada_conferida = false`, e `setTimeout` de 15 s chama `enviarPedido`. O ciclo ignora pedido com `desde > Date.now()`. Os `setTimeout` de reinício pendentes são cancelados no `onClose` do app. `PUT /horarios` grava `tomada_alvo = null` e depois `gravarTimers` (erro vai para `timers_erro`, sucesso grava `timers_em = now()` e limpa o erro). Ao ligar uma tomada a um totem (`PUT /tomada`), também `gravarTimers`.
- [ ] **Step 5: Rodar** `npm test` → PASS.
- [ ] **Step 6: Commit** "Tomada segue o horário sem o PC (timers na Tuya) e sem internet (temporizador); botão Reiniciar".

### Task 5: Páginas Totens e Totem

**Files:**
- Create: `web/app/totens/page.tsx` (a partir de `telas/page.tsx`), `web/app/totens/totem/page.tsx` (a partir de `telas/ordem/page.tsx`, abre com `?id=`)
- Copy/Modify: `web/components/tomada-tela.tsx` → `web/components/tomada-totem.tsx`; `web/components/horario-tela.tsx` → `web/components/horario-totem.tsx`

**Interfaces:**
- Consumes: rotas da Task 1 e 4.
- Produces: `TomadaTotem({ totemId, tomadaId, aoMudar })` com botões **Ligar**, **Desligar**, **Reiniciar** (com `confirmar('Reiniciar o totem? A TV e a box ficam 15 s sem energia.')`), seletor "Quando a energia voltar" (`relay_status`: Ligar / Desligada / Último estado) e a linha "Horário gravado na Tuya em dd/mm hh:mm" ou o `timers_erro` em vermelho.

- [ ] **Step 1: Lista de totens:** botão "Novo totem" (nome, local), cartões no estilo da lista de telas, com estado da tomada (W), selo "Fora do horário", e nenhum dado de player/anúncio.
- [ ] **Step 2: Página do totem:** cabeçalho com nome/local (editar, excluir), `TomadaTotem`, botão do relógio abrindo `HorarioTotem`, campo "Limite de consumo (W)". Mensagens de sucesso: "Horário salvo. A tomada segue o novo horário em até 1 minuto." e "Tomada escolhida. Em até 1 minuto ela segue o horário deste totem."
- [ ] **Step 3: Verificar** `npm run build` sem erro; no navegador (celular 375 px e desktop), com a Tuya falsa ou real: criar totem, escolher tomada, salvar horário, Ligar/Desligar/Reiniciar. Conferir os bugs de celular do `LICOES-VISULORA.md` (Bugs 22, 23, 25, 56).
- [ ] **Step 4: Commit** "Páginas de totens com tomada, horário e reinício".

### Task 6: Monitor de estado e alertas no Telegram

**Files:**
- Create: `server/src/alertas.ts`, `server/src/telegram.ts`
- Modify: `server/src/app.ts`, `server/src/schema.sql`, `server/src/backup.ts` (`TABELAS` + `estado_eventos`, `consumo`, `alertas`, `config`)
- Test: `server/test/alertas.test.ts`, `server/test/api.test.ts` (novo teste "monitor")

**Interfaces:**
- Produces `schema.sql`:
  `estado_eventos (id bigserial pk, totem_id int references totens(id) on delete cascade, em timestamptz not null, online boolean not null, ligada boolean, no_ar boolean not null)`;
  `consumo (totem_id int references totens(id) on delete cascade, em timestamptz not null, potencia_w real not null, primary key (totem_id, em))`;
  `alertas (id serial pk, totem_id int references totens(id) on delete cascade, tipo text not null check (tipo in ('offline','desligada','sem_consumo')), aberto_em timestamptz not null default now(), fechado_em timestamptz, avisado_em timestamptz)`;
  `config (chave text primary key, valor jsonb not null)`.
- Produces `alertas.ts`:
  - `type Problema = 'offline' | 'desligada' | 'sem_consumo'`
  - `problemaDa(l: { online: boolean; ligada: boolean | null; potencia_w: number | null }, limiteW: number): Problema | null` — `!online` → offline; `ligada === false` → desligada; `ligada && potencia_w !== null && potencia_w < limiteW` → sem_consumo.
  - `LIMIAR_MIN = { offline: 10, desligada: 5, sem_consumo: 10 }`, `TOLERANCIA_ABRIR_MIN = 10`, `LEMBRETE_MIN = 120`
  - `decidirAlerta(a: { problema: Problema | null; problemaDesde: number | null; horarioDesde: number | null; aberto: { tipo: Problema; avisadoEm: number | null } | null; agora: number }): 'abrir' | 'lembrar' | 'fechar' | 'fechar_sem_aviso' | null`
  - `mensagem(acao: 'abrir' | 'lembrar' | 'fechar', t: { nome: string; id: number; faixa: string }, tipo: Problema, minutos: number, painelUrl: string): string`
- Produces `telegram.ts`: `telegramConfigurado(): boolean` (`TELEGRAM_TOKEN` e `TELEGRAM_CHAT_ID`); `enviarTelegram(texto: string): Promise<void>` → `POST ${TELEGRAM_URL ?? 'https://api.telegram.org'}/bot${TELEGRAM_TOKEN}/sendMessage` com `{ chat_id, text, disable_web_page_preview: true }`; lança erro se `!ok`.
- Produces: `app.monitorar(agora = Date.now())` (decorado; o teste passa o relógio), ciclo a cada 2 min.

- [ ] **Step 1: Testes puros** (`alertas.test.ts`), com `agora = 1_000_000_000_000` e `min = 60_000`:
  - `problemaDa`: offline; `ligada:false` → desligada; 3 W com limite 5 → sem_consumo; 62 W → null; `potencia_w: null` ligada → null.
  - `decidirAlerta`: offline há 9 min → null; há 10 min com horário aberto há 30 min → `'abrir'`; offline há 30 min mas horário abriu há 5 min → null; desligada há 5 min → `'abrir'`; aberto mesmo tipo avisado há 119 min → null, 120 min → `'lembrar'`; aberto com `avisadoEm: null` → `'lembrar'`; aberto e problema null → `'fechar'`; aberto e fora do horário → `'fechar_sem_aviso'`; aberto offline e agora desligada há 5 min → `'abrir'`.
  - `mensagem('abrir', { nome: 'Churrascaria Guaíba', id: 4, faixa: '11:00–23:00' }, 'offline', 10, 'https://pc.ts.net')` ===
    `'⚠ Churrascaria Guaíba — tomada OFFLINE há 10 min\nDeveria estar ligada (11:00–23:00). Provável: sem energia ou sem Wi‑Fi no local.\nAbrir painel: https://pc.ts.net/totens/totem/?id=4'`.
    Segunda linha por tipo: desligada → `'Tomada online e DESLIGADA. Alguém desligou no botão ou no app?'` (primeira linha "tomada DESLIGADA há N min"); sem_consumo → `'Tomada ligada, mas a TV não está puxando energia (abaixo de 5 W).'` (primeira linha "TV SEM CONSUMO há N min"). `'lembrar'` = `'⏰ Continua: '` + a mensagem de abrir. `'fechar'` → `'✅ Churrascaria Guaíba voltou ao normal (problema durou 10 min)\nAbrir painel: …'`.
- [ ] **Step 2: Teste de API "monitor"** com Tuya e Telegram falsos (`TELEGRAM_URL` → servidor local que guarda as mensagens). Para controlar o tempo, `monitorar(agora?: number)` aceita o relógio:
  - totem sempre ligado, tomada offline: 1º ciclo grava `problema='offline'` e nenhuma mensagem; ciclo com `agora + 10 min` → 1 mensagem "OFFLINE"; mesmo ciclo de novo → nada; `+130 min` → "⏰ Continua"; tomada volta → "✅ … voltou ao normal".
  - `estado_eventos` só ganha linha quando `online`, `ligada` ou `no_ar` mudam; `consumo` ganha uma linha por ciclo com W.
  - Telegram respondendo 500: o alerta fica aberto com `avisado_em` nulo e a mensagem sai no ciclo seguinte quando ele volta.
  - Tuya respondendo erro em 3 ciclos seguidos: nenhum alerta de totem, 1 mensagem `'⚠ A Tuya não está respondendo há 3 leituras seguidas. As tomadas continuam seguindo o horário gravado nelas, mas o painel e os alertas estão parados.'`; ao voltar, `'✅ A Tuya voltou a responder.'`.
  - `config.tuya_expira_em` em 10 dias: 1 mensagem por dia `'🔑 A conta de desenvolvedor da Tuya vence em 10 dias (dd/mm/aaaa). Peça a extensão em platform.tuya.com.'`.
  - Totem sem tomada é ignorado; consumo com mais de 90 dias é apagado.
- [ ] **Step 3: Rodar** → FAIL.
- [ ] **Step 4: Implementar** `alertas.ts`, `telegram.ts` e `monitorar(agora = Date.now())` em `app.ts`. `horarioDesde` vem de `ligadaDesde` com os feriados do totem; `faixa` = intervalo do dia que contém `agora` (`'HH:MM–HH:MM'`, ou `'24 h'` sem horário). Tuya falhando: conta falhas em memória e não avalia nenhum totem. Mensagens só se `telegramConfigurado()`; sem Telegram, os alertas ainda ficam no banco.
- [ ] **Step 5: Rodar** `npm test` → PASS.
- [ ] **Step 6: Commit** "Monitor das tomadas e alertas no Telegram".

### Task 7: Relatório mensal

**Files:**
- Create: `server/src/relatorio.ts`, `web/app/relatorios/page.tsx` (no estilo de `relatorios/page.tsx` do Visulora, com Imprimir → PDF)
- Modify: `server/src/app.ts`
- Test: `server/test/relatorio.test.ts`, `server/test/api.test.ts`

**Interfaces:**
- Produces `relatorio.ts`:
  - `resumoDoPeriodo(eventos: { em: number; no_ar: boolean }[], h: Horarios | null, feriados: Set<string>, inicio: number, fim: number): { minutosHorario: number; minutosNoAr: number; minutosSemDados: number }` — minuto a minuto; minuto conta se `ligada(h, feriados, t)`; estado = último evento com `em <= t`; sem evento anterior → `minutosSemDados` (fora das outras contas).
  - `kwhDoPeriodo(leituras: { em: number; w: number }[], inicio: number, fim: number): number` — soma `w × min(próxima.em − em, 5 min)` em kWh.
- Produces API: `GET /relatorio?mes=AAAA-MM` → `{ totem_id, nome, percentual (0–100, 1 casa), horas_no_ar, horas_horario, horas_sem_dados, kwh }[]`. A consulta inclui o último `estado_eventos` antes do início do mês.

- [ ] **Step 1: Testes puros:** horário seg 08:00–12:00, segunda 2026-11-09, eventos `[{08:00 no_ar}, {09:00 fora}, {10:00 no_ar}]` → `{ minutosHorario: 240, minutosNoAr: 180, minutosSemDados: 0 }`; sem eventos → `minutosSemDados: 240`, `minutosHorario: 0`; segunda feriado com `feriado: []` → `minutosHorario: 0`. `kwhDoPeriodo([{0,100W},{2min,100W},{1h,100W}])` = 100 W × (2 + 5) min = `0.011667` kWh (±1e-6).
- [ ] **Step 2: Rodar** → FAIL; **implementar**; **rodar** → PASS. Teste de API de `/relatorio?mes=2026-11` com 1 totem e eventos gravados.
- [ ] **Step 3: Página:** seletor de mês (o `DateInput`/`Segmented` do Visulora), tabela Totem · % no ar · Horas no ar · Horas de funcionamento · kWh, nota "Sem dados: horas em que o sistema estava desligado", botão Imprimir. Conferir PDF claro (Bug 43).
- [ ] **Step 4: Commit** "Relatório mensal de tempo no ar e consumo".

### Task 8: Principal e detalhes do totem (cards, consumo, alertas)

**Files:**
- Modify: `web/app/page.tsx`, `web/app/totens/totem/page.tsx`, `web/components/ui/analytics-bento.tsx` (exportar o gráfico de linha que o `RevenueChart` usa, sem mudar o visual), `server/src/app.ts`
- Test: `server/test/api.test.ts`

**Interfaces:**
- Produces API: `GET /resumo` → `{ no_ar: number; com_problema: number; fora_do_horario: number; sem_tomada: number; kwh_mes: number }`; `GET /totens/:id/consumo?dia=AAAA-MM-DD` → `{ em: string; potencia_w: number }[]`; `GET /totens/:id/alertas` → últimos 20 `{ tipo, aberto_em, fechado_em }`.
- Consumes: `kwhDoPeriodo(leituras, inicio, fim)` de `server/src/relatorio.ts` (Task 7).

- [ ] **Step 1: Teste de API** para `/resumo` (2 totens: um ok dentro do horário, um com `problema='offline'`) → `{ no_ar: 1, com_problema: 1, fora_do_horario: 0, sem_tomada: 0, kwh_mes: … }`, e `/totens/:id/consumo` filtrando o dia pelo fuso de Brasília.
- [ ] **Step 2: Rodar** → FAIL; **implementar**; **rodar** → PASS.
- [ ] **Step 3: Principal:** linha de `Resumo` (o componente da página do Visulora) com "No ar", "Com problema", "Fora do horário", "kWh no mês"; abaixo, a lista de totens com problema primeiro (vermelho), depois ok (verde), depois fora do horário (cinza), com "desde HH:MM" e botões Ligar/Desligar/Reiniciar. Atualiza sozinha a cada 30 s.
- [ ] **Step 4: Totem:** gráfico de consumo do dia (com setas de dia anterior/seguinte) no estilo do `analytics-bento`; lista "Alertas recentes".
- [ ] **Step 5: Verificar** `npm run build` e conferir no navegador em 375 px e desktop, claro e escuro.
- [ ] **Step 6: Commit** "Principal com resumo dos totens; consumo e alertas na página do totem".

### Task 9: Configurações, início automático, Tailscale e README

**Files:**
- Create: `web/app/configuracoes/page.tsx`, `instalar-inicio.ps1`, `README.md`
- Modify: `server/src/app.ts`
- Test: `server/test/api.test.ts`

**Interfaces:**
- Produces API: `GET /config` → `{ tuya: boolean; telegram: boolean; tuya_expira_em: string | null }`; `PUT /config` `{ tuya_expira_em: 'AAAA-MM-DD' | null }`; `POST /config/telegram-teste` → envia `'✅ Teste do Super Ajudante: os alertas chegam aqui.'`, 503 `'Telegram não configurado: falta TELEGRAM_TOKEN e TELEGRAM_CHAT_ID no .env do servidor.'` sem as chaves.

- [ ] **Step 1: Teste de API** das três rotas (incluindo o 503) → FAIL; **implementar** → PASS.
- [ ] **Step 2: Página Configurações:** data de vencimento da conta Tuya, situação Tuya/Telegram (configurado ou não), botão "Enviar mensagem de teste", botão "Importar tomadas da conta" (lista `GET /tomadas` mostrando as livres).
- [ ] **Step 3: `instalar-inicio.ps1`:** registra no Agendador de Tarefas a tarefa "Super Ajudante" ao fazer logon do usuário (o Google Drive só monta depois do logon), rodando `npm start` na raiz com saída em `server\logs\servidor.log`, reiniciando se cair. Rodar e conferir com `Get-ScheduledTask "Super Ajudante"`.
- [ ] **Step 4: README** (curto, no tom do Visulora): instalar; `.env`; primeiro login e administradores (os três); Google Drive (pasta "Disponível off-line", **nunca** rodar em dois PCs ao mesmo tempo, restaurar de `copias`); Tuya (projeto Western America, Link App Account do Smart Life, re-parear tomadas do EKAZA no Smart Life); bot do Telegram (@BotFather, grupo, `TELEGRAM_CHAT_ID`); `tailscale serve --bg 2222` e `PAINEL_URL`; app Tailscale nos celulares.
- [ ] **Step 5: Verificar** com o build de produção: `npm run build` + `npm start`, `tailscale serve --bg 2222`, abrir o endereço `https://<pc>.<tailnet>.ts.net` num celular dentro da Tailscale.
- [ ] **Step 6: Commit** "Configurações, início automático com o Windows, Tailscale e README".

### Task 10: Conferência com a tomada real (depende do usuário re-parear uma tomada no Smart Life)

**Files:**
- Modify (só se o teste real mostrar diferença): `server/src/tomadas.ts`, `README.md`, `docs/LICOES-VISULORA.md` → anotar resultados em `BUGS.md` novo

- [ ] **Step 1:** Com `TUYA_ID/TUYA_SEGREDO` reais, `GET /v1.0/devices/{id}/functions` da tomada: anotar os códigos (`switch_1`, `countdown_1`, `relay_status`, `cur_power`, algum de horário local como `cycle_time`).
- [ ] **Step 2:** Timers na nuvem: salvar um horário no painel e conferir no app Smart Life (aba de agendamento da tomada) se os timers aparecem. Se os endpoints diferirem, ajustar `gravarTimers` e o teste.
- [ ] **Step 3:** Temporizador religando: desligar pelo painel fora do horário com abertura em 3 min e conferir se a tomada liga sozinha. Depois repetir **sem internet no roteador**.
- [ ] **Step 4:** PC desligado: parar o servidor, esperar uma virada de horário e conferir se a tomada obedece (timers da nuvem).
- [ ] **Step 5:** Consumo: anotar W com a TV ligada e com a TV em espera; ajustar `limite_w` padrão se 5 W não separar os dois.
- [ ] **Step 6:** Registrar resultados em `BUGS.md` ("Ainda não verificado" / "Verificado") e commit "Conferência com a tomada real".
