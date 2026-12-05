#!/usr/bin/env node
// Teste de aceitação da Fase 1 (decisão #19): lança setembro e outubro de 2026 da planilha
// "Controle Financeiro e Fechamentos" no AMBIENTE ISOLADO, pela finance-api (gateway local 55290),
// e confere DRE, saldo conciliado e resultado do Galápagos com os números da planilha.
//
//   node backend/scripts/acceptance-fase1.mjs "<caminho do .xlsx>" [--report=<arquivo.json>]
//   node backend/scripts/acceptance-fase1.mjs --cleanup     (apaga os dados "ACEITE" do banco local)
//
// Nada da planilha é gravado no repositório: o arquivo é lido pelo caminho dado. Recusa rodar fora do
// ambiente isolado (gateway 127.0.0.1:55290 → Supabase local 127.0.0.1:55321).
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const ROOT = new URL("../../", import.meta.url).pathname;
const GATEWAY = "http://127.0.0.1:55290";
const API = `${GATEWAY}/functions/v1/finance-api/v1`;
const DB_CONTAINER = "supabase_db_atmos_finance_backend";
const TAG = "ACEITE";
const PROJECT_NAME = `${TAG} Galápagos`;
const BANK_NAME = `${TAG} Nubank PJ`;

const args = process.argv.slice(2);
const arg = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

function psql(sql) {
  return execFileSync("docker", ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-At", "-v", "ON_ERROR_STOP=1"], { input: sql }).toString();
}

if (args.includes("--cleanup")) {
  console.log(psql(`
BEGIN;
SET LOCAL session_replication_role=replica;
CREATE TEMP TABLE ac_tx AS SELECT t.id FROM public.financial_transactions t
 LEFT JOIN public.finance_projects p ON p.id=t.project_id
 LEFT JOIN public.bank_accounts b ON b.id=t.bank_account_id
 WHERE p.name='${PROJECT_NAME}' OR t.description LIKE '${TAG} %' OR b.name='${BANK_NAME}'
  OR t.id IN (SELECT transaction_id FROM public.finance_settlements WHERE bank_account_id IN (SELECT id FROM public.bank_accounts WHERE name='${BANK_NAME}'))
  OR (t.origin_type='das' AND t.origin_id IN ('2026-09','2026-10','2026-11'));
INSERT INTO ac_tx SELECT id FROM public.financial_transactions WHERE origin_type IN ('partner_refund','payment_fee') AND origin_id IN (
 SELECT id::text FROM public.finance_settlements WHERE transaction_id IN (SELECT id FROM ac_tx));
CREATE TEMP TABLE ac_set AS SELECT id FROM public.finance_settlements WHERE transaction_id IN (SELECT id FROM ac_tx);
DELETE FROM public.finance_bank_matches WHERE settlement_id IN (SELECT id FROM ac_set)
 OR line_id IN (SELECT id FROM public.bank_reconciliation_lines WHERE bank_account_id IN (SELECT id FROM public.bank_accounts WHERE name='${BANK_NAME}'));
DELETE FROM public.finance_pendencies WHERE transaction_id IN (SELECT id FROM ac_tx);
DELETE FROM public.finance_document_links WHERE transaction_id IN (SELECT id FROM ac_tx);
DELETE FROM public.finance_change_log WHERE transaction_id IN (SELECT id FROM ac_tx);
DELETE FROM public.finance_settlements WHERE id IN (SELECT id FROM ac_set);
DELETE FROM public.financial_transactions WHERE id IN (SELECT id FROM ac_tx);
DELETE FROM public.bank_reconciliation_lines WHERE bank_account_id IN (SELECT id FROM public.bank_accounts WHERE name='${BANK_NAME}');
DELETE FROM public.finance_bank_month_events WHERE bank_account_id IN (SELECT id FROM public.bank_accounts WHERE name='${BANK_NAME}');
DELETE FROM public.finance_bank_months WHERE bank_account_id IN (SELECT id FROM public.bank_accounts WHERE name='${BANK_NAME}');
DELETE FROM public.finance_bank_batches WHERE bank_account_id IN (SELECT id FROM public.bank_accounts WHERE name='${BANK_NAME}');
DELETE FROM public.bank_accounts WHERE name='${BANK_NAME}';
DELETE FROM public.finance_project_events WHERE project_id IN (SELECT id FROM public.finance_projects WHERE name='${PROJECT_NAME}');
DELETE FROM public.finance_projects WHERE name='${PROJECT_NAME}';
DELETE FROM public.prospects WHERE name LIKE '${TAG} %';
DELETE FROM public.suppliers WHERE name LIKE '${TAG} %';
DELETE FROM public.finance_audit_events WHERE request_key LIKE 'aceite-%';
DELETE FROM finance_private.receipts WHERE request_key LIKE 'aceite-%';
COMMIT;
SELECT 'restantes', (SELECT count(*) FROM public.financial_transactions WHERE description LIKE '${TAG} %'), (SELECT count(*) FROM public.bank_accounts WHERE name='${BANK_NAME}');`));
  process.exit(0);
}

// ---------- planilha ----------
const xlsxPath = args.find((a) => !a.startsWith("--"));
if (!xlsxPath) {
  console.error("Uso: node backend/scripts/acceptance-fase1.mjs <planilha.xlsx> [--report=arquivo.json]");
  process.exit(2);
}
const XLSX = require(`${ROOT}node_modules/xlsx`);
const wb = XLSX.readFile(xlsxPath);
const SHEETS = { "Set 2026": "2026-09-30", "Out 2026": "2026-10-31" };
const compMonth = (v) => {
  const m = String(v).match(/^(set|out)\/2026$/);
  if (!m) throw new Error(`competência inesperada: ${v}`);
  return m[1] === "set" ? "2026-09-01" : "2026-10-01";
};
const money = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2);
const rows = [];
for (const [sheet, bankDate] of Object.entries(SHEETS)) {
  const data = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: "" }).filter((r) => r[1] && r[1] !== "Origem" && r[17]);
  for (const r of data) {
    rows.push({
      n: rows.length + 1, sheet, date: bankDate, origin: String(r[1]), counterparty: String(r[2]).trim(), doc: String(r[3]).trim(),
      description: String(r[4]).trim(), credit: Number(r[5] || 0), debit: Number(r[6] || 0), project: String(r[9]).trim(),
      competence: compMonth(r[10]), managerial: Number(r[11] || 0), code: String(r[17]).trim(),
    });
  }
}
console.log(`Planilha: ${rows.length} linhas (Set ${rows.filter((r) => r.sheet === "Set 2026").length}, Out ${rows.filter((r) => r.sheet === "Out 2026").length}).`);

// ---------- API ----------
const env = Object.fromEntries(readFileSync(`${ROOT}backend/.local/test-admin.env`, "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const status = execFileSync("supabase", ["status", "--workdir", `${ROOT}backend/.local/runtime`, "-o", "env"]).toString();
const anon = status.match(/^ANON_KEY="?([^"\n]+)"?/m)?.[1];
const apiUrl = status.match(/^API_URL="?([^"\n]+)"?/m)?.[1];
if (!anon || apiUrl !== "http://127.0.0.1:55321") throw new Error("Supabase local não encontrado; recuso rodar fora do ambiente isolado.");

const login = await fetch(`${GATEWAY}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { apikey: anon, "Content-Type": "application/json" },
  body: JSON.stringify({ email: env.TEST_ADMIN_EMAIL, password: env.TEST_ADMIN_PASSWORD }),
});
const token = (await login.json()).access_token;
if (!token) throw new Error("Login do admin de teste local falhou.");
const H = { apikey: anon, Authorization: `Bearer ${token}` };
let seq = 0;
async function call(method, path, body, raw) {
  const headers = { ...H };
  if (method !== "GET") headers["idempotency-key"] = `aceite-${randomUUID()}`;
  if (body !== undefined && !raw) headers["Content-Type"] = "application/json";
  let r, json;
  // A API aceita 60 comandos e 120 leituras por minuto por pessoa: no limite, espera o minuto seguinte.
  for (let attempt = 0; ; attempt++) {
    r = await fetch(`${API}${path}`, { method, headers, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
    json = await r.json().catch(() => ({}));
    if (r.status !== 429 || attempt === 3) break;
    await new Promise((ok) => setTimeout(ok, 61000 - (Date.now() % 60000)));
  }
  seq++;
  if (!r.ok || json.error) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(json.error ?? json).slice(0, 400)}`);
  return json.data;
}
const get = (p) => call("GET", p);
const post = (p, b) => call("POST", p, b);
async function rest(path, body) {
  const r = await fetch(`${GATEWAY}/rest/v1/${path}`, {
    method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify(body),
  });
  const json = await r.json();
  if (!r.ok) throw new Error(`REST ${path} → ${r.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json[0];
}

const existing = psql(`SELECT count(*) FROM public.finance_projects WHERE name='${PROJECT_NAME}'`).trim();
if (existing !== "0") throw new Error(`Já existe "${PROJECT_NAME}". Rode antes: node backend/scripts/acceptance-fase1.mjs --cleanup`);

// ---------- cadastros ----------
const accounts = Object.fromEntries(psql("SELECT code||'|'||id FROM public.chart_of_accounts").trim().split("\n").map((l) => l.split("|")));
const partners = Object.fromEntries(psql("SELECT name||'|'||id FROM public.finance_partners WHERE is_active").trim().split("\n").map((l) => l.split("|")));
const bank = await post("/bank-accounts", { name: BANK_NAME, bank: "Nubank", account_type: "digital", initial_balance: "0.00", initial_balance_date: "2026-09-01" });
const bankId = bank.id;
const clientIds = {};
const client = async (name) => {
  if (!clientIds[name]) clientIds[name] = (await post("/prospects", { name: `${TAG} ${name}`, segment: "b2b" })).id;
  return clientIds[name];
};
const mainClient = await client("R.BRANDS LTDA");
const project = await post("/projects", { name: PROJECT_NAME, segment: "b2b", prospect_id: mainClient, start_date: "2026-09-01", end_date: "2026-10-31" });
const projectId = project.id;
const supplierIds = {};
const supplier = async (name, doc) => {
  const cnpj = /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(doc) ? doc : null;
  if (!supplierIds[name]) supplierIds[name] = (await rest("suppliers", { name: `${TAG} ${name}`, cnpj, person_type: cnpj ? "PJ" : null })).id;
  return supplierIds[name];
};

// ---------- lançamentos e baixas ----------
const settlementOf = new Map(); // n → settlement id
for (const r of rows) {
  if (r.origin === "Extrato bancário mensal") continue; // rendimento: criado pela linha do extrato
  const amount = money(Math.abs(r.managerial));
  const account_id = accounts[r.code];
  if (!account_id) throw new Error(`conta ${r.code} não existe no plano`);
  const scope = r.project === "ATMOS" ? { scope: "corporate" } : { project_id: projectId };
  const description = `${TAG} #${String(r.n).padStart(2, "0")} ${r.description}`;
  if (r.code === "2.01.001") {
    // DAS: a previsão do mês de competência nasceu dos recebimentos; a guia real a substitui e é paga.
    const das = psql(`SELECT id||'|'||finance_version FROM public.financial_transactions WHERE origin_type='das' AND origin_id='${r.competence.slice(0, 7)}'`).trim();
    if (!das) throw new Error(`previsão de DAS de ${r.competence} não foi criada`);
    const [dasId, v] = das.split("|");
    const confirmed = await post(`/transactions/${dasId}/das-confirmation`, { expected_version: Number(v), amount });
    const s = await post(`/transactions/${dasId}/settlements`, { expected_version: confirmed.version, amount, effective_date: r.date, bank_account_id: bankId, payment_method: "Pix" });
    settlementOf.set(r.n, s.settlement_id ?? s.id);
    continue;
  }
  const incoming = r.credit > 0;
  const who = incoming ? { prospect_id: await client(r.counterparty) } : { supplier_id: await supplier(r.counterparty, r.doc) };
  const t = await post("/transactions", {
    ...scope, ...who, type: incoming ? "receivable" : "payable", description, amount, due_date: r.date, competence_date: r.competence, account_id,
  });
  const pay = r.origin === "Pago pela sócia"
    ? { partner_id: partners.Lina }
    : { bank_account_id: bankId, payment_method: "Pix" };
  if (r.origin === "Banco" && money(incoming ? r.credit : r.debit) !== amount) throw new Error(`linha ${r.n}: banco ≠ gerencial`);
  const s = await post(`/transactions/${t.id}/settlements`, { expected_version: t.version, amount, effective_date: r.date, ...pay });
  if (r.origin === "Banco") settlementOf.set(r.n, s.settlement_id ?? s.id);
}
console.log(`Lançamentos e baixas: ${settlementOf.size} pelo banco.`);

// ---------- extrato, vínculo, rendimento, saldo e fechamento ----------
const BANK_BALANCE = { "2026-09-01": "79474.64", "2026-10-01": "56655.88" };
for (const [sheet, bankDate] of Object.entries(SHEETS)) {
  const month = `${bankDate.slice(0, 7)}-01`;
  const lines = rows.filter((r) => r.sheet === sheet && (r.origin === "Banco" || r.origin === "Extrato bancário mensal"));
  const csv = ["Data;Descrição;Valor", ...lines.map((r) => {
    const v = r.origin === "Extrato bancário mensal" ? r.managerial : r.credit > 0 ? r.credit : -r.debit;
    return `${r.date};#${String(r.n).padStart(2, "0")} ${r.counterparty.replaceAll(";", ",")};${money(v)}`;
  })].join("\n");
  const q = new URLSearchParams({ filename: `${TAG.toLowerCase()}-${month.slice(0, 7)}.csv`, bank_account_id: bankId });
  const preview = await call("POST", `/bank-imports/file-preview?${q}`, new Blob([csv], { type: "text/csv" }), true);
  await post(`/bank-imports/${preview.batch_id}/confirm`, preview.overlap_candidates?.length ? { acknowledge_overlaps: true } : {});
  for (let i = 0; i < 30; i++) {
    const st = await get(`/bank-imports/${preview.batch_id}/status`);
    if (st.state === "confirmed") break;
    if (st.state === "failed") throw new Error(`importação falhou: ${JSON.stringify(st)}`);
    if (i === 3) await post(`/bank-imports/${preview.batch_id}/run`, {}).catch(() => undefined);
    await new Promise((ok) => setTimeout(ok, 500));
  }
  const statement = await get(`/bank-statement?bank_account_id=${bankId}&month=${month}`);
  const exact = statement.lines.filter((l) => l.suggestion?.exact && l.unique_exact).length;
  const items = [];
  for (const l of statement.lines) {
    const n = Number(String(l.description).match(/^#(\d+)/)?.[1]);
    const r = rows.find((x) => x.n === n);
    if (r.origin === "Extrato bancário mensal") {
      await post(`/bank-lines/${l.id}/entries`, { expected_version: l.version, kind: "rendimento", competence_date: r.competence });
    } else {
      items.push({ line_id: l.id, expected_version: l.version, allocations: [{ settlement_id: settlementOf.get(n) }] });
    }
  }
  await post("/bank-matches/batch", { items });
  let s = (await get(`/bank-statement?bank_account_id=${bankId}&month=${month}`)).summary;
  await post("/bank-months/balance", { bank_account_id: bankId, month, expected_version: s.version, bank_balance: BANK_BALANCE[month] });
  s = (await get(`/bank-statement?bank_account_id=${bankId}&month=${month}`)).summary;
  await post("/bank-months/close", { bank_account_id: bankId, month, expected_version: s.version });
  console.log(`${sheet}: ${statement.lines.length} linhas no extrato (${exact} sugestões exatas e únicas), vinculadas e mês fechado.`);
}

// ---------- conferência ----------
const dre = await get("/reports/management-dre?from=2026-09-01&to=2026-10-31");
const dreProject = await get(`/reports/management-dre?from=2026-09-01&to=2026-10-31&project_id=${projectId}`);
const months = await get(`/bank-months?bank_account_id=${bankId}`);
const result = await get(`/projects/${projectId}/result`);
// Valores esperados, lidos da própria planilha (abas DRE Gerencial, Resumo e Projeto Galápagos).
const sheetRows = (name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "" });
const cents = (v) => Math.round(Number(v || 0) * 100);
const fmt = (c) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const checks = [];
// Única diferença aceita (decisão #19): a previsão do DAS de outubro, que a planilha deixa de fora até a guia chegar.
const dasOct = Math.abs(cents(dre.sections.find((x) => x.key === "deduction")?.months?.["2026-10"]));
const check = (group, label, expected, got, allowed = 0, note = "") => {
  const diff = got - expected;
  checks.push({ group, label, expected: fmt(expected), got: fmt(got), diff: fmt(diff), ok: diff === allowed, note: diff !== 0 && diff === allowed ? note : "" });
};
const dreRows = Object.fromEntries(dre.sections.flatMap((x) => x.rows).map((r) => [r.code, r]));
for (const r of sheetRows("DRE Gerencial")) {
  if (!/^\d\.\d{2}\.\d{3}$/.test(String(r[0]))) continue;
  for (const [i, m] of [[2, "2026-09"], [3, "2026-10"]]) {
    const isDasOct = r[0] === "2.01.001" && m === "2026-10";
    check("DRE por conta", `${r[0]} ${r[1]} · ${m}`, cents(r[i]), Math.abs(cents(dreRows[r[0]]?.months?.[m])), isDasOct ? dasOct : 0, "previsão do DAS de outubro");
  }
}
const sub = Object.fromEntries(dre.subtotals.map((x) => [x.key, x.months]));
const sec = Object.fromEntries(dre.sections.map((x) => [x.key, x.months]));
const dreLine = (label) => sheetRows("DRE Gerencial").find((r) => r[1] === label);
for (const [label, get, sign, dasAffected] of [
  ["Receita bruta", (m) => sec.revenue?.[m], 1, false], ["Total de custos diretos", (m) => sec.cost?.[m], -1, false],
  ["Total de despesas operacionais", (m) => sec.expense?.[m], -1, false], ["Receita líquida", (m) => sub.net_revenue?.[m], 1, true],
  ["Margem de contribuição", (m) => sub.contribution?.[m], 1, true], ["Resultado líquido gerencial", (m) => sub.net_result?.[m], 1, true],
]) {
  const r = dreLine(label);
  for (const [i, m] of [[2, "2026-09"], [3, "2026-10"]]) {
    check("DRE totais", `${label} · ${m}`, cents(r[i]), sign * cents(get(m)), dasAffected && m === "2026-10" ? -dasOct : 0, "previsão do DAS de outubro");
  }
}
const resumo = sheetRows("Resumo");
for (const [label, m] of [["Setembro/2026", "2026-09-01"], ["Outubro/2026", "2026-10-01"]]) {
  const r = resumo.find((x) => x[0] === label);
  const g = months.rows.find((x) => x.month === m);
  check("Conciliação", `${label} · saldo inicial`, cents(r[1]), cents(g.opening));
  check("Conciliação", `${label} · entradas`, cents(r[2]), cents(g.inflows));
  check("Conciliação", `${label} · saídas`, cents(r[3]), cents(g.outflows));
  check("Conciliação", `${label} · rendimento`, cents(r[4]), cents(g.income));
  check("Conciliação", `${label} · saldo calculado`, cents(r[5]), cents(g.calculated));
  check("Conciliação", `${label} · diferença`, cents(r[7]), cents(g.difference));
  checks.push({ group: "Conciliação", label: `${label} · mês fechado`, expected: "sim", got: g.closed_at ? "sim" : "não", diff: "", ok: Boolean(g.closed_at), note: "" });
}
const gal = sheetRows("Projeto Galápagos");
const galValue = (label) => gal.find((x) => x[0] === label)?.[1];
check("Galápagos", "Receita bruta", cents(galValue("Receita bruta total")), cents(result.realized.revenue));
check("Galápagos", "Custos diretos", cents(galValue("Custos diretos totais")), cents(result.realized.costs));
check("Galápagos", "DAS", cents(galValue("(-) DAS setembro")), cents(result.realized.das), dasOct, "previsão do DAS de outubro");
check("Galápagos", "Margem de contribuição", cents(galValue("Margem de contribuição")), cents(result.realized.contribution), -dasOct, "previsão do DAS de outubro");

const failed = checks.filter((c) => !c.ok);
console.log("\nConferência com a planilha:");
for (const g of [...new Set(checks.map((c) => c.group))]) {
  const list = checks.filter((c) => c.group === g);
  console.log(`  ${g}: ${list.filter((c) => c.ok).length}/${list.length} ok`);
  for (const c of list.filter((c) => !c.ok || c.note)) {
    console.log(`    ${c.ok ? "≈" : "✗"} ${c.label}: planilha ${c.expected} · sistema ${c.got} · diferença ${c.diff}${c.note ? ` (${c.note})` : ""}`);
  }
}
console.log(failed.length ? `\nFALHOU: ${failed.length} conferência(s) não bateram.` : `\nOK: ${checks.length} conferências bateram (a única diferença é a prevista na decisão #19).`);

const report = { generated_at: new Date().toISOString(), bank_account_id: bankId, project_id: projectId, checks, dre, dre_project: dreProject, months, project_result: result };
const out = arg("report");
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`${out ? `Relatório: ${out}. ` : ""}${seq} chamadas à API.`);
process.exit(failed.length ? 1 : 0);
