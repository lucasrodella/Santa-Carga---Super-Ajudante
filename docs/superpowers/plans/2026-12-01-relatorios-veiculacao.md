# Relatórios de veiculação: plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar a página Relatórios (consumo das tomadas) por relatórios de veiculação montados com os PDFs da Santa Carga enviados no painel, com uma página por cliente, imagens guardadas e o prompt do Google Flow pronto.

**Architecture:** O servidor (Fastify + `node:sqlite`) lê o PDF com `pdfjs-dist` em `server/src/veiculacao.ts`, grava as exibições por dia, totem e campanha, e guarda as imagens em `<pasta do banco>/imagens/`. O prompt é montado por uma função pura em `server/src/prompt.ts`. O painel (Next.js estático) ganha a nova página Relatórios, a página do cliente e a seção de imagens gerais em Configurações.

**Tech Stack:** Node 26 (TS sem build), Fastify 5, `node:sqlite` via `server/src/banco.ts`, `pdfjs-dist` (nova), Next.js 16 + Tailwind 4, componentes de `web/components/ui`.

**Spec:** `docs/superpowers/specs/2026-12-01-relatorios-veiculacao-design.md`

## Global Constraints

- Todo texto de tela e de erro em pt-BR. Toda página funciona em 375 px de largura.
- Arquivos que já são CRLF continuam CRLF (`app.ts`, `api.test.ts`, `page.tsx`, componentes): editar com a ferramenta Edit, nunca `sed`.
- PDFs e imagens de clientes **nunca vão para o git** (`.gitignore`): os testes usam PDFs falsos gerados no próprio teste.
- Nunca abrir o servidor de verdade (porta 2222): o usuário abre com `npm run dev`. Testes: `cd server && timeout 110 npm test` (a suíte inteira; um teste sozinho falha porque o esquema nasce nos testes de antes).
- Só administradores logados (rotas dentro de `/api/admin`). PDF até 10 MB; imagens PNG, JPEG ou WebP até 10 MB.
- Números do painel e do prompt saem sempre do PDF: o servidor lê o PDF de novo ao gravar; o total lido tem que bater com o "Total de Exibições".
- Commit no `main` e `git push` depois de cada commit. Mensagens em pt-BR terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Dia que começa no fim de uma página e continua na seguinte (data numa página, linhas na outra): as linhas entram no dia certo.
2. Mesmo PDF enviado duas vezes, e PDF de meio de mês seguido do mês inteiro: sem dobrar exibições; os dias fora do período novo não são apagados.
3. Terminal desconhecido sem escolha ao gravar: recusado (400), nunca somado em outro totem.
4. Nome do cliente com aspas, acentos e `–` no prompt e no nome do arquivo baixado.
5. Cliente renomeado continua recebendo os PDFs das campanhas dele (ligação pelo ID da campanha).

---

## Arquivos

- Criar: `server/src/veiculacao.ts` (leitura do PDF), `server/src/prompt.ts` (texto do prompt), `server/test/veiculacao.test.ts`, `server/test/pdf-falso.ts` (gera PDF de teste), `web/components/envio-pdfs.tsx`, `web/components/imagens.tsx`, `web/app/relatorios/cliente/page.tsx`.
- Modificar: `server/src/schema.sql`, `server/src/app.ts`, `server/src/backup.ts` (`TABELAS`), `server/test/api.test.ts`, `server/package.json`, `web/app/relatorios/page.tsx` (reescrita), `web/app/configuracoes/page.tsx`, `web/lib/api.ts` (baixar arquivo com token), `README.md`.
- Apagar: `server/src/relatorio.ts`, `server/test/relatorio.test.ts`, a rota `GET /admin/relatorio` e o teste "relatório do mês".

---

### Task 1: Ler o PDF de inserções

**Files:** Create `server/src/veiculacao.ts`, `server/test/pdf-falso.ts`, `server/test/veiculacao.test.ts`; Modify `server/package.json`.

**Interfaces — Produces:**
```ts
export type LinhaLida = { dia: string /* AAAA-MM-DD */; terminal: string /* '0648/02' */; nome: string /* 'Academia Atletic' */; quantidade: number };
export type RelatorioLido = { campanha: { id: string; nome: string; tipo: string }; inicio: string; fim: string /* AAAA-MM-DD */; emissao: string | null; total: number; linhas: LinhaLida[] };
export async function lerRelatorioPdf(dados: Uint8Array): Promise<RelatorioLido>; // erro com statusCode 422 e mensagem pt-BR
export function clienteDaCampanha(nome: string): string; // texto antes do primeiro ' - ', sem espaços nas pontas
// test/pdf-falso.ts
export function pdfFalso(paginas: { x: number; y: number; texto: string }[][]): Uint8Array; // PDF 1.4 válido, fonte Helvetica, um texto por item
```

- [ ] **Step 1:** `cd server && npm i pdfjs-dist` (usar `pdfjs-dist/legacy/build/pdf.mjs` no Node, sem worker: `getDocument({ data, useWorkerFetch: false, isEvalSupported: false, disableFontFace: true })`).
- [ ] **Step 2: Testes que falham** em `test/veiculacao.test.ts`, todos com PDFs de `pdfFalso` que copiam o layout real (cabeçalho com `Emissão:`, `Período: 01/10/2026 até 31/10/2026`, `Campanha:`, linha `ID Campanha / Tipo / Nome Campanha` com GUID, `video/mp4` e nome; por dia a data numa linha e linhas `1  192.168.40.254  FQ - 0648/02 - Academia Atletic  124` com o número em x maior; `Subtotal:`; `Total de Exibições: N`):
  - `lerRelatorioPdf: lê campanha, período, emissão e uma linha por dia e terminal` — 2 dias, 3 terminais; espera `campanha = { id: '80342D80-2DBC-40B4-9C9A-19430B77724F', nome: 'Loja Teste - Anúncio', tipo: 'video/mp4' }`, `inicio '2026-10-01'`, `fim '2026-10-31'`, `total` = soma, `linhas[0] = { dia: '2026-10-01', terminal: '0648/01', nome: 'Faculdade Toledo', quantidade: 103 }`.
  - `dia que continua na página seguinte` — a data `14/10/2026` é o último texto da página 1 e as linhas dela abrem a página 2: as linhas saem com `dia: '2026-10-14'`.
  - `total que não bate` — `Total de Exibições` diferente da soma: rejeita com `/não bate/`.
  - `PDF de outro modelo` — PDF sem `Relatório de Inserções Analítico`: rejeita com `/não é um Relatório de Inserções/`.
  - `clienteDaCampanha` — `'Bongos - Anúncio'` → `'Bongos'`; `'Faculdade Toledo - Parceiro - Video 1 - 06/2026'` → `'Faculdade Toledo'`; `'Sem traço'` → `'Sem traço'`.
- [ ] **Step 3:** `cd server && timeout 110 npm test` — Expected: os novos testes falham (módulo não existe).
- [ ] **Step 4: Implementar.** Juntar os textos de cada página em linhas pela posição (y arredondado, tolerância de 2 pt; dentro da linha, por x) e varrer todas as páginas em ordem guardando o "dia atual" (a data pode estar numa página e as linhas na outra). Cabeçalho por expressão regular sobre o texto da página 1. Somar as linhas e comparar com o total.
- [ ] **Step 5:** `timeout 110 npm test` — Expected: tudo passa.
- [ ] **Step 6: Conferir nos PDFs reais (fora do git).** Script no scratchpad que roda `lerRelatorioPdf` em todos os `.pdf` de `H:\Meu Drive\Santa Carga - Presidente Prudente\Anunciantes` e `...\Parceiros` e imprime arquivo, campanha, período, total e erro. Expected: nenhum erro nos de 2026; total igual ao `Total de Exibições` (a função já recusa se não for). Erro em algum: corrigir a leitura e acrescentar o caso ao teste com PDF falso.
- [ ] **Step 7: Commit** `Leitura do PDF de inserções da Santa Carga`.

### Task 2: Banco e envio do PDF (ler e gravar)

**Files:** Modify `server/src/schema.sql`, `server/src/app.ts`, `server/src/backup.ts`, `server/test/api.test.ts`.

**Interfaces — Consumes:** `lerRelatorioPdf`, `clienteDaCampanha`. **Produces:**
- Tabelas `anunciantes (id, nome unique, criado_em)`, `campanhas (id text primary key, anunciante_id references anunciantes on delete cascade, nome, tipo)`, `exibicoes (campanha_id references campanhas on delete cascade, totem_id references totens, dia, quantidade, primary key (campanha_id, totem_id, dia))`, `importacoes (id, campanha_id, inicio, fim, emissao, total, arquivo, em, quem)`, `imagens (id, anunciante_id references anunciantes on delete cascade, tipo check in ('logo','mascote','referencia','outra'), nome, arquivo, criado_em)`; coluna `totens.terminal` (texto, índice único) criada em `app.ts` depois do schema, só se ainda não existir (`select 1 from pragma_table_info('totens') where name = 'terminal'`). As 5 tabelas entram em `TABELAS` (`backup.ts`).
- `POST /api/admin/veiculacao/ler` — corpo `application/pdf` (parser `parseAs: 'buffer'`, `bodyLimit` 10 MB, registrado no Fastify junto com `image/png|jpeg|webp`). Resposta: `{ campanha, inicio, fim, emissao, total, cliente: { id: number | null, nome: string }, ja_importado: boolean, terminais: { terminal, nome, quantidade, totem_id: number | null }[] }`. Cliente: o da campanha se ela já existe; senão o anunciante que já tem campanha com o mesmo `clienteDaCampanha`; senão o nome sugerido com `id: null`. Terminal: `totens.terminal`; senão totem com o mesmo nome (sem diferenciar maiúsculas e acentos); senão `null`.
- `POST /api/admin/veiculacao/gravar?escolhas=<json>&arquivo=<nome>` — mesmo corpo; `escolhas = { cliente: string; terminais: Record<string, number | 'novo'> }`. Lê o PDF de novo e, numa transação: cria o anunciante pelo nome se não existir (campanha já conhecida mantém o anunciante dela), cria/atualiza a campanha, liga os terminais (`'novo'` cria um totem com o nome do terminal e `terminal` preenchido; número grava `terminal` naquele totem), apaga as exibições da campanha entre `inicio` e `fim`, grava as novas, registra a importação com `quem` = nome do administrador. Terminal sem escolha e sem ligação: 400 `Escolha o totem do terminal 0648/03 (Academia LOBO).` Resposta `{ ok: true, anunciante_id, campanha_id, total }`.
- `DELETE /api/admin/totens/:id` responde 409 `Este totem tem exibições guardadas nos relatórios e não pode ser excluído.` quando há exibições.

- [ ] **Step 1: Teste que falha** `veiculação: ler, gravar, terminal novo, substituir e totem com exibições` em `api.test.ts` (PDFs de `pdfFalso`):
  - `ler` sem token → 401; PDF de outro modelo → 422.
  - Totem "Academia Atletic" já cadastrado: `ler` devolve o terminal `0648/02` com o `totem_id` dele e `0648/03` (Academia LOBO) com `null`; `cliente = { id: null, nome: 'Loja Teste' }`; `ja_importado: false`.
  - `gravar` sem escolha para `0648/03` → 400; com `'novo'` → 200; um totem "Academia LOBO" passa a existir com `terminal '0648/03'`.
  - `gravar` o mesmo PDF de novo → `select sum(quantidade) from exibicoes` igual ao total (não dobra); `ler` agora diz `ja_importado: true` e `cliente.id` preenchido.
  - PDF da mesma campanha de 01 a 15/10 com outros números, gravado depois: dias 16 a 31 continuam com os números antigos.
  - Campanha nova `Loja Teste - Anúncio 2` sugere o mesmo `cliente.id`.
  - `DELETE` do totem Academia Atletic → 409.
- [ ] **Step 2:** `timeout 110 npm test` — Expected: o novo teste falha (404 na rota); o teste de cópia de segurança falha se as tabelas não estiverem em `TABELAS`.
- [ ] **Step 3: Implementar** schema, coluna, parsers, as duas rotas e a trava do `DELETE`.
- [ ] **Step 4:** `timeout 110 npm test` — Expected: tudo passa.
- [ ] **Step 5: Commit** `Envio do PDF de inserções: ler, conferir e gravar`.

### Task 3: Consultas do relatório e fim do relatório de consumo

**Files:** Modify `server/src/app.ts`, `server/test/api.test.ts`; Delete `server/src/relatorio.ts`, `server/test/relatorio.test.ts`.

**Interfaces — Produces:**
- `GET /api/admin/veiculacao?mes=AAAA-MM` (mês validado como na rota antiga) → `{ total, dias: number /* dias com exibição */, por_dia: { dia, quantidade }[], clientes: { id, nome, total, por_totem: Record<number, number> }[] /* maior total primeiro */, totens: { id, nome, total, clientes: number }[] }`.
- `GET /api/admin/clientes` → `{ id, nome }[]` por nome. `PUT /api/admin/clientes/:id` `{ nome }` (1 a 100 caracteres; repetido → 409 `Já existe um cliente com esse nome.`).
- `GET /api/admin/clientes/:id?mes=AAAA-MM` → `{ id, nome, total, por_dia, por_totem: { totem_id, nome, quantidade }[] /* maior primeiro */, campanhas: { id, nome, total }[], historico: { mes, total }[] /* todos os meses com dados, mais antigo primeiro */, imagens: { id, tipo, nome }[] }`; 404 se não existe.

- [ ] **Step 1: Teste que falha** `veiculação: relatório do mês e página do cliente`: depois de gravar 2 PDFs falsos de clientes diferentes (um com 2 campanhas no mês), confere `total`, `por_dia` de um dia, a ordem e o `por_totem` dos clientes, `totens[].clientes`, o `historico` com 2 meses, a renomeação (`PUT` → o próximo `ler` da campanha dele devolve o nome novo) e o 409 de nome repetido.
- [ ] **Step 2:** `timeout 110 npm test` — Expected: falha (404).
- [ ] **Step 3: Implementar** as rotas; apagar `GET /admin/relatorio`, o `import` de `relatorio.ts`, `relatorio.ts`, `relatorio.test.ts` e o teste `relatório do mês`.
- [ ] **Step 4:** `timeout 110 npm test` — Expected: tudo passa.
- [ ] **Step 5: Commit** `Relatório de veiculação por mês e por cliente; sai o relatório de consumo`.

### Task 4: Imagens guardadas

**Files:** Modify `server/src/app.ts`, `server/test/api.test.ts`.

**Interfaces — Produces:**
- `POST /api/admin/imagens?tipo=logo|mascote|referencia|outra&nome=<texto>&anunciante_id=<id opcional>` — corpo `image/png|jpeg|webp`; grava o registro e o arquivo `path.join(path.dirname(sql.arquivo), 'imagens', `${id}.${ext}`)` (cria a pasta). `mascote` e `referencia` só sem `anunciante_id`; `logo` só com. Logo novo de um cliente substitui o anterior (apaga o registro e o arquivo velho). Resposta `{ id }`.
- `GET /api/admin/imagens` → imagens gerais `{ id, tipo, nome }[]`. `GET /api/admin/imagens/:id` → o arquivo com o `content-type` certo e `content-disposition: attachment; filename*=UTF-8''<nome codificado>.<ext>`. `DELETE /api/admin/imagens/:id` apaga registro e arquivo.

- [ ] **Step 1: Teste que falha** `imagens: enviar, baixar, trocar o logo e apagar`: PNG mínimo (8 bytes de assinatura + IHDR fixo no teste) como logo do cliente → arquivo existe na pasta `imagens` ao lado do banco de teste; `GET` devolve os mesmos bytes e `image/png`; segundo logo apaga o primeiro arquivo; `mascote` com `anunciante_id` → 400; `text/plain` → 415; `DELETE` some com o arquivo.
- [ ] **Step 2:** `timeout 110 npm test` — Expected: falha.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `timeout 110 npm test` — Expected: tudo passa.
- [ ] **Step 5: Commit** `Imagens dos clientes e gerais guardadas ao lado do banco`.

### Task 5: Prompt do Google Flow

**Files:** Create `server/src/prompt.ts`; Modify `server/src/app.ts`, `server/test/veiculacao.test.ts`, `server/test/api.test.ts`.

**Interfaces — Produces:**
```ts
export function promptDaImagem(d: { cliente: string; mes: string /* AAAA-MM */; totens: { nome: string; quantidade: number }[]; anexos: { tipo: string; nome: string }[] }): string;
```
- `GET /api/admin/clientes/:id/prompt?mes=AAAA-MM` → `{ prompt, anexos: { id, tipo, nome }[] }`, anexos na ordem: referência de estilo (geral), logo do cliente, mascote (geral), outras do cliente. Totens do mês somando todas as campanhas, maior primeiro.

- [ ] **Step 1: Teste que falha** `promptDaImagem` em `veiculacao.test.ts`, com `cliente 'Bongos Pet Company'`, `mes '2026-10'`, totens `[{ 'Faculdade Toledo', 2470 }, { 'Academia Atletic', 2943 }, { 'Churrascaria Guaíba', 2145 }]` e 3 anexos. O texto contém, exatamente: `"RELATÓRIO DE OUTUBRO – BONGOS PET COMPANY"`, `"OUTUBRO 2026"`, `"Academia Atletic – 2.943 EXIBIÇÕES"` antes de `"Faculdade Toledo – 2.470 EXIBIÇÕES"`, `"Total Geral: 7.558 EXIBIÇÕES"`, `nos 3 totens`, `4:3`, `Imagem 1` … `Imagem 3` com o papel de cada anexo, e o pedido para não mudar números nem nomes. Em `api.test.ts`: a rota devolve os anexos na ordem e 404 para cliente inexistente.
- [ ] **Step 2:** `timeout 110 npm test` — Expected: falha.
- [ ] **Step 3: Implementar** o texto em pt-BR (estilo da imagem de exemplo: fundo laranja com ondas de luz, faixa vermelha no topo, logo, mês em dourado, uma barra colorida por totem, barra final do total, mascote à esquerda, duas frases no rodapé) e a rota.
- [ ] **Step 4:** `timeout 110 npm test` — Expected: tudo passa.
- [ ] **Step 5: Commit** `Prompt do Google Flow com os números do mês do cliente`.

### Task 6: Painel — página Relatórios e envio de PDFs

**Files:** Rewrite `web/app/relatorios/page.tsx`; Create `web/components/envio-pdfs.tsx`.

**Interfaces — Consumes:** rotas das Tasks 2 e 3. `api()` aceita `body: File` (o navegador põe o `content-type` do arquivo).

- [ ] **Step 1:** Página: mês (últimos 12, como hoje), botões **Enviar PDFs** e **Imprimir / PDF**; cartões com total do mês, clientes com veiculação e média por dia com exibição; `GraficoLinha` (de `analytics-bento.tsx`) com o total por dia; tabela por cliente (colunas por totem + total; o nome abre `/relatorios/cliente?id=&mes=`); tabela por totem. Mês sem dados: `Vazio` pedindo os PDFs.
- [ ] **Step 2:** `EnvioPdfs`: escolher ou arrastar vários PDFs; cada um vira um cartão com o resultado de `ler` (cliente editável com sugestões de `GET /clientes` num `datalist`, campanha, período, total, terminais com o totem escolhido ou um `Select` com os totens + "Criar totem 'Academia LOBO'"; aviso "Já enviado: vai substituir" quando `ja_importado`); erro do PDF no próprio cartão; **Gravar** por cartão e **Gravar todos**; depois de gravar, recarrega o relatório.
- [ ] **Step 3:** `cd .. && npm run build` — Expected: build sem erro. Conferir o layout em 375 px no navegador do app só se o servidor já estiver aberto pelo usuário (nunca abrir).
- [ ] **Step 4: Commit** `Painel: relatórios de veiculação e envio dos PDFs`.

### Task 7: Painel — página do cliente, imagens e prompt

**Files:** Create `web/app/relatorios/cliente/page.tsx`, `web/components/imagens.tsx`; Modify `web/app/configuracoes/page.tsx`, `web/lib/api.ts`.

**Interfaces — Produces:** `baixar(caminho: string, nome: string): Promise<void>` e `urlDaImagem(id: number): Promise<string>` (blob com o token) em `web/lib/api.ts`; `<Imagens anunciante?={id} tipos={['logo','outra']} />` lista, mostra miniatura, envia, baixa e apaga.

- [ ] **Step 1:** Página do cliente (`?id=&mes=`): nome com botão de renomear; mês; total, por totem, `GraficoLinha` por dia, campanhas; histórico mês a mês; `<Imagens>` do cliente; cartão **Imagem para o cliente** com o prompt numa `textarea` editável, botão **Copiar** (com "Copiado"), e os anexos na ordem com **Baixar** cada um; sem logo ou sem as imagens gerais, aviso com o que falta e onde enviar.
- [ ] **Step 2:** Configurações: seção "Imagem do relatório" com `<Imagens tipos={['mascote','referencia']} />`.
- [ ] **Step 3:** `npm run build` — Expected: build sem erro.
- [ ] **Step 4: Commit** `Painel: página do cliente, imagens e prompt do Google Flow`.

### Task 8: Fechamento

**Files:** Modify `README.md`.

- [ ] **Step 1:** README: como enviar os PDFs, onde ficam as imagens (`BANCO DADOS - SISTEMA/imagens`, com backup pelo Drive) e que o consumo continua só na página do totem.
- [ ] **Step 2:** `cd server && timeout 110 npm test` e `cd .. && npm run build` — Expected: tudo passa.
- [ ] **Step 3: Commit** `README: relatórios de veiculação`.
