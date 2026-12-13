// Decisão #57 (regra 9 da planilha v3.3): hospedagem por unidade e ocupação.
// O formato é o que produção já usa (variables.room_modalities): tipo de unidade + modalidades de ocupação.

export type UnitBeds = {
  /** Camas de casal */
  double?: number;
  /** Camas de solteiro */
  single?: number;
  /** Sofá-cama */
  sofa?: number;
  /** Casal separável em 2 de solteiro? */
  splittable?: boolean | null;
  /** Cama extra disponível? */
  extra?: boolean | null;
  notes?: string;
};

export type LodgingUnitInfo = {
  unit_label: string;
  total_units: number;
  max_capacity: number;
  rooms_per_unit?: number;
  bathrooms_per_unit?: number;
  beds?: UnitBeds;
  modalities: { type: string; capacity: number; sale_price?: number; cost_price?: number; pricing_type?: string }[];
};

export const MODALITY_LABELS: Record<string, string> = {
  single: "Single",
  casal: "Casal / Duplo",
  triplo: "Triplo",
  quadruplo: "Quádruplo",
  familia: "Família",
  suite: "Suíte",
  casa_inteira: "Casa inteira",
};

/** Ocupações padrão por nº de pessoas (a "Casa inteira" é escolha à parte). */
const BY_CAPACITY = ["single", "casal", "triplo", "quadruplo"] as const;

export const modalityLabel = (type: string) => MODALITY_LABELS[type] || type;

/** Ocupações que a capacidade da unidade permite e que ela ainda não tem. */
export function missingOccupations(maxCapacity: number, existing: string[]): { type: string; capacity: number }[] {
  const have = new Set(existing);
  const limit = Math.min(Math.max(Math.trunc(maxCapacity) || 0, 0), BY_CAPACITY.length);
  return BY_CAPACITY.slice(0, limit).map((type, i) => ({ type, capacity: i + 1 })).filter(o => !have.has(o.type));
}

/** Valor por pessoa de uma modalidade (preço por quarto ÷ pessoas; por pessoa = o próprio preço). */
export function perPersonValue(m: { capacity: number; sale_price?: number; pricing_type?: string }): number {
  const price = Number(m.sale_price) || 0;
  if (m.pricing_type === "per_person") return price;
  const cap = Math.max(Number(m.capacity) || 1, 1);
  return Math.round((price / cap) * 100) / 100;
}

/** A venda acompanha o custo enquanto estiver vazia ou igual ao custo anterior (regra 9: "por enquanto, venda = custo"). */
export function saleFollowingCost(prevCost: number, prevSale: number, nextCost: number): number {
  return !prevSale || prevSale === prevCost ? nextCost : prevSale;
}

/** "2 casal · 1 solteiro · 1 sofá-cama · casal separável · cama extra" (vazio quando nada foi informado). */
export function bedsLabel(beds?: UnitBeds | null): string {
  if (!beds) return "";
  const parts: string[] = [];
  if (beds.double) parts.push(`${beds.double} casal`);
  if (beds.single) parts.push(`${beds.single} solteiro`);
  if (beds.sofa) parts.push(`${beds.sofa} sofá-cama`);
  if (beds.splittable) parts.push("casal separável");
  if (beds.extra) parts.push("cama extra");
  return parts.join(" · ");
}

/** Resumo da propriedade: soma das unidades e modalidades existentes (regra 9, "No catálogo"). */
export function lodgingSummary(units: LodgingUnitInfo[]) {
  let total = 0, capacity = 0, rooms = 0, bathrooms = 0;
  let roomsKnown = false, bathsKnown = false;
  const modalities = new Set<string>();
  for (const u of units) {
    const n = Math.max(Number(u.total_units) || 0, 0);
    total += n;
    capacity += n * (Number(u.max_capacity) || 0);
    if (u.rooms_per_unit != null) { roomsKnown = true; rooms += n * u.rooms_per_unit; }
    if (u.bathrooms_per_unit != null) { bathsKnown = true; bathrooms += n * u.bathrooms_per_unit; }
    for (const m of u.modalities || []) modalities.add(modalityLabel(m.type));
  }
  return {
    units: total,
    capacity,
    rooms: roomsKnown ? rooms : null,
    bathrooms: bathsKnown ? bathrooms : null,
    modalities: [...modalities],
  };
}

export function summaryText(s: ReturnType<typeof lodgingSummary>): string {
  if (!s.units) return "";
  const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;
  const parts = [`${s.units} un.`, n(s.capacity, "pessoa", "pessoas")];
  if (s.rooms != null) parts.push(n(s.rooms, "quarto", "quartos"));
  if (s.bathrooms != null) parts.push(n(s.bathrooms, "banheiro", "banheiros"));
  return parts.join(" · ");
}
