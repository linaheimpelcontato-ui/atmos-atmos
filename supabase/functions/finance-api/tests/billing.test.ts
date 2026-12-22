// deno-lint-ignore-file require-await -- Async dependency doubles intentionally return settled promises.
import { createHandler } from "../handler.ts";

const assert = (ok: unknown, message = "Assertion failed") => {
  if (!ok) throw new Error(message);
};
const options = { supabaseUrl: "https://fixture.supabase.co", anonKey: "test-public-key", allowedOrigins: [] };
const url = (path: string) => `https://fixture.supabase.co/functions/v1/finance-api/v1${path}`;
const claimed = {
  messages: [
    { id: "m1", kind: "lembrete", to: ["cliente@example.invalid"], subject: "Lembrete", body: "Olá" },
    { id: "m2", kind: "resumo", to: ["a@example.invalid", "b@example.invalid"], subject: "Resumo", body: "Lista" },
  ],
  from_name: "ATMOS",
  from_email: "financeiro@example.invalid",
  reply_to: "contato@example.invalid",
};

Deno.test("Processar agora sem provedor: gera, reserva e marca como simulado, sem chamar o Resend", async () => {
  const actions: string[] = [];
  let marked: unknown[] = [];
  let claims = 0;
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      const u = String(input);
      if (u.endsWith("/auth/v1/user")) return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      assert(!u.includes("resend.com"), "não pode chamar o provedor");
      const body = JSON.parse(String(init?.body));
      actions.push(`${body.p_action}:${body.p_idempotency_key}`);
      if (body.p_action === "billing.run") return Response.json({ data: { enabled: true, created: 2, recurring_created: 0 } });
      if (body.p_action === "billing.claim") return Response.json({ data: claims++ === 0 ? claimed : { ...claimed, messages: [] } });
      marked = body.p_payload.results;
      return Response.json({ data: { updated: 2 } });
    },
  });
  const r = await handler(new Request(url("/billing/run"), { method: "POST", headers: { Authorization: "Bearer s", "idempotency-key": "fixture-billing-1" } }));
  const json = await r.json();
  assert(r.status === 200 && json.data.simulado === 2 && json.data.created === 2, JSON.stringify(json));
  assert(JSON.stringify(marked) === JSON.stringify([{ id: "m1", status: "simulado" }, { id: "m2", status: "simulado" }]), JSON.stringify(marked));
  assert(
    actions.join(",") === "billing.run:fixture-billing-1,billing.claim:fixture-billing-1:claim:0,billing.mark:fixture-billing-1:mark:1,billing.claim:fixture-billing-1:claim:1",
    actions.join(","),
  );
});

Deno.test("Rotina diária: segredo errado é recusado; certo envia pelo Resend com a chave de serviço", async () => {
  const sent: Record<string, unknown>[] = [];
  let marked: Record<string, unknown>[] = [];
  let claims = 0;
  let rpcCalls = 0;
  const handler = createHandler({
    ...options,
    resendApiKey: "re_fixture",
    cronSecret: "cron-secret-fixture",
    serviceRoleKey: "service-fixture",
    fetch: async (input, init) => {
      const u = String(input);
      if (u === "https://api.resend.com/emails") {
        const b = JSON.parse(String(init?.body));
        sent.push(b);
        return b.subject === "Resumo" ? Response.json({ message: "domain not verified" }, { status: 403 }) : Response.json({ id: "re_1" });
      }
      rpcCalls++;
      assert(u.endsWith("/rest/v1/rpc/finance_billing_cron_v1"), u);
      assert((init?.headers as Record<string, string>).Authorization === "Bearer service-fixture");
      const body = JSON.parse(String(init?.body));
      if (body.p_action === "claim") return Response.json({ data: claims++ === 0 ? claimed : { ...claimed, messages: [] } });
      if (body.p_action === "mc_claim") return Response.json({ data: { items: [] } });
      marked = body.p_payload.results;
      return Response.json({ data: { updated: 2 } });
    },
  });
  const bad = await handler(new Request(url("/billing/send"), { method: "POST", headers: { "x-finance-cron-secret": "errado" } }));
  assert(bad.status === 401 && rpcCalls === 0, String(bad.status));
  const ok = await handler(new Request(url("/billing/send"), { method: "POST", headers: { "x-finance-cron-secret": "cron-secret-fixture" } }));
  const json = await ok.json();
  assert(ok.status === 200 && json.data.enviado === 1 && json.data.falhou === 1, JSON.stringify(json));
  assert(sent[0].from === "ATMOS <financeiro@example.invalid>" && sent[0].reply_to === "contato@example.invalid" && sent[0].text === "Olá", JSON.stringify(sent[0]));
  assert(JSON.stringify(sent[1].to) === JSON.stringify(["a@example.invalid", "b@example.invalid"]));
  assert(marked[0].status === "enviado" && marked[0].provider_id === "re_1", JSON.stringify(marked));
  assert(marked[1].status === "falhou" && String(marked[1].error).includes("403"), JSON.stringify(marked));
});

Deno.test("Rotina diária sem segredo configurado no servidor é recusada", async () => {
  const handler = createHandler({ ...options, fetch: (() => { throw new Error("must not call"); }) as typeof fetch });
  const r = await handler(new Request(url("/billing/send"), { method: "POST", headers: { "x-finance-cron-secret": "" } }));
  assert(r.status === 401);
});

Deno.test("rotas do registro e da configuração da cobrança", async () => {
  const seen: string[] = [];
  const handler = createHandler({
    ...options,
    fetch: async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      seen.push(JSON.parse(String(init?.body)).p_action);
      return Response.json({ data: {}, replayed: false });
    },
  });
  const g = await handler(new Request(url("/billing/messages?status=falhou"), { headers: { Authorization: "Bearer s" } }));
  const p = await handler(
    new Request(url("/billing-settings"), {
      method: "PATCH",
      headers: { Authorization: "Bearer s", "idempotency-key": "fixture-billing-settings" },
      body: JSON.stringify({ expected_version: 1, enabled: false }),
    }),
  );
  assert(g.status === 200 && p.status === 200);
  assert(seen.join(",") === "billing.messages,billing.settings.save", seen.join(","));
});

Deno.test("ManyChat: sem chave fica simulado; com chave procura pelo telefone e põe a etiqueta", async () => {
  const run = async (manychatApiKey?: string, lookup?: () => Response) => {
    const calls: string[] = [];
    let marked: Record<string, unknown>[] = [];
    let claims = 0;
    const handler = createHandler({
      ...options, cronSecret: "c", serviceRoleKey: "s", manychatApiKey,
      fetch: async (input, init) => {
        const u = String(input);
        if (u.startsWith("https://api.manychat.com/fb/")) {
          calls.push(`${init?.method} ${u.replace("https://api.manychat.com/fb", "")} ${init?.body ?? ""}`);
          assert((init?.headers as Record<string, string>).Authorization === "Bearer mc_fixture");
          if (u.includes("findBySystemField") && lookup) return lookup();
          if (u.includes("findBySystemField")) return Response.json({ status: "success", data: { id: 123 } });
          return Response.json({ status: "success" });
        }
        const body = JSON.parse(String(init?.body));
        if (body.p_action === "claim") return Response.json({ data: { ...claimed, messages: [] } });
        if (body.p_action === "mc_claim") {
          return Response.json({ data: { items: claims++ === 0 ? [
            { id: "x1", contact_id: null, phone: "5561988880001", action: "add_tag", name: "B2C_LOGIN_FEITO", value: null },
            { id: "x2", contact_id: "77", phone: null, action: "set_field", name: "link_proposta", value: "https://a/p" },
          ] : [] } });
        }
        marked = body.p_payload.results;
        return Response.json({ data: { updated: 2 } });
      },
    });
    const r = await handler(new Request(url("/billing/send"), { method: "POST", headers: { "x-finance-cron-secret": "c" } }));
    return { json: await r.json(), calls, marked };
  };
  const off = await run(undefined);
  assert(off.calls.length === 0 && off.json.data.manychat.simulated === 2, JSON.stringify(off));
  const on = await run("mc_fixture");
  assert(on.json.data.manychat.sent === 2, JSON.stringify(on.json));
  assert(on.calls[0].startsWith("GET /subscriber/findBySystemField?phone=%2B5561988880001"), on.calls[0]);
  assert(on.calls[1] === 'POST /subscriber/addTagByName {"subscriber_id":123,"tag_name":"B2C_LOGIN_FEITO"}', on.calls[1]);
  assert(on.calls[2] === 'POST /subscriber/setCustomFieldByName {"subscriber_id":77,"field_name":"link_proposta","field_value":"https://a/p"}', on.calls[2]);
  assert(on.marked[0].contact_id === "123", JSON.stringify(on.marked));
  // Chave recusada é falha (com o motivo), não "contato não achado"; busca sem resultado continua "não achado".
  const refused = await run("mc_fixture", () => Response.json({ status: "error" }, { status: 401 }));
  assert(refused.marked[0].status === "failed" && String(refused.marked[0].error).includes("chave"), JSON.stringify(refused.marked));
  const missing = await run("mc_fixture", () => Response.json({ status: "success", data: [] }));
  assert(missing.marked[0].status === "skipped", JSON.stringify(missing.marked));
});
