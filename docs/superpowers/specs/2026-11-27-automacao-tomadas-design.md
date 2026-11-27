# Super Ajudante — Fase 1: Automação das tomadas (Tuya)

Santa Carga Prudente · 2026-11-27 · **Aprovado pelo usuário** (com reaproveitamento do Visulora)
Fase 2 (gestão de contratos/preços/pagamentos): `2026-11-27-sistema-gestao-design.md`

## 1. Intenção e porquê

Cada totem é uma **TV + TV box Aquário (HDMI)** ligadas numa **tomada inteligente EKAZA (Tuya)**.
A tomada liga e desliga no horário do estabelecimento; quando a energia volta, TV e box ligam
sozinhas e a box abre o app Neonews, que roda os anúncios. Tudo automático.

O problema: **não existe aviso quando um totem cai.** Hoje alguém precisa ficar abrindo o app
da tomada e o Neonews para conferir. Os três sócios (usuário, pai, irmão) querem:

- ser **avisados no celular** quando um totem deveria estar funcionando e não está;
- **religar/reiniciar de longe** (desligar e religar a tomada reinicia TV + box + Neonews);
- **programar os horários** de cada totem num lugar só, com feriados;
- ter **histórico** de quanto tempo cada totem ficou no ar (comprovação para anunciantes,
  que têm contrato de ~1000 exibições/mês).

## 2. Objetivos

1. Painel com todos os totens: online/offline, ligado/desligado, consumo atual (W), desde quando.
2. Botões **Ligar**, **Desligar**, **Reiniciar** por totem.
3. **Horário de funcionamento** por totem (vários intervalos por dia, virada de meia-noite,
   lista própria para feriados nacionais/estaduais/municipais), seguido pela tomada **mesmo com
   o PC desligado e, se o modelo permitir, sem internet no local**.
4. **Alertas no Telegram** (grupo dos três), só dentro do horário de funcionamento.
5. **Relatório mensal** por totem: % do horário de funcionamento em que esteve no ar, horas, kWh.
6. Acesso pelo celular de qualquer lugar via **Tailscale**, com login por pessoa.
7. **Visual idêntico ao Visulora** (mesmos cards, fontes, gráficos, menu, tema claro/escuro).

## 3. Não-objetivos

- Monitorar o Neonews (a franquia vai trocar de sistema). Fica para depois.
- Detectar totem travado com energia normal (só a tomada não enxerga isso).
- Gestão comercial — **Fase 2**.
- Tudo do Visulora que não é tomada: player Android, anúncios, notícias, futebol, clientes,
  relatório de exibições, CRM.
- Reinício automático diário (a tomada já desliga toda noite).
- Botões de comando dentro do Telegram (o alerta traz link para o painel).

## 4. Anti-objetivos

- **Totem depender do PC** para ligar/desligar.
- Alerta falso ou repetido demais.
- Sistema exposto na internet.
- Perder a conta Tuya por esquecimento de renovação sem ninguém perceber.
- Visual diferente do Visulora.

## 5. Ponto de partida: o Visulora (`D:\MEUS APPS\Visulora`)

Projeto anterior do usuário, que será descontinuado. Pilha: **Fastify + TypeScript (Node 24+,
sem build) + PostgreSQL embutido** no servidor; **Next.js exportado como site estático +
Tailwind v4 + componentes estilo shadcn (tema neutro), fontes Geist e Geist Mono, ícones lucide,
fundo pontilhado, tema claro/escuro**, gráficos em `components/ui/analytics-bento.tsx`.

**Reaproveitar (copiar e enxugar, sem o histórico do git):**

| Do Visulora | Uso aqui |
|---|---|
| `server/src/tomadas.ts` | Cliente Tuya: assinatura, token, listar tomadas, estado em lote, comandar (+ `countdown_1`), histórico de liga/desliga |
| `server/src/horarios.ts` | Regra "deve estar ligada agora?", segundos até desligar, download de feriados |
| `app.ts` → `seguirHorarios` | Ciclo de 1 min: manda o estado do horário, confere, tenta de novo; copia o histórico da Tuya |
| `server/src/backup.ts`, `restaurar.ts`, `db-dev.ts` | Backup diário, restauração, Postgres embutido |
| Login + Administradores (scrypt, 12 h / 30 dias) | Login dos três |
| `schema.sql` (partes de telas/horários/feriados/tomadas/admins) | Base do banco (tela → **totem**) |
| `web/app/layout.tsx`, `moldura.tsx`, `globals.css`, `components/ui/*`, `lib/*` | Visual inteiro |
| `web/components/horario-tela.tsx`, `tomada-tela.tsx` | Editor de horário e cartão da tomada |
| `web/app/page.tsx` + `analytics-bento.tsx` | Estilo do painel e dos gráficos |
| `BUGS.md` (itens de tomada, painel web e Windows) | Lições que continuam valendo |

## 6. Abordagens consideradas

| Parte | Opção | Decisão |
|---|---|---|
| Base do código | Projeto novo do zero vs **partir do Visulora** | Visulora (usuário): evita retrabalho e garante a mesma UI |
| Acesso remoto | **Tailscale** vs Cloudflare Tunnel | Tailscale (usuário) |
| Conexão Tuya | **API oficial (conta dev)** vs login Smart Life por QR | Oficial (usuário) |
| Quem executa os horários | Só o PC (como no Visulora) vs **Tuya/tomada + PC** | Tuya/tomada + PC — ver 7 |
| Status do totem | **Só tomada** vs tomada + Neonews | Só tomada (usuário) |
| Alertas | **Telegram** vs WhatsApp vs e-mail | Telegram |

## 7. Decisões

### Do usuário
- Partir do Visulora; UI igual à dele.
- Só tomadas nesta fase; Neonews fora.
- API oficial Tuya com a conta de desenvolvedor existente.
- Horários programados pelo sistema, salvos na Tuya e na tomada (funcionar sem internet).
- Acesso via Tailscale pelo celular; 3 usuários.

### Minhas (para revisão)
- **Pilha:** a do Visulora, sem mudanças (substitui a pilha EJS/SQLite proposta antes).
- **Horários em três camadas** (o Visulora hoje só tem a 1 e metade da 3):
  1. **PC** — ciclo de 1 min do Visulora (manda o estado na virada do horário, confere, insiste).
  2. **Nuvem Tuya** — ao salvar o horário, grava também como timers na nuvem da Tuya.
     Assim a tomada liga e desliga **mesmo com o PC desligado**. (A API exata de timers
     precisa ser confirmada na conta; se não houver, fica só 1 + 3 e o alerta "API/PC parado" cobre.)
  3. **Própria tomada** — `countdown_1`: ao ligar, programa o desligar do fechamento (já existe no
     Visulora). **Testar** se, desligada, o `countdown_1` religa sozinha; se sim, ao desligar no
     fechamento programa o religar da próxima abertura (até 24 h) — cobre **internet do local caída**.
     Também verificar na especificação do aparelho se existe horário local (ex.: `cycle_time`).
- **Comportamento ao voltar energia** (`relay_status`): o cartão mostra e permite ajustar.
  Se estiver "desligado", após queda de luz o totem não volta.
- **Reiniciar:** desliga, espera 15 s, religa. Pede confirmação. Registra quem fez.
- **Monitor de estado:** reaproveita a leitura em lote do Visulora. Grava eventos de
  **online/offline** e **consumo baixo/normal** (o Visulora só grava liga/desliga).
- **Regras de alerta** (só dentro do horário, com 10 min de tolerância após abrir):
  - tomada **offline** há ≥ 10 min → "sem energia ou sem internet no local";
  - tomada **online e desligada** há ≥ 5 min → "alguém desligou";
  - tomada **ligada com consumo < 5 W** há ≥ 10 min → "TV não está puxando energia"
    (limite ajustável por totem);
  - **voltou ao normal** → ✅;
  - um alerta por incidente; lembrete a cada 2 h se continuar;
  - aviso se a **API Tuya parar de responder** e lembrete **15 dias antes** da expiração da conta.
- **Telegram:** bot criado pelo usuário no @BotFather, num grupo com os três. Só envia.
- **Relatório mensal:** a partir dos eventos — % do horário de funcionamento online e ligado,
  horas no ar, kWh. Gráficos no estilo `analytics-bento`. Imprimir → PDF como no Visulora.
- **Feriados:** padrão Presidente Prudente/SP (IBGE 3541406), ajustável por totem.
- **Acesso:** `tailscale serve` (HTTPS só dentro da rede Tailscale). Remove o que o Visulora
  tinha para internet aberta que não faz falta (ex.: `PROXY`).
- **Inicialização:** sobe com o Windows (Agendador de Tarefas).
- **Backup:** o do Visulora (1 por dia, 7 guardadas), em `BANCO DADOS - SISTEMA\copias`.
- **kWh:** calculado das leituras de consumo do próprio sistema (W a cada 2 min), sem depender
  do serviço de estatísticas da Tuya. Lacunas acima de 5 min (PC desligado) não são estimadas.
- **Servidor só em 127.0.0.1:** quem expõe para os celulares é o `tailscale serve`.
- **Logo:** `H:\Meu Drive\Santa Carga - Presidente Prudente\Imagens\Icone.png` no lugar do logo do Visulora.
- **Segredos** (Tuya, token do Telegram) só no `server/.env`, preenchido pelo usuário.
### Do usuário (cont.)
- **Porta: 2222** (o Visulora usa 3333; os dois podem coexistir até ele ser desligado).
- **Banco de dados dentro do Google Drive**, em
  `H:\Meu Drive\Santa Carga - Presidente Prudente\BANCO DADOS - SISTEMA` (pasta `pgdata`), para
  os dados ficarem na nuvem. Avisado do risco (banco ativo em pasta sincronizada pode corromper);
  escolheu assim mesmo. Teste em 2026-11-27: o PostgreSQL embutido inicializa, grava 300 linhas em
  0,5 s e mantém os dados após desligar e religar nessa pasta.
  - Proteções (minhas): o servidor **espera** a pasta do Drive aparecer (Drive ainda abrindo no boot)
    e **nunca** cria banco novo em outro lugar; cópias de segurança continuam, em
    `BANCO DADOS - SISTEMA\copias`; README pede marcar a pasta como "Disponível off-line" e
    nunca abrir o sistema em dois PCs ao mesmo tempo.

## 8. Modelo de dados (sobre o do Visulora)

- **Totem** (era `telas`, sem campos de player): nome, local, `tomada_id`, `horarios` (jsonb),
  `uf`, `cidade_ibge`, `tomada_alvo`, `tomada_pedido`, `tomada_conferida`,
  **novo:** limite de consumo (W).
- **tomada_eventos** (do Visulora) + **novo** `estado_eventos`: totem, quando, tipo
  (online/offline/consumo baixo/consumo ok).
- **Novo** `alertas`: totem, tipo, aberto em, fechado em, último aviso em.
- **Novo** `consumo`: totem, quando, W (90 dias).
- `feriados`, `feriados_buscas`, administradores: do Visulora.
- **Configuração:** data de expiração da conta Tuya, tolerâncias.

## 9. Telas (com a moldura do Visulora)

Menu: **Principal**, **Totens**, **Relatórios**, **Sistema → Administradores / Configurações**.

1. **Login** — do Visulora.
2. **Principal** — cards de resumo (totens no ar / com problema / fora do horário, kWh do mês)
   no estilo do Visulora + lista de totens com estado (verde/vermelho/cinza), W e "desde 14:57".
3. **Totem** — cartão da tomada do Visulora (estado, consumo, Ligar/Desligar, histórico)
   + **Reiniciar** + horário (editor do Visulora) + comportamento ao voltar energia
   + limite de W + gráfico de consumo do dia + alertas recentes.
4. **Relatórios** — mês: % no ar, horas, kWh por totem; imprimir em PDF.
5. **Configurações** — expiração da conta Tuya, teste do Telegram.

Alerta no Telegram:
```
⚠ Churrascaria Guaíba — tomada OFFLINE há 10 min
Deveria estar ligada (11:00–23:00). Provável: sem energia ou sem Wi‑Fi no local.
Abrir painel: https://<pc>.<tailnet>.ts.net/totens/4
```

## 10. Deixado para quem construir

- Endpoint exato dos timers na nuvem Tuya e teste do `countdown_1` com a tomada desligada.
- Verificar a cota de chamadas da conta (o Visulora já economiza: confere a cada 5 ciclos).
- Testes: regras de alerta, % no ar, e os testes de `horarios.ts`/tomadas que vierem do Visulora.
- README: `.env`, usuários, bot do Telegram, `tailscale serve`, Tailscale nos celulares,
  inicialização automática, pasta de backup.

## 11. Pré-requisito de campo (usuário)

- As tomadas estão **só no app EKAZA** (confirmado em 2026-11-27). A API oficial só enxerga
  tomadas de uma conta **Smart Life** ligada ao projeto Tuya (Devices → Link App Account).
- **Primeiro, uma tomada de teste** (de preferência fora de um totem, ou no totem mais perto):
  resetar, parear no Smart Life, conferir se aparece no projeto Tuya e se liga/desliga/mostra consumo.
- Dando certo, re-parear as demais **uma por vez**, indo a cada local (precisa da senha do Wi‑Fi do
  estabelecimento). O totem fica sem energia por ~1 min. Os horários do EKAZA se perdem: quem passa a
  mandar é o sistema.
- Usar uma conta Smart Life **só para os totens** (o Visulora lista todas as tomadas da conta).
- O sistema funciona com as tomadas que já estiverem no Smart Life; as outras entram aos poucos.
