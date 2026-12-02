-- Papel `comissionamento`: quem pode ver e apurar a comissão dos vendedores.
--
-- Separado de `admin` porque comissão é salário: quem cuida de folha precisa
-- desta tela e não precisa do sistema inteiro, e um vendedor não deve ver a
-- comissão do colega.
--
-- Este comando está SOZINHO no arquivo de propósito, como em
-- 20260901310000_papel_trafego.sql. `alter type ... add value` não pode ter o
-- valor novo USADO na mesma transação, e o Supabase envolve cada migração numa
-- transação — as tabelas e políticas que citam o papel ficam na migração
-- seguinte.

alter type public.app_role add value if not exists 'comissionamento';
