import { moneyProduct, moneySum, moneySumProducts } from "./proposalCalcs";
import type { ProposalAccommodation, ProposalRoom, ProposalUnit } from "@/components/admin/proposals/ProposalAccommodationsSection";

/** Accept all three saved room layouts without filling historical commission from today's catalog. */
export function normalizeSavedRooms(raw: unknown): ProposalUnit[] {
  const input = raw as any;
  const units = Array.isArray(input)
    ? (input[0]?.rooms ? input : [{ rooms: input }])
    : [{ ...input, rooms: input?.modalities ?? [] }];
  return units.map((unit: any) => ({
    unit_label: unit.unit_label ?? "", total_units: unit.total_units ?? 0, max_capacity: unit.max_capacity ?? 1,
    rooms: (unit.rooms ?? []).map((room: any) => ({
      ...room, type: room.type ?? "", capacity: room.capacity ?? 1, units: room.units ?? 0,
      price: Number(room.price ?? 0), cost: Number(room.cost ?? 0), pricing_type: room.pricing_type ?? "per_room",
      available: room.available !== false,
      commission_percent: room.commission_percent == null ? undefined : Number(room.commission_percent),
    })),
  }));
}

/** Round once per accommodation, after summing the commission bases of all room lines. */
export function accommodationAmounts(units: ProposalUnit[], nights: number) {
  let revenue = 0, cost = 0, people = 0, missingCommissions = 0;
  const commissionTerms: number[][] = [];
  for (const room of units.flatMap(unit => unit.rooms)) {
    if (!room.available || room.units <= 0) continue;
    const capacity = room.pricing_type === "per_person" ? room.capacity : 1;
    const roomCost = moneyProduct(room.cost, room.units, nights, capacity);
    cost = moneySum(cost, roomCost);
    revenue = moneySum(revenue, moneyProduct(room.price, room.units, nights, capacity));
    people += room.units * room.capacity;
    if (room.commission_percent == null) missingCommissions++;
    else commissionTerms.push([roomCost, room.commission_percent, 0.01]);
  }
  return { revenue, cost, commission: moneySumProducts(commissionTerms), people, missingCommissions };
}

/** Decisão #67: validação do custo na linha da hospedagem, pelo ID dela (o servidor grava quem e quando). */
export const roomValidated = (room: ProposalRoom) => room.validation_change === "new" || (!!room.validated_at && room.validation_change !== "clear");

/** Mudou custo, modalidade ou cobrança: a validação cai. */
export function patchRoom(room: ProposalRoom, patch: Partial<ProposalRoom>): ProposalRoom {
  const next = { ...room, ...patch };
  const changed = next.cost !== room.cost || next.type !== room.type || next.pricing_type !== room.pricing_type;
  return changed && !("validation_change" in patch) ? { ...next, validated_at: null, validation_change: "clear" } : next;
}

/** Custo, venda e resultado da linha. Paga direto ao hotel, o que fica com a ATMOS é a comissão, não a diferença. */
export function roomFigures(room: ProposalRoom, nights: number, paymentType: string) {
  const { cost, revenue, commission } = accommodationAmounts([{ unit_label: "", total_units: 0, max_capacity: 0, rooms: [room] }], nights);
  const profit = paymentType === "hospedagem" ? commission : moneySum(revenue, -cost);
  return { cost, revenue, profit, pct: revenue > 0 ? (profit / revenue) * 100 : null };
}

const countsInTrip = (room: ProposalRoom) => room.available && room.units > 0;
export const countedRooms = (units: ProposalUnit[]) => units.flatMap(unit => unit.rooms).filter(countsInTrip);

/** Linhas das hospedagens selecionadas que ainda não tiveram o custo validado. `direct` = o cliente paga ao hotel: não é custo da ATMOS. */
export function pendingRooms(accommodations: ProposalAccommodation[]) {
  return accommodations.filter(a => a.is_selected).flatMap(a => a.unit_configs.flatMap(unit => unit.rooms.filter(r => countsInTrip(r) && !roomValidated(r))
    .map(room => ({ direct: a.payment_type === "hospedagem", name: [a.product_name, unit.unit_label].filter(Boolean).join(" · "), type: room.type, cost: roomFigures(room, a.num_nights, a.payment_type).cost }))));
}

/** O que vai para o servidor: sem a data da validação (é ele que grava) e com o pedido de validar ou desmarcar. */
export function roomsPayload(units: ProposalUnit[]) {
  return units.map(unit => ({ ...unit, rooms: unit.rooms.map(room => {
    const { validation_change, validated_at: _at, validated_by: _by, ...rest } = room;
    return { ...rest, ...(validation_change === "new" ? { cost_validation: "new" } : validation_change === "clear" ? { cost_validation: null } : {}) };
  }) }));
}

export function hasMissingCommission(units: ProposalUnit[]) {
  return units.some(unit => unit.rooms.some(room => room.available && room.units > 0 &&
    (room.commission_percent == null || !Number.isFinite(room.commission_percent) || room.commission_percent < 0 || room.commission_percent > 100)));
}
