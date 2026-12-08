-- Etapa 8.1 — Perfis de acesso do financeiro e histórico de alterações (decisão #18, §5.11).
-- Perfis: Administrador (sócio = is_full_admin), Financeiro, Contabilidade, Comercial.
--  * Financeiro: lança, baixa, anexa, concilia, exporta; não reabre mês nem projeto (já só sócio),
--    não edita o plano de contas, não vê dados bancários de fornecedor (tabela já só de sócio).
--  * Contabilidade: só leitura e exportação; sem propostas e sem dados bancários de fornecedor.
--  * Comercial: só o resultado dos projetos em que é o vendedor (vendedor ligado à pessoa).
-- Quem já tem o módulo financeiro continua com o perfil Financeiro (comportamento de antes).
-- Histórico: toda mudança em lançamento e baixa fica gravada com quem, quando, ação, motivo e antes/depois.
BEGIN;

ALTER TABLE public.admin_permissions
  ADD COLUMN finance_role text CHECK (finance_role IN ('financeiro','contabilidade','comercial')),
  ADD COLUMN seller_id uuid REFERENCES public.sellers(id) ON DELETE SET NULL;

-- Perfil efetivo de uma pessoa (uso interno).
CREATE FUNCTION finance_private.role_of(_user_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN _user_id IS NULL OR NOT public.has_role(_user_id,'admin') THEN NULL
  WHEN public.is_full_admin(_user_id) THEN 'admin'
  ELSE (SELECT CASE
     WHEN 'financeiro'=ANY(ap.allowed_modules) THEN CASE WHEN ap.finance_role='contabilidade' THEN 'contabilidade' ELSE 'financeiro' END
     WHEN ap.finance_role='comercial' AND ap.seller_id IS NOT NULL THEN 'comercial' END
   FROM public.admin_permissions ap WHERE ap.user_id=_user_id) END;
$$;
REVOKE ALL ON FUNCTION finance_private.role_of(uuid) FROM PUBLIC,anon,authenticated;

-- Perfil de quem está logado (usado em políticas e nos dispatchers).
CREATE FUNCTION public.finance_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT finance_private.role_of(auth.uid());
$$;
REVOKE ALL ON FUNCTION public.finance_role() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.finance_role() TO authenticated,service_role;

CREATE FUNCTION finance_private.project_is_mine(p_project uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.finance_projects f JOIN public.proposals pr ON pr.id=f.proposal_id
  JOIN public.admin_permissions ap ON ap.user_id=auth.uid()
  WHERE f.id=p_project AND ap.seller_id IS NOT NULL AND pr.seller_id=ap.seller_id);
$$;
REVOKE ALL ON FUNCTION finance_private.project_is_mine(uuid) FROM PUBLIC,anon,authenticated;

-- Autorização dos comandos por perfil.
CREATE OR REPLACE FUNCTION finance_private.authorize_command(action text, p jsonb)
 RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public' AS $function$
DECLARE segment text; r text:=public.finance_role();
BEGIN
 IF action='supplier.link' THEN RETURN finance_private.require_module('cadastros');END IF;
 IF action IN ('proposal.save','prospect.create','proposal.transition') THEN
  IF action IN ('proposal.save','proposal.transition') AND p->>'proposal_id' IS NOT NULL THEN
   SELECT x.segment INTO segment FROM public.proposals x WHERE id=(p->>'proposal_id')::uuid;
   IF segment IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
   IF NOT public.has_admin_segment(segment) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE='42501';END IF;
  END IF;
  segment:=coalesce(CASE WHEN action='prospect.create' THEN p->>'segment' ELSE p#>>'{proposal,segment}' END,segment,'b2c');
  IF auth.uid() IS NULL OR NOT public.has_admin_segment(segment) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE='42501';END IF;
  RETURN auth.uid();
 END IF;
 IF action='team.role.save' THEN
  IF auth.uid() IS NULL OR NOT public.is_full_admin(auth.uid()) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN: partners only' USING ERRCODE='42501';END IF;
  RETURN auth.uid();
 END IF;
 IF r='comercial' AND action IN ('filter.save','filter.delete') THEN RETURN auth.uid(); END IF;
 IF r='contabilidade' AND action NOT IN ('filter.save','filter.delete','export.create') THEN
  RAISE EXCEPTION 'MODULE_FORBIDDEN: read-only profile' USING ERRCODE='42501';
 END IF;
 IF r='financeiro' AND action IN ('chart.save','chart.delete') THEN
  RAISE EXCEPTION 'MODULE_FORBIDDEN: partners only' USING ERRCODE='42501';
 END IF;
 RETURN finance_private.require_module();
END $function$;

-- Contabilidade não lê propostas pelo módulo financeiro (só se tiver o segmento comercial).
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.admin_module_row_access(text,jsonb,boolean)'::regprocedure);
 IF position('RETURN (public.has_admin_segment(seg) OR (NOT p_write AND public.has_admin_module(''financeiro'')))' IN def)=0 THEN
  RAISE EXCEPTION '8.1: anchor not found in admin_module_row_access'; END IF;
 EXECUTE replace(def,'RETURN (public.has_admin_segment(seg) OR (NOT p_write AND public.has_admin_module(''financeiro'')))',
  'RETURN (public.has_admin_segment(seg) OR (NOT p_write AND public.has_admin_module(''financeiro'') AND public.finance_role() IS DISTINCT FROM ''contabilidade''))');
 def:=pg_get_functiondef('public.admin_can_access_proposal(uuid,boolean)'::regprocedure);
 IF position('OR (NOT p_write AND public.has_admin_module(''financeiro''))' IN def)=0 THEN
  RAISE EXCEPTION '8.1: anchor not found in admin_can_access_proposal'; END IF;
 EXECUTE replace(def,'OR (NOT p_write AND public.has_admin_module(''financeiro''))',
  'OR (NOT p_write AND public.has_admin_module(''financeiro'') AND public.finance_role() IS DISTINCT FROM ''contabilidade'')');
END $$;

-- Contabilidade não envia nem apaga arquivos do arquivo privado.
DROP POLICY "Finance uploads documents" ON storage.objects;
CREATE POLICY "Finance uploads documents" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='finance-documents' AND public.has_admin_module('financeiro') AND public.finance_role() IS DISTINCT FROM 'contabilidade');
DROP POLICY "Finance removes unregistered documents" ON storage.objects;
CREATE POLICY "Finance removes unregistered documents" ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='finance-documents' AND public.has_admin_module('financeiro') AND public.finance_role() IS DISTINCT FROM 'contabilidade'
  AND NOT public.finance_document_registered(name));

-- Registro de alterações por linha (lançamentos e baixas).
CREATE TABLE public.finance_change_log(
 id bigserial PRIMARY KEY,
 table_name text NOT NULL,
 row_id uuid NOT NULL,
 transaction_id uuid,
 op text NOT NULL CHECK (op IN ('insert','update','delete')),
 actor_id uuid,
 action text,
 request_key text,
 reason text,
 before_value jsonb,
 after_value jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX finance_change_log_tx ON public.finance_change_log(transaction_id,created_at);
CREATE INDEX finance_change_log_request ON public.finance_change_log(request_key);
CREATE INDEX finance_change_log_created ON public.finance_change_log(created_at);
ALTER TABLE public.finance_change_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_change_log FROM PUBLIC,anon,authenticated;
REVOKE ALL ON SEQUENCE public.finance_change_log_id_seq FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.log_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE o jsonb; n jsonb; b jsonb; a jsonb; x jsonb;
 skip text[]:=ARRAY['updated_at','created_at','source_snapshot','finance_version'];
BEGIN
 IF TG_OP<>'INSERT' THEN o:=to_jsonb(OLD)-skip; END IF;
 IF TG_OP<>'DELETE' THEN n:=to_jsonb(NEW)-skip; END IF;
 IF TG_OP='UPDATE' THEN
  SELECT jsonb_object_agg(k,o->k),jsonb_object_agg(k,n->k) INTO b,a FROM jsonb_object_keys(n) k WHERE o->k IS DISTINCT FROM n->k;
  IF a IS NULL THEN RETURN NULL; END IF;
 ELSIF TG_OP='INSERT' THEN a:=jsonb_strip_nulls(n);
 ELSE b:=jsonb_strip_nulls(o); END IF;
 x:=coalesce(n,o);
 INSERT INTO public.finance_change_log(table_name,row_id,transaction_id,op,actor_id,action,request_key,reason,before_value,after_value)
 VALUES(TG_TABLE_NAME,(x->>'id')::uuid,
  CASE WHEN TG_TABLE_NAME='financial_transactions' THEN (x->>'id')::uuid ELSE (x->>'transaction_id')::uuid END,
  lower(TG_OP),auth.uid(),nullif(current_setting('finance.action',true),''),nullif(current_setting('finance.request_key',true),''),
  nullif(current_setting('finance.reason',true),''),b,a);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION finance_private.log_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER finance_change_log AFTER INSERT OR UPDATE OR DELETE ON public.financial_transactions
 FOR EACH ROW EXECUTE FUNCTION finance_private.log_change();
CREATE TRIGGER finance_change_log AFTER INSERT OR UPDATE OR DELETE ON public.finance_settlements
 FOR EACH ROW EXECUTE FUNCTION finance_private.log_change();

-- Leituras novas.
CREATE FUNCTION finance_private.actor_name(p uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(nullif((SELECT full_name FROM public.profiles WHERE id=p),''),(SELECT email FROM auth.users WHERE id=p));
$$;
REVOKE ALL ON FUNCTION finance_private.actor_name(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.me_role() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('role',finance_private.role_of(auth.uid()),
  'seller_id',(SELECT seller_id FROM public.admin_permissions WHERE user_id=auth.uid()),
  'seller_name',(SELECT s.name FROM public.admin_permissions ap JOIN public.sellers s ON s.id=ap.seller_id WHERE ap.user_id=auth.uid()));
$$;
REVOKE ALL ON FUNCTION finance_private.me_role() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.team_roles() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',ur.user_id,'email',u.email,'name',pf.full_name,
     'allowed_modules',coalesce(to_jsonb(ap.allowed_modules),'[]'),'is_partner',public.is_full_admin(ur.user_id),
     'finance_role',ap.finance_role,'effective_role',finance_private.role_of(ur.user_id),
     'seller_id',ap.seller_id,'seller_name',(SELECT name FROM public.sellers WHERE id=ap.seller_id))
    ORDER BY public.is_full_admin(ur.user_id) DESC,coalesce(pf.full_name,u.email)),'[]')
   FROM (SELECT DISTINCT user_id FROM public.user_roles WHERE role='admin') ur
   JOIN auth.users u ON u.id=ur.user_id
   LEFT JOIN public.admin_permissions ap ON ap.user_id=ur.user_id
   LEFT JOIN public.profiles pf ON pf.id=ur.user_id),
  'sellers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name),'[]') FROM public.sellers WHERE is_active));
$$;
REVOKE ALL ON FUNCTION finance_private.team_roles() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.team_role_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE uid uuid; r text; sid uuid; mods text[];
BEGIN
 PERFORM finance_private.fields(p,ARRAY['user_id','finance_role','seller_id']);
 uid:=(p->>'user_id')::uuid; r:=nullif(p->>'finance_role',''); sid:=nullif(p->>'seller_id','')::uuid;
 IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF public.is_full_admin(uid) THEN RAISE EXCEPTION 'INVALID_REQUEST: partner already has full access' USING ERRCODE='22023'; END IF;
 IF r IS NOT NULL AND r NOT IN ('financeiro','contabilidade','comercial') THEN RAISE EXCEPTION 'INVALID_REQUEST: finance_role' USING ERRCODE='22023'; END IF;
 SELECT allowed_modules INTO mods FROM public.admin_permissions WHERE user_id=uid FOR UPDATE;
 mods:=coalesce(mods,'{}');
 IF r IN ('financeiro','contabilidade') THEN
  IF NOT 'financeiro'=ANY(mods) THEN mods:=mods||'financeiro'::text; END IF; sid:=NULL;
 ELSE
  mods:=array_remove(mods,'financeiro');
  IF r='comercial' THEN
   IF sid IS NULL OR NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=sid) THEN RAISE EXCEPTION 'INVALID_REQUEST: seller required' USING ERRCODE='22023'; END IF;
  ELSE sid:=NULL; END IF;
 END IF;
 -- Lista vazia significa acesso total: nunca chegar a ela por aqui.
 IF cardinality(mods)=0 THEN RAISE EXCEPTION 'DECISION_REQUIRED: person would have no module (empty means full access)' USING ERRCODE='22023'; END IF;
 UPDATE public.admin_permissions SET allowed_modules=mods,finance_role=r,seller_id=sid,updated_at=now() WHERE user_id=uid;
 RETURN jsonb_build_object('id',uid,'finance_role',r,'effective_role',finance_private.role_of(uid),'seller_id',sid,'allowed_modules',to_jsonb(mods));
END $$;
REVOKE ALL ON FUNCTION finance_private.team_role_save(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.change_json(c public.finance_change_log) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',c.id,'table',c.table_name,'row_id',c.row_id,'transaction_id',c.transaction_id,'op',c.op,
  'actor_id',c.actor_id,'actor_name',finance_private.actor_name(c.actor_id),'action',c.action,'reason',c.reason,
  'before',c.before_value,'after',c.after_value,'created_at',c.created_at);
$$;
REVOKE ALL ON FUNCTION finance_private.change_json(public.finance_change_log) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.transaction_history(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE tid uuid;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['transaction_id']);
 tid:=(p->>'transaction_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.financial_transactions WHERE id=tid) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 RETURN jsonb_build_object(
  'changes',(SELECT coalesce(jsonb_agg(finance_private.change_json(c) ORDER BY c.created_at DESC,c.id DESC),'[]') FROM public.finance_change_log c WHERE c.transaction_id=tid),
  -- Comandos gravados antes deste registro existir (só quem, quando, ação e motivo).
  'commands',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'actor_id',e.actor_id,'actor_name',finance_private.actor_name(e.actor_id),
     'reason',e.reason,'created_at',e.created_at) ORDER BY e.created_at DESC),'[]')
   FROM public.finance_audit_events e WHERE e.entity_id=tid
    AND NOT EXISTS(SELECT 1 FROM public.finance_change_log c WHERE c.request_key=e.request_key AND c.actor_id IS NOT DISTINCT FROM e.actor_id)));
END $$;
REVOKE ALL ON FUNCTION finance_private.transaction_history(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.audit_events(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d_from date; d_to date; lim int;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['from','to','actor_id','action','limit','cursor']);
 d_from:=nullif(p->>'from','')::date; d_to:=nullif(p->>'to','')::date;
 lim:=least(greatest(coalesce((p->>'limit')::int,200),1),500);
 RETURN jsonb_build_object(
  'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'created_at',e.created_at,'action',e.action,'actor_id',e.actor_id,
     'actor_name',finance_private.actor_name(e.actor_id),'entity_id',e.entity_id,'reason',e.reason,
     'changes',(SELECT coalesce(jsonb_agg(finance_private.change_json(c) ORDER BY c.id),'[]') FROM public.finance_change_log c
       WHERE c.request_key=e.request_key AND c.actor_id IS NOT DISTINCT FROM e.actor_id AND c.action=e.action))
    ORDER BY e.created_at DESC,e.id),'[]')
   FROM (SELECT * FROM public.finance_audit_events e
    WHERE (d_from IS NULL OR e.created_at>=(d_from::timestamp AT TIME ZONE 'America/Sao_Paulo'))
      AND (d_to IS NULL OR e.created_at<((d_to+1)::timestamp AT TIME ZONE 'America/Sao_Paulo'))
      AND (nullif(p->>'actor_id','') IS NULL OR e.actor_id=(p->>'actor_id')::uuid)
      AND (nullif(p->>'action','') IS NULL OR e.action=p->>'action')
    ORDER BY e.created_at DESC,e.id LIMIT lim) e),
  'actors',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',a,'name',finance_private.actor_name(a)) ORDER BY finance_private.actor_name(a)),'[]')
   FROM (SELECT DISTINCT actor_id a FROM public.finance_audit_events) x),
  'actions',(SELECT coalesce(jsonb_agg(action ORDER BY action),'[]') FROM (SELECT DISTINCT action FROM public.finance_audit_events) x),
  'limit',lim);
END $$;
REVOKE ALL ON FUNCTION finance_private.audit_events(jsonb) FROM PUBLIC,anon,authenticated;

-- Dispatcher de comandos: contexto do registro de alterações + comando novo.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('PERFORM finance_private.rate_limit(''command'',60);' IN def)=0 OR position('WHEN ''filter.save'' THEN' IN def)=0 THEN
  RAISE EXCEPTION '8.1: anchor not found in finance_command_v1'; END IF;
 def:=replace(def,'PERFORM finance_private.rate_limit(''command'',60);',
  'PERFORM finance_private.rate_limit(''command'',60);
 PERFORM set_config(''finance.action'',p_action,true);
 PERFORM set_config(''finance.request_key'',p_idempotency_key,true);
 PERFORM set_config(''finance.reason'',coalesce(p_payload->>''reason'',''''),true);');
 def:=replace(def,'WHEN ''filter.save'' THEN','WHEN ''team.role.save'' THEN v_result:=finance_private.team_role_save(p_payload);
   WHEN ''filter.save'' THEN');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position(' ELSE PERFORM finance_private.require_module(); END IF;' IN def)=0
   OR position('WHEN ''filters'' THEN' IN def)=0
   OR position(' RETURN jsonb_build_object(''data'',v_result);' IN def)=0 THEN
  RAISE EXCEPTION '8.1: anchor not found in finance_query_v1'; END IF;
 def:=replace(def,' ELSE PERFORM finance_private.require_module(); END IF;',
 ' ELSIF p_action=''me.role'' THEN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),''admin'') THEN RAISE EXCEPTION ''MODULE_FORBIDDEN'' USING ERRCODE=''42501''; END IF;
 ELSIF p_action IN (''projects'',''project.result'',''filters'') AND public.finance_role()=''comercial'' THEN
  IF p_action=''project.result'' AND NOT finance_private.project_is_mine(nullif(p_payload->>''project_id'','''')::uuid) THEN RAISE EXCEPTION ''RECORD_FORBIDDEN'' USING ERRCODE=''42501''; END IF;
 ELSE PERFORM finance_private.require_module();
  IF public.finance_role()=''contabilidade'' AND p_action IN (''proposal.result'',''proposal.financial_draft'',''signed.contracts'',''upload.authorize'') THEN
   RAISE EXCEPTION ''MODULE_FORBIDDEN: read-only profile'' USING ERRCODE=''42501''; END IF;
  IF p_action IN (''team.roles'',''audit.events'') AND NOT public.is_full_admin(auth.uid()) THEN
   RAISE EXCEPTION ''MODULE_FORBIDDEN: partners only'' USING ERRCODE=''42501''; END IF;
 END IF;');
 def:=replace(def,'WHEN ''filters'' THEN','WHEN ''me.role'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=finance_private.me_role();
  WHEN ''team.roles'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=finance_private.team_roles();
  WHEN ''audit.events'' THEN v_result:=finance_private.audit_events(p_payload);
  WHEN ''transaction.history'' THEN v_result:=finance_private.transaction_history(p_payload);
  WHEN ''filters'' THEN');
 def:=replace(def,' RETURN jsonb_build_object(''data'',v_result);',
 ' IF p_action=''projects'' AND public.finance_role()=''comercial'' THEN
  v_result:=jsonb_set(v_result,''{rows}'',(SELECT coalesce(jsonb_agg(r ORDER BY o),''[]'') FROM jsonb_array_elements(v_result->''rows'') WITH ORDINALITY q(r,o)
   WHERE finance_private.project_is_mine((r->>''id'')::uuid)));
 END IF;
 RETURN jsonb_build_object(''data'',v_result);');
 EXECUTE def;
END $$;

COMMIT;
