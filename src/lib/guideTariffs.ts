/** Etapa 2.4 (decisão #12, §5.14 itens 2.2–2.4): tarifa de venda do guia por pessoa.
 * Venda = tabela única (public.guide_tariffs) pela faixa da cachoeira × veículo × 1/2/3+ pessoas.
 * Carro do turista e Van usam a coluna "Carro do turista"; 4×4 ATMOS e 4×4 do guia usam a coluna "4x4".
 * Custo do guia segue por guia × cachoeira: 4×4 do guia = custo 4×4 do guia; os demais = custo de carro.
 * Só "4×4 do guia" exige guia com 4×4. Cachoeira sem faixa usa os preços antigos dela, se houver. */

export type PriceTier = "economico" | "intermediario" | "complexo" | "premium";
export type TariffVehicle = "carroTurista" | "4x4";
export type PaxKey = "1" | "2" | "3plus";
export type DayVehicle = "carroTurista" | "4x4Atmos" | "4x4Guia" | "van";
export type GuideTariff = { tier: PriceTier; vehicle: TariffVehicle; pax: PaxKey; price: number | string | null };

export const PRICE_TIERS: PriceTier[] = ["economico", "intermediario", "complexo", "premium"];
export const priceTierLabels: Record<PriceTier, string> = {
  economico: "Econômico",
  intermediario: "Intermediário",
  complexo: "Complexo",
  premium: "Premium",
};
export const dayVehicleLabels: Record<DayVehicle, string> = {
  carroTurista: "Carro do turista",
  "4x4Atmos": "4×4 ATMOS",
  "4x4Guia": "4×4 do guia",
  van: "Van",
};

export const paxKey = (n: number): PaxKey => (n >= 3 ? "3plus" : n === 2 ? "2" : "1");
export const tariffVehicle = (v: string | null | undefined): TariffVehicle => (v === "4x4Atmos" || v === "4x4Guia" ? "4x4" : "carroTurista");
/** Só o 4×4 do guia usa o veículo (e o custo 4×4) do próprio guia. */
export const usesGuide4x4 = (v: string | null | undefined) => v === "4x4Guia";
export const isTier = (t: unknown): t is PriceTier => typeof t === "string" && (PRICE_TIERS as string[]).includes(t);

export function waterfallTier(product: { variables?: unknown } | null | undefined): PriceTier | null {
  const t = (product?.variables as Record<string, unknown> | undefined)?.priceTier;
  return isTier(t) ? t : null;
}
export function waterfallGuideLimit(product: { variables?: unknown } | null | undefined): number | null {
  const n = Number((product?.variables as Record<string, unknown> | undefined)?.guideLimit);
  return Number.isFinite(n) && n > 0 ? n : null;
}
export function waterfallRequires4x4(product: { variables?: unknown } | null | undefined): boolean {
  const v = (product?.variables as Record<string, unknown> | undefined)?.requires4x4;
  return v === true || v === "true";
}

export function tariffPrice(tariffs: GuideTariff[], tier: PriceTier, vehicle: TariffVehicle, pax: PaxKey): number | null {
  const row = tariffs.find(t => t.tier === tier && t.vehicle === vehicle && t.pax === pax);
  return row && row.price !== null && row.price !== "" ? Number(row.price) : null;
}

/** Venda por pessoa do guia na cachoeira. source: "table" (faixa), "legacy" (preço antigo da cachoeira) ou "missing". */
export function guideSale(tariffs: GuideTariff[], waterfall: { variables?: unknown } | null | undefined, vehicle: string | null | undefined, qty: number) {
  const tier = waterfallTier(waterfall);
  const tv = tariffVehicle(vehicle);
  const pk = paxKey(qty);
  if (tier) {
    const price = tariffPrice(tariffs, tier, tv, pk);
    return { price: price ?? 0, source: price === null ? "missing" as const : "table" as const, tier };
  }
  const legacy = (waterfall?.variables as Record<string, any> | undefined)?.guidePrices?.[tv === "4x4" ? "4x4Atmos" : "carroTurista"]?.[pk];
  const n = Number(legacy) || 0;
  return { price: n, source: n > 0 ? "legacy" as const : "missing" as const, tier: null };
}

export type GuideCostRow = { price_car_1: number | string; price_car_2: number | string; price_car_3plus: number | string; price_4x4_1: number | string; price_4x4_2: number | string; price_4x4_3plus: number | string };
/** Custo do guia (por guia × cachoeira): 4×4 do guia usa o custo 4×4; carro, 4×4 ATMOS e van usam o de carro. */
export function guideCost(row: GuideCostRow, vehicle: string | null | undefined, qty: number): number {
  const pk = paxKey(qty);
  const own4x4 = usesGuide4x4(vehicle);
  const key = `price_${own4x4 ? "4x4" : "car"}_${pk}` as keyof GuideCostRow;
  return Number(row[key]) || 0;
}
