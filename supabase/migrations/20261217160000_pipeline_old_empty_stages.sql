-- Decisão #59, ajuste: as etapas antigas sem chave e sem nenhum card ficam inativas (não são apagadas).
-- Em produção havia etapas com nomes diferentes dos do mapa (ex.: "Atendimento iniciado", "Reserva efetuada (50%)"),
-- que ficaram ativas e vazias no fim do quadro. O doc "Alterações no site e no painel" diz que os pipelines novos
-- substituem os atuais. Etapa antiga com card (ex.: "Mapeado") continua ativa.
BEGIN;
UPDATE public.pipeline_stages s
   SET is_active = false
 WHERE s.key IS NULL AND s.is_active
   AND NOT EXISTS (SELECT 1 FROM public.prospects p WHERE p.stage_id = s.id);
COMMIT;
