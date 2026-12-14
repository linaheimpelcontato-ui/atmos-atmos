import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifySharedSecretHeader } from "../_shared/webhookAuth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

// Decisão #59: o card é criado ou movido pelo banco (manychat_inbound), pelas etapas de chave fixa.
// Corpo aceito: name, phone (obrigatórios), email, tags[], event (lead | aguardando | site_enviado |
// form_solicitado | pedido | form_recebido | sem_resposta), segment (b2c | b2b), contact_id, datas_sugeridas.

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Validate webhook secret. ManyChat's "External Request" action has no
  // documented request-signing/HMAC scheme for outbound calls — this
  // fail-closed shared-secret comparison (rejects on missing secret,
  // missing header, or mismatch) is the strongest verification available
  // for this provider, not an improvised stand-in for a stronger one.
  const auth = verifySharedSecretHeader(
    req.headers.get("x-webhook-secret"),
    Deno.env.get("MANYCHAT_WEBHOOK_SECRET"),
  );
  if (!auth.ok) {
    console.error("[MANYCHAT-WH] Rejected:", auth.reason);
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json();
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const { data, error } = await supabase.rpc("manychat_inbound", { p: body ?? {} });
    if (error) {
      const invalid = /INVALID_REQUEST/.test(error.message);
      console.error("[MANYCHAT-WH]", invalid ? "invalid request" : "db error", error.message);
      return new Response(JSON.stringify({ error: invalid ? error.message.replace(/^.*INVALID_REQUEST:\s*/, "") + " is required" : "internal error" }), {
        status: invalid ? 400 : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
