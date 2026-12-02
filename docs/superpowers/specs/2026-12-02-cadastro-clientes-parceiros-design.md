# Cadastro de clientes e parceiros — desenho

## Por quê

O relatório de veiculação de cada empresa é entregue a ela, então tem que morar na página dela. O relatório do mês com todos juntos confunde. Falta também um cadastro das empresas: os **clientes** (anunciantes) e os **parceiros** (os locais dos totens). O parceiro cede o espaço e, em troca, passa os vídeos dele de graça, por isso também tem relatório próprio.

## Objetivos

- Um cadastro só de empresas. Cada uma é marcada como **cliente**, **parceiro** ou as duas coisas.
- Dados do cadastro, **só contato**: nome, CNPJ/CPF, responsável, WhatsApp, e-mail, endereço e observações. Só o nome é obrigatório.
- Cada totem fica ligado a um parceiro. Um parceiro pode ter mais de um totem.
- Página de cada empresa com:
  - o cadastro, que dá para editar;
  - os totens dela, se for parceiro;
  - o relatório do mês (total, por totem, gráfico por dia, campanhas, histórico mês a mês);
  - as imagens e o prompt do Google Flow.
- Envio dos PDFs na lista de empresas. Cada PDF é ligado a um cadastro: escolher um que já existe ou criar um novo só com o nome.

## Fora do escopo agora

- Contrato, valores e vencimento.
- O relatório geral do mês com todas as empresas juntas, que sai do painel.

## Abordagens

- **A, escolhida:** "Clientes" entra no lugar de "Relatórios" no menu. A lista tem filtros e o envio de PDFs, e a página da empresa junta tudo dela.
- **B, descartada:** "Clientes" e "Relatórios" separados no menu. É mais um item, e o envio fica longe de quem ele alimenta.

## Como fica

**Menu**
- "Relatórios" vira **Clientes** e passa a usar o caminho `/clientes`.
- O cartão "kWh no mês" da Principal deixa de apontar para `/relatorios` e passa a apontar para `/totens`.

**Lista (`/clientes`)**
- Abas Todos | Clientes | Parceiros e um seletor de mês (abre no mês passado).
- Botões **Enviar PDFs** e **+ Novo cadastro**.
- Cada linha mostra:
  - o nome;
  - as marcas Cliente e/ou Parceiro;
  - quantos totens tem, se for parceiro;
  - as exibições do mês escolhido (— quando não tem).
- Sem cadastros, mostra o estado vazio.

**Página da empresa (`/clientes/empresa?id=&mes=`)**
- **Cadastro:** cartão com os dados e um botão Editar, que abre um formulário com os mesmos campos e as duas marcas.
- **Excluir:** só é permitido para empresa sem campanhas gravadas. Com campanhas, aparece um aviso.
- **Totens:** lista com link para a página de cada um. Aparece só para parceiro.
- **Relatório:** seletor de mês e o mesmo conteúdo de hoje da página do cliente.
- **Imagem para o cliente e imagens:** iguais a hoje.

**Cadastro novo**
- Formulário com os mesmos campos.
- Pelo menos uma marca (cliente ou parceiro) é obrigatória.
- Nome repetido é recusado, sem diferença de acento e maiúscula.

**Totem**
- O formulário de editar ganha o campo **Parceiro**, uma lista só com as empresas marcadas como parceiro, mais a opção "Nenhum".
- O cartão do totem mostra o parceiro com link.
- A lista de totens mostra o parceiro.

**Envio de PDFs**
- O campo "Cliente", que hoje é texto livre, vira uma lista com:
  - os cadastros que já existem;
  - "Cadastrar «nome sugerido»".
- A sugestão continua igual a hoje: a campanha já conhecida, depois o mesmo começo do nome, depois o nome igual.
- Ao cadastrar por aqui, a empresa nasce marcada só como cliente. Se o nome bate com um parceiro, a sugestão é o próprio parceiro.

## Dados

- A tabela `anunciantes` continua, sem renomear, porque já está vazia e é referenciada por `campanhas` e `imagens`.
- Colunas novas, criadas no início do servidor se faltarem, como foi feito com `totens.terminal`:
  - `cliente` e `parceiro`: bool, padrão `cliente = true` e `parceiro = false`;
  - `documento`, `responsavel`, `whatsapp`, `email`, `endereco` e `observacoes`: texto.
- `totens.parceiro_id`: referência a `anunciantes(id)`.
  - Excluir a empresa deixa o totem sem parceiro.
  - Desmarcar "parceiro" de uma empresa que tem totens é recusado (409) com o aviso "Esta empresa tem totens. Tire os totens dela antes."
- O backup já copia `anunciantes` e `totens`, então as colunas novas vão junto.

## API

- As rotas mudam o mínimo:
  - `GET /clientes` devolve os campos novos, mais `totens` (quantos) e `total` (exibições do `mes`, que é opcional).
  - `GET /clientes/:id` também devolve os campos novos e `totens: [{id, nome}]`.
  - `POST /clientes` cria uma empresa.
  - `PUT /clientes/:id` passa a receber o cadastro inteiro.
  - `DELETE /clientes/:id` responde 409 quando há campanhas.
- `PUT /totens/:id` aceita `parceiro_id`, que pode ser null. Um id que não é parceiro dá 400. `GET /totens` devolve `parceiro_id` e `parceiro`.
- `POST /veiculacao/gravar`: a escolha do cliente passa a ser `{cliente_id}` ou `{cliente: "nome novo"}`. O texto livre continua aceito como "cadastrar novo".
- Sai `GET /veiculacao?mes` (o relatório geral) e o teste dele.

## Decisões minhas

- Os 3 parceiros atuais são cadastrados à mão e ligados pela página do totem. Nada é criado sozinho a partir do nome dos totens.
- O "Totem Teste" continua como está.
- O campo `local` do totem continua: é a posição dentro do parceiro ou a rua, e não é o cadastro.
- Página da empresa em `/clientes/empresa?id=`, porque o painel é exportação estática e não tem rotas dinâmicas.
- WhatsApp e e-mail sem validação rígida, só com limite de tamanho. O WhatsApp vira link `wa.me` quando tem 10 ou mais dígitos.
