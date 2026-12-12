#!/usr/bin/env node
// Carga do cadastro, Parte 1 (decisão #27): lê a planilha "ATMOS_Base_Dados_e_Regras" (v3.3) e
//   - cadastra os fornecedores da aba Fornecedores (os que já existem são reconhecidos, sem duplicar);
//   - liga o fornecedor aos produtos e às variações onde a planilha tem;
//   - preenche faixa e limite por guia das cachoeiras (aba Tarifas guias);
//   - corrige os valores dos serviços extras EXT-004 a EXT-007, criados vazios na Etapa 2.2;
//   - guarda o código da planilha no produto (variables.catalog_code).
// Nunca muda preço, descrição ou foto de produto que já existe, nem um campo que já está preenchido:
// diferenças só vão para o relatório. Campo vazio na planilha fica vazio ("a verificar").
// Grava pelo mesmo caminho das telas do admin (REST do Supabase com o login de um administrador).
//
// Uso:
//   node backend/scripts/catalog-load.mjs "<planilha.xlsx>" [--target=local|prod] [--apply] [--report=arquivo.json]
// Sem --apply é só ensaio: mostra o que faria e não grava nada. Rodar de novo não duplica.
// --target=local (padrão): ambiente isolado, admin de teste local.
// --target=prod: Supabase do .env; e-mail e senha são pedidos no terminal (a senha não aparece).
// Nenhum dado da planilha fica no repositório: ela é lida do caminho dado.

import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import readline from "node:readline";

const ROOT = new URL("../../", import.meta.url).pathname;
const require = createRequire(import.meta.url);
const XLSX = require(`${ROOT}node_modules/xlsx`);

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const APPLY = args.includes("--apply");
const TARGET = opt("target") ?? "local";
const REPORT = opt("report");
if (!file || !["local", "prod"].includes(TARGET)) {
  console.error('Uso: node backend/scripts/catalog-load.mjs "<planilha.xlsx>" [--target=local|prod] [--apply] [--report=arquivo.json]');
  process.exit(2);
}

// Pares confirmados pelo Gustavo em 11/12/2026 (nomes diferentes entre planilha e produção).
const PRODUCT_ALIASES = {
  "ATM-EXP-002": "Astro Turismo",
  "ATM-EXP-008": "Experiência Musical - Particular",
  "ATM-TRA-003": "Van Particular Aeroporto",
  "ATM-EXT-005": "Produtora/Staff",
};
const PRODUCT_SKIP = new Set(["ATM-EXP-010"]); // "Aldeia Macaco - Experiência Noturna": a confirmar
const SUPPLIER_ALIASES = { "Matosalem Alves Pereira": "Serviço de Van - Matusalém" };
const EXTRAS_TO_FIX = new Set(["ATM-EXT-004", "ATM-EXT-005", "ATM-EXT-006", "ATM-EXT-007"]);

const CATALOG_TABS = {
  "Catálogo Cachoeiras": { types: ["waterfall"], variations: "Variações Cachoeiras" },
  "Catálogo Hospedagens": { types: ["accommodation"], variations: "Variações Hospedagens" },
  "Catálogo Experiências": { types: ["experience"], variations: "Variações Experiências" },
  "Catálogo Transportes": { types: ["service"], variations: "Variações Transportes" },
  "Catálogo Lanche de Trilha": { types: ["service", "experience"], variations: "Variações Lanche de Trilha" },
  "Catálogo Audiovisual": { types: ["service"], variations: "Variações Audiovisual" },
  "Catálogo Serviços Extras": { types: ["service"], variations: "Variações Serviços Extras" },
};
const PRICING = { "por pessoa": "por_pessoa", "por grupo": "total", "por dia": "por_dia", "por pessoa/dia": "por_pessoa_dia" };
const TIERS = { "economico": "economico", "intermediario": "intermediario", "complexo": "complexo", "premium": "premium" };

// ---------- planilha ----------
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// Fornecedor: o nome é comparado inteiro, com o que está entre parênteses ("Thiago" ≠ "Thiago (Alma na Mala)").
const normFull = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clean = (v) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s === "" || /^a verificar$/i.test(s) ? null : s; };
const digits = (v) => String(v ?? "").replace(/\D/g, "");
const tri = (v) => (/^sim$/i.test(String(v).trim()) ? true : /^n[aã]o$/i.test(String(v).trim()) ? false : null);
const money = (v) => { const s = String(v ?? "").trim(); if (!s || /consulta|verificar/i.test(s)) return null; const n = Number(s.replace(",", ".")); return Number.isFinite(n) ? n : null; };

const wb = XLSX.readFile(file);
function tab(name, firstHeader) {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Aba "${name}" não encontrada na planilha.`);
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
  const hi = rows.findIndex((r) => String(r[0]).trim() === firstHeader);
  if (hi < 0) throw new Error(`Cabeçalho "${firstHeader}" não encontrado na aba "${name}".`);
  const h = rows[hi].map((c) => String(c).trim());
  return rows.slice(hi + 1).filter((r) => String(r[0]).trim()).map((r) => Object.fromEntries(h.map((k, i) => [k, String(r[i] ?? "").trim()])));
}
const col = (row, prefix) => { const k = Object.keys(row).find((key) => key.startsWith(prefix)); return k ? row[k] : ""; };

const sheetSuppliers = tab("Fornecedores", "ID pessoa/parceiro");
const tariffs = (() => {
  const rows = XLSX.utils.sheet_to_json(wb.Sheets["Tarifas guias"], { header: 1, defval: "" });
  const out = {};
  for (const r of rows) if (/^ATM-CAC-\d+/.test(String(r[0]).trim())) out[String(r[0]).trim()] = { tier: TIERS[norm(r[2])] ?? null, limit: Number(r[3]) || null };
  return out;
})();

// ---------- conexão ----------
async function connect() {
  let url, anon, email, password;
  if (TARGET === "local") {
    const env = Object.fromEntries(readFileSync(`${ROOT}backend/.local/test-admin.env`, "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
    const status = execFileSync("supabase", ["status", "--workdir", `${ROOT}backend/.local/runtime`, "-o", "env"]).toString();
    url = status.match(/^API_URL="?([^"\n]+)"?/m)?.[1];
    anon = status.match(/^ANON_KEY="?([^"\n]+)"?/m)?.[1];
    if (url !== "http://127.0.0.1:55321" || !anon) throw new Error("Supabase local não encontrado (esperado 127.0.0.1:55321).");
    ({ TEST_ADMIN_EMAIL: email, TEST_ADMIN_PASSWORD: password } = env);
  } else {
    const env = Object.fromEntries(readFileSync(`${ROOT}.env`, "utf8").split("\n").filter((l) => l.includes("=")).map((l) => l.split(/=(.*)/s).slice(0, 2).map((s) => s.trim().replace(/^"|"$/g, ""))));
    url = env.VITE_SUPABASE_URL; anon = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY;
    if (!url || !anon || /127\.0\.0\.1|localhost/.test(url)) throw new Error("Supabase de produção não encontrado no .env.");
    console.log(`Produção: ${url}`);
    email = await ask("E-mail de administrador: ");
    password = await ask("Senha (aparece como *): ", true);
  }
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  const token = (await r.json()).access_token;
  if (!token) throw new Error("Login recusado.");
  return { url, headers: { apikey: anon, Authorization: `Bearer ${token}` } };
}
function ask(q, hidden = false) {
  if (hidden && process.stdin.isTTY) {
    // Lê tecla a tecla sem eco (o truque com readline movia o cursor e limpava a tela).
    return new Promise((resolve) => {
      process.stdout.write(q);
      const stdin = process.stdin;
      let value = "";
      stdin.setRawMode(true);
      stdin.resume();
      stdin.setEncoding("utf8");
      const onData = (chunk) => {
        for (const ch of chunk) {
          if (ch === "\r" || ch === "\n" || ch === "\u0004") {
            stdin.setRawMode(false);
            stdin.pause();
            stdin.off("data", onData);
            process.stdout.write("\n");
            resolve(value.trim());
            return;
          }
          if (ch === "\u0003") { process.stdout.write("\n"); process.exit(130); }
          if (ch === "\u007f" || ch === "\b") {
            if (value) { value = value.slice(0, -1); process.stdout.write("\b \b"); }
          } else { value += ch; process.stdout.write("*"); }
        }
      };
      stdin.on("data", onData);
    });
  }
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(q, (a) => { rl.close(); resolve(a.trim()); });
  });
}
let C;
async function rest(method, path, body) {
  const r = await fetch(`${C.url}/rest/v1/${path}`, { method, headers: { ...C.headers, "Content-Type": "application/json", Prefer: "return=representation" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path.split("?")[0]} → ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// ---------- plano ----------
const report = { target: TARGET, applied: APPLY, suppliers: { create: [], update: [], unchanged: [] }, bank: [], products: { update: [], unchanged: [], notFound: [], ambiguous: [], skipped: [] }, differences: [], warnings: [] };

function supplierFromSheet(s) {
  const tipo = clean(s["Tipo PF/PJ"]);
  return {
    name: clean(s["Nome de exibição"]),
    legal_name: clean(s["Nome legal/razão social"]),
    person_type: tipo === "PF" || tipo === "PJ" ? tipo : null,
    cpf: clean(s["CPF"]),
    cnpj: clean(s["CNPJ"]),
    city: clean(s["Cidade/UF"]),
    contact_name: clean(s["Contato responsável"]),
    phone: clean(s["WhatsApp"]),
    instagram: clean(s["Instagram"]),
    email: clean(s["E-mail"]),
    fiscal_address: clean(s["Endereço fiscal"]),
    issues_invoice: tri(s["Pode emitir NF?"]),
    document_required: tri(s["Documento exigido antes do pagamento?"]),
  };
}
function bankFromSheet(s) {
  const b = {
    holder_name: clean(s["Titular da conta"]), holder_document: clean(s["CPF/CNPJ do titular"]), bank_name: clean(s["Instituição financeira"]),
    bank_agency: clean(s["Agência"]), bank_account: clean(s["Conta"]), account_kind: clean(s["Tipo de conta"]),
    pix_key_type: clean(s["Tipo da chave Pix"]), pix_key: clean(s["Chave Pix"]),
  };
  return Object.values(b).some((v) => v !== null) ? b : null;
}
const noteLine = (s) => `Planilha Base de Dados: ${s["ID pessoa/parceiro"]}${/revisar/i.test(s["Status"]) ? " (status na planilha: A revisar)" : ""}`;

// Um cadastro já ligado a uma linha da planilha (pela anotação ou nesta rodada) não é pego por outra.
const claimed = new Set();
const sheetCodeOf = (x) => String(x.notes ?? "").match(/Planilha Base de Dados: (\S+)/)?.[1];
function findSupplier(list, sheetRow) {
  const code = sheetRow["ID pessoa/parceiro"];
  const byNote = list.find((x) => sheetCodeOf(x) === code);
  if (byNote) return byNote;
  const free = list.filter((x) => !claimed.has(x.id) && !sheetCodeOf(x));
  const alias = SUPPLIER_ALIASES[sheetRow["Nome de exibição"]];
  if (alias) { const a = free.find((x) => normFull(x.name) === normFull(alias)); if (a) return a; }
  const doc = digits(sheetRow["CNPJ"]) || digits(sheetRow["CPF"]);
  if (doc.length >= 11) { const d = free.find((x) => digits(x.cnpj) === doc || digits(x.cpf) === doc); if (d) return d; }
  const names = [sheetRow["Nome de exibição"], sheetRow["Nome legal/razão social"]].map(normFull).filter(Boolean);
  return free.find((x) => names.includes(normFull(x.name)) || (x.legal_name && names.includes(normFull(x.legal_name))));
}

async function main() {
  C = await connect();
  const suppliers = await rest("GET", "suppliers?select=*");
  const banks = await rest("GET", "supplier_bank_accounts?select=supplier_id");
  const products = await rest("GET", "products?select=id,name,type,is_active,supplier_id,unit_price,cost_price,variables");
  const hasBank = new Set(banks.map((b) => b.supplier_id));

  // 1. Fornecedores
  const supplierBySheetName = new Map(); // nome de exibição (normalizado) -> id (null no ensaio para os novos)
  for (const s of sheetSuppliers) {
    const want = supplierFromSheet(s);
    if (!want.name) { report.warnings.push(`Fornecedor ${s["ID pessoa/parceiro"]} sem nome de exibição: ignorado.`); continue; }
    const found = findSupplier(suppliers, s);
    const label = `${s["ID pessoa/parceiro"]} ${want.name}`;
    if (!found) {
      const row = { ...want, notes: noteLine(s), is_active: true };
      report.suppliers.create.push(label);
      let id = null;
      if (APPLY) { [{ id }] = await rest("POST", "suppliers", row); suppliers.push({ ...row, id }); }
      supplierBySheetName.set(norm(want.name), id ?? `novo:${label}`);
      const bank = bankFromSheet(s);
      if (bank) { report.bank.push(label); if (APPLY) await rest("POST", "supplier_bank_accounts", { supplier_id: id, ...bank }); }
      continue;
    }
    claimed.add(found.id);
    supplierBySheetName.set(norm(want.name), found.id);
    const patch = {};
    for (const [k, v] of Object.entries(want)) {
      if (k === "name" || v === null) continue;
      const cur = found[k];
      if (cur === null || cur === undefined || cur === "") patch[k] = v;
      else if (String(cur) !== String(v)) report.differences.push(`Fornecedor ${found.name}: ${k} em produção "${cur}", planilha "${v}" (mantido o de produção)`);
    }
    if (!String(found.notes ?? "").includes(`Planilha Base de Dados: ${s["ID pessoa/parceiro"]}`)) patch.notes = [found.notes, noteLine(s)].filter(Boolean).join("\n");
    if (Object.keys(patch).length) { report.suppliers.update.push(`${label} → ${found.name} (${Object.keys(patch).join(", ")})`); if (APPLY) await rest("PATCH", `suppliers?id=eq.${found.id}`, patch); }
    else report.suppliers.unchanged.push(label);
    const bank = bankFromSheet(s);
    if (bank && !hasBank.has(found.id)) { report.bank.push(label); if (APPLY) await rest("POST", "supplier_bank_accounts", { supplier_id: found.id, ...bank }); }
  }
  const supplierId = (displayName) => {
    const n = norm(displayName);
    if (!n) return null;
    if (supplierBySheetName.has(n)) return supplierBySheetName.get(n);
    const any = suppliers.find((x) => norm(x.name) === n);
    if (any) return any.id;
    report.warnings.push(`Fornecedor "${displayName}" citado no catálogo e não encontrado.`);
    return null;
  };

  // 2. Produtos
  for (const [tabName, cfg] of Object.entries(CATALOG_TABS)) {
    const rows = tab(tabName, "Código de trabalho");
    const variations = tab(cfg.variations, "Código da variação");
    const pool = products.filter((p) => cfg.types.includes(p.type));
    for (const r of rows) {
      const code = r["Código de trabalho"], label = `${code} ${r["Produto"]}`;
      if (PRODUCT_SKIP.has(code)) { report.products.skipped.push(`${label} (par a confirmar)`); continue; }
      const target = PRODUCT_ALIASES[code] ?? r["Produto"];
      let cands = pool.filter((p) => p.variables?.catalog_code === code);
      if (!cands.length) cands = pool.filter((p) => norm(p.name) === norm(target));
      if (cands.length > 1) cands = cands.filter((p) => p.is_active).length ? cands.filter((p) => p.is_active) : cands;
      if (!cands.length) { report.products.notFound.push(label); continue; }
      if (cands.length > 1) { report.products.ambiguous.push(`${label} → ${cands.map((p) => p.name).join(" | ")}`); continue; }
      const p = cands[0];
      const vars = structuredClone(p.variables ?? {});
      const patch = {}; const what = [];
      if (vars.catalog_code !== code) { vars.catalog_code = code; what.push("código"); }

      const fornecedor = col(r, "Fornecedor padrão");
      if (clean(fornecedor)) {
        const sid = supplierId(fornecedor);
        if (sid && !p.supplier_id) { patch.supplier_id = sid; what.push(`fornecedor ${fornecedor}`); }
        else if (sid && p.supplier_id !== sid && !String(sid).startsWith("novo:")) report.differences.push(`${label}: produção já tem outro fornecedor (mantido)`);
      }

      if (p.type === "waterfall" && tariffs[code]) {
        const t = tariffs[code];
        if (t.tier) { if (!vars.priceTier) { vars.priceTier = t.tier; what.push(`faixa ${t.tier}`); } else if (vars.priceTier !== t.tier) report.differences.push(`${label}: faixa em produção "${vars.priceTier}", planilha "${t.tier}" (mantida a de produção)`); }
        if (t.limit) { if (!vars.guideLimit) { vars.guideLimit = t.limit; what.push(`limite ${t.limit}`); } else if (Number(vars.guideLimit) !== t.limit) report.differences.push(`${label}: limite por guia em produção ${vars.guideLimit}, planilha ${t.limit} (mantido o de produção)`); }
      }

      if (Array.isArray(vars.variations)) {
        for (const v of variations.filter((x) => String(col(x, "Código Produto Principal")).trim() === code)) {
          const fn = clean(col(v, "Fornecedor específico"));
          if (!fn) continue;
          const pv = vars.variations.find((x) => norm(x.name) === norm(col(v, "Nome da variação")));
          if (!pv) { report.warnings.push(`${label}: variação "${col(v, "Nome da variação")}" não existe em produção (fornecedor ${fn} não ligado).`); continue; }
          const sid = supplierId(fn);
          if (sid && !pv.supplier_id) { pv.supplier_id = sid; what.push(`fornecedor da variação ${pv.name}`); }
        }
      }

      if (EXTRAS_TO_FIX.has(code)) {
        const venda = money(col(r, "Preço de venda")), custo = money(col(r, "Custo de referência"));
        if (venda !== null && Number(p.unit_price) !== venda) { patch.unit_price = venda; what.push(`venda ${venda}`); }
        if (custo !== null && Number(p.cost_price) !== custo) { patch.cost_price = custo; what.push(`custo ${custo}`); }
        const pricing = PRICING[String(r["Como cobrar"]).trim().toLowerCase()];
        if (pricing && vars.pricingType !== pricing) { vars.pricingType = pricing; what.push(`como cobrar ${r["Como cobrar"]}`); }
        const active = /^ativo$/i.test(r["Status do cadastro"]);
        if (p.is_active !== active) { patch.is_active = active; what.push(active ? "ativo" : "inativo"); }
      } else {
        const venda = money(col(r, "Preço de venda"));
        if (venda !== null && Number(p.unit_price) && Number(p.unit_price) !== venda) report.differences.push(`${label}: preço de referência em produção ${p.unit_price}, planilha ${venda} (mantido o de produção)`);
      }

      if (JSON.stringify(vars) !== JSON.stringify(p.variables ?? {})) patch.variables = vars;
      if (!Object.keys(patch).length) { report.products.unchanged.push(label); continue; }
      report.products.update.push(`${label} → ${p.name}: ${what.join(", ")}`);
      if (APPLY) {
        if (Object.values(patch).some((v) => String(v).startsWith("novo:")) || JSON.stringify(vars).includes('"novo:')) throw new Error("Fornecedor novo sem id: rode com --apply desde o início.");
        await rest("PATCH", `products?id=eq.${p.id}`, patch);
      }
    }
  }

  // ---------- resumo ----------
  const n = (a) => a.length;
  console.log(`\n${APPLY ? "CARGA FEITA" : "ENSAIO (nada foi gravado)"} — ${TARGET}`);
  console.log(`Fornecedores: ${n(report.suppliers.create)} novos, ${n(report.suppliers.update)} completados, ${n(report.suppliers.unchanged)} sem mudança; dados bancários: ${n(report.bank)}`);
  console.log(`Produtos: ${n(report.products.update)} atualizados, ${n(report.products.unchanged)} sem mudança, ${n(report.products.notFound)} sem par (Parte 2), ${n(report.products.ambiguous)} ambíguos, ${n(report.products.skipped)} pulados`);
  console.log(`Diferenças mantidas como estão: ${n(report.differences)}; avisos: ${n(report.warnings)}`);
  for (const a of report.products.ambiguous) console.log(`  ambíguo: ${a}`);
  for (const w of report.warnings) console.log(`  aviso: ${w}`);
  if (REPORT) { writeFileSync(REPORT, JSON.stringify(report, null, 2)); console.log(`Relatório completo: ${REPORT}`); }
}

main().catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });
