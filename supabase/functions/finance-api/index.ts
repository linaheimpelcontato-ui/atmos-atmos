import { createHandler } from "./handler.ts";

const runtime = globalThis as unknown as {
  EdgeRuntime?: { waitUntil: (task: Promise<unknown>) => void };
};
Deno.serve(createHandler({
  background: (task) => runtime.EdgeRuntime?.waitUntil(task),
  supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
  anonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  googleServiceAccount: Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") ?? undefined,
  resendApiKey: Deno.env.get("RESEND_API_KEY") ?? undefined,
  cronSecret: Deno.env.get("FINANCE_CRON_SECRET") ?? undefined,
  manychatApiKey: Deno.env.get("MANYCHAT_API_KEY") ?? undefined,
  serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? undefined,
  allowedOrigins: (Deno.env.get("FINANCE_ALLOWED_ORIGINS") ?? "").split(",")
    .map((v) => v.trim()).filter(Boolean),
}));
