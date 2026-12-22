// Decisão #66 (J4): "Perfil de viajante" — até 3 etiquetas a partir dos favoritos (tipo mais salvo, nível mais comum, região mais frequente).
import { regionLabels } from "@/data/waterfalls";
import { hardestLevel, productKeys, type CatalogProduct, type Lang, type Level } from "@/lib/itineraryRecommend";

const TYPE_TAG: Record<string, Record<Lang, string>> = {
  waterfall: { pt: "Águas cristalinas", en: "Crystal waters", es: "Aguas cristalinas" },
  experience: { pt: "Experiências", en: "Experiences", es: "Experiencias" },
  accommodation: { pt: "Boas estadias", en: "Good stays", es: "Buenas estadías" },
};
const LEVEL_TAG: Record<Level, Record<Lang, string>> = {
  facil: { pt: "Aventura leve", en: "Light adventure", es: "Aventura ligera" },
  moderado: { pt: "Aventura moderada", en: "Moderate adventure", es: "Aventura moderada" },
  dificil: { pt: "Aventura intensa", en: "Intense adventure", es: "Aventura intensa" },
};

/** Região do produto, só quando é uma região conhecida do site. */
export function productRegion(p: CatalogProduct | undefined, lang: Lang = "pt"): string | null {
  const v = (p?.variables || {}) as { region?: unknown };
  const raw = typeof v.region === "string" && v.region ? v.region : p?.type === "waterfall" ? p.segment : null;
  return raw && raw in regionLabels ? regionLabels[raw as keyof typeof regionLabels][lang] : null;
}

/** O valor mais repetido (empate: o que apareceu primeiro). */
function mostCommon<T>(values: (T | null | undefined)[]): T | null {
  const count = new Map<T, number>();
  values.forEach((v) => { if (v != null) count.set(v, (count.get(v) ?? 0) + 1); });
  let best: T | null = null;
  count.forEach((n, v) => { if (best === null || n > count.get(best)!) best = v; });
  return best;
}

export function travelerTags(items: { id: string; type: string }[], products: CatalogProduct[], lang: Lang = "pt"): string[] {
  const byKey = new Map<string, CatalogProduct>();
  products.forEach((p) => productKeys(p).forEach((k) => byKey.set(k, p)));
  const type = mostCommon(items.map((i) => (i.type in TYPE_TAG ? i.type : null)));
  const level = mostCommon(items.map((i) => hardestLevel([(byKey.get(i.id)?.variables as { difficulty?: unknown } | undefined)?.difficulty])));
  const region = mostCommon(items.map((i) => productRegion(byKey.get(i.id), lang)));
  return [type && TYPE_TAG[type][lang], level && LEVEL_TAG[level][lang], region].filter((x): x is string => Boolean(x));
}
