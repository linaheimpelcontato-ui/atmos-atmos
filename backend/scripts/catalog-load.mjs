#!/usr/bin/env node
// Carga do cadastro, Partes 1 e 2 (decisões #27 e #28): lê a planilha "ATMOS_Base_Dados_e_Regras" (v3.3) e
//   - cadastra os fornecedores da aba Fornecedores (os que já existem são reconhecidos, sem duplicar);
//   - liga o fornecedor aos produtos e às variações onde a planilha tem;
//   - preenche faixa e limite por guia das cachoeiras (aba Tarifas guias);
//   - corrige os valores dos serviços extras EXT-004 a EXT-007, criados vazios na Etapa 2.2;
//   - guarda o código da planilha no produto (variables.catalog_code);
//   - Parte 2: cria, inativos, os produtos da planilha que não existem (valor que falta = 0, "a verificar")
//     e as variações que faltam no Astro Turismo.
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
// Parte 2 (decisão #28): variações da planilha criadas no produto de produção quando faltam.
const ADD_VARIATIONS = new Set(["ATM-EXP-002"]);
// Parte 2: como cada aba vira produto novo (tipo e categoria/subtipo de serviço).
const NEW_PRODUCT = {
  "Catálogo Cachoeiras": { type: "waterfall" },
  "Catálogo Experiências": { type: "experience" },
  "Catálogo Transportes": { type: "service", service_type: "transfer" },
  "Catálogo Lanche de Trilha": { type: "service", service_type: "lanche" },
  "Catálogo Serviços Extras": { type: "service", service_type: "extra" },
};
const REGIONS = { "alto paraiso": "alto-paraiso", "sao jorge": "sao-jorge", "sao joao": "sao-joao", "sao joao d alianca": "sao-joao", "cavalcante": "cavalcante", "kalunga": "kalunga", "territorio kalunga": "kalunga", "teresina": "teresina-goias", "teresina de goias": "teresina-goias", "moinho": "moinho", "campo alegre": "campo-alegre" };
const DIFFICULTY = { "facil": "facil", "intermediario": "moderado", "moderado": "moderado", "dificil": "dificil" };
const SEASONS = { "anual": "anual", "chuva": "chuva", "seca": "seca" };
const EXPERIENCE_CATEGORY = { "aventura": "aventura", "contemplacao": "contemplacao", "cultura": "cultura", "bem estar": "bem-estar" };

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
const report = { target: TARGET, applied: APPLY, suppliers: { create: [], update: [], unchanged: [] }, bank: [], products: { create: [], update: [], unchanged: [], notFound: [], ambiguous: [], skipped: [] }, toVerify: [], differences: [], warnings: [] };

// Parte 2: produto novo a partir da linha da planilha. Nasce inativo (decisão #28 item 5).
function newProduct(tabName, r, varRows, supplierId) {
  const cfg = NEW_PRODUCT[tabName];
  const code = r["Código de trabalho"], label = `${code} ${r["Produto"]}`;
  const toVerify = [];
  const venda = money(col(r, "Preço de venda")), custo = money(col(r, "Custo de referência"));
  if (venda === null) toVerify.push("venda");
  if (custo === null) toVerify.push("custo");
  const vars = { catalog_code: code, subtitle: "", subcategory: "" };
  const pricing = PRICING[String(r["Como cobrar"]).trim().toLowerCase()];
  if (pricing) vars.pricingType = pricing; else toVerify.push("como cobrar");
  const regionRaw = clean(col(r, "Região/localidade"));
  const region = regionRaw && !/flex[ií]vel/i.test(regionRaw) ? REGIONS[norm(regionRaw)] ?? null : null;
  if (regionRaw && !/flex[ií]vel/i.test(regionRaw) && !region) report.warnings.push(`${label}: região "${regionRaw}" não existe no cadastro (fica vazia).`);
  let category = null;
  if (cfg.type === "waterfall") {
    category = region; vars.region = region ?? "";
    const dif = DIFFICULTY[norm(col(r, "Nível de dificuldade"))]; if (dif) vars.difficulty = dif;
    const sea = SEASONS[norm(col(r, "Sazonalidade"))]; if (sea) vars.seasonality = sea;
    const trail = money(col(r, "Distância de trilha")), car = money(col(r, "Distância de carro (km"));
    if (trail !== null) vars.distanceKm = trail;
    if (car !== null) vars.distanceCarKm = car;
    const guide = tri(col(r, "Guia obrigatório")); if (guide !== null) vars.requiresGuide = guide;
    const x4 = tri(col(r, "Necessita veículo 4x4")); if (x4 !== null) vars.requires4x4 = x4;
    const kalunga = tri(col(r, "Guia Kalunga obrigatório")); if (kalunga !== null) vars.requiresKalungaGuide = kalunga;
    const t = tariffs[code] ?? {};
    const tier = t.tier ?? TIERS[norm(col(r, "Faixa de preço do guia"))] ?? null; if (tier) vars.priceTier = tier;
    const limit = t.limit ?? (Number(col(r, "Limite de pessoas por guia")) || null); if (limit) vars.guideLimit = limit;
  } else if (cfg.type === "experience") {
    category = EXPERIENCE_CATEGORY[norm(col(r, "Subcategoria"))] ?? null;
    vars.region = region ?? "";
    const min = Number(col(r, "Mínimo de participantes")) || null; if (min) vars.minPessoas = min;
    const max = Number(col(r, "Capacidade máxima")) || null; if (max) vars.maxPessoas = max;
    const dur = clean(col(r, "Duração típica")); if (dur) vars.duracao = dur;
    const sea = SEASONS[norm(col(r, "Sazonalidade"))]; if (sea) vars.sazonalidade = sea;
  } else {
    category = cfg.service_type; vars.service_type = cfg.service_type; vars.region = region ?? "";
    const pickup = clean(col(r, "Endereço de retirada")); if (pickup) vars.pontoColeta = pickup;
  }
  const insta = clean(col(r, "Instagram")); if (insta) vars.instagram = insta;
  const site = clean(col(r, "Site")); if (site) vars.site = site;
  let missV = 0, missC = 0;
  const variations = varRows.map((v) => {
    const vName = clean(col(v, "Nome da variação")) ?? "(sem nome)";
    const vv = money(col(v, "Preço de venda")), vc = money(col(v, "Custo de referência"));
    if (vv === null) missV++;
    if (vc === null) missC++;
    const fn = clean(col(v, "Fornecedor específico"));
    const out = { id: crypto.randomUUID(), name: vName, media: [], is_active: !/inativo/i.test(col(v, "Status do cadastro")), unit_price: vv ?? 0, cost_price: vc ?? 0, description: clean(col(v, "Descrição")) ?? "" };
    if (fn) { const sid = supplierId(fn); if (sid) out.supplier_id = sid; }
    return out;
  });
  if (variations.length) vars.variations = variations;
  if (missV) toVerify.push(`venda de ${missV} variaç${missV > 1 ? "ões" : "ão"}`);
  if (missC) toVerify.push(`custo de ${missC} variaç${missC > 1 ? "ões" : "ão"}`);
  if (toVerify.length) vars.to_verify = toVerify;
  const fornecedor = clean(col(r, "Fornecedor padrão"));
  const row = {
    name: r["Produto"], type: cfg.type, segment: "b2c", category, is_active: false,
    description: clean(col(r, "Descrição")), unit_price: venda ?? 0, cost_price: custo ?? 0,
    supplier_id: fornecedor ? supplierId(fornecedor) : null, variables: vars,
  };
  return { row, label, toVerify, activeInSheet: /^ativo$/i.test(r["Status do cadastro"]) };
}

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
      if (!cands.length) {
        if (!NEW_PRODUCT[tabName]) { report.products.notFound.push(label); continue; }
        const varRows = variations.filter((x) => String(col(x, "Código Produto Principal")).trim() === code);
        const np = newProduct(tabName, r, varRows, supplierId);
        report.products.create.push(`${label} (${np.row.type}${np.row.category ? "/" + np.row.category : ""}, ${varRows.length} variações${np.activeInSheet ? ", Ativo na planilha" : ""})`);
        if (np.toVerify.length) report.toVerify.push(`${label}: ${np.toVerify.join(", ")}`);
        if (APPLY) {
          if (JSON.stringify(np.row).includes('"novo:')) throw new Error("Fornecedor novo sem id: rode com --apply desde o início.");
          const [{ id }] = await rest("POST", "products", np.row);
          products.push({ ...np.row, id });
        }
        continue;
      }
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

      if (ADD_VARIATIONS.has(code) && !Array.isArray(vars.variations)) vars.variations = [];
      if (Array.isArray(vars.variations)) {
        for (const v of variations.filter((x) => String(col(x, "Código Produto Principal")).trim() === code)) {
          const fn = clean(col(v, "Fornecedor específico"));
          if (!fn) continue;
          const pv = vars.variations.find((x) => norm(x.name) === norm(col(v, "Nome da variação")));
          if (!pv && ADD_VARIATIONS.has(code)) {
            const vName = clean(col(v, "Nome da variação"));
            const vv = money(col(v, "Preço de venda")), vc = money(col(v, "Custo de referência"));
            const sid = supplierId(fn);
            vars.variations.push({ id: crypto.randomUUID(), name: vName, media: [], is_active: !/inativo/i.test(col(v, "Status do cadastro")), unit_price: vv ?? 0, cost_price: vc ?? 0, description: clean(col(v, "Descrição")) ?? "", ...(sid ? { supplier_id: sid } : {}) });
            what.push(`variação nova ${vName}`);
            continue;
          }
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
  console.log(`Produtos: ${n(report.products.create)} criados (inativos), ${n(report.products.update)} atualizados, ${n(report.products.unchanged)} sem mudança, ${n(report.products.notFound)} sem par, ${n(report.products.ambiguous)} ambíguos, ${n(report.products.skipped)} pulados`);
  console.log(`Produtos novos com valor "a verificar": ${n(report.toVerify)}`);
  console.log(`Diferenças mantidas como estão: ${n(report.differences)}; avisos: ${n(report.warnings)}`);
  for (const a of report.products.ambiguous) console.log(`  ambíguo: ${a}`);
  for (const w of report.warnings) console.log(`  aviso: ${w}`);
  if (REPORT) { writeFileSync(REPORT, JSON.stringify(report, null, 2)); console.log(`Relatório completo: ${REPORT}`); }
}

main().catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });
