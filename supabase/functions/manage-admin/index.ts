// Entrada da função. A lógica fica em handler.ts (sem import remoto, para os testes).
// O supabase-js entra por import estático: o import dinâmico com endereço em variável não era
// empacotado na publicação e a função caía ao iniciar (WORKER_ERROR), deixando a Equipe vazia.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createManageAdminHandler } from "./handler.ts";

Deno.serve(createManageAdminHandler(createClient, {
  SUPABASE_URL: Deno.env.get("SUPABASE_URL"),
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  SUPABASE_ANON_KEY: Deno.env.get("SUPABASE_ANON_KEY"),
}));
