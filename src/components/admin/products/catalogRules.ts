// Regras de cadastro, parte B (decisão #51): status do cadastro, produto sem fornecedor,
// herança de campos na opção e "Tem variações?". Só regras puras, para o painel, a proposta e o site.
import { getDialogFields, type FieldDef } from "./shared";

export type CatalogStatus = "active" | "inactive" | "to_verify";

export const CATALOG_STATUS_LABELS: Record<CatalogStatus, string> = {
  active: "Ativo",
  inactive: "Inativo",
  to_verify: "A verificar",
};

type ProductLike = {
  is_active?: boolean | null;
  supplier_id?: string | null;
  type?: string | null;
  category?: string | null;
  variables?: Record<string, unknown> | null;
};
type VariationLike = { is_active?: boolean | null; status?: string | null };

/** Status do cadastro do produto (regra 25). "A verificar" = marcado assim ou com campos a verificar da carga. */
export function productStatus(p: ProductLike): CatalogStatus {
  const vars = (p.variables || {}) as Record<string, unknown>;
  if (p.is_active) return "active";
  if (vars.status === "to_verify") return "to_verify";
  if (Array.isArray(vars.to_verify) && vars.to_verify.length > 0) return "to_verify";
  return "inactive";
}

/** Campos a gravar para um status: Ativo aparece no site; Inativo e A verificar não. */
export function applyProductStatus(variables: Record<string, unknown> | null | undefined, status: CatalogStatus) {
  const vars = { ...(variables || {}) };
  if (status === "to_verify") vars.status = "to_verify";
  else delete vars.status;
  // Ativar ou inativar de propósito encerra a marca "a verificar" que veio da carga.
  if (status !== "to_verify") delete vars.to_verify;
  return { is_active: status === "active", variables: vars };
}

export function variationStatus(v: VariationLike): CatalogStatus {
  if (v.is_active !== false) return "active";
  return v.status === "to_verify" ? "to_verify" : "inactive";
}

export function applyVariationStatus<T extends VariationLike>(v: T, status: CatalogStatus): T {
  return { ...v, is_active: status === "active", status: status === "to_verify" ? "to_verify" : null };
}

export { publicVariations } from "@/lib/publicVariations";

/** Fornecedor "a própria ATMOS" conta como ligado (regra 2). */
export const ATMOS_SUPPLIER = "atmos";

export function isAtmosSupplied(p: ProductLike): boolean {
  return ((p.variables || {}) as Record<string, unknown>).supplier_atmos === true;
}

/** Produto sem fornecedor = sem fornecedor no produto, não marcado como ATMOS e sem fornecedor em nenhuma opção ativa. */
export function hasNoSupplier(p: ProductLike): boolean {
  if (p.supplier_id || isAtmosSupplied(p)) return false;
  const variations = (((p.variables || {}) as Record<string, unknown>).variations || []) as { supplier_id?: string | null; is_active?: boolean }[];
  const active = variations.filter(v => v && v.is_active !== false);
  return !(active.length > 0 && active.every(v => !!v.supplier_id));
}

/** "Tem variações?" (regra 28). Sem o campo: Sim se tiver opções; sem opções, a aba continua aparecendo. */
export function hasVariationsFlag(p: ProductLike): "sim" | "nao" | null {
  const v = ((p.variables || {}) as Record<string, unknown>).hasVariations;
  return v === "sim" || v === "nao" ? v : null;
}

export function showsVariations(p: ProductLike): boolean {
  return hasVariationsFlag(p) !== "nao";
}

// Contato, comissão, região, links públicos e coordenadas são do produto, não da opção.
const NOT_INHERITED = new Set([
  "empresa", "responsavel", "telefone", "instagram", "site", "comissao", "recebeComissao", "region",
  "operational_notes", "mapCoords", "public_instagram", "public_website", "public_bookingUrl", "public_phone", "public_email",
  "total_capacity", "total_rooms",
]);

/** Campos próprios da categoria que a opção herda do produto ao ser criada (regra 3). */
export function inheritableFields(type: string, category?: string | null): FieldDef[] {
  const seen = new Set<string>();
  return getDialogFields(type, category ?? undefined).filter(f => {
    if (NOT_INHERITED.has(f.key) || seen.has(f.key)) return false;
    seen.add(f.key);
    return true;
  });
}

/** Cópia dos campos herdados no momento da criação da opção; a opção guarda a sua cópia. */
export function inheritedValues(p: ProductLike): Record<string, unknown> {
  const vars = (p.variables || {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const f of inheritableFields(p.type || "", p.category)) {
    const value = vars[f.key];
    if (value !== undefined && value !== null && value !== "") out[f.key] = value;
  }
  return out;
}

/** Campos da opção diferentes do produto (destacados no painel). */
export function differingFields(p: ProductLike, fields: Record<string, unknown> | null | undefined): string[] {
  const vars = (p.variables || {}) as Record<string, unknown>;
  return Object.entries(fields || {})
    .filter(([k, v]) => String(v ?? "") !== String(vars[k] ?? ""))
    .map(([k]) => k);
}

/** Transporte compartilhado só existe para carro no aeroporto (planilha, regra "Transportes"). Devolve o motivo da recusa ou null. */
export function sharedTransportError(p: ProductLike & { name?: string | null }, variations?: { name?: string | null; is_active?: boolean | null; [k: string]: unknown }[]): string | null {
  // Só transporte usa "compartilhado" (a experiência usa "compartilhada"); a categoria do produto nem sempre está preenchida.
  const vars = (p.variables || {}) as Record<string, unknown>;
  const allowed = (vehicle: unknown, name: string) => String(vehicle ?? "").startsWith("carro") && /aeroporto/i.test(name);
  const base = String(p.name ?? "");
  if (vars.modalidade === "compartilhado" && !allowed(vars.veiculoPadrao, base)) return "Transporte compartilhado só existe para carro no aeroporto. Mude a modalidade para Privativo, ou confira o veículo e o nome.";
  const list = variations ?? ((vars.variations || []) as { name?: string | null }[]);
  // Os campos próprios da opção ficam em "fields" (herdados do produto na criação).
  const field = (v: any, k: string) => v?.fields?.[k] ?? v?.[k];
  const wrong = list.find((v) => field(v, "modalidade") === "compartilhado" && !allowed(field(v, "veiculoPadrao") || vars.veiculoPadrao, `${base} ${v?.name ?? ""}`));
  return wrong ? `A opção "${wrong.name ?? ""}" está como compartilhada, e isso só existe para carro no aeroporto.` : null;
}

/** Opção com pedido mínimo maior que o grupo não pode ser escolhida (planilha, "pedido mínimo"). */
export function belowMinGroup(v: { minGroup?: unknown } | null | undefined, numPeople: number): boolean {
  const min = Number(v?.minGroup) || 0;
  return min > 0 && numPeople < min;
}
