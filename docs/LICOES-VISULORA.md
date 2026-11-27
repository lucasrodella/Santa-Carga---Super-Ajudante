# Lições do Visulora que continuam valendo

Trechos do BUGS.md do Visulora (D:\MEUS APPS\Visulora), projeto de onde este sistema saiu. "Tela" lá = "totem" aqui.

## API / banco
### Bug 65 · 2026-11-19 · Telas demorava até 1 s para aparecer e mostrava "Nenhuma tela pareada" enquanto isso
- **Sintoma:** ao abrir Telas, o aviso de lista vazia ficava 0,5 a 1 s na tela antes das TVs aparecerem.
- **Causa:** `GET /admin/telas` esperava a nuvem da Tuya responder o consumo das tomadas (270 a 730 ms; sem ela, 2 ms). E a página tratava "ainda não respondeu" como "nenhuma tela".
- **Correção:** a lista sai com o último estado das tomadas já lido e atualiza por trás quando passa de 20 s; só espera a Tuya na 1ª vez, quando muda a lista de tomadas ou o lido passa de 10 min. A página não mostra o aviso de vazia antes da 1ª resposta.
- **Não desfazer:** a tela da tomada (`GET /telas/:id/tomada`) continua lendo a Tuya na hora: lá o estado exato importa (botões ligar/desligar).

### Bug 1 · Teste gravando no banco principal
- **Causa:** o `.env` aponta para `visulora`; o teste herdava.
- **Correção:** `api.test.ts` força `DATABASE_URL` para `visulora_teste`.
- **Não fazer:** remover essa troca nem rodar teste contra `visulora`.

### Bug 2 · Porta 5433 presa por Postgres órfão
- **Sintoma:** API não sobe; porta 5433 ocupada depois de matar o processo à força.
- **Causa:** `postgres.exe` (io_worker) ficou vivo segurando a porta.
- **Correção:** `db-dev.ts` testa `select 1` na porta ocupada: se responde, reutiliza; se não, mostra erro mandando encerrar os `postgres.exe`.
- **Não fazer:** iniciar um segundo embedded-postgres na mesma pasta `.pgdata`.
- **Aconteceu de novo (2026-11-10)** enquanto o Claude editava `server/src` com o `npm run dev` do usuário aberto: sobrou um `postgres.exe` (bgwriter) sem o processo principal, segurando a 5433 sem responder, e a 3333 caiu. Correção: encerrar só os `postgres.exe` do caminho `Visulora\server\node_modules\@embedded-postgres` e salvar (ou `touch`) um arquivo de `server/src` para o `--watch` subir de novo. Causa exata não confirmada.
- **Aconteceu de novo e virou automático (2026-11-10, 18:11):** o `--watch` reiniciou a API ("SYNCHRONOUS TERMINATION NOTICE": o Node no Windows mata o processo sem deixar o banco desligar). O processo principal do Postgres morreu e sobrou um `io_worker` órfão segurando a 5433 (no Windows o filho herda a porta). Agora `iniciarBancoDev()` em `db-dev.ts` espera até ~15 s o banco responder (pode estar ligando ou desligando); se não responder, encerra sozinho os `postgres.exe` cuja linha de comando aponta para `server\node_modules\@embedded-postgres` e sobe de novo. Conferido: o `npm run dev` do usuário voltou sozinho.
- **Não fazer:** filtrar pelo `ExecutablePath` (vem vazio no processo órfão) nem encerrar todo `postgres.exe` da máquina (pode ser de outro projeto).

### Bug 3 · Ruído no terminal (notices e ECONNRESET)
- **Correção:** `onnotice: () => {}` no postgres.js; `onError` do embedded-postgres filtra ECONNRESET / "terminated unexpectedly".

### Bug 4 · Porta 3333 ocupada (EADDRINUSE) — "Failed running 'src/index.ts'"
- **Causa:** outro servidor segurando a 3333: o `node --watch` filho que ficou vivo, ou (2026-11-09) um `npm run dev` que o Claude deixou rodando enquanto o usuário rodava o dele.
- **Correção:** encerrar o outro (pelo PID se preciso) e conferir com `netstat -ano | findstr :3333`. Depois Ctrl+C e `npm run dev` de novo: o `--watch` só tenta de novo quando um arquivo muda.
- **Não fazer:** Claude subir algo na 3333 ou deixar servidor rodando ao terminar. A 3333 é do `npm run dev` do usuário; para testar, o Claude usa a **3334** (`PORT=3334`) e para o servidor no fim.

### Bug 11 · 2026-11-09 · Banco em WIN1252 derrubou a API
- **Sintoma:** API caiu ao subir: `character with byte sequence 0xe2 0x86 0x92 in encoding "UTF8" has no equivalent in encoding "WIN1252"` (era um "→" num comentário do `schema.sql`). Emoji ou símbolo em nome de anunciante/título também falharia.
- **Causa:** o embedded-postgres no Windows cria o banco na codificação do sistema (WIN1252), não UTF-8.
- **Correção:** `db-dev.ts` usa `initdbFlags: ['--encoding=UTF8']` e cria os bancos com `encoding 'UTF8' template template0`. `criarApp()` recusa subir se `server_encoding` não for UTF8 (vale também para a VPS). Os bancos locais foram migrados para UTF8 mantendo os dados; o antigo ficou como `visulora_antigo_win1252`. O teste usa emoji no nome do anunciante.
- **Não fazer:** voltar a usar `pg.createDatabase()` (cria no template1, em WIN1252) nem remover a checagem de UTF8. Na VPS, crie o banco com `encoding 'UTF8'`.


## Painel web (web/)

### Bug 56 · 2026-11-16 · Campos no celular: zoom no iPhone, ordem da lista de fontes, aviso encostando
- **Sintoma (conferência em 375 px):** (1) campos com texto de 14 px fazem o iPhone dar zoom na página ao tocar; (2) na lista de fontes das notícias, "Outro site (endereço RSS)" subia para o topo (o `Select` do Bug 53 juntava as opções soltas no primeiro grupo); (3) no relatório, o aviso de obrigatório fora do fluxo encostava no rótulo "De" de baixo.
- **Correção:** `campo` em `web/components/ui/input.tsx` usa `text-base sm:text-sm` (16 px no celular); opção solta depois de um `<optgroup>` abre grupo novo no fim, na ordem do nativo; em `globals.css` o aviso só sai do fluxo a partir do `sm` (no celular os campos ficam empilhados). Botão do calendário passou de 28 para 32 px para o toque. Conferido em 375x812 (anúncios, clientes, telas, notícias, relatórios, horário no `<dialog>`): sem rolagem para o lado, listas e calendário dentro da tela.
- **Não fazer:** voltar os campos para `text-sm` no celular.

### Bug 55 · 2026-11-16 · Campo de data não deixava digitar
- **Pedido:** o calendário novo (Bug 53) só aceitava clique no dia; deixar digitar também.
- **Correção:** em `web/components/ui/date-input.tsx` o campo virou texto com máscara (só números, as barras entram sozinhas: 05112026 → 05/11/2026); o ícone abre o calendário, ancorado no campo inteiro (`PopoverAnchor`). Data completa e válida muda o valor; apagar tudo limpa; data impossível (31/02) ou pela metade não muda e, ao sair do campo, volta a mostrar a data que vale. Borda vermelha do obrigatório agora no `[data-campo-data]` (globals.css). Conferido na 3334: digitar, 31/02 recusado, calendário abrindo no dia digitado, aviso de obrigatório.
- **Não fazer:** mandar valor vazio enquanto a data está pela metade (o campo se apagaria no meio da digitação).

### Bug 54 · 2026-11-16 · Aviso de campo obrigatório no balão do navegador, no lugar errado
- **Sintoma:** enviar o anúncio sem cliente mostrava o balão do Windows ("Selecione um item da lista.") fora do visual e apontando para o canto de cima, porque a lista nova (Bug 53) valida por um `<select>` escondido.
- **Correção:** `web/app/moldura.tsx` escuta o evento `invalid` de todo o painel, cancela o balão, grava a mensagem em `data-erro` no `<label>` do campo (ou no próprio input sem label) e põe o cursor no primeiro que falta; mexer no campo apaga o aviso. `web/app/globals.css` mostra o texto em vermelho embaixo do campo e a borda vermelha. Em formulário alinhado pela base (`items-end`: relatórios, parear tela) o aviso fica fora do fluxo para não desalinhar os campos. Conferido na 3334: anúncio vazio (cliente, título, arquivo), relatório sem cliente e sem data, claro e escuro.
- **Não fazer:** voltar a deixar o balão nativo aparecer (nas listas e datas ele aponta para o campo escondido); pôr o aviso fora do fluxo em todo lugar (encosta no rótulo da linha de baixo nos anúncios).

### Bug 53 · 2026-11-16 · Listas e datas com o visual do navegador; formulário de parear espremido
- **Pedido/sintoma:** os campos de lista (`<select>`) e de data (`<input type="date">`) abriam no visual do Windows, fora do padrão do painel. Em telas de ~1024 px, o formulário "Parear nova tela" zerava a largura de Nome e Local e a página rolava para o lado (colunas fixas somavam mais que o card).
- **Correção:** `Select` em `web/components/ui/input.tsx` agora é o Select do Radix, com as mesmas props do nativo (<option>/<optgroup> como filhos, value/defaultValue, name, required, onChange com e.target.value): nenhuma página mudou. `web/components/ui/date-input.tsx` (`DateInput`) troca o `<input type="date">` por um calendário em popover, mesmo valor AAAA-MM-DD, com um input escondido para o `required` e o `name`. Grade do parear passou de `lg:` para `xl:`. O campo de arquivo dos anúncios aceita arrastar e soltar (tipo errado mostra aviso). Conferido na 3334 (banco de teste): claro e escuro, lista dentro do `<dialog>` do horário, FormData do parear (som 0/1), soltar PNG e PDF.
- **Não fazer:** pôr Portal no Select ou no popover da data (dentro de `<dialog>` modal fica atrás da janela); option com value vazio vira o texto de "nada escolhido" (o Radix não aceita item vazio); trocar o input escondido da data por `readOnly` (o navegador deixa de cobrar o obrigatório).

### Bug 44 · 2026-11-15 · Ver anúncio e notícia abria outra aba
- **Pedido:** o olhinho do anúncio abria o arquivo em outra aba; ver o vídeo/imagem numa janela no painel, e o mesmo para as notícias antes de irem para as TVs.
- **Correção:** `web/components/ui/previa.tsx` (janela `<dialog>`, como a confirmação): vídeo com controles e som, ou imagem; setas na tela e no teclado passam os itens; Esc ou clique fora fecha (o vídeo para, a janela sai da página); botão Vertical/Horizontal quando o card tem a versão em pé. Anúncios: o olhinho abre a janela. Notícias: novo olhinho no canal e clique nos cards abrem a janela na ordem em que passam na TV. Conferido na 3334: vídeo tocando, Esc fechando, setas "2 de 3" e card vertical.

### Bug 43 · 2026-11-15 · PDF do relatório cortado à direita e com texto cinza
- **Sintoma:** em "Imprimir / PDF" a tabela saía cortada à direita (sem a coluna "Última" inteira) com uma barra de rolagem no papel; no tema escuro o texto saía cinza-claro.
- **Causa:** a tabela tem `min-w-[640px]` dentro de `overflow-x-auto` (para rolar no celular), mais largo que a folha A4. O tema escuro mantinha as cores claras de texto na impressão.
- **Correção:** na impressão a tabela perde a largura mínima e a rolagem (`print:min-w-0 print:overflow-visible`, letra `print:text-xs`); em `globals.css`, `@media print` troca as cores de `html.dark` pelas do tema claro. Conferido simulando a impressão (regras `@media print` aplicadas, 718 px = A4 em pé, tema escuro): a tabela cabe sem rolagem. **Não conferido:** o PDF de verdade gerado pelo navegador.

### Bug 42 · 2026-11-15 · Relatório sem filtro de telas
- **Pedido:** escolher quais telas entram no relatório do cliente.
- **Correção:** em `web/app/relatorios/page.tsx`, depois de gerar, aparecem as telas do relatório para marcar e desmarcar (com "Marcar/Desmarcar todas"). O filtro é feito no próprio painel, sobre as linhas que a API já devolve: inclui telas excluídas (identificadas por nome + local, que é o que fica gravado nas exibições). Cards, tabela e impressão seguem o filtro; com filtro, o cabeçalho lista as telas escolhidas. Sem mudança na API. Conferido na 3334 com 3 telas (uma excluída).

### Bug 39 · 2026-11-15 · Campos do formulário desalinhados quando um deles tem dica embaixo
- **Sintoma:** em Anúncios, com a dica embaixo de "Duração", os campos "Início" e "Fim" da mesma linha ficavam mais baixos.
- **Causa:** `Field` (`web/components/ui/input.tsx`) é um grid; esticado até a altura da linha, ele distribuía a sobra entre o rótulo e o campo.
- **Correção:** `content-start` no `Field`: rótulo e campo ficam sempre no topo (vale para todos os formulários). Conferido na 3334.

### Bug 5 · Linhas da lista espremidas no celular
- **Correção:** `grid grid-cols-[auto_minmax(0,1fr)] ... sm:flex`, e o bloco status+ações com `col-span-2 flex justify-between sm:contents`.
- **Não fazer:** voltar para `flex` puro nas linhas de Telas/Anúncios/Anunciantes.

### Bug 6 · Cabeçalho da tabela desalinhado
- **Causa:** hack de CSS com `display:block` na tabela.
- **Correção:** tabela com CSS normal; rolagem horizontal por um `div overflow-x-auto` em volta.

### Bug 7 · Relatório com "Local" em branco
- **Correção:** `l.local || '—'` em `web/app/relatorios/page.tsx`.

### Bug 16 · 2026-11-09 · Separadores "·" e "—" no texto e divisória solta no celular
- **Pedido:** tirar os pontinhos (·) e tracinhos (— –) do sistema e usar divisórias melhores.
- **Correção:** componente `Divisoria` (`web/components/ui/divisoria.tsx`, traço vertical fino). Valores vazios viraram texto: "Nunca", "Sem local", "Sem prazo", "A partir de…", "Até…" (`periodo()` em `lib/situacao.ts`). Título da aba: "Painel Visulora".
- **Cuidado:** em linha que quebra no celular a divisória fica sozinha no fim da linha. Nesses casos: `<Divisoria className="hidden sm:inline-block" />` e cada parte em `block sm:inline`.
- **Não fazer:** voltar a escrever "·", "—" ou "–" em texto do painel.

### Bug 10 · 2026-11-09 · Anúncio salvo sem tela não aparecia na TV
- **Sintoma:** TV pareada e online, "0 anúncios no ar", player em "Aguardando anúncios…".
- **Causa:** o anúncio foi salvo sem marcar nenhuma tela (`midia_telas` vazia); o formulário deixava.
- **Correção:** `salvar()` em `web/app/anuncios/page.tsx` recusa salvar sem tela, antes do upload.
- **Atualização 2026-11-10:** o formulário não escolhe mais tela. Quem escolhe o que passa em cada TV é a página da tela (`/telas/ordem`, botão Adicionar anúncio ou notícia, `POST /telas/:id/anuncios`). Anúncio sem tela é normal (a lista mostra "Não está em nenhuma tela"); a causa deste bug agora é esquecer de adicioná-lo à tela. `telas` na API de anúncios/notícias é opcional: sem ele as ligações ficam como estão (não mande `telas: []` por engano, isso tira o item de todas as telas).
- **Diagnóstico rápido:** TV sem anúncio → conferir `midia_telas`, `ativo` e `inicio/fim` do anúncio, e se o app está aberto na TV.

### Bug 13 · 2026-11-09 · Subpágina mostrava o título "Principal"
- **Causa:** a moldura procurava o título pela rota exata; `/telas/ordem` não existia no menu.
- **Correção:** `moldura.tsx` usa a seção (`/telas`) para título e item ativo do menu.

### Bug 19 · 2026-11-10 · "Vertical" girava a imagem para o lado errado
- **Sintoma:** com a TV em pé e o lado esquerdo para cima, escolher "Vertical, girada à direita" (90°) deixava anúncios e notícias de cabeça para baixo em relação à TV. Havia 4 opções e não ficava claro qual usar.
- **Causa:** o player gira o conteúdo no sentido horário. Para a TV com o lado esquerdo para cima o giro certo é 270°, e não 90°.
- **Correção:** o painel tem só **Horizontal** (0) e **Vertical** (lado esquerdo para cima, 270). A API aceita só 0 ou 270. O `schema.sql` converte telas antigas de 90 para 270 e de 180 para 0. Tudo o que a TV mostra (vídeo, imagem, notícia, código e avisos) fica dentro do mesmo bloco girado (`conteudo`).
- **Não fazer:** voltar a oferecer 90/180 sem uma TV real montada naquela posição.

### Bug 20 · 2026-11-10 · Posição da TV girava sem olhar a orientação real da tela
- **Sintoma:** com o MuMu em 1080x1920 (tela já em pé), a tela marcada Vertical mostrava a notícia em pé deitada de lado, e a marcada Horizontal ficava em pé.
- **Causa:** `girar()` aplicava 270° sempre que a tela era Vertical, supondo que a box entrega imagem deitada. Quando a box já entrega em pé, girava de novo.
- **Correção:** `girar()` compara a orientação real da tela (`altura > largura`) com a posição escolhida: igual → não gira; quer em pé numa tela deitada → 270°; quer deitada numa tela em pé → 90°. O card de notícia continua escolhido pela posição do painel. App 1.2 (versionCode 3). Conferido no MuMu em pé: Vertical preenche a tela sem girar; Horizontal gira 90° e fica na direção deitada.
- **Não fazer:** voltar a girar só pelo valor do painel, sem olhar o tamanho da tela.

### Bug 22 · 2026-11-12 · Escolher o horário de funcionamento no celular era ruim
- **Sintoma:** no Chrome do Android, o `<input type="time">` abre um relógio de ponteiro grande que cortava o botão "Definir".
- **Correção:** `CampoHora` em `web/components/horario-tela.tsx` é um `<select>` com horários de 15 em 15 min (no celular abre a lista nativa; no PC dá para digitar "18" para pular). Horário salvo fora da lista (ex.: 15:33) entra como opção extra. Horário novo começa em "--:--" e o formulário não salva vazio. Conferido em 375 px de largura: dois horários e o X cabem na mesma linha.
- **Não fazer:** voltar para `type="time"`. (A regra antiga de "não passar de 104 px" foi substituída pelo Bug 25.)
- **Atualização 2026-11-12 (seletor da ReUI):** a lista de 15 em 15 min não agradou. Agora `CampoHora` usa `web/components/ui/time-picker.tsx`, o time picker da ReUI (MIT, copiado do registro `radix-nova` de `github.com/keenthemes/reui`, com textos em PT-BR): digita 1800, 18:00 ou 930 (teclado numérico no celular) ou abre o relógio com colunas Hora e Min (minutos de 1 em 1 desde 2026-11-12; antes eram de 5 em 5). Dependências novas: `radix-ui` (popover) e `@types/react-dom`; `popover.tsx` e `input-group.tsx` em `components/ui` são versões enxutas do shadcn. Conferido em 375 px e no PC: escolher pelo relógio, digitar e o relógio aparecendo dentro do diálogo.
- **Não fazer:** pôr `PopoverPrimitive.Portal` no `popover.tsx`: o conteúdo vai para o `<body>` e fica atrás do `<dialog>` modal (camada de topo).
- **Lista de feriados no celular:** o `<ul>` em grid sem coluna definida crescia do tamanho do texto e o tipo ("nacional") saía da caixa. Agora tem `grid-cols-1` (o nome corta com reticências) e altura máxima com rolagem própria (`max-h-48 overflow-y-auto`).

### Bug 23 · 2026-11-12 · Página da tela (ordem dos anúncios) cortava na direita no celular
- **Sintoma:** no celular, o cartão da tela passava da borda direita (setas e X cortados) e o texto ficava espremido ao lado dos botões "Horário definido" e "Adicionar anúncio ou notícia".
- **Causa:** o `<ol>` dos itens era `grid` sem coluna definida: a coluna cresce até o tamanho do item e empurra o cartão para fora da tela (mesma causa da lista de feriados do Bug 22).
- **Correção:** em `web/app/telas/ordem/page.tsx`: `grid-cols-1` no `<ol>`; no celular o texto fica numa linha e os dois botões embaixo com a largura toda (no PC continua tudo numa linha); o ícone de arrastar some no celular (arrastar não funciona no toque, lá valem as setas), a miniatura fica com 72 px e a duração não quebra no meio. Conferido em 375 px: largura da página = largura da tela.
- **Não fazer:** lista em `grid` sem `grid-cols-1` (ou `minmax(0,1fr)`) quando os itens têm texto com `truncate`.

### Bug 24 · 2026-11-12 · Seletor de abas (Segmented) marcava a opção errada ou ficava pequeno
- **Sintoma:** em Anúncios, o fundo branco de "Mais recentes" ficava pequeno e torto à esquerda; no diálogo de horário (PC), "Sempre ligada" aparecia marcada com "Seguir horários" escolhido.
- **Causa:** `Segmented` (`web/components/ui/segmented.tsx`) media a posição do marcador uma vez só: antes da fonte carregar, ou com o diálogo ainda fechado (tudo mede 0), e nunca media de novo.
- **Correção:** um `ResizeObserver` nos botões mede de novo sempre que eles mudam de tamanho. Conferido: marcador com a mesma largura e posição do botão escolhido, na página e no diálogo.
- **Revisão no celular (375 px), mesmo dia:** nenhuma página passa da largura da tela. Barras de cima arrumadas no celular: botão principal com a largura toda (Parear tela, Novo anúncio, Novo canal, Novo anunciante), Atualizar e Sincronizar TVs lado a lado, abas e filtro de anunciante com a largura toda. No PC nada muda (classes `sm:`).

### Bug 25 · 2026-11-12 · No horário de funcionamento, o X de apagar caía para baixo no celular
- **Sintoma:** no diálogo de horário, o X de apagar o horário aparecia embaixo dos campos, não ao lado. O botão de copiar ao lado de "+ Horário" não era usado.
- **Causa:** a coluna da `Lista` em `web/components/horario-tela.tsx` era `grid` sem coluna definida: o campo de texto (20 letras de largura padrão) esticava a coluna e o X saía da linha. A mesma causa estava no `<ul>` do diálogo Adicionar (`web/components/adicionar-itens.tsx`).
- **Correção:** `grid-cols-1` nas duas listas. No celular, os dois campos dividem a linha (`flex-1`) com o X ao lado; no PC, cada campo tem 112 px. "Desliga no dia seguinte" foi para a linha de baixo. O botão de copiar foi tirado. O `Segmented` não desliza ao aparecer vindo de largura 0 (diálogo abrindo). Conferido em 360 px: horários, Adicionar, Parear, Editar tela, Novo anúncio, Novo canal (com 2 fontes) e Novo anunciante, sem nada passando da tela.
- **Não fazer:** lista em `grid` sem `grid-cols-1` quando tem campo de texto ou `truncate` dentro.

---


### Bug 50 · 2026-11-16 · Horário de funcionamento virou só anotação da tomada inteligente (app 1.18)
- **Pedido:** o horário do painel não deve ter ligação nenhuma com ligar e desligar a box: serve só para guardar o horário que vai na tomada inteligente.
- **O que mudou:** o app não segue mais o horário (saiu a tela preta "Fora do horário de funcionamento", a checagem a cada 15 s e o `Horario.ligada`); `Horario.kt` ficou só com a hora certa do comprovante. A playlist não manda mais `horarios` nem `feriados`, então player antigo (até a 1.17, ex.: Aquário na 1.15) também passa a tocar sempre. Salvar o horário não acorda mais as TVs. Os textos do painel e do README dizem que é anotação.
- **O que ficou:** o editor de horário (com feriados e cidade) e o selo "Fora do horário" na lista de telas, que evita mostrar "Offline" quando a tomada cortou a energia. A regra continua em `server/src/horarios.ts` com teste.
- **Não fazer:** voltar a mandar `horarios` na playlist: a Aquário 1.15 voltaria a ficar com a tela preta e a tentar dormir.
- **Depois (2026-11-18):** quem segue o horário agora é o servidor, mandando na tomada inteligente da tela pela Tuya (`server/src/tomadas.ts`, ciclo `seguirHorarios` em `app.ts`). O app continua sem seguir o horário.


## Ambiente / ferramentas (Windows)

### Bug 8 · Ferramentas que já atrapalharam
- **curl do Windows** não entende caminhos `/c/...` e estraga acentos ("é") → semear/chamar a API com script Node (`fetch`).
- **Saída do grep pelo hook rtk** vem alterada e já corrompeu uma senha copiada do `.env` → ler arquivos sensíveis e logs com Node, não com grep.
- **sed** falha com `#` no texto de substituição → editar com Node ou com o Edit.
- **ffmpeg drawtext** dá segfault (fontconfig) → usar `smptehdbars` para imagem de teste.
- **`cd ... && rm -f pasta/*`** é bloqueado pela checagem de segurança → não contornar; pedir ao usuário para apagar.
- **`require('postgres')`** em script solto retorna o módulo, não a função → usar `require('postgres').default`.
- **Print da TV pelo adb** (`screencap -p /sdcard/v.png`) fica no armazenamento do aparelho e aparece no gerenciador de arquivos (o usuário achou que era vídeo do app). Depois do `pull`, sempre `adb shell rm /sdcard/v.png`.
- **Player só sincroniza com o app aberto:** no MuMu, se o Lawnchair (tela inicial) estiver na frente, a TV fica "Offline". Na TV box o player é a tela inicial.

---

