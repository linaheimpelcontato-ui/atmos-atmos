// Perfil financeiro de quem está logado (decisão #18, §5.11). Só para a tela: o servidor é quem autoriza.
import { useEffect, useState } from "react";
import { financeApiGet } from "@/lib/financeApi";

export type FinanceRole = "admin" | "financeiro" | "contabilidade" | "comercial" | null;
export interface FinanceRoleInfo { role: FinanceRole; seller_id: string | null; seller_name: string | null }

let cached: Promise<FinanceRoleInfo> | null = null;
export function resetFinanceRoleCache() { cached = null; }

export function useFinanceRole(enabled = true): { role: FinanceRole; sellerName: string | null; loading: boolean } {
  const [info, setInfo] = useState<FinanceRoleInfo | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    cached ??= financeApiGet<FinanceRoleInfo>("/me/finance-role").catch(() => {
      cached = null;
      return { role: null, seller_id: null, seller_name: null };
    });
    cached.then(r => { if (alive) setInfo(r); });
    return () => { alive = false; };
  }, [enabled]);
  return { role: info?.role ?? null, sellerName: info?.seller_name ?? null, loading: enabled && !info };
}

export const FINANCE_ROLE_LABEL: Record<string, string> = {
  admin: "Administrador (sócio)", financeiro: "Financeiro", contabilidade: "Contabilidade", comercial: "Comercial",
};
