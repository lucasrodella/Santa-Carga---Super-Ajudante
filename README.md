# Super Ajudante

Sistema da Santa Carga Presidente Prudente. Liga e desliga os totens no horário das lojas pelas tomadas inteligentes, avisa no Telegram quando um totem cai e mostra quanto tempo cada um ficou no ar e quanto gastou de energia.

```
server/   API em Fastify (Node 26 + TypeScript) + SQLite (um arquivo só). Também serve o painel pronto.
web/      Painel em Next.js (vira site estático em web/out)
```

O sistema roda no PC do escritório. Os celulares entram pela **Tailscale**, sem abrir porta na internet.

## Como funciona

1. Em **Totens**, cadastre o totem (nome e local) e, na página dele, **Escolher tomada**.
2. No botão do relógio, defina o horário de funcionamento da loja (vários horários por dia, madrugada e feriados). A tomada segue esse horário de três jeitos, um cobrindo o outro:
   - o servidor confere a cada minuto e manda ligar ou desligar;
   - o horário fica gravado na nuvem da Tuya, então funciona com o PC desligado;
   - a própria tomada guarda um temporizador até a próxima virada, então funciona até sem internet na loja.
3. A cada 3 minutos o servidor lê estado e consumo de cada tomada. Dentro do horário, avisa no Telegram:
   - tomada **sem conexão** há 10 min;
   - **energia desligada** há 5 min;
   - **TV sem consumo** (abaixo do limite em W do totem) há 10 min.

   Depois avisa de novo a cada 2 h, e avisa quando volta ao normal. Na abertura da loja há 10 min de tolerância.
4. **Principal** mostra quantos totens estão no ar, com problema e fora do horário, com os botões Ligar, Desligar e Reiniciar (Reiniciar corta a energia por 15 s).
5. **Clientes**: o cadastro das empresas e o relatório de veiculação de cada uma, lido dos PDFs do sistema da Santa Carga (veja abaixo). O consumo e o tempo no ar de cada tomada ficam na página do totem.

## Clientes e parceiros

Um cadastro só de empresas, com o contato (CNPJ/CPF, responsável, WhatsApp, e-mail, endereço e observações). Cada uma é marcada como:

- **Cliente**: anuncia nos totens;
- **Parceiro**: é o local onde fica o totem e passa os vídeos dele de graça em troca do espaço.

Ou é um, ou é o outro.

Cadastre em **Clientes → Novo cadastro**. Para ligar um totem ao parceiro, abra o totem, clique no lápis e escolha o **Parceiro**. Uma empresa com totens não pode ser desmarcada como parceiro, e uma empresa com campanhas gravadas não pode ser excluída.

**Relatório de veiculação de cada empresa:**

1. No sistema da Santa Carga, baixe o **Relatório de Inserções Analítico** de cada campanha do mês.
2. Em **Clientes → Enviar PDFs**, escolha ou arraste os PDFs (vários de uma vez). Cada um é lido e mostra a empresa sugerida, o período, o total e o totem de cada terminal (0648/01, 0648/02…).
3. Confira a empresa (escolha um cadastro ou cadastre uma nova) e clique em **Gravar** (ou **Gravar todos**). Na primeira vez, escolha o totem de cada terminal; depois o sistema lembra. A soma lida tem que bater com o "Total de Exibições" do PDF, senão nada é gravado. Enviar o mesmo PDF de novo substitui os números, não soma. Escolher outra empresa para uma campanha já gravada passa a campanha para ela.
4. Clique na empresa para ver o relatório do mês: total, por totem, gráfico por dia, campanhas e o histórico mês a mês.

**Imagem para o cliente:** na página da empresa, o cartão **Imagem para o cliente** traz o prompt do Google Flow com os números do mês. Copie o prompt, baixe as imagens na ordem mostrada, anexe no Google Flow e gere a arte. O logo é enviado na página da empresa; o mascote e a referência de estilo, em **Configurações → Imagem do relatório**.

As imagens ficam na pasta `imagens`, ao lado do banco (`BANCO DADOS - SISTEMA\imagens`). A cópia diária guarda só o banco; as imagens ficam protegidas pelo próprio Google Drive (lixeira e versões). Os PDFs não são guardados, só os números.

## Instalar no PC

Precisa do Node 26+ e do Google Drive para computador.

```bash
cd web && npm install && npm run build      # gera o painel em web/out
cd ../server && npm install
copy .env.example .env                        # e preencha (veja abaixo)
```

### `.env`

Tudo está explicado em `server/.env.example`. O `.env` nunca vai para o git. Pontos importantes:

- `ADMIN_PASSWORD` e `SEGREDO`: troque os dois.

### Primeiro login e administradores

O login `ADMIN_USER` / `ADMIN_PASSWORD` do `.env` só serve para o primeiro acesso. Em **Administradores**, cadastre os três sócios. Ao cadastrar o primeiro, o login do `.env` deixa de valer.

### Banco no Google Drive

O banco é um arquivo só, `superajudante.sqlite`, no caminho do `BANCO`, dentro do Google Drive. Assim os dados não se perdem se o PC der problema. O arquivo é criado sozinho na primeira vez que o servidor abre.

- No Drive, marque a pasta **BANCO DADOS - SISTEMA** como **Disponível off-line**.
- **Nunca** rode o sistema em dois PCs ao mesmo tempo apontando para o mesmo arquivo.
- Todo dia o servidor grava uma cópia em `BACKUP_DIR` (pasta `copias`): `superajudante-0.sqlite` … `superajudante-6.sqlite`, uma por dia da semana (0 = domingo).
- **Para restaurar:** feche o servidor, renomeie ou apague o `superajudante.sqlite` estragado e, dentro de `server/`, rode:

  ```bash
  npm run restaurar -- "H:\Meu Drive\Santa Carga - Presidente Prudente\BANCO DADOS - SISTEMA\copias\superajudante-3.sqlite"
  ```

  A restauração se recusa a escrever por cima de um banco com dados.

## Abrir e fechar

Na raiz do projeto:

```bash
npm start
```

O painel fica em http://127.0.0.1:2222. Para fechar, use **Ctrl+C** nessa janela (ou feche a janela): o banco fecha junto. Se o Google Drive ainda não abriu, o servidor espera a pasta do banco aparecer.

Outros comandos da raiz:
- `npm run build`: refaz o painel depois de mexer em `web/`.
- `npm test`: testa a API num banco temporário criado só para o teste, nunca no principal.

## Tomadas (Tuya / Smart Life)

1. Instale o app **Smart Life** e crie uma conta só para as lojas.
2. As tomadas que estão no app **EKAZA** precisam ser pareadas de novo no Smart Life: remova do EKAZA, segure o botão da tomada até piscar rápido e adicione no Smart Life.
3. Em [platform.tuya.com](https://platform.tuya.com):
   - crie um projeto Cloud no data center **Western America**, com os serviços IoT Core, Authorization Token Management e Smart Home Basic Service;
   - na aba Devices → **Link App Account**, ligue a conta do Smart Life;
   - copie o Access ID e o Access Secret para `TUYA_ID` e `TUYA_SEGREDO`.
4. A conta de teste da Tuya tem quota mensal de chamadas (US$ 0,20, umas 54 mil chamadas). O sistema gasta pouco: o monitor lê todas as tomadas numa chamada a cada 3 min, o painel usa essa leitura e o histórico de cada tomada é copiado a cada 1 h ou logo que o monitor vê que ela mudou fora do sistema (app Smart Life, botão). Tomada sem conexão não é lida a mais por isso. Com 4 tomadas são umas 18 mil chamadas por mês. O uso aparece em platform.tuya.com → Cloud → Resource Pack.
5. A conta de desenvolvedor da Tuya vence de tempos em tempos. Em **Configurações**, anote a data de vencimento: o Telegram avisa todo dia nos últimos 15 dias. Para estender, peça em platform.tuya.com.

## Alertas no Telegram

1. No Telegram, fale com o **@BotFather**, use `/newbot` e copie o token para `TELEGRAM_TOKEN`.
2. Crie um grupo com os três sócios e adicione o bot.
3. Mande uma mensagem no grupo e abra `https://api.telegram.org/bot<TOKEN>/getUpdates`. O `chat.id` do grupo (número negativo) vai em `TELEGRAM_CHAT_ID`.
4. Reinicie o servidor e, em **Configurações**, clique em **Enviar mensagem de teste**.

## Acesso pelos celulares (Tailscale)

1. Instale a Tailscale no PC e entre com a conta da empresa.
2. Num terminal do PC:

   ```bash
   tailscale serve --bg --http=2222 http://127.0.0.1:2222
   ```

   Basta uma vez: fica gravado na Tailscale e volta sozinho quando o PC liga. O painel fica em `http://<pc>.<tailnet>.ts.net:2222` (neste PC: http://lucaspc.banded-sargas.ts.net:2222). Ponha esse endereço em `PAINEL_URL` no `.env`, para os alertas do Telegram abrirem o totem certo. Para desfazer: `tailscale serve --http=2222 off`.
3. Nos celulares dos sócios, instale o app **Tailscale**, entre na mesma conta e abra o endereço no navegador.

O servidor só escuta no próprio PC (`127.0.0.1`). Quem leva o painel aos celulares é a Tailscale, e só para quem está na rede de vocês.
