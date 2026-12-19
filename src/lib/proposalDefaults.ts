import { supabase } from "@/integrations/supabase/client";

/** Imposto padrão das propostas novas (Configurações → Formas de Pagamento). Sem parâmetro, 0, como no editor. */
export async function defaultProposalTax(): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).from("finance_proposal_parameters").select("default_tax_percent").maybeSingle();
  if (error) throw error;
  return Number(data?.default_tax_percent ?? 0);
}
