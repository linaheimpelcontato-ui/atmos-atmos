-- Ida para produção — ensaio (decisão #21). SÓ LEITURA: cole no SQL Editor do Supabase (projeto atmos-PRD) e clique em Run.
-- Devolve a "impressão digital" da estrutura do schema public (tabelas e colunas, funções, políticas, gatilhos, permissões)
-- e dos buckets: só nomes e códigos curtos (md5), sem nenhum dado de cliente. Copie o resultado e mande de volta.
-- O mesmo SELECT roda no banco local do ensaio; o que for diferente aponta mudança feita pelo painel sem migration.
with
cols as (
  select c.relname t, left(md5(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),''), ',' order by a.attname)),10) h
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
  where n.nspname='public' and c.relkind in ('r','v','m','p') group by 1),
fns as (
  select p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' f,
         left(md5(pg_get_functiondef(p.oid)||coalesce(array_to_string(p.proacl,','),'')),10) h
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind in ('f','p')
    and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')),
pols as (
  select schemaname||'.'||tablename t, left(md5(string_agg(policyname||':'||cmd||':'||permissive||':'||array_to_string(roles,'|')||':'||coalesce(qual,'')||':'||coalesce(with_check,''), ',' order by policyname)),10) h
  from pg_policies where schemaname in ('public','storage') group by 1),
trg as (
  select c.relname t, left(md5(string_agg(pg_get_triggerdef(g.oid), ',' order by g.tgname)),10) h
  from pg_trigger g join pg_class c on c.oid=g.tgrelid join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and not g.tgisinternal group by 1),
grs as (
  select table_name t, left(md5(string_agg(grantee||':'||privilege_type, ',' order by grantee, privilege_type)),10) h
  from information_schema.role_table_grants
  where table_schema='public' and grantee in ('anon','authenticated','service_role') group by 1)
select jsonb_pretty(jsonb_build_object(
  'tabelas', (select jsonb_object_agg(t,h) from cols),
  'funcoes', (select jsonb_object_agg(f,h) from fns),
  'politicas', (select jsonb_object_agg(t,h) from pols),
  'gatilhos', (select jsonb_object_agg(t,h) from trg),
  'permissoes', (select jsonb_object_agg(t,h) from grs),
  'rls_ligado', (select jsonb_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity),
  'buckets', (select jsonb_object_agg(id, jsonb_build_object('public',public,'limite',file_size_limit,'tipos',allowed_mime_types)) from storage.buckets)
)) as resultado;
