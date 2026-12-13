// Decisão #55: guarda o código de "?indicacao=" e, quando a pessoa entra com conta nova, registra quem indicou.
import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

const KEY = "atmos_referral";

export function readReferralFromUrl(search: string): string | null {
  const code = new URLSearchParams(search).get("indicacao");
  return code && /^[a-z0-9]{4,32}$/i.test(code) ? code.toLowerCase() : null;
}

export default function ReferralCapture() {
  const { user } = useAuth();
  useEffect(() => {
    const code = readReferralFromUrl(window.location.search);
    if (code) localStorage.setItem(KEY, code);
  }, []);
  useEffect(() => {
    const code = localStorage.getItem(KEY);
    if (!user || !code) return;
    // O servidor só aceita conta nova, uma vez, e nunca a própria; em qualquer caso o código sai do navegador.
    void (supabase as any).rpc("claim_referral", { p_code: code }).then(() => localStorage.removeItem(KEY), () => {});
  }, [user]);
  return null;
}
