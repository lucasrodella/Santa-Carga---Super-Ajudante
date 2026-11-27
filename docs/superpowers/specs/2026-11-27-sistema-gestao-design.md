# Super Ajudante — Fase 2: Gestão comercial

> **Adiada.** A Fase 1 é a automação das tomadas (`2026-11-27-automacao-tomadas-design.md`).
> Pendências antes de construir esta fase: preço do panfleto digital; regra para mais de 4 totens.

Sistema web de gestão comercial e operacional da franquia Santa Carga em Presidente Prudente.
Data: 2026-11-27

## 1. Intenção e porquê

A Santa Carga Prudente compra e instala totens publicitários em estabelecimentos parceiros
(restaurantes, academias, universidades). O parceiro não paga nem recebe: em troca do espaço,
ganha um anúncio próprio no totem. A receita vem da venda de anúncios:

- **Vídeo** 9:16, 1080×1920, ~15s
- **Panfleto digital**: imagem estática por 8s, mais barato

Hoje tudo é controlado em planilha + WhatsApp. A exibição dos anúncios nos totens fica no
sistema da franquia (fora do escopo). O Super Ajudante substitui a planilha: ele é o lugar
único onde os três sócios (o usuário, o pai e o irmão) veem totens, parceiros, anunciantes,
contratos e pagamentos — inclusive pelo celular, na rua.

## 2. Objetivos

1. Cadastro de **totens**, **parceiros**, **anunciantes** e **contratos**.
2. Montar um contrato a partir da **tabela de preços** (duração × nº de totens), com desconto
   opcional (ex.: Black Friday), guardando o valor fechado no dia.
3. Controle de **pagamentos mensais** (parcelas pagas / em aberto / atrasadas).
4. **Painel inicial** com: contratos vencendo, parcelas atrasadas e a vencer, e quantos
   anúncios estão rodando em cada totem.
5. Uso confortável no **celular** e no PC.
6. Acesso de qualquer lugar, **somente pelos aparelhos dos três**, via Tailscale.

## 3. Não-objetivos (fora desta versão)

- Enviar/agendar vídeos nos totens (continua no sistema da franquia).
- Limite ou bloqueio de anúncios por totem — o usuário controla isso; o sistema só **mostra** a contagem.
- Nota fiscal, boleto, Pix automático.
- Mensagens automáticas de WhatsApp.
- Funil de prospecção / CRM de vendas.
- Relatórios financeiros elaborados, gráficos, histórico de quem alterou o quê.

## 4. Anti-objetivos (seria fracasso mesmo funcionando)

- Ser mais lento de usar que a planilha (cadastrar um contrato deve levar ~1 minuto).
- Perder dados se o PC der problema.
- Ficar acessível para qualquer pessoa na internet.

## 5. Restrições

- Roda no **PC do usuário** (Windows 11, ligado ~24h). Node.js 26 e Tailscale já instalados.
- 3 usuários. Volume pequeno (dezenas de totens, centenas de contratos).
- Interface em **português**, valores em **R$**, datas dd/mm/aaaa.
- Identidade visual: verde Santa Carga (logo na tabela de preços).

## 6. Abordagens consideradas

| Abordagem | Prós | Contras |
|---|---|---|
| **Site no PC + Tailscale** (escolhida) | Grátis, mais seguro (não exposto na internet), sem mexer no roteador | Cada um instala o app Tailscale no celular uma vez |
| Site no PC + Cloudflare Tunnel | Abre em qualquer navegador sem app | Domínio pago (~R$40/ano), site visível na internet, depende só do login |
| Servidor na nuvem | Não depende do PC ligado | Descartado: usuário quer hospedar no próprio PC |

**Escolha do usuário: Tailscale.**

## 7. Decisões tomadas

### Do usuário
- Usuários: o usuário, o pai e o irmão; acesso pelo celular na rua → Tailscale.
- Preços por pacote 3/6/12 meses × 1–4 totens (tabela 11/2026), com promoções em % por cima.
- Sem limite de anúncios por totem; mostrar apenas quantos estão rodando.
- Contrato com anunciante promete ~1000 exibições/mês (informativo, não calculado).

### Minhas (marcadas para revisão)
- **Pilha técnica:** Node.js + Express, páginas renderizadas no servidor (EJS), SQLite pelo
  módulo nativo `node:sqlite` (um arquivo `.db`), CSS leve responsivo. Sem framework front-end.
- **Login:** usuário + senha por pessoa (3 contas criadas por script), sessão por cookie.
  Mesmo dentro do Tailscale, para saber quem é quem e se um celular for perdido.
- **Acesso:** `tailscale serve` publica o site com HTTPS só dentro da rede Tailscale
  (endereço tipo `https://<nome-do-pc>.<tailnet>.ts.net`).
- **Inicialização:** o servidor sobe sozinho com o Windows (Agendador de Tarefas).
- **Backup:** uma vez por dia o sistema copia o banco (`VACUUM INTO`) para uma pasta
  sincronizada (Google Drive ou OneDrive — caminho configurável), mantendo os últimos 30 dias.
- **Valor do contrato:** o formulário sugere o valor mensal da tabela; o usuário pode aplicar
  % de desconto e/ou digitar outro valor. O contrato guarda o valor final; mudar a tabela não
  altera contratos existentes.
- **Pagamento:** ao criar o contrato, gera uma parcela por mês (valor mensal, vencimento no
  dia escolhido). Opção "à vista" gera parcela única com o total. Marcar parcela como paga
  registra a data.
- **Panfleto digital** ocupa uma "vaga" igual ao vídeo na contagem por totem.
- **Anúncio do parceiro** aparece no totem como informação separada (não entra na contagem
  de anúncios vendidos).
- **Renovação:** botão "Renovar" cria novo contrato copiando o anterior, começando no dia
  seguinte ao fim.

## 8. Modelo de dados

- **Totem:** nome/apelido, parceiro, endereço, situação (ativo / manutenção / desativado), observações.
- **Parceiro:** nome do estabelecimento, tipo (restaurante, academia…), contato, telefone,
  endereço, descrição do anúncio de contrapartida, observações.
- **Anunciante:** nome/empresa, responsável, telefone/WhatsApp, e-mail, CPF/CNPJ (opcional), observações.
- **Tabela de preços:** formato (vídeo / panfleto) × duração (3/6/12) × nº de totens (1–4) → valor mensal. Editável.
- **Contrato:** anunciante, formato, duração (meses), totens (vários), data de início,
  data de fim (= início + duração, editável), valor mensal, desconto %, forma de pagamento
  (mensal / à vista), dia de vencimento, observações.
  Situação calculada pelas datas: *a iniciar*, *ativo*, *encerrado*.
- **Parcela:** contrato, nº, vencimento, valor, pago em (data ou vazio).
  Situação calculada: *paga*, *a vencer*, *atrasada*.
- **Usuário:** nome, login, senha (hash scrypt).

## 9. Telas

1. **Login**
2. **Painel**
   - Parcelas atrasadas (anunciante, valor, dias de atraso, botão "marcar paga")
   - Parcelas a vencer nos próximos 7 dias
   - Contratos terminando nos próximos 30 dias (botão "Renovar")
   - Cards dos totens: nome, local, nº de anúncios rodando agora
3. **Totens** — lista + detalhe (parceiro, anúncios rodando com anunciante e fim do contrato)
4. **Parceiros** — lista + formulário
5. **Anunciantes** — lista com busca + detalhe (contratos e parcelas)
6. **Contratos** — lista filtrável por situação + formulário de criação (escolhe anunciante,
   formato, duração, marca totens → valor sugerido aparece na hora) + detalhe com parcelas
7. **Tabela de preços** — grade editável

Esboço do painel no celular:

```
┌──────────────────────────────┐
│ santacarga prudente     ☰    │
├──────────────────────────────┤
│ ⚠ Atrasadas (2)              │
│ Academia Fit  R$244  5 dias ✓│
│ Pizzaria Boa  R$182  2 dias ✓│
├──────────────────────────────┤
│ Vencem em 7 dias (3)  ...    │
├──────────────────────────────┤
│ Contratos terminando (1)     │
│ Ótica Visão  12/12  [Renovar]│
├──────────────────────────────┤
│ Totens                       │
│ Unoeste Bloco A    18 anúnc. │
│ Smart Fit Centro   22 anúnc. │
└──────────────────────────────┘
```

## 10. Deixado para quem construir

- Estrutura de pastas, nomes de rotas, estilos exatos.
- Validações de formulário (campos obrigatórios óbvios).
- Teste automatizado mínimo para: geração de parcelas, cálculo de situação de contrato/parcela,
  sugestão de preço.
- Guia curto (README) para: instalar, criar os 3 usuários, configurar `tailscale serve`,
  instalar Tailscale nos celulares, configurar pasta de backup.

## 11. Pendências com o usuário

Ver seção 12 (preenchida após respostas).
