// Gateway LOCAL para o ambiente isolado (System Prompt §2: nunca tocar o Supabase real).
// O front da cópia de teste (porta 4319) usa este endereço como VITE_SUPABASE_URL:
//  - /functions/v1/finance-api/*  → handler da finance-api, no mesmo processo (mesmo código da Edge Function)
//  - todo o resto (rest, auth)    → Supabase local em 127.0.0.1:55321
// Recusa subir se o Supabase alvo não for o local.
import { createHandler } from "../supabase/functions/finance-api/handler.ts";

const upstream = Deno.env.get("SUPABASE_URL") ?? "";
if (upstream !== "http://127.0.0.1:55321") throw new Error("Local runtime only");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
if (!anonKey) throw new Error("SUPABASE_ANON_KEY missing");

const financeApi = createHandler({
  supabaseUrl: upstream,
  anonKey,
  allowedOrigins: ["http://127.0.0.1:4319", "http://localhost:4319"],
});

Deno.serve({ hostname: "127.0.0.1", port: 55290 }, async (request) => {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/functions/v1/finance-api")) return financeApi(request);
  const target = new URL(url.pathname + url.search, upstream);
  const headers = new Headers(request.headers);
  headers.delete("host");
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
    redirect: "manual",
  });
  return new Response(response.body, { status: response.status, headers: response.headers });
});
console.log("Gateway local: http://127.0.0.1:55290 → finance-api + Supabase local");
