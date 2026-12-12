import { supabase } from "@/integrations/supabase/client";

/**
 * Decisão #33: grava o pedido do site e devolve o número dele (ATM-0042), que vai no fim do
 * resumo do WhatsApp. O id vem de quem envia (o mesmo em cada nova tentativa) para que, sem login,
 * a pessoa consiga ler só o número do próprio pedido.
 */
export async function submitQuoteRequest(data: Record<string, unknown>, id: string = crypto.randomUUID()): Promise<{ orderCode: string | null }> {
  const { error } = await supabase.from("quote_requests").insert({ ...data, id } as any);
  if (error) throw error;
  try {
    const { data: code } = await (supabase as any).rpc("quote_request_code", { p_id: id });
    return { orderCode: typeof code === "string" ? code : null };
  } catch {
    return { orderCode: null };
  }
}

export const orderLine = (code: string | null, lang: "pt" | "en" | "es") =>
  code ? (lang === "en" ? `Request no. ${code}` : lang === "es" ? `Pedido n.º ${code}` : `Pedido nº ${code}`) : "";
