#!/usr/bin/env node
// Carga do cadastro, Partes 1 e 2 (decisões #27 e #28); unidades de hospedagem (decisão #58): lê a planilha "ATMOS_Base_Dados_e_Regras" (v3.3) e
//   - cadastra os fornecedores da aba Fornecedores (os que já existem são reconhecidos, sem duplicar);
//   - liga o fornecedor aos produtos e às variações onde a planilha tem;
//   - preenche faixa e limite por guia das cachoeiras (aba Tarifas guias);
//   - corrige os valores dos serviços extras EXT-004 a EXT-007, criados vazios na Etapa 2.2;
//   - guarda o código da planilha no produto (variables.catalog_code);
//   - Parte 2: cria, inativos, os produtos da planilha que não existem (valor que falta = 0, "a verificar")
//     e as variações que faltam no Astro Turismo.
//   - Parte 3 (decisão #30): guias da aba Guias, ligados ao fornecedor pelo mesmo ID, e as ligações
//     guia × cachoeira da aba "Guia x Atrativos" (Atende = Sim) que ainda não existem.
//   - Regras de cadastro, parte A (decisão #31): comissão do fornecedor, sob consulta, campos de
//     experiência, transporte, lanche e audiovisual, e o grupo mínimo das opções de wrap.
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
// Regra 27: wraps de abobrinha, caponata e frango só para grupos acima de 10 pessoas.
const MIN_GROUP = { "ATM-LAN-001": { "abobrinha": 11, "caponata": 11, "frango": 11 } };
const yesNo = (v) => { const t = tri(v); return t === true ? "sim" : t === false ? "nao" : null; };
// Campos das regras de cadastro (decisão #31), lidos da linha da planilha.
function ruleVars(tabName, r) {
  const out = {};
  const rec = norm(col(r, "Recebe comissão"));
  if (rec === "sim") out.recebeComissao = "sim"; else if (rec === "nao") out.recebeComissao = "nao"; else if (rec === "a verificar") out.recebeComissao = "a_verificar";
  const pct = money(col(r, "% comissão"));
  if (out.recebeComissao === "sim" && pct !== null) out.comissao = pct <= 1 ? Math.round(pct * 10000) / 100 : pct;
  if (/consulta/i.test(col(r, "Preço de venda"))) out.priceOnRequest = "sim";
  if (tabName === "Catálogo Experiências") {
    const mod = norm(col(r, "Modalidade de atendimento"));
    if (["compartilhada", "exclusiva", "ambas"].includes(mod)) out.modalidade = mod;
    const g = yesNo(col(r, "Precisa de guia ATMOS")); if (g) out.exigeGuiaAtmos = g;
  }
  if (tabName === "Catálogo Transportes") {
    const mod = norm(col(r, "Modalidade padrão"));
    if (mod === "privativo" || mod === "compartilhado") out.modalidade = mod;
    const veh = { "carro comum": "carro_comum", "carro 4x4": "carro_4x4", "van comum": "van_comum", "van executiva": "van_executiva" }[norm(col(r, "Tipo de veículo padrão"))];
    if (veh) out.veiculoPadrao = veh;
  }
  if (tabName === "Catálogo Lanche de Trilha") {
    for (const [k, h] of [["vegetariano", "Vegetariano"], ["vegano", "Vegano"], ["semGluten", "Sem glúten"], ["semLactose", "Sem lactose"]]) { const v = yesNo(col(r, h)); if (v) out[k] = v; }
    const er = norm(col(r, "Entrega ou retirada")); if (er === "entrega" || er === "retirada") out.entregaRetirada = er;
    const end = clean(col(r, "Endereço de retirada")); if (end) out.pontoColeta = end;
    const prazo = clean(col(r, "Prazo mínimo")); if (prazo) out.prazoMinimoPedido = prazo;
  }
  if (tabName === "Catálogo Audiovisual") {
    for (const [k, h] of [["horasCobertura", "Horas de cobertura"], ["equipamentos", "Equipamentos"], ["prazoEntrega", "Prazo de entrega"]]) { const v = clean(col(r, h)); if (v) out[k] = v; }
  }
  return out;
}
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

// ---------- unidades de hospedagem (decisões #57 e #58) ----------
const OCCUPATIONS = [["single", "single", 1, "Single"], ["duplo", "casal", 2, "Duplo"], ["triplo", "triplo", 3, "Triplo"], ["quadruplo", "quadruplo", 4, null]];
const intOrNull = (v) => { const s = String(v ?? "").trim(); if (!s || !/^\d+$/.test(s)) return null; return Number(s); };
const unitKey = (s) => norm(s).split(" ").map((w) => w.replace(/s$/, "").replace(/(.)\1+/g, "$1")).join(" ");
function unitBeds(v) {
  const beds = {};
  for (const [k, c] of [["double", "Camas de casal"], ["single", "Camas de solteiro"], ["sofa", "Sofá-cama"]]) { const n = intOrNull(col(v, c)); if (n !== null) beds[k] = n; }
  for (const [k, c] of [["splittable", "Casal separável"], ["extra", "Cama extra"]]) { const t = tri(col(v, c)); if (t !== null) beds[k] = t; }
  const notes = clean(col(v, "Obs. camas")); if (notes) beds.notes = notes;
  return Object.keys(beds).length ? beds : null;
}
/** Uma linha da aba Variações Hospedagens → tipo de unidade no formato de produção (variables.room_modalities). */
function unitFromSheet(v) {
  const cap = intOrNull(col(v, "Capacidade máxima por unidade"));
  const occ = norm(col(v, "Ocupações disponíveis"));
  const price = (label) => {
    const sale = money(col(v, `Venda diária – ${label}`)), cost = money(col(v, `Custo diária – ${label}`));
    return { sale: sale ?? cost, cost: cost ?? sale };
  };
  const modalities = []; let missing = false;
  for (const [token, type, capacity, label] of OCCUPATIONS) {
    if (!occ.split(" ").includes(token)) continue;
    const pr = label ? price(label) : { sale: null, cost: null };
    if (pr.sale === null) missing = true;
    modalities.push({ type, capacity, cost_price: pr.cost ?? 0, sale_price: pr.sale ?? 0, pricing_type: "per_room" });
  }
  if (occ.includes("casa inteira")) {
    const pr = price("Casa inteira");
    if (pr.sale === null) missing = true;
    modalities.push({ type: "casa_inteira", capacity: cap ?? 1, cost_price: pr.cost ?? 0, sale_price: pr.sale ?? 0, pricing_type: "per_room" });
  }
  if (!modalities.length) missing = true;
  const unit = { unit_label: clean(col(v, "Nome da variação")) ?? "", total_units: intOrNull(col(v, "Quantidade de unidades")) ?? 1, max_capacity: cap ?? 0, modalities };
  const rooms = intOrNull(col(v, "Quartos por unidade")), baths = intOrNull(col(v, "Banheiros por unidade"));
  if (rooms !== null) unit.rooms_per_unit = rooms;
  if (baths !== null) unit.bathrooms_per_unit = baths;
  const beds = unitBeds(v); if (beds) unit.beds = beds;
  return { unit, missing, noCapacity: cap === null };
}
/** Preenche vars.room_modalities pela planilha; devolve o que mudou (vazio = nada). */
function applyLodgingUnits(label, vars, varRows) {
  const rows = varRows.filter((v) => !/inativo/i.test(col(v, "Status do cadastro")));
  if (!rows.length) return [];
  const current = Array.isArray(vars.room_modalities) ? vars.room_modalities : [];
  if (!current.length) {
    const built = rows.map(unitFromSheet);
    vars.room_modalities = built.map((b) => b.unit);
    const what = [`${built.length} unidades da planilha`];
    if (built.some((b) => b.missing)) {
      const tv = Array.isArray(vars.to_verify) ? vars.to_verify : [];
      if (!tv.includes("valores das unidades")) vars.to_verify = [...tv, "valores das unidades"];
      report.toVerify.push(`${label}: valores das unidades (${built.filter((b) => b.missing).map((b) => b.unit.unit_label).join(", ")})`);
    }
    for (const b of built) if (b.noCapacity) report.warnings.push(`${label}: unidade "${b.unit.unit_label}" sem capacidade na planilha.`);
    return what;
  }
  const what = [];
  for (const v of rows) {
    const { unit } = unitFromSheet(v);
    const cur = current.find((u) => unitKey(u.unit_label) === unitKey(unit.unit_label));
    if (!cur) { report.differences.push(`${label}: unidade "${unit.unit_label}" da planilha não existe em produção (mantidas as unidades de produção)`); continue; }
    for (const k of ["rooms_per_unit", "bathrooms_per_unit", "beds"]) {
      if (unit[k] !== undefined && (cur[k] === undefined || cur[k] === null)) { cur[k] = unit[k]; what.push(`${k} de ${cur.unit_label}`); }
    }
    if (Number(cur.total_units) !== unit.total_units || Number(cur.max_capacity) !== unit.max_capacity) report.differences.push(`${label}: "${cur.unit_label}" em produção ${cur.total_units} un. × ${cur.max_capacity} pessoas, planilha ${unit.total_units} × ${unit.max_capacity} (mantido)`);
  }
  return what;
}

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
// Leitura completa: o Supabase devolve no máximo 1000 linhas por pedido.
async function restAll(path, order = "id") {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await rest("GET", `${path}${path.includes("?") ? "&" : "?"}order=${order}&limit=1000&offset=${offset}`);
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

// ---------- plano ----------
const report = { target: TARGET, applied: APPLY, suppliers: { create: [], update: [], unchanged: [] }, bank: [], products: { create: [], update: [], unchanged: [], notFound: [], ambiguous: [], skipped: [] }, toVerify: [], guides: { create: [], update: [], unchanged: [] }, guideLinks: { create: 0, kept: 0, notServedKept: 0, missing: [] }, differences: [], warnings: [] };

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
  Object.assign(vars, ruleVars(tabName, r));
  const mins = MIN_GROUP[code] ?? {};
  for (const v of variations) { const m = Object.entries(mins).find(([k]) => norm(v.name).includes(k)); if (m) v.minGroup = m[1]; }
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
  const suppliers = await restAll("suppliers?select=*");
  const banks = await restAll("supplier_bank_accounts?select=supplier_id", "supplier_id");
  const products = await restAll("products?select=id,name,type,is_active,supplier_id,unit_price,cost_price,variables");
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

      // Regras de cadastro (decisão #31): só preenche o que está vazio.
      for (const [k, v] of Object.entries(ruleVars(tabName, r))) {
        const cur = vars[k];
        if (cur === undefined || cur === null || cur === "" || (k === "comissao" && !Number(cur))) { vars[k] = v; what.push(k); }
        else if (String(cur) !== String(v)) report.differences.push(`${label}: ${k} em produção "${cur}", planilha "${v}" (mantido)`);
      }
      if (p.type === "accommodation") what.push(...applyLodgingUnits(label, vars, variations.filter((x) => String(col(x, "Código Produto Principal")).trim() === code)));
      if (MIN_GROUP[code] && Array.isArray(vars.variations)) {
        for (const v of vars.variations) {
          const m = Object.entries(MIN_GROUP[code]).find(([k]) => norm(v.name).includes(k));
          if (m && !v.minGroup) { v.minGroup = m[1]; what.push(`grupo mínimo de ${v.name}`); }
        }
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

  // 3. Guias (Parte 3, decisão #30)
  const guides = await restAll("guides?select=*");
  const supplierByCode = new Map(suppliers.filter((x) => sheetCodeOf(x)).map((x) => [sheetCodeOf(x), x.id]));
  const sheetSupplierCode = new Map(sheetSuppliers.map((x) => [x["ID pessoa/parceiro"], supplierBySheetName.get(norm(x["Nome de exibição"]))]));
  const guideRows = tab("Guias", "ID guia/parceiro");
  const guideByCode = new Map();
  const claimedGuides = new Set();
  const list = (v) => { const c = clean(v); return c ? c.split(/\s*[,;/]\s*/).filter(Boolean) : null; };
  for (const g of guideRows) {
    const code = g["ID guia/parceiro"]; if (!/^PAR-GUI/.test(code)) continue;
    const name = clean(g["Nome de exibição"]); const label = `${code} ${name}`;
    const supplier = supplierByCode.get(code) ?? sheetSupplierCode.get(code) ?? null;
    const has4x4 = tri(col(g, "Tem 4x4 próprio"));
    const cap = Number(col(g, "Capacidade 4x4")) || null;
    const model = clean(col(g, "Modelo/configuração"));
    const obs = [clean(col(g, "Observações")), model && !/n[aã]o se aplica/i.test(model) ? `4x4: ${model}` : null].filter(Boolean).join("\n") || null;
    const want = {
      phone: clean(g["WhatsApp"]), instagram: clean(g["Instagram"]), email: clean(g["E-mail"]), residence: clean(col(g, "Localidade base")),
      languages: list(g["Idiomas"]), specialties: list(g["Especialidades"]), has_4x4: has4x4, limit_4x4: has4x4 ? cap : null,
      has_cadastur: tri(col(g, "Cadastur")), is_kalunga: tri(col(g, "Kalunga")), is_active: tri(col(g, "Ativo para escala")),
    };
    let found = guides.find((x) => x.catalog_code === code)
      ?? guides.find((x) => !claimedGuides.has(x.id) && !x.catalog_code && normFull(x.name) === normFull(name));
    if (!found) {
      const row = { name, catalog_code: code, supplier_id: supplier && !String(supplier).startsWith("novo:") ? supplier : null, notes: [obs, `Planilha Base de Dados: ${code}`].filter(Boolean).join("\n") };
      for (const [k, v] of Object.entries(want)) if (v !== null) row[k] = v;
      report.guides.create.push(label);
      let id = `novo:${code}`;
      if (APPLY) { if (supplier && String(supplier).startsWith("novo:")) throw new Error("Fornecedor novo sem id: rode com --apply desde o início."); [{ id }] = await rest("POST", "guides", row); guides.push({ ...row, id }); }
      guideByCode.set(code, id); claimedGuides.add(id);
      continue;
    }
    claimedGuides.add(found.id); guideByCode.set(code, found.id);
    const patch = {}; const what = [];
    if (found.catalog_code !== code) { patch.catalog_code = code; what.push("código"); }
    if (supplier && !found.supplier_id && !String(supplier).startsWith("novo:")) { patch.supplier_id = supplier; what.push("fornecedor"); }
    else if (supplier && found.supplier_id && found.supplier_id !== supplier) report.differences.push(`Guia ${found.name}: já ligado a outro fornecedor (mantido)`);
    for (const [k, v] of Object.entries(want)) {
      if (v === null) continue;
      const cur = found[k];
      const empty = cur === null || cur === undefined || cur === "" || (Array.isArray(cur) && !cur.length);
      // has_4x4, is_kalunga e has_cadastur nascem false no banco: só marcamos "Sim" da planilha.
      if (typeof v === "boolean" && k !== "is_active") { if (v && cur === false) { patch[k] = true; what.push(k); } else if (!v && cur === true) report.differences.push(`Guia ${found.name}: ${k} em produção Sim, planilha Não (mantido)`); continue; }
      if (k === "is_active") { if (cur !== v) report.differences.push(`Guia ${found.name}: ativo em produção ${cur ? "Sim" : "Não"}, planilha ${v ? "Sim" : "Não"} (mantido)`); continue; }
      if (empty) { patch[k] = v; what.push(k); }
      else if (JSON.stringify(cur) !== JSON.stringify(v)) report.differences.push(`Guia ${found.name}: ${k} em produção "${cur}", planilha "${v}" (mantido)`);
    }
    if (!String(found.notes ?? "").includes(`Planilha Base de Dados: ${code}`)) patch.notes = [found.notes, obs, `Planilha Base de Dados: ${code}`].filter(Boolean).join("\n");
    if (Object.keys(patch).length) { report.guides.update.push(`${label} → ${found.name} (${what.join(", ") || "anotação"})`); if (APPLY) await rest("PATCH", `guides?id=eq.${found.id}`, patch); }
    else report.guides.unchanged.push(label);
  }
  // Guia x Atrativos: só cachoeiras; "Sim" cria a ligação que falta (custo 0, informado na proposta).
  const links = await restAll("guide_waterfall_prices?select=id,guide_id,product_id,is_active,price_car_1,price_car_2,price_car_3plus,price_4x4_1,price_4x4_2,price_4x4_3plus");
  const linkKey = new Map(links.map((l) => [`${l.guide_id}__${l.product_id}`, l]));
  const waterfallByCode = new Map(products.filter((p) => p.type === "waterfall" && p.variables?.catalog_code).map((p) => [p.variables.catalog_code, p.id]));
  const toInsert = []; const toActivate = [];
  // A tela de Guias cria sozinha ligações inativas e zeradas ao abrir um guia: essas não são decisão de ninguém.
  const untouched = (l) => !l.is_active && ["price_car_1", "price_car_2", "price_car_3plus", "price_4x4_1", "price_4x4_2", "price_4x4_3plus"].every((k) => !Number(l[k]));
  for (const r of tab("Guia x Atrativos", "ID do guia")) {
    const gCode = r["ID do guia"], cCode = r["ID da cachoeira"];
    if (!/^PAR-GUI/.test(gCode) || !/^ATM-CAC/.test(cCode)) continue;
    const gid = guideByCode.get(gCode), pid = waterfallByCode.get(cCode);
    if (!gid || !pid) { if (!pid) report.guideLinks.missing.push(`${cCode} ${r["Nome da cachoeira"]}`); continue; }
    const serves = tri(col(r, "Atende"));
    const cur = linkKey.get(`${gid}__${pid}`);
    if (serves === true) {
      if (!cur) { report.guideLinks.create++; toInsert.push({ guide_id: gid, product_id: pid, is_active: true }); }
      else if (untouched(cur)) { report.guideLinks.create++; toActivate.push(cur.id); }
      else { report.guideLinks.kept++; if (!cur.is_active) report.differences.push(`Guia ${gCode} × ${r["Nome da cachoeira"]}: inativa em produção com custo, planilha Sim (mantida)`); }
    } else if (serves === false && cur?.is_active) { report.guideLinks.notServedKept++; report.differences.push(`Guia ${gCode} × ${r["Nome da cachoeira"]}: atende em produção, planilha Não (mantido)`); }
  }
  report.guideLinks.missing = [...new Set(report.guideLinks.missing)];
  if (APPLY && toInsert.length) {
    if (toInsert.some((x) => String(x.guide_id).startsWith("novo:"))) throw new Error("Guia novo sem id.");
    for (let i = 0; i < toInsert.length; i += 200) await rest("POST", "guide_waterfall_prices", toInsert.slice(i, i + 200));
  }
  if (APPLY) for (let i = 0; i < toActivate.length; i += 100) await rest("PATCH", `guide_waterfall_prices?id=in.(${toActivate.slice(i, i + 100).join(",")})`, { is_active: true });

  // ---------- resumo ----------
  const n = (a) => a.length;
  console.log(`\n${APPLY ? "CARGA FEITA" : "ENSAIO (nada foi gravado)"} — ${TARGET}`);
  console.log(`Fornecedores: ${n(report.suppliers.create)} novos, ${n(report.suppliers.update)} completados, ${n(report.suppliers.unchanged)} sem mudança; dados bancários: ${n(report.bank)}`);
  console.log(`Produtos: ${n(report.products.create)} criados (inativos), ${n(report.products.update)} atualizados, ${n(report.products.unchanged)} sem mudança, ${n(report.products.notFound)} sem par, ${n(report.products.ambiguous)} ambíguos, ${n(report.products.skipped)} pulados`);
  console.log(`Produtos novos com valor "a verificar": ${n(report.toVerify)}`);
  console.log(`Guias: ${n(report.guides.create)} novos, ${n(report.guides.update)} completados, ${n(report.guides.unchanged)} sem mudança; guia × cachoeira: ${report.guideLinks.create} ligações novas, ${report.guideLinks.kept} já existiam${report.guideLinks.missing.length ? `, ${report.guideLinks.missing.length} cachoeiras sem cadastro` : ""}`);
  console.log(`Diferenças mantidas como estão: ${n(report.differences)}; avisos: ${n(report.warnings)}`);
  for (const a of report.products.ambiguous) console.log(`  ambíguo: ${a}`);
  for (const w of report.warnings) console.log(`  aviso: ${w}`);
  if (REPORT) { writeFileSync(REPORT, JSON.stringify(report, null, 2)); console.log(`Relatório completo: ${REPORT}`); }
}

main().catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });
