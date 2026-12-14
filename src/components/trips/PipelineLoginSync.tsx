// Decisão #59: ao entrar no site, o card do pipeline B2C vai para "Login feito" (ou nasce lá).
// Uma vez por sessão do navegador; o servidor ignora equipe e guias.
import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

const KEY = "atmos_pipeline_login";

export default function PipelineLoginSync() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user || sessionStorage.getItem(KEY) === user.id) return;
    sessionStorage.setItem(KEY, user.id);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void (supabase as any).rpc("pipeline_site_login").then(() => {}, () => {});
  }, [user]);
  return null;
}
