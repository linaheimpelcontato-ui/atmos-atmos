-- Só leitura (decisão #27): lista os produtos (ativos e inativos) e os fornecedores de produção
-- para casar com a planilha Base de Dados. Não mostra CPF nem dados bancários.
-- Uso: SQL Editor do Supabase (projeto atmos-PRD) → Run → botão de exportar o resultado em CSV.
select 'produto' as tipo_linha,
       p.id::text as id,
       p.type as tipo,
       p.name as nome,
       p.is_active as ativo,
       p.source_id as apelido,
       s.name as fornecedor_atual,
       p.variables->>'priceTier' as faixa_guia,
       p.variables->>'guideLimit' as limite_guia,
       (select string_agg(v->>'name', ' ; ' order by ord)
          from jsonb_array_elements(case when jsonb_typeof(p.variables->'variations') = 'array'
                                         then p.variables->'variations' else '[]'::jsonb end)
               with ordinality as x(v, ord)) as variacoes,
       null::text as cnpj,
       null::boolean as tem_cpf
  from public.products p
  left join public.suppliers s on s.id = p.supplier_id
union all
select 'fornecedor', s.id::text, null, s.name, s.is_active, null, s.legal_name, null, null, null,
       s.cnpj, (coalesce(s.cpf, '') <> '')
  from public.suppliers s
order by 1, 3, 4;
