-- Precisão de 15 casas decimais no dinheiro.
--
-- Era `numeric(20,10)`, posta em 20261001120000 quando o problema era custo de
-- micro-dose virando zero na sexta casa. Agora o pedido é o cálculo exato das
-- fichas técnicas do CATÁLOGO 2026 (FT-ROT-30-2026-11-17), cujas quantidades
-- declaradas chegam a 6 casas decimais em miligrama: 0,020100 mg de vitamina D3
-- sobre um insumo cotado por quilo cai muito abaixo da décima casa no custo por
-- dose.
--
-- `numeric(25,15)` dá 10 dígitos antes da vírgula -- os mesmos de antes, o que
-- preserva qualquer valor já gravado -- e 15 depois. Alargar escala não mexe no
-- dado existente: o que estava com 10 casas continua igual, só passa a caber
-- mais daqui para frente.
--
-- A escala é a mesma do `arredondarCusto` no front, que foi para 15 casas na
-- mesma data. As duas precisam andar juntas: front mais fino que o banco é
-- precisão que se perde na gravação, banco mais fino que o front é coluna que
-- nunca se usa.
--
-- LIMITE HONESTO: o navegador calcula em `double`, que carrega de 15 a 17
-- dígitos SIGNIFICATIVOS no total. Num custo por dose as 15 casas decimais
-- cabem inteiras; num valor de milhares de reais, os últimos dígitos decimais
-- são resíduo binário e não precisão. A coluna aguenta mais do que o
-- navegador consegue produzir, e isso é de propósito -- a conta no Postgres
-- (`numeric`, precisão arbitrária) pode usar o que o front não alcança.

do $$
declare
  col record;
  n integer := 0;
begin
  for col in
    select table_name, column_name
    from information_schema.columns
    where table_schema = 'public'
      and data_type = 'numeric'
      and numeric_precision = 20
      and numeric_scale = 10
      and table_name in ('precificacoes', 'materias_primas', 'embalagens', 'formulas', 'lotes')
  loop
    execute format(
      'alter table public.%I alter column %I type numeric(25,15)',
      col.table_name, col.column_name);
    n := n + 1;
  end loop;
  raise notice 'colunas alargadas para numeric(25,15): %', n;
end $$;
