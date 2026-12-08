#!/usr/bin/env node
// Ensaio da ida para produção (decisão #21): confere, pela finance-api do ambiente isolado, o banco montado por
// rehearsal-prod.sh (estado de produção + dados fictícios + migrations do financeiro). Só lê, exceto a revisão de
// UM lançamento antigo a receber pendente (/legacy-review), para provar que o caminho de adoção funciona.
// Uso: node backend/scripts/rehearsal-check.mjs   (gateway local 55290 no ar: config atmos-isolated)
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url).pathname;
const GATEWAY = "http://127.0.0.1:55290";
const API = `${GATEWAY}/functions/v1/finance-api/v1`;
const env = Object.fromEntries(readFileSync(`${ROOT}backend/.local/test-admin.env`, "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const status = execFileSync("supabase", ["status", "--workdir", `${ROOT}backend/.local/runtime`, "-o", "env"]).toString();
const anon = status.match(/^ANON_KEY="?([^"\n]+)"?/m)?.[1];
if (!anon || status.match(/^API_URL="?([^"\n]+)"?/m)?.[1] !== "http://127.0.0.1:55321") throw new Error("Supabase local não encontrado.");
const login = await fetch(`${GATEWAY}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { apikey: anon, "Content-Type": "application/json" },
  body: JSON.stringify({ email: env.TEST_ADMIN_EMAIL, password: env.TEST_ADMIN_PASSWORD }),
});
const token = (await login.json()).access_token;
if (!token) throw new Error("Login do admin de teste local falhou.");
const H = { apikey: anon, Authorization: `Bearer ${token}` };
async function call(method, path, body) {
  const headers = { ...H, ...(method !== "GET" ? { "idempotency-key": `ensaio-${randomUUID()}`, "Content-Type": "application/json" } : {}) };
  const r = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await r.json().catch(() => ({}));
  return { ok: r.ok && !json.error, status: r.status, data: json.data, error: json.error };
}
async function rest(path) {
  const r = await fetch(`${GATEWAY}/rest/v1/${path}`, { headers: H });
  return r.json();
}

const out = [];
const check = (name, pass, detail) => { out.push({ name, pass, detail }); console.log(`${pass ? "OK  " : "FALHA"} ${name}${detail ? " — " + detail : ""}`); };

const chart = await call("GET", "/chart-of-accounts");
check("plano de contas com as 28 da planilha", chart.ok && (chart.data?.length ?? chart.data?.rows?.length) === 28, `${chart.data?.length ?? chart.data?.rows?.length ?? chart.status}`);
const banks = await call("GET", "/bank-accounts");
check("nenhuma conta bancária (cadastrar depois da troca)", banks.ok && (banks.data?.length ?? 0) === 0, `${banks.data?.length}`);
const panel = await call("GET", "/management-panel");
check("painel de gestão abre", panel.ok, panel.ok ? "" : JSON.stringify(panel.error));

for (const tab of ["receivable", "payable"]) {
  const r = await call("GET", `/payables?tab=${tab}`);
  const rows = r.data?.rows ?? [];
  const byStatus = rows.reduce((a, x) => ({ ...a, [x.display_status ?? x.status]: (a[x.display_status ?? x.status] ?? 0) + 1 }), {});
  check(`contas ${tab === "receivable" ? "a receber" : "a pagar"} listam os antigos`, r.ok, `${rows.length} linhas ${JSON.stringify(byStatus)}`);
  const s = tab === "receivable" ? await call("GET", "/payables/summary") : null;
  if (s) check("painel de contas (vencido, 7/30 dias, saldo previsto)", s.ok, s.ok ? JSON.stringify(s.data).slice(0, 200) : JSON.stringify(s.error));
}

const tx = await call("GET", "/transactions");
const txRows = tx.data?.rows ?? tx.data ?? [];
const legacy = txRows.filter((t) => !t.finance_managed);
check("lançamentos antigos visíveis e não geridos", tx.ok && legacy.length === 12, `${txRows.length} no total, ${legacy.length} antigos`);

const pending = legacy.find((t) => t.type === "receivable" && t.status === "pending");
if (pending) {
  const rev = await call("POST", `/transactions/${pending.id}/legacy-review`, {
    expected_version: Number(pending.finance_version ?? pending.version ?? 0), reason: "Ensaio: revisão de lançamento antigo pendente",
    due_date: pending.due_date, competence_date: pending.due_date, independent_obligation: true,
    scope: pending.proposal_id ? "operation" : "unclassified",
  });
  check("revisão de um lançamento antigo pendente (/legacy-review)", rev.ok, rev.ok ? "" : `${rev.status} ${JSON.stringify(rev.error).slice(0, 300)}`);
}

const proposals = await rest("proposals?select=id,title,status,calculation_version&title=like.ENSAIO*&order=title");
for (const p of proposals.slice(0, 9)) {
  const r = await call("GET", `/operations/${p.id}/result`);
  if (!r.ok) { check(`resultado da ${p.title}`, false, `${r.status} ${JSON.stringify(r.error).slice(0, 200)}`); continue; }
  const d = r.data ?? {};
  check(`resultado da ${p.title} (${p.calculation_version})`, true, Object.entries(d).filter(([, v]) => typeof v !== "object").slice(0, 6).map(([k, v]) => `${k} ${v}`).join(" · "));
}
const items = await rest("proposal_day_items?select=proposal_id,cost_price,quantity,show_to_client&day_number=eq.0");
check("custos operacionais viraram itens gerais ocultos", items.length === 10 && items.every((i) => i.show_to_client === false),
  `${items.length} itens, custo ${items.reduce((a, i) => a + Number(i.cost_price) * Number(i.quantity), 0)}`);
const failed = out.filter((c) => !c.pass).length;
console.log(`\n${out.length - failed}/${out.length} conferências OK`);
process.exit(failed ? 1 : 0);
