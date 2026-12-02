# Cadastro de clientes e parceiros — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cadastro único de empresas (cliente e/ou parceiro, só contato), totens ligados ao parceiro e o relatório de veiculação na página de cada empresa; sai o relatório geral do mês.

**Architecture:** A tabela `anunciantes` ganha as marcas e os campos de contato (colunas criadas no início do servidor, como `totens.terminal`); `totens` ganha `parceiro_id`. As rotas `/clientes` viram o CRUD do cadastro; `/veiculacao?mes` sai. No painel, "Relatórios" vira "Clientes" (`/clientes` e `/clientes/empresa?id=`).

**Tech Stack:** Fastify + `node:sqlite` (server), Next.js export estático (web), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-02-cadastro-clientes-parceiros-design.md`

## Global Constraints

- Todo texto ao usuário em pt-BR.
- Commit no main e push depois de cada commit.
- Toda página funciona a 375 px.
- Nunca abrir o servidor na porta 2222 (o usuário abre).
- Arquivos CRLF (`app.ts`, `api.test.ts`, `README.md`, `relatorios/page.tsx`…): editar com Edit ou Python `newline=''`, nunca sed.
- Testes: `cd server && timeout 110 npm test`; painel: `npm run build` na raiz.

## Review Focus

1. Desmarcar "parceiro" de empresa com totens → 409, totens continuam ligados.
2. Excluir empresa com campanhas → 409, nada apagado; sem campanhas → os totens ficam sem parceiro (não somem).
3. Gravar PDF com `cliente_id` de outra empresa numa campanha já conhecida → a campanha passa para a empresa escolhida.
4. Nome repetido com acento/maiúscula diferente (criar e editar) → 409.
5. `PUT /totens/:id` com `parceiro_id` de empresa que não é parceiro → 400.

---

### Task 1: Servidor — cadastro de empresas

**Files:** Modify `server/src/app.ts`, `server/src/banco.ts`, `server/src/schema.sql` (comentário), `server/test/api.test.ts`.

**Interfaces — Produces:**
- `GET /admin/clientes?mes=AAAA-MM` (mes opcional) → `[{id, nome, cliente, parceiro, documento, responsavel, whatsapp, email, endereco, observacoes, totens: number, total: number}]` por nome.
- `POST /admin/clientes` body `empresa` → `{id}`; `PUT /admin/clientes/:id` body `empresa` → `{ok}`; `DELETE /admin/clientes/:id` → `{ok}`.
- `empresa` = `{nome (1–100), cliente: bool, parceiro: bool, documento?, responsavel?, whatsapp?, email?, endereco?, observacoes?}` (textos até 200; observações até 2000; vazio vira null), `additionalProperties: false`.
- `GET /admin/clientes/:id?mes` → como hoje + os campos do cadastro + `totens: [{id, nome}]`.
- Erros: sem marca → 400 "Marque se é cliente, parceiro ou os dois."; nome repetido → 409 "Já existe um cadastro com esse nome."; desmarcar parceiro com totens → 409 "Esta empresa tem totens. Tire os totens dela antes."; excluir com campanhas → 409 "Esta empresa tem campanhas gravadas nos relatórios e não pode ser excluída."

- [ ] **Step 1: Teste** `cadastro de empresas: criar, editar, marcas e excluir` — cria "Emp Parceira" (parceiro) e "Emp Cliente" (cliente, com whatsapp e e-mail); confere a lista (campos, `totens: 0`, `total: 0`); "emp cliente" repetido → 409 com a mensagem; sem marca → 400; edita endereço e observações; exclui "Emp Cliente" → 200 e some da lista; empresa com campanha (gravada via `gravar`) → DELETE 409.
- [ ] **Step 2:** Rodar — Expected: FAIL (POST /clientes 404).
- [ ] **Step 3:** No início do servidor, criar as colunas que faltarem em `anunciantes` (`cliente int not null default 1`, `parceiro int not null default 0`, `documento`, `responsavel`, `whatsapp`, `email`, `endereco`, `observacoes` text) e `totens.parceiro_id int references anunciantes(id) on delete set null`. `'cliente'` e `'parceiro'` em `COLUNAS_BOOL`. Rotas acima; o PUT substitui o de hoje (só nome).
- [ ] **Step 4:** Ajustar o teste `veiculação: relatório do mês e página do cliente` → `veiculação: página do cliente`: sai a parte de `/veiculacao?mes`; renomear usa o body inteiro e a mensagem nova. Tirar a rota `GET /veiculacao`.
- [ ] **Step 5:** Rodar a suíte — Expected: tudo passa.
- [ ] **Step 6:** Commit `Cadastro de empresas: clientes e parceiros` e push.

### Task 2: Servidor — parceiro do totem e cliente escolhido no envio

**Files:** Modify `server/src/app.ts`, `server/test/api.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `PUT /admin/totens/:id` aceita `parceiro_id: integer | null` (sem o campo, mantém). Id que não existe ou não é parceiro → 400 "Escolha um parceiro do cadastro.".
- `GET /admin/totens` devolve `parceiro_id` e `parceiro` (nome ou null).
- `POST /veiculacao/gravar`, escolhas `{cliente_id: number}` ou `{cliente: "nome"}`. `cliente_id` inexistente → 400 "O cadastro escolhido não existe.". Com `cliente_id`, a campanha (nova ou conhecida) fica com essa empresa. Com nome: empresa de mesmo nome (sem acento/maiúscula) ou nova, marcada só como cliente; campanha conhecida mantém a dela (como hoje).

- [ ] **Step 1: Teste** `parceiro do totem e cliente escolhido no envio` — liga totem ao parceiro (GET /totens mostra nome; GET /clientes/:id lista o totem; lista com `totens: 1`); `parceiro_id` de empresa só cliente → 400; desmarcar parceiro → 409; excluir o parceiro sem campanhas → totem fica com `parceiro_id: null`; gravar com `cliente_id` de outra empresa numa campanha conhecida → `anunciante_id` muda; `cliente_id: 999999` → 400.
- [ ] **Step 2:** Rodar — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Suíte — Expected: tudo passa.
- [ ] **Step 5:** Commit `Totem ligado ao parceiro; envio escolhe o cadastro` e push.

### Task 3: Painel — Clientes no lugar de Relatórios

**Files:** Create `web/app/clientes/page.tsx`, `web/app/clientes/empresa/page.tsx` (vinda de `relatorios/cliente/page.tsx`), `web/components/empresa-form.tsx`; Delete `web/app/relatorios/`; Modify `web/app/moldura.tsx`, `web/app/page.tsx`, `web/components/envio-pdfs.tsx`.

**Interfaces — Consumes:** Tasks 1 e 2.

- [ ] **Step 1:** Menu: "Clientes" (`/clientes`, ícone `Building2`) no lugar de Relatórios; cartão kWh da Principal → `/totens`.
- [ ] **Step 2:** `EmpresaForm({inicial?, onSalvo, onCancelar})`: nome, marcas Cliente/Parceiro (checkbox), CNPJ/CPF, responsável, WhatsApp, e-mail, endereço, observações; POST ou PUT; erro do servidor no `Erro`.
- [ ] **Step 3:** Lista `/clientes`: abas Todos | Clientes | Parceiros (`Segmented`), mês (`meses`, abre em `meses[1]`), **Enviar PDFs** (`EnvioPdfs`), **+ Novo cadastro** (form num `Card`); linhas com nome (link `/clientes/empresa?id=&mes=`), `Situacao` Cliente/Parceiro, "N totens", exibições do mês; `Vazio` sem cadastros. Funciona a 375 px (linha quebra, números à direita).
- [ ] **Step 4:** Página da empresa: cartão do cadastro (dados; WhatsApp com 10+ dígitos vira link `https://wa.me/55…` quando não começa com 55; Editar abre `EmpresaForm`; Excluir com `confirmar`); totens (só parceiro) com link `/totens/totem?id=`; relatório do mês, prompt e imagens como hoje; o renomear sai (fica no Editar).
- [ ] **Step 5:** `EnvioPdfs`: o campo Cliente vira `Select` com os cadastros + "Cadastrar «nome»"; pré-escolhe `lido.cliente.id` quando existe; manda `{cliente_id}` ou `{cliente}`.
- [ ] **Step 6:** `npm run build` — Expected: sem erro, rotas `/clientes` e `/clientes/empresa`, sem `/relatorios`.
- [ ] **Step 7:** Commit `Painel: Clientes no lugar de Relatórios` e push.

### Task 4: Painel — parceiro no totem e README

**Files:** Modify `web/app/totens/totem/page.tsx`, `web/app/totens/page.tsx`, `README.md`.

- [ ] **Step 1:** Página do totem: campo **Parceiro** no formulário (`Select` com os parceiros de `GET /admin/clientes` + "Nenhum"), mandado no PUT; cartão mostra o parceiro com link para a página dele. Lista de totens mostra o parceiro.
- [ ] **Step 2:** README: seção "Relatórios de veiculação" vira "Clientes e parceiros" (cadastro, ligar totem ao parceiro, envio dos PDFs, página da empresa).
- [ ] **Step 3:** `cd server && timeout 110 npm test` e `npm run build` — Expected: tudo passa.
- [ ] **Step 4:** Commit `Totem com parceiro; README` e push.
