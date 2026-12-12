-- Decisão #32: o erro de validação dos comandos do financeiro passa a dizer o que está errado.
-- Só o texto das nossas próprias mensagens ("CÓDIGO: detalhe") é devolvido; mensagens do Postgres continuam escondidas.
BEGIN;
DO $$
DECLARE def text; fn text;
BEGIN
 FOREACH fn IN ARRAY ARRAY['public.finance_command_v1(text,jsonb,text)'] LOOP
  def:=pg_get_functiondef(fn::regprocedure);
  IF position('''sqlstate'',code,' IN def)=0 THEN RAISE EXCEPTION '#32: anchor in %', fn; END IF;
  def:=replace(def,'''sqlstate'',code,',
   '''detail'',CASE WHEN detail ~ ''^[A-Z_]+:'' THEN nullif(btrim(substr(detail,position('':'' IN detail)+1)),'''') END,''sqlstate'',code,');
  EXECUTE def;
 END LOOP;
END $$;
COMMIT;
