-- SQLite. Rodado a cada inicialização; só cria o que ainda não existe.
-- Datas e horas: texto ISO em UTC ('2026-11-27T23:00:00.000Z'); booleanos: 0/1; JSON: texto (ver banco.ts).

-- Totem = TV + TV box ligadas numa tomada inteligente, num estabelecimento parceiro.
create table if not exists totens (
  id integer primary key,
  nome text not null,
  local text,
  -- Tomada inteligente (Tuya / Smart Life) que liga e desliga a TV e a box, seguindo o horário de funcionamento
  tomada_id text unique,
  -- Horário de funcionamento. null = sempre ligado.
  -- Formato: { "dias": [[["08:00","18:00"]], ... 7 dias, 0 = domingo], "feriado": [["09:00","13:00"]] ou null }
  horarios text,
  -- Os 3 horários guardados (ex.: normal, fim de ano): { "ativo": 0 a 2, "lista": [3 no formato acima] }. O ativo é copiado
  -- em `horarios`, que é o que vale. null = nunca usou os presets
  horarios_presets text,
  -- Cidade do totem (código do IBGE), para saber os feriados estaduais e municipais
  uf text default 'SP',
  cidade text default 'Presidente Prudente',
  cidade_ibge int default 3541406,
  -- Último estado que o horário mandou e a tomada aceitou. Ligar ou desligar pelo painel não mexe aqui: vale até a próxima virada.
  tomada_alvo integer,
  -- O que o sistema quer da tomada (ligar, origem, quem, desde, aceito_em) e se o estado real já foi conferido nela
  tomada_pedido text,
  tomada_conferida integer not null default 0,
  -- 1 = ligada fora do horário (botão, app, queda de energia) o sistema desliga de novo; 0 = só liga e desliga na virada do horário
  vigiar integer not null default 1,
  -- Tolerância: ligada fora do horário fica ligada estes minutos antes de o sistema desligar; null = desliga na hora
  vigiar_minutos integer,
  -- Abaixo deste consumo (W), com a tomada ligada, a TV não está funcionando
  limite_w real not null default 20,
  -- Problema que o monitor está vendo agora (offline, desligada, sem_consumo) e desde quando
  problema text,
  problema_desde text,
  -- Quando o horário foi gravado na nuvem da Tuya pela última vez, e o erro se não deu
  timers_em text,
  timers_erro text,
  criado_em text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Feriados baixados da internet (ver server/src/horarios.ts)
create table if not exists feriados (
  data text not null,
  escopo text not null,  -- 'BR', sigla do estado ('SP') ou código IBGE da cidade ('3541406')
  tipo text not null,    -- nacional, estadual ou municipal
  nome text not null,
  primary key (data, escopo)
);
-- Quando cada ano foi baixado de cada fonte (para não baixar todo dia)
create table if not exists feriados_buscas (
  ano int not null,
  tipo text not null,
  em text not null,
  primary key (ano, tipo)
);

-- Quem entra no painel. Enquanto não houver nenhum, vale o ADMIN_USER/ADMIN_PASSWORD do .env.
create table if not exists administradores (
  id integer primary key,
  nome text not null,
  usuario text not null,
  senha_hash text not null,             -- scrypt "sal:hash" (ver app.ts)
  criado_em text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create unique index if not exists administradores_usuario on administradores (lower(usuario));


-- Histórico de liga e desliga. origem: 'horario' e 'painel' (comandos do sistema) ou 'tomada' (botão da tomada, app
-- Smart Life ou o temporizador da própria tomada, copiado do histórico da Tuya, que só guarda alguns dias).
create table if not exists tomada_eventos (
  id integer primary key,
  totem_id int references totens(id) on delete set null,
  tomada_id text not null,
  em text not null,
  ligada integer not null,
  origem text not null check (origem in ('horario', 'painel', 'tomada')),
  quem text -- nome do administrador, quando foi pelo painel
);
create unique index if not exists tomada_eventos_unico on tomada_eventos (tomada_id, em, ligada);
create index if not exists tomada_eventos_totem on tomada_eventos (totem_id, em);

-- Monitor (a cada 3 min): mudanças de conexão/energia da tomada, base do relatório de tempo no ar.
-- no_ar = tomada conectada e ligada.
create table if not exists estado_eventos (
  id integer primary key,
  totem_id int not null references totens(id) on delete cascade,
  em text not null,
  online integer not null,
  ligada integer,
  no_ar integer not null
);
create index if not exists estado_eventos_totem on estado_eventos (totem_id, em);

-- Consumo lido a cada ciclo do monitor (W), guardado 90 dias: gráfico do dia e kWh do relatório
create table if not exists consumo (
  totem_id int not null references totens(id) on delete cascade,
  em text not null,
  potencia_w real not null,
  primary key (totem_id, em)
);

-- Um alerta por incidente. aberto_em = quando o problema começou; avisado_em = último aviso que chegou no Telegram
create table if not exists alertas (
  id integer primary key,
  totem_id int not null references totens(id) on delete cascade,
  tipo text not null check (tipo in ('offline', 'desligada', 'sem_consumo')),
  aberto_em text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  fechado_em text,
  avisado_em text
);
create index if not exists alertas_totem on alertas (totem_id, aberto_em);

-- Ajustes do sistema (ex.: tuya_expira_em = 'AAAA-MM-DD')
create table if not exists config (
  chave text primary key,
  valor text not null
);

-- ---------- Veiculação: "Relatório de Inserções Analítico" (PDF do sistema da Santa Carga), enviado no painel ----------
-- Cliente que anuncia nos totens (a fase 2 chama de anunciante); o nome é o que vai na imagem do relatório
create table if not exists anunciantes (
  id integer primary key,
  nome text not null unique,
  criado_em text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- Campanha = um anúncio na Santa Carga. id = "ID Campanha" do PDF, o mesmo todo mês
create table if not exists campanhas (
  id text primary key,
  anunciante_id int not null references anunciantes(id) on delete cascade,
  nome text not null,
  tipo text
);
-- Exibições por dia e totem. Totem com exibições não pode ser excluído (references sem cascade)
create table if not exists exibicoes (
  campanha_id text not null references campanhas(id) on delete cascade,
  totem_id int not null references totens(id),
  dia text not null, -- AAAA-MM-DD
  quantidade int not null,
  primary key (campanha_id, totem_id, dia)
);
create index if not exists exibicoes_dia on exibicoes (dia);
-- Cada PDF gravado: período, total e quem enviou
create table if not exists importacoes (
  id integer primary key,
  campanha_id text not null references campanhas(id) on delete cascade,
  inicio text not null,
  fim text not null,
  emissao text,
  total int not null,
  arquivo text,
  em text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  quem text
);
-- Imagens para o prompt do Google Flow. anunciante_id null = imagem geral (mascote, referência de estilo).
-- O arquivo fica em <pasta do banco>/imagens/<arquivo>, fora do banco (o Drive faz o backup)
create table if not exists imagens (
  id integer primary key,
  anunciante_id int references anunciantes(id) on delete cascade,
  tipo text not null check (tipo in ('logo', 'mascote', 'referencia', 'outra')),
  nome text not null,
  arquivo text not null,
  criado_em text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
