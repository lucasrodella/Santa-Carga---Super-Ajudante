-- Rodado a cada inicialização; só cria o que ainda não existe.

-- Totem = TV + TV box ligadas numa tomada inteligente, num estabelecimento parceiro.
create table if not exists totens (
  id serial primary key,
  nome text not null,
  local text,
  -- Tomada inteligente (Tuya / Smart Life) que liga e desliga a TV e a box, seguindo o horário de funcionamento
  tomada_id text unique,
  -- Horário de funcionamento. null = sempre ligado.
  -- Formato: { "dias": [[["08:00","18:00"]], ... 7 dias, 0 = domingo], "feriado": [["09:00","13:00"]] ou null }
  horarios jsonb,
  -- Cidade do totem (código do IBGE), para saber os feriados estaduais e municipais
  uf text default 'SP',
  cidade text default 'Presidente Prudente',
  cidade_ibge int default 3541406,
  -- Último estado que o horário mandou e a tomada aceitou. Ligar ou desligar pelo painel não mexe aqui: vale até a próxima virada.
  tomada_alvo boolean,
  -- O que o sistema quer da tomada (ligar, origem, quem, desde, aceito_em) e se o estado real já foi conferido nela
  tomada_pedido jsonb,
  tomada_conferida boolean not null default false,
  -- Abaixo deste consumo (W), com a tomada ligada, a TV não está funcionando
  limite_w real not null default 5,
  -- Problema que o monitor está vendo agora (offline, desligada, sem_consumo) e desde quando
  problema text,
  problema_desde timestamptz,
  -- Quando o horário foi gravado na nuvem da Tuya pela última vez, e o erro se não deu
  timers_em timestamptz,
  timers_erro text,
  criado_em timestamptz not null default now()
);

-- Feriados baixados da internet (ver server/src/horarios.ts)
create table if not exists feriados (
  data date not null,
  escopo text not null,  -- 'BR', sigla do estado ('SP') ou código IBGE da cidade ('3541406')
  tipo text not null,    -- nacional, estadual ou municipal
  nome text not null,
  primary key (data, escopo)
);
-- Quando cada ano foi baixado de cada fonte (para não baixar todo dia)
create table if not exists feriados_buscas (
  ano int not null,
  tipo text not null,
  em timestamptz not null,
  primary key (ano, tipo)
);

-- Quem entra no painel. Enquanto não houver nenhum, vale o ADMIN_USER/ADMIN_PASSWORD do .env.
create table if not exists administradores (
  id serial primary key,
  nome text not null,
  usuario text not null,
  senha_hash text not null,             -- scrypt "sal:hash" (ver app.ts)
  criado_em timestamptz not null default now()
);
create unique index if not exists administradores_usuario on administradores (lower(usuario));


-- Histórico de liga e desliga. origem: 'horario' e 'painel' (comandos do sistema) ou 'tomada' (botão da tomada, app
-- Smart Life ou o temporizador da própria tomada, copiado do histórico da Tuya, que só guarda alguns dias).
create table if not exists tomada_eventos (
  id bigserial primary key,
  totem_id int references totens(id) on delete set null,
  tomada_id text not null,
  em timestamptz not null,
  ligada boolean not null,
  origem text not null check (origem in ('horario', 'painel', 'tomada')),
  quem text -- nome do administrador, quando foi pelo painel
);
create unique index if not exists tomada_eventos_unico on tomada_eventos (tomada_id, em, ligada);
create index if not exists tomada_eventos_totem on tomada_eventos (totem_id, em);
