-- Correção da rotina diária (Etapa 8.5, achada no preparo da ida para produção, decisão #22).
-- A finance-api é publicada com verify_jwt = true: o gateway do Supabase recusa chamada sem
-- "Authorization: Bearer <JWT>" antes de chegar à função. A rotina mandava só o segredo da rotina.
-- Agora, se o Vault tiver 'finance_api_anon_key' (a chave pública anon do projeto, a mesma do site),
-- ela vai em Authorization e apikey. O segredo da rotina continua sendo o que libera /billing/send.
CREATE OR REPLACE FUNCTION finance_private.daily_routine() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; v_rec integer; v_bill jsonb; v_url text; v_secret text; v_key text;
 v_headers jsonb; v_req bigint;
BEGIN
 v_rec:=finance_private.recurring_sync(NULL);
 v_bill:=finance_private.billing_enqueue(v_today);
 BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name='finance_api_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name='finance_cron_secret';
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name='finance_api_anon_key';
 EXCEPTION WHEN OTHERS THEN v_url:=NULL;
 END;
 IF v_url IS NOT NULL AND v_secret IS NOT NULL THEN
  v_headers:=jsonb_build_object('Content-Type','application/json','x-finance-cron-secret',v_secret);
  IF nullif(btrim(v_key),'') IS NOT NULL THEN
   v_headers:=v_headers||jsonb_build_object('Authorization','Bearer '||btrim(v_key),'apikey',btrim(v_key));
  END IF;
  SELECT net.http_post(url:=rtrim(v_url,'/')||'/billing/send',body:='{}'::jsonb,
   headers:=v_headers,timeout_milliseconds:=60000) INTO v_req;
 END IF;
 RETURN jsonb_build_object('date',v_today,'recurring_created',v_rec,'billing',v_bill,'dispatch_request',v_req);
END $$;

REVOKE ALL ON FUNCTION finance_private.daily_routine() FROM PUBLIC,anon,authenticated;
