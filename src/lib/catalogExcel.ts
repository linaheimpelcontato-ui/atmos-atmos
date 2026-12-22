// Exportação e importação completa do catálogo (regra 22 da planilha v3.3, decisão #51).
// Duas abas: Produtos e Variações. IDs e vínculos mantidos; coluna ausente ou célula vazia não apaga nada.
import { applyProductStatus, applyVariationStatus, CATALOG_STATUS_LABELS, productStatus, variationStatus, type CatalogStatus, sharedTransportError } from "@/components/admin/products/catalogRules";
import type { Product, ProductVariation } from "@/components/admin/products/shared";

type Supplier = { id: string; name: string };
type Row = Record<string, unknown>;

export const PRODUCTS_SHEET = "Produtos";
export const VARIATIONS_SHEET = "Variações";
const FIELD_PREFIX = "campo:";

// Chaves de variables que não são "campos" simples (listas e dados de mídia/sistema).
const NOT_FIELD = new Set(["variations", "room_modalities", "favorites", "status", "to_verify", "subcategory", "catalog_code", "hasVariations", "supplier_atmos", "storage_id"]);

const isPrimitive = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
const statusFromLabel = (label: unknown): CatalogStatus | null => {
  const s = String(label ?? "").trim().toLowerCase();
  if (!s) return null;
  const hit = (Object.entries(CATALOG_STATUS_LABELS) as [CatalogStatus, string][]).find(([, l]) => l.toLowerCase() === s);
  return hit ? hit[0] : null;
};
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const num = (v: unknown) => {
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/** Forma comparável de um valor: vazio = ausente, número = texto igual ("2" e 2), ordem das chaves não conta. */
function comparable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(comparable);
  if (v && typeof v === "object") {
    return Object.entries(v as Row).map(([k, x]) => [k, comparable(x)] as const).filter(([, x]) => x !== "").sort(([a], [b]) => a.localeCompare(b));
  }
  return v === undefined || v === null ? "" : String(v).trim();
}
const same = (a: unknown, b: unknown) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));

/** Monta as linhas das duas abas a partir do cadastro. */
export function buildCatalogSheets(products: Product[], suppliers: Supplier[]): Record<string, Row[]> {
  const supplierName = (id?: string | null) => (id ? suppliers.find(s => s.id === id)?.name ?? "" : "");
  const productRows: Row[] = [];
  const variationRows: Row[] = [];
  for (const p of products) {
    const vars = (p.variables || {}) as Record<string, unknown>;
    const row: Row = {
      "ID": p.id,
      "Código planilha": vars.catalog_code ?? "",
      "Nome": p.name,
      "Tipo": p.type,
      "Categoria": p.category ?? "",
      "Subcategoria": vars.subcategory ?? "",
      "Status": CATALOG_STATUS_LABELS[productStatus(p)],
      "Valor Venda": p.unit_price ?? 0,
      "Preço de Custo": p.cost_price ?? 0,
      "Descrição": p.description ?? "",
      "Fornecedor ID": vars.supplier_atmos ? "atmos" : (p.supplier_id ?? ""),
      "Fornecedor": vars.supplier_atmos ? "A própria ATMOS" : supplierName(p.supplier_id),
      "Tem variações": vars.hasVariations === "nao" ? "Não" : vars.hasVariations === "sim" ? "Sim" : "",
    };
    for (const [k, v] of Object.entries(vars).sort(([a], [b]) => a.localeCompare(b))) {
      if (!NOT_FIELD.has(k) && isPrimitive(v) && v !== "" && v !== null) row[FIELD_PREFIX + k] = v;
    }
    productRows.push(row);
    for (const v of ((vars.variations || []) as ProductVariation[])) {
      const vr: Row = {
        "Produto ID": p.id,
        "Produto": p.name,
        "Opção ID": v.id,
        "Opção": v.name,
        "Valor Venda": v.unit_price ?? 0,
        "Preço de Custo": v.cost_price ?? 0,
        "Descrição": v.description ?? "",
        "Status": CATALOG_STATUS_LABELS[variationStatus(v)],
        "Fornecedor ID": v.supplier_id ?? "",
        "Fornecedor": supplierName(v.supplier_id),
        "Tarifa para": v.audience ?? "",
        "Grupo mínimo": v.minGroup ?? "",
      };
      for (const [k, val] of Object.entries(v.fields || {})) if (isPrimitive(val) && val !== "") vr[FIELD_PREFIX + k] = val;
      variationRows.push(vr);
    }
  }
  return { [PRODUCTS_SHEET]: productRows, [VARIATIONS_SHEET]: variationRows };
}

export type CatalogImportPlan = {
  creates: Row[];
  updates: { id: string; patch: Row }[];
  productsCreated: number;
  productsUpdated: number;
  variationsCreated: number;
  variationsUpdated: number;
  warnings: string[];
};

/** Compara o arquivo com o cadastro e monta o que vai ser gravado (nada é gravado aqui). */
export function planCatalogImport(existing: Product[], suppliers: Supplier[], sheets: Record<string, Row[]>, newId: () => string = () => crypto.randomUUID()): CatalogImportPlan {
  const byId = new Map(existing.map(p => [p.id, p]));
  const warnings: string[] = [];
  const resolveSupplier = (row: Row, label: string): { set: boolean; id: string | null; atmos: boolean } => {
    const id = String(row["Fornecedor ID"] ?? "").trim();
    const name = String(row["Fornecedor"] ?? "").trim();
    if (id.toLowerCase() === "atmos" || name.toLowerCase() === "a própria atmos") return { set: true, id: null, atmos: true };
    if (id) {
      if (suppliers.some(s => s.id === id)) return { set: true, id, atmos: false };
      warnings.push(`${label}: fornecedor ${id} não existe no cadastro; o fornecedor não foi mudado.`);
      return { set: false, id: null, atmos: false };
    }
    if (name) {
      const hits = suppliers.filter(s => s.name.trim().toLowerCase() === name.toLowerCase());
      if (hits.length === 1) return { set: true, id: hits[0].id, atmos: false };
      warnings.push(`${label}: fornecedor "${name}" ${hits.length ? "tem mais de um cadastro com esse nome" : "não encontrado"}; o fornecedor não foi mudado.`);
    }
    return { set: false, id: null, atmos: false };
  };

  type Draft = { id: string; isNew: boolean; row: Row; vars: Record<string, unknown> };
  const drafts = new Map<string, Draft>();
  let productsCreated = 0;
  let productsUpdated = 0;

  (sheets[PRODUCTS_SHEET] || []).forEach((r, i) => {
    const line = `Produtos, linha ${i + 2}`;
    const givenId = String(r["ID"] ?? "").trim();
    const current = givenId ? byId.get(givenId) : undefined;
    if (givenId && !current) { warnings.push(`${line}: ID ${givenId} não existe; a linha foi ignorada (deixe o ID vazio para criar).`); return; }
    if (!current && (blank(r["Nome"]) || blank(r["Tipo"]))) { warnings.push(`${line}: produto novo precisa de Nome e Tipo; ignorada.`); return; }
    const id = current?.id ?? newId();
    const vars: Record<string, unknown> = { ...((current?.variables || {}) as Record<string, unknown>) };
    const out: Row = {};
    if (!blank(r["Nome"])) out.name = String(r["Nome"]).trim();
    if (!blank(r["Tipo"])) out.type = String(r["Tipo"]).trim();
    if (!blank(r["Categoria"])) out.category = String(r["Categoria"]).trim();
    if (!blank(r["Descrição"])) out.description = String(r["Descrição"]);
    if (!blank(r["Valor Venda"])) out.unit_price = num(r["Valor Venda"]);
    if (!blank(r["Preço de Custo"])) out.cost_price = num(r["Preço de Custo"]);
    if (!blank(r["Subcategoria"])) vars.subcategory = String(r["Subcategoria"]);
    if (!blank(r["Código planilha"])) vars.catalog_code = String(r["Código planilha"]).trim();
    const hv = String(r["Tem variações"] ?? "").trim().toLowerCase();
    if (hv === "sim" || hv === "não" || hv === "nao") vars.hasVariations = hv === "sim" ? "sim" : "nao";
    for (const [k, v] of Object.entries(r)) if (k.startsWith(FIELD_PREFIX) && !blank(v) && !same(vars[k.slice(FIELD_PREFIX.length)], v)) vars[k.slice(FIELD_PREFIX.length)] = v;
    const sup = resolveSupplier(r, line);
    if (sup.set) { out.supplier_id = sup.id; if (sup.atmos) vars.supplier_atmos = true; else delete vars.supplier_atmos; }
    const st = statusFromLabel(r["Status"]);
    if (!blank(r["Status"]) && !st) warnings.push(`${line}: status "${r["Status"]}" não reconhecido (use Ativo, Inativo ou A verificar); mantido.`);
    if (st && !(current && productStatus(current) === st)) { // status igual ao atual não mexe na marca "a verificar"
      const applied = applyProductStatus(vars, st);
      out.is_active = applied.is_active;
      Object.keys(vars).forEach(k => delete vars[k]);
      Object.assign(vars, applied.variables);
    }
    drafts.set(id, { id, isNew: !current, row: out, vars });
    if (!current) productsCreated++;
  });

  let variationsCreated = 0;
  let variationsUpdated = 0;
  (sheets[VARIATIONS_SHEET] || []).forEach((r, i) => {
    const line = `Variações, linha ${i + 2}`;
    const productId = String(r["Produto ID"] ?? "").trim();
    let draft = drafts.get(productId);
    if (!draft) {
      const current = byId.get(productId);
      if (!current) { warnings.push(`${line}: produto ${productId || "(vazio)"} não existe; ignorada.`); return; }
      draft = { id: current.id, isNew: false, row: {}, vars: { ...((current.variables || {}) as Record<string, unknown>) } };
      drafts.set(current.id, draft);
    }
    const list = [...(((draft.vars.variations as ProductVariation[]) || []))];
    const optionId = String(r["Opção ID"] ?? "").trim();
    const idx = optionId ? list.findIndex(v => v.id === optionId) : -1;
    if (optionId && idx < 0) { warnings.push(`${line}: opção ${optionId} não existe nesse produto; ignorada (deixe o ID vazio para criar).`); return; }
    if (idx < 0 && blank(r["Opção"])) { warnings.push(`${line}: opção nova precisa de nome; ignorada.`); return; }
    let v: ProductVariation = idx >= 0 ? { ...list[idx] } : { id: newId(), name: "", unit_price: 0, cost_price: 0, description: "", is_active: true, media: [], supplier_id: null };
    if (!blank(r["Opção"])) v.name = String(r["Opção"]).trim();
    if (!blank(r["Valor Venda"])) v.unit_price = num(r["Valor Venda"]);
    if (!blank(r["Preço de Custo"])) v.cost_price = num(r["Preço de Custo"]);
    if (!blank(r["Descrição"])) v.description = String(r["Descrição"]);
    if (!blank(r["Tarifa para"])) v.audience = String(r["Tarifa para"]) as ProductVariation["audience"];
    if (!blank(r["Grupo mínimo"])) v.minGroup = num(r["Grupo mínimo"]) || null;
    const fields = { ...(v.fields || {}) };
    for (const [k, val] of Object.entries(r)) if (k.startsWith(FIELD_PREFIX) && !blank(val) && !same(fields[k.slice(FIELD_PREFIX.length)], val)) fields[k.slice(FIELD_PREFIX.length)] = val;
    if (Object.keys(fields).length) v.fields = fields;
    const sup = resolveSupplier(r, line);
    if (sup.set) v.supplier_id = sup.id;
    const st = statusFromLabel(r["Status"]);
    if (st && !(idx >= 0 && variationStatus(list[idx]) === st)) v = applyVariationStatus(v, st);
    if (idx >= 0) { if (!same(list[idx], v)) { list[idx] = v; variationsUpdated++; } } else { list.push(v); variationsCreated++; }
    draft.vars.variations = list;
  });

  const creates: Row[] = [];
  const updates: { id: string; patch: Row }[] = [];
  for (const d of drafts.values()) {
    const before = byId.get(d.id);
    const merged = { name: String(d.row.name ?? before?.name ?? ""), category: String(d.row.category ?? before?.category ?? "") };
    const shared = sharedTransportError({ ...merged, variables: d.vars });
    if (shared) { warnings.push(`${merged.name}: ${shared} O produto não será gravado.`); if (d.isNew) productsCreated--; continue; }
    if (d.isNew) creates.push({ id: d.id, segment: "b2c", unit_price: 0, cost_price: 0, is_active: false, ...d.row, variables: d.vars });
    else {
      // Só conta e grava o que é diferente do cadastro.
      const current = byId.get(d.id) as unknown as Row;
      const patch: Row = Object.fromEntries(Object.entries(d.row).filter(([k, v]) => !same(current[k], v)));
      if (!same(current.variables, d.vars)) patch.variables = d.vars;
      if (Object.keys(patch).length) { updates.push({ id: d.id, patch }); productsUpdated++; }
    }
  }
  return { creates, updates, productsCreated, productsUpdated, variationsCreated, variationsUpdated, warnings };
}
