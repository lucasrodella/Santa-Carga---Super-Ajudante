# Super Ajudante: relatórios de veiculação (PDFs da Santa Carga) e imagem para o cliente

Santa Carga Prudente · 2026-12-01 · **Rascunho para aprovação**

## 1. Intenção e porquê

Hoje a página **Relatórios** mostra o funcionamento das tomadas (% no ar, horas, kWh). O usuário não quer
mais isso ali. O que importa para o negócio são as **veiculações**: quantas vezes o anúncio de cada cliente
passou em cada totem, por dia.

Esses números saem do sistema da Santa Carga (franquia), no PDF **"Relatório de Inserções Analítico"**, um
por campanha e por mês. O usuário baixa os PDFs, guarda no Drive (`Anunciantes/Ativos/<Cliente>/Relatórios/AAAA/`)
e, todo mês, monta à mão no Google Flow uma imagem para cada cliente com as exibições por totem e o total
(exemplo: "Relatório de Outubro – Bongos Pet Company").

O sistema passa a:

1. **Receber o PDF por upload** e guardar no banco as exibições por dia, totem, campanha e cliente.
2. Mostrar **gráficos e relatórios detalhados** desses dados (mês, cliente, totem, dia).
3. **Gerar o prompt do Google Flow** para a imagem do cliente, com os números do mês já escritos e as
   imagens que precisam ser anexadas (guardadas no sistema), prontos para copiar e baixar.

## 2. Objetivos

1. Upload de um ou vários PDFs de uma vez na página Relatórios (no PC e no celular).
2. Antes de gravar, mostrar o que foi lido: cliente, campanha, período e total. O total lido tem que bater
   com o "Total de Exibições" do PDF; se não bater, o PDF não entra.
3. Ligação de cada terminal do PDF ("FQ - 0648/02 - Academia Atletic") a um totem do sistema. O terminal
   desconhecido é perguntado no upload: escolher um totem ou criar um novo.
4. Subir de novo o mesmo PDF (mesma campanha e mesmo período) **substitui** os dados, sem somar em dobro.
5. Página Relatórios por mês: total de exibições, por cliente, por totem e gráfico por dia; imprimir/PDF
   continua.
6. Página do cliente: histórico mês a mês, gráfico por dia, exibições por totem, campanhas, imagens e o
   **prompt do Google Flow** do mês escolhido.
7. Imagens guardadas no sistema: as do cliente (logo e outras) e as gerais (mascote da Santa Carga e a imagem
   de referência de estilo).

## 3. Fora do escopo (não-objetivos)

- Gerar a imagem dentro do sistema: o Google Flow gera, o sistema só entrega o prompt e as imagens.
- Ler as pastas do Drive sozinho (o caminho C). Pode entrar depois como botão "importar da pasta do Drive".
- Editar à mão as exibições de um dia.
- Contratos, preços e pagamentos (fase 2, `2026-11-27-sistema-gestao-design.md`).
- Modelos de prompt editáveis em tela: o texto fica no código, e o prompt gerado pode ser editado antes de copiar.

## 4. O que seria fracasso mesmo funcionando (anti-objetivos)

- Um número no painel ou no prompt diferente do PDF.
- Exibições contadas em dobro porque o mesmo PDF subiu duas vezes.
- Terminal desconhecido somado no totem errado sem o usuário saber.
- Imagens perdidas: elas precisam ter backup como o banco.

## 5. Restrições

- Tudo em pt-BR. Desktop primeiro, mas toda página funciona em 375 px.
- Servidor: Fastify + SQLite (`node:sqlite`), banco no Google Drive em `BANCO DADOS - SISTEMA`.
  O servidor escuta só em 127.0.0.1 e é acessado pelo Tailscale. Só administradores logados usam essas rotas.
- Quota e regras da Tuya não mudam: esta parte não chama a Tuya.
- Arquivos com CRLF continuam CRLF.

## 6. Abordagens consideradas

| | Como | Troca |
|---|---|---|
| **A (escolhida)** | O servidor lê o PDF com pdfjs; as imagens ficam numa pasta ao lado do banco | 1 dependência a mais no servidor; leitura num lugar só, coberta por testes; banco continua pequeno; o Drive faz backup das imagens |
| B | O navegador lê o PDF; as imagens ficam dentro do banco | Leitura difícil de testar; o .sqlite cresce com cada imagem e a sincronização do Drive fica lenta |
| C | Sem upload: o servidor lê as pastas do Drive | Depende de nomes de pasta e arquivo sempre iguais; o usuário pediu upload; não funciona pelo celular |

O usuário escolheu **A**.

## 7. O PDF (o que foi visto em Bongos, Mobeex e Paulo Guilherme, outubro de 2026)

- Cabeçalho: `Emissão: 5/11/26 1:01:25`, `Período: 01/10/2026 até 31/10/2026`, `Campanha: Bongos - Anúncio`,
  praça `FQ - 0648 PRESIDENTE PRUDENTE/SP`, `ID Campanha` (GUID, ex. `80342D80-2DBC-40B4-9C9A-19430B77724F`),
  `Tipo` (`video/mp4`), `Nome Campanha`.
- Corpo: para cada dia, a data `DD/MM/AAAA`, depois uma linha por terminal:
  `Monitor (1)  IP  FQ - 0648/NN - <Nome do totem>  <exibições>`, e um `Subtotal`.
  Um dia pode começar no fim de uma página e continuar na seguinte (a data fica numa página, as linhas na outra).
  Dia sem exibição num totem: a linha do totem não aparece.
- Fim: `Total de Exibições: 7558`.
- O PDF tem camada de texto (não precisa de OCR). A leitura usa a posição dos textos (linha por linha) e não
  a ordem bruta, porque a ordem do texto muda de um PDF para outro.
- Nomes de campanha vistos: `Bongos - Anúncio`, `Mobeex - Anúncio`, `Paulo Guilherme Treinador - Anúncio`,
  `Faculdade Toledo - Parceiro - Video 1 - 06/2026`. Como o cliente é escolhido: seção 12.

## 8. Dados (SQLite)

- `anunciantes` (o mesmo nome da fase 2; na tela aparece "Cliente"): `id`, `nome` (único), `criado_em`.
- `campanhas`: `id` (o ID Campanha do PDF), `anunciante_id`, `nome`, `tipo`.
- `exibicoes`: `campanha_id`, `totem_id`, `dia` (`AAAA-MM-DD`), `quantidade`; chave (`campanha_id`, `totem_id`, `dia`).
- `importacoes` (registro de cada upload): `id`, `campanha_id`, `inicio`, `fim`, `emissao`, `total`, `arquivo`
  (nome original), `em`, `quem`.
- `totens.terminal`: código do terminal na Santa Carga (`0648/02`), único quando preenchido. Preenchido no
  primeiro upload que traz aquele terminal.
- `imagens`: `id`, `anunciante_id` (nulo = imagem geral), `tipo` (`logo`, `mascote`, `referencia`, `outra`),
  `nome`, `arquivo`, `criado_em`. O arquivo fica em `<pasta do banco>/imagens/<id>.<ext>`.

Gravar um PDF, numa transação só: cria o anunciante e a campanha se não existirem; apaga as exibições da
campanha nos dias do período; grava as novas; registra a importação.

## 9. Telas

**Relatórios** (substitui a atual)
- Mês (os últimos 12, como hoje), botão **Enviar PDFs** e **Imprimir / PDF**.
- Números do mês: total de exibições, clientes com veiculação, média por dia.
- Gráfico por dia (total do dia, cada totem com sua cor), usando o componente de gráfico que já existe.
- Tabela por cliente: exibições em cada totem e total; clicar abre a página do cliente.
- Tabela por totem: total do mês e quantos clientes passaram nele.
- Sem dados no mês: aviso para enviar os PDFs.

**Envio de PDFs** (na mesma página)
- Arrastar ou escolher um ou vários PDFs. Cada um é lido e aparece um cartão: cliente (editável, com sugestão dos
  clientes que já existem), campanha, período, total lido = total do PDF, exibições por totem.
- Terminal desconhecido: escolher o totem ou "criar totem com este nome".
- PDF que não bate o total ou não é desse modelo: cartão com o erro, e os outros seguem.
- Botão **Gravar** em cada cartão (ou "Gravar todos"). Se a campanha e o período já existem, o cartão avisa
  que vai substituir.

**Cliente** (`/relatorios/cliente?id=`)
- Mês escolhido: total, por totem, gráfico por dia, campanhas do mês.
- Histórico: total por mês (gráfico de barras).
- Imagens do cliente: enviar, ver, baixar e apagar (logo e outras).
- **Imagem para o cliente**: o prompt do mês, numa caixa editável com o botão **Copiar**, e a lista das imagens a
  anexar, na ordem, cada uma com o botão **Baixar**. Sem logo cadastrado, aviso para enviar um.

**Configurações**: seção "Imagem do relatório" com as imagens gerais (mascote e referência de estilo).

O consumo das tomadas e o "no ar no horário" saem da página Relatórios. O estado e o consumo de cada tomada
continuam na página do totem.

## 10. O prompt do Google Flow

Monta um texto em pt-BR, no estilo da imagem da Bongos, com:
- o que é: arte de relatório mensal de veiculação para um cliente de totens publicitários;
- as imagens anexadas, por número: 1 = referência de estilo, 2 = logo do cliente, 3 = mascote da Santa Carga
  (mais as outras imagens do cliente, se houver);
- os textos exatos, entre aspas, para não serem inventados: `RELATÓRIO DE OUTUBRO – BONGOS`, `OUTUBRO 2026`,
  uma barra por totem (`Faculdade Toledo – 2.470 EXIBIÇÕES`…), `Total Geral: 9.680 EXIBIÇÕES` e as duas frases do
  rodapé;
- números com ponto de milhar (pt-BR), totens do que mais exibiu para o que menos exibiu;
- pedido de não mudar nenhum número nem a grafia dos nomes.

Os números vêm do banco (soma de todas as campanhas do cliente no mês, por totem).

## 11. Decidido pelo usuário

- Upload no sistema (não leitura automática do Drive); caminho A.
- As imagens ficam guardadas no sistema.
- Relatório de consumo sai da página Relatórios.
- Hoje são 3 totens: Faculdade Toledo (`0648/01`), Academia Atletic (`0648/02`), Churrascaria Guaíba (`0648/04`).

## 12. Decisões minhas (o usuário pode corrigir)

- O cliente de um mês soma todas as campanhas dele naquele mês (a Bongos tem 3 anúncios).
- O ID Campanha se repete mês a mês (Bongos 08, 09 e 10/2026: o mesmo ID), e um cliente pode ter várias campanhas
  no mesmo mês (Toledo, 10/2026: 3 PDFs, 3 IDs). Campanha já conhecida vai sozinha para o cliente dela; campanha
  nova sugere o cliente que já tem campanha com o mesmo começo de nome, senão o texto antes do primeiro ` - `.
- O nome do cliente é o que vai na imagem; pode ser renomeado na página do cliente (ex.: "Bongos" para
  "Bongos Pet Company") sem afetar os próximos uploads, porque a ligação é pelo ID da campanha.
- Totem com exibições guardadas não pode ser excluído (o painel explica por quê); assim o histórico não perde o nome.
- O rodapé do prompt diz o número real de totens ("nos 3 totens").
- Formato da imagem pedido no prompt: horizontal 4:3, como a de exemplo.
- Os números da imagem de exemplo (9.680, Academia LOBO) não valem: o sistema sempre usa o PDF.
- Upload em dois passos: **ler** (não grava nada, devolve o que leu) e **gravar** (manda o PDF de novo, mais as
  escolhas de cliente e terminais, e o servidor lê de novo antes de gravar). Assim o número gravado sai sempre do
  PDF, e não do que o navegador mandou.
- PDF até 10 MB; imagens PNG, JPEG ou WebP até 10 MB.
- A rota antiga `/admin/relatorio` e o cálculo de % no ar e kWh do mês saem junto com a tela. A coleta de
  consumo continua, porque o gráfico da página do totem usa.

## 13. Fica para quem construir

- Biblioteca exata (`pdfjs-dist` legacy ou `unpdf`) e como juntar os textos em linhas.
- Visual das telas, seguindo os componentes que o painel já tem.
- Como receber o PDF e as imagens no Fastify (corpo cru com `addContentTypeParser` ou outro), sem depender de
  mais bibliotecas.
