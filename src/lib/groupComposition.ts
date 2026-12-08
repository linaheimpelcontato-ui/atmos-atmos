/** Etapa 2.4 (decisão #12, §5.14 1.2): composição do grupo × tarifas ("Tarifa para") das variações das cachoeiras. */

export type Audience = "adult" | "child_6_12" | "senior_60";
export type GroupComposition = { adults: number | null; children_6_12: number | null; seniors_60: number | null };
export const EMPTY_COMPOSITION: GroupComposition = { adults: null, children_6_12: null, seniors_60: null };
export const audienceLabels: Record<Audience, string> = { adult: "Adulto", child_6_12: "Criança 6–12", senior_60: "60+" };

const COUNT_KEY: Record<Audience, keyof GroupComposition> = { adult: "adults", child_6_12: "children_6_12", senior_60: "seniors_60" };
const AUDIENCES: Audience[] = ["adult", "child_6_12", "senior_60"];

export const compositionTotal = (c: GroupComposition) => (c.adults || 0) + (c.children_6_12 || 0) + (c.seniors_60 || 0);
export const compositionFilled = (c: GroupComposition | null | undefined) => !!c && compositionTotal(c) > 0;

/** Valor gravado (null quando nada foi informado). */
export function compositionPayload(c: GroupComposition): GroupComposition | null {
  return compositionFilled(c) ? { adults: c.adults || 0, children_6_12: c.children_6_12 || 0, seniors_60: c.seniors_60 || 0 } : null;
}
export function compositionFrom(raw: unknown): GroupComposition {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Math.max(0, Math.trunc(Number(v)) || 0));
  return { adults: n(r.adults), children_6_12: n(r.children_6_12), seniors_60: n(r.seniors_60) };
}

export type TariffVariation = { id: string; name: string; unit_price: number | string; cost_price: number | string; is_active?: boolean; audience?: Audience | null; supplier_id?: string | null };
export type AudiencePart = { variation: TariffVariation | null; qty: number; audiences: Audience[]; fallback: Audience[] };

/** Divide o grupo pelas variações marcadas com "Tarifa para".
 * Grupo sem variação marcada fica na variação de Adulto (ou sem variação), e entra em `fallback` para o alerta.
 * Pessoas do grupo fora da composição (soma menor que o grupo) entram na linha de adulto.
 * Sem composição ou sem variação marcada → [] (a linha segue como hoje). */
export function splitByAudience(composition: GroupComposition, groupSize: number, variations: TariffVariation[]): AudiencePart[] {
  const active = variations.filter(v => v.is_active !== false);
  if (!compositionFilled(composition) || !active.some(v => v.audience)) return [];
  const byAudience = (a: Audience) => active.find(v => v.audience === a) || null;
  const adultVariation = byAudience("adult");
  const parts: AudiencePart[] = [];
  const partFor = (variation: TariffVariation | null) => {
    let part = parts.find(p => (p.variation?.id ?? null) === (variation?.id ?? null));
    if (!part) { part = { variation, qty: 0, audiences: [], fallback: [] }; parts.push(part); }
    return part;
  };
  for (const a of AUDIENCES) {
    let count = composition[COUNT_KEY[a]] || 0;
    if (a === "adult") count += Math.max(groupSize - compositionTotal(composition), 0);
    if (count <= 0) continue;
    const own = byAudience(a);
    const part = partFor(own ?? adultVariation);
    part.qty += count;
    part.audiences.push(a);
    if (!own && a !== "adult") part.fallback.push(a);
  }
  return parts;
}

/** Grupos presentes na composição que não têm variação marcada nesta cachoeira. */
export function missingAudiences(composition: GroupComposition, variations: TariffVariation[]): Audience[] {
  const active = variations.filter(v => v.is_active !== false);
  if (!compositionFilled(composition) || active.length === 0) return [];
  return AUDIENCES.filter(a => (composition[COUNT_KEY[a]] || 0) > 0 && !active.some(v => v.audience === a));
}
