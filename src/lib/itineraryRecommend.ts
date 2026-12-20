// Decisão #44: favoritos recomendam roteiros prontos.
// Regra única: cruzar os itens dos favoritos com os produtos dos dias de cada roteiro ativo.
import { publicText } from "@/lib/publicText";
import { regionLabels } from "@/data/waterfalls";

const KNOWN_REGIONS = new Set(Object.keys(regionLabels));

export type Lang = "pt" | "en" | "es";
export type Level = "facil" | "moderado" | "dificil";

export interface CatalogProduct {
  id: string;
  source_id?: string | null;
  name: string;
  type: string;
  description?: string | null;
  /** Nas cachoeiras, a região (alto-paraiso, sao-jorge…). */
  segment?: string | null;
  variables: Record<string, unknown>;
}

export interface ReadyItinerary {
  /** Endereço público do roteiro (/roteiros/<slug>). */
  slug: string;
  productId: string;
  name: string;
  description: string;
  duration: number;
  audience: "turista" | "grupo";
  featured: boolean;
  profileTags: string[];
  level: Level | null;
  regions: string[];
  /** Ids dos produtos dos dias (só itens com produto do catálogo). */
  productIds: string[];
  /** Nome dos atrativos na ordem dos dias, sem repetir. */
  attractions: { id: string; name: string; type: string }[];
  /** Menor valor por pessoa (tabela por tamanho de grupo e transporte), ou null. */
  fromPrice: number | null;
  showPrice: boolean | null;
  coverImage: string | null;
}

export const DURATIONS = [2, 3, 4, 5, 7] as const;
const LEVEL_ORDER: Level[] = ["facil", "moderado", "dificil"];
const ATTRACTION_TYPES = new Set(["waterfall", "experience"]);

const levelOf = (v: unknown): Level | null => {
  const s = String(v ?? "").toLowerCase();
  if (s.startsWith("fac") || s.startsWith("fác")) return "facil";
  if (s.startsWith("mod") || s.startsWith("inter")) return "moderado";
  if (s.startsWith("dif")) return "dificil";
  return null;
};

/** Ids pelos quais um produto pode aparecer nos favoritos (o site usa o id; Serviços usa o source_id). */
export const productKeys = (p: Pick<CatalogProduct, "id" | "source_id">): string[] =>
  [p.id, p.source_id].filter((x): x is string => typeof x === "string" && x.length > 0);

const itemProductId = (item: any): string | null => {
  const id = item?.catalog_item_id || item?.product_id;
  return typeof id === "string" && id ? id : null;
};

export function buildReadyItineraries(products: CatalogProduct[], lang: Lang = "pt"): ReadyItinerary[] {
  const byId = new Map<string, CatalogProduct>();
  products.forEach((p) => productKeys(p).forEach((k) => byId.set(k, p)));

  return products
    .filter((p) => p.type === "itinerary")
    .map((it) => {
      const v = (it.variables || {}) as any;
      const days: any[] = Array.isArray(v.days) ? v.days : [];
      const ids: string[] = [];
      const attractions: ReadyItinerary["attractions"] = [];
      let hardest = -1;
      const regions: string[] = [];
      days.forEach((d) => (Array.isArray(d?.items) ? d.items : []).forEach((item: any) => {
        const pid = itemProductId(item);
        if (!pid) return;
        const prod = byId.get(pid);
        const canonical = prod?.id ?? pid;
        if (!ids.includes(canonical)) ids.push(canonical);
        const type = prod?.type ?? String(item?.product_type ?? "");
        if (ATTRACTION_TYPES.has(type) && !attractions.some((a) => a.id === canonical)) {
          attractions.push({ id: canonical, name: prod ? publicText(prod.name, lang) : publicText(item?.product_name ?? item?.item_name ?? "", lang), type });
        }
        const pv = (prod?.variables || {}) as any;
        const lv = levelOf(pv.difficulty);
        if (type === "waterfall" && lv) hardest = Math.max(hardest, LEVEL_ORDER.indexOf(lv));
        const raw = typeof pv.region === "string" && pv.region ? pv.region : (type === "waterfall" ? prod?.segment : null);
        const region = raw && KNOWN_REGIONS.has(raw) ? raw : null;
        if (region && ATTRACTION_TYPES.has(type) && !regions.includes(region)) regions.push(region);
      }));

      const pricing = v.pricing || {};
      const prices: number[] = [];
      ["atmos4x4", "carroProprio"].forEach((m) => ["individual", "dupla", "trio"].forEach((k) => {
        const n = Number(pricing?.[m]?.[k]);
        if (Number.isFinite(n) && n > 0) prices.push(n);
      }));
      (Array.isArray(v.groupPrices) ? v.groupPrices : []).forEach((g: any) => {
        const n = Number(g?.price); const ppl = Number(g?.people);
        if (n > 0 && ppl > 0) prices.push(Math.round((n / ppl) * 100) / 100);
      });

      const prefix = v.storage_id || it.id;
      const cover = Array.isArray(v.favorites) && v.favorites[0]
        ? String(v.favorites[0])
        : Array.isArray(v.gallery_order) && v.gallery_order[0] ? `produtos/roteiros/${prefix}/${v.gallery_order[0]}` : null;

      const duration = typeof v.duration === "number" ? v.duration : parseInt(String(v.duration ?? days.length ?? 0), 10) || days.length;
      return {
        slug: it.source_id || it.id,
        productId: it.id,
        name: publicText(it.name, lang),
        description: publicText(it.description ?? "", lang),
        duration,
        audience: v.audience === "grupo" ? "grupo" : "turista",
        featured: v.featured === true,
        profileTags: Array.isArray(v.profileTags) ? v.profileTags.map(String) : [],
        level: levelOf(v.levelOverride) ?? (hardest >= 0 ? LEVEL_ORDER[hardest] : null),
        regions,
        productIds: ids,
        attractions,
        fromPrice: prices.length ? Math.min(...prices) : null,
        showPrice: typeof v.showPrice === "boolean" ? v.showPrice : null,
        coverImage: cover,
      } satisfies ReadyItinerary;
    });
}

/** Ids canônicos (id do produto) dos favoritos, aceitando o source_id de Serviços. */
export function favoriteProductIds(favoriteIds: string[], products: CatalogProduct[]): string[] {
  const byKey = new Map<string, string>();
  products.forEach((p) => productKeys(p).forEach((k) => byKey.set(k, p.id)));
  const out: string[] = [];
  favoriteIds.forEach((f) => { const id = byKey.get(f) ?? f; if (!out.includes(id)) out.push(id); });
  return out;
}

/** O nível mais difícil da lista; null quando nenhum atrativo tem nível no cadastro. */
export function hardestLevel(levels: unknown[]): Level | null {
  const hardest = Math.max(-1, ...levels.map((l) => LEVEL_ORDER.indexOf(levelOf(l) as Level)));
  return hardest >= 0 ? LEVEL_ORDER[hardest] : null;
}

export interface Recommendation { itinerary: ReadyItinerary; matches: string[] }

/**
 * Roteiros que combinam: os que têm itens dos favoritos, com mais em comum primeiro; empate → Destaque.
 * Com dias escolhidos, só essa duração. Sem favoritos (ou sem nenhum em comum), os Destaques.
 */
export function recommendItineraries(
  itineraries: ReadyItinerary[],
  favoriteIds: string[],
  opts: { days?: number | null; audience?: "turista" | "grupo" | "all" } = {},
): Recommendation[] {
  const fav = new Set(favoriteIds);
  const pool = itineraries.filter((it) =>
    (opts.audience === "all" || it.audience === (opts.audience ?? "turista")) &&
    (!opts.days || it.duration === opts.days));
  const scored = pool
    .map((itinerary) => ({ itinerary, matches: itinerary.productIds.filter((id) => fav.has(id)) }))
    .filter((r) => r.matches.length > 0)
    .sort((a, b) => b.matches.length - a.matches.length || Number(b.itinerary.featured) - Number(a.itinerary.featured) || a.itinerary.name.localeCompare(b.itinerary.name));
  if (scored.length > 0) return scored;
  return pool.filter((it) => it.featured).map((itinerary) => ({ itinerary, matches: [] }));
}

/** Roteiros que incluem um produto, ordenados pelos favoritos em comum (depois Destaque). */
export function itinerariesWithProduct(itineraries: ReadyItinerary[], productIdsOfItem: string[], favoriteIds: string[] = []): Recommendation[] {
  const keys = new Set(productIdsOfItem);
  const fav = new Set(favoriteIds);
  return itineraries
    .filter((it) => it.productIds.some((id) => keys.has(id)))
    .map((itinerary) => ({ itinerary, matches: itinerary.productIds.filter((id) => fav.has(id)) }))
    .sort((a, b) => b.matches.length - a.matches.length || Number(b.itinerary.featured) - Number(a.itinerary.featured) || a.itinerary.name.localeCompare(b.itinerary.name));
}

/** Quantos roteiros incluem cada produto (para "Em N roteiros"). */
export function itineraryCountByProduct(itineraries: ReadyItinerary[]): Map<string, number> {
  const m = new Map<string, number>();
  itineraries.forEach((it) => it.productIds.forEach((id) => m.set(id, (m.get(id) ?? 0) + 1)));
  return m;
}

export const TRIP_DAYS_KEY = "atmos_trip_days";
export function readTripDays(): number | null {
  try { const n = parseInt(localStorage.getItem(TRIP_DAYS_KEY) ?? "", 10); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
}
export function saveTripDays(days: number | null) {
  try { if (days) localStorage.setItem(TRIP_DAYS_KEY, String(days)); else localStorage.removeItem(TRIP_DAYS_KEY); } catch { /* sem localStorage */ }
}
