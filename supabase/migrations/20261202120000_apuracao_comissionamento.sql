-- Apuracao de comissionamento dos vendedores.
--
-- Substitui o "RELATORIO DE VENDAS.xlsx", que tinha uma aba por mes (abril a
-- novembro/2026, 112 vendas). O que a planilha nao conseguia garantir, e que
-- as tabelas aqui garantem:
--
--  * NOME DE VENDEDOR. A planilha tem 11 grafias para 6 pessoas -- "EMANUEL",
--    "EMMANUEL" e "EMMANUEL MELANIO" sao a mesma pessoa, e cada grafia virava
--    um total separado na hora de somar. Aqui vendedor e' chave estrangeira.
--  * NOVO + RECOMPRA = TOTAL. Vale nas 112 vendas da planilha, por disciplina
--    de quem digitava. Aqui e' `check`.
--  * QUANDO O DINHEIRO ENTROU. Na planilha era uma coluna por mes, e as
--    celulas acabavam com comissao, texto ("Misto(Recompra e nova venda)") ou
--    parcela futura misturados ao valor recebido. Aqui cada entrada de
--    dinheiro e' uma linha, com data e com `previsto` separando o que caiu do
--    que foi so' combinado.
--  * DIFERENCA DE PAGAMENTO EXPLICADA. Em outubro um vendedor recebeu R$
--    1.000,00 acima da regra, sem nada escrito. Aqui qualquer valor fora da
--    regra entra em `ajuste`, que exige `ajuste_motivo`.

-- O papel `comissionamento` e' criado em 20261202110000_papel_comissionamento.sql,
-- sozinho, porque `alter type ... add value` nao pode ter o valor usado na
-- mesma transacao. Aqui ele ja' existe e pode ser citado nas politicas.

-- ---------------------------------------------------------------------------
-- Vendedores
-- ---------------------------------------------------------------------------
create table if not exists public.comissao_vendedores (
  id                     uuid primary key default gen_random_uuid(),
  nome                   text not null unique,
  -- Grafias alternativas, para a importacao da planilha casar "EMANUEL" e
  -- "EMMANUEL MELANIO" com a mesma pessoa em vez de criar tres vendedores.
  apelidos               text[] not null default '{}',
  fixo_mensal            numeric(12,2) not null default 0 check (fixo_mensal >= 0),
  -- Percentual por vendedor, para quando alguem negociar diferente. O padrao
  -- e' a regra da casa: 5% nova venda, 1% recompra.
  percentual_nova_venda  numeric(6,4) not null default 0.0500
                           check (percentual_nova_venda >= 0 and percentual_nova_venda <= 1),
  percentual_recompra    numeric(6,4) not null default 0.0100
                           check (percentual_recompra >= 0 and percentual_recompra <= 1),
  ativo                  boolean not null default true,
  observacao             text,
  criado_em              timestamptz not null default now(),
  atualizado_em          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Vendas
-- ---------------------------------------------------------------------------
create table if not exists public.comissao_vendas (
  id                uuid primary key default gen_random_uuid(),
  -- Numero do pedido como a planilha registra: "571", "129-01", "093-07",
  -- "MONETIZZE (MOUNJAX)". Texto porque nao e' sempre numero.
  pedido            text,
  cliente_nome      text not null,
  cnpj              text,
  vendedor_id       uuid not null references public.comissao_vendedores(id) on delete restrict,
  data_pagamento    date,
  -- Mes em que a venda foi fechada (a aba da planilha). Sempre dia 1.
  competencia       date not null,
  valor_total       numeric(14,2) not null check (valor_total >= 0),
  valor_nova_venda  numeric(14,2) not null default 0 check (valor_nova_venda >= 0),
  valor_recompra    numeric(14,2) not null default 0 check (valor_recompra >= 0),
  -- Onde a venda entrou. A planilha usa a coluna do pedido para isso.
  canal             text not null default 'direto'
                      check (canal in ('direto', 'monetizze', 'braip', 'tiktok', 'outro')),
  observacao        text,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),

  -- A invariante que a planilha respeitava sem obrigar: a divisao entre nova
  -- venda e recompra tem de cobrir a venda inteira. Sem isto, parte do pedido
  -- fica sem percentual nenhum e a comissao sai menor sem ninguem notar.
  -- Tolerancia de um centavo para divisao de porcentagem.
  constraint comissao_vendas_divisao_cobre_total
    check (abs(valor_nova_venda + valor_recompra - valor_total) <= 0.01)
);

create index if not exists comissao_vendas_competencia_idx
  on public.comissao_vendas (competencia desc);
create index if not exists comissao_vendas_vendedor_idx
  on public.comissao_vendas (vendedor_id, competencia desc);

-- ---------------------------------------------------------------------------
-- Recebimentos: cada entrada de dinheiro de uma venda
-- ---------------------------------------------------------------------------
create table if not exists public.comissao_recebimentos (
  id            uuid primary key default gen_random_uuid(),
  venda_id      uuid not null references public.comissao_vendas(id) on delete cascade,
  -- Mes em que o dinheiro entrou (ou vai entrar, se previsto). Sempre dia 1.
  competencia   date not null,
  data_prevista date,
  valor         numeric(14,2) not null check (valor > 0),
  forma         text not null default 'pix'
                  check (forma in ('pix', 'cartao', 'boleto', 'transferencia', 'plataforma', 'outro')),
  -- Parcela combinada que ainda nao caiu: entra na previsao, nunca na comissao
  -- a pagar. E' a separacao que a planilha nao tinha, e por isso agosto pagou
  -- comissao cheia de venda que entrou pela metade.
  previsto      boolean not null default false,
  observacao    text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists comissao_recebimentos_venda_idx
  on public.comissao_recebimentos (venda_id);
create index if not exists comissao_recebimentos_competencia_idx
  on public.comissao_recebimentos (competencia desc) where previsto = false;

-- ---------------------------------------------------------------------------
-- Fechamento mensal por vendedor
-- ---------------------------------------------------------------------------
create table if not exists public.comissao_fechamentos (
  id             uuid primary key default gen_random_uuid(),
  vendedor_id    uuid not null references public.comissao_vendedores(id) on delete cascade,
  competencia    date not null,
  -- Copia do fixo no momento do fechamento: aumento de salario depois nao
  -- pode reescrever folha que ja' foi paga.
  fixo           numeric(12,2) not null default 0,
  -- Comissao de meses anteriores que nao foi paga junto ("A Receber de ...").
  saldo_anterior numeric(12,2) not null default 0,
  ajuste         numeric(12,2) not null default 0,
  ajuste_motivo  text,
  -- Comissao calculada pela regra, gravada no fechamento para o historico nao
  -- mudar se alguem editar uma venda antiga.
  comissao       numeric(12,2) not null default 0,
  total          numeric(12,2) not null default 0,
  pago_em        date,
  observacao     text,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),

  unique (vendedor_id, competencia),

  -- Pagar fora da regra e' permitido; pagar fora da regra sem dizer por que
  -- nao e'. Foi o que aconteceu com os R$ 1.000,00 de outubro.
  constraint comissao_fechamentos_ajuste_tem_motivo
    check (ajuste = 0 or (ajuste_motivo is not null and length(btrim(ajuste_motivo)) > 0))
);

-- ---------------------------------------------------------------------------
-- Acesso
-- ---------------------------------------------------------------------------
-- Folha de pagamento: so' admin e quem tem o papel de comissionamento.
do $$
declare t text;
begin
  foreach t in array array[
    'comissao_vendedores', 'comissao_vendas', 'comissao_recebimentos', 'comissao_fechamentos'
  ] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    -- Idempotente como o resto do projeto: sem o drop, reaplicar o arquivo
    -- (ou retomar um `db push` que falhou no meio) aborta aqui.
    execute format('drop policy if exists "comissionamento gerencia %1$s" on public.%1$I', t);
    execute format(
      'create policy "comissionamento gerencia %1$s" on public.%1$I '
      'for all to authenticated '
      'using (public.has_role(''admin'') or public.has_role(''comissionamento'')) '
      'with check (public.has_role(''admin'') or public.has_role(''comissionamento''))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- atualizado_em
-- ---------------------------------------------------------------------------
create or replace function public.comissao_toca_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'comissao_vendedores', 'comissao_vendas', 'comissao_recebimentos', 'comissao_fechamentos'
  ] loop
    execute format('drop trigger if exists %1$s_atualizado_em on public.%1$I', t);
    execute format(
      'create trigger %1$s_atualizado_em before update on public.%1$I '
      'for each row execute function public.comissao_toca_atualizado_em()', t);
  end loop;
end $$;
