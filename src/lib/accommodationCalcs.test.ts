import { describe, expect, it } from "vitest";
import { accommodationAmounts, hasMissingCommission, normalizeSavedRooms, patchRoom, pendingRooms, roomFigures, roomsPayload, roomValidated } from "./accommodationCalcs";
import { recordedCost, splitGroupTotal } from "./proposalCalcs";
import { calcProposalProfit } from "@/pages/admin/finance/financeCalcs";
import { calcAccommodationTotals } from "@/components/admin/proposals/ProposalAccommodationsSection";

const room = { type: "single", available: true, units: 1, capacity: 1, pricing_type: "per_room", cost: 1000, price: 1200, commission_percent: 10 };
const unit = { unit_label: "Hotel", rooms: [room] };

describe("historical accommodation commissions", () => {
  it("keeps subcent room operands exact before rounding each room line", () => {
    for (const pricing_type of ['per_room','per_person']) {
      const units = normalizeSavedRooms([{ ...room, price: 0.145, cost: 0.145, units: 3, capacity: 1, pricing_type }]);
      expect(accommodationAmounts(units, 1)).toMatchObject({ revenue: 0.44, cost: 0.44, commission: 0.04 });
      expect(calcAccommodationTotals([{ unit_configs: units, num_nights: 1, is_selected: true, payment_type: 'atmos' }] as any))
        .toMatchObject({ atmosRevenue: 0.44, atmosCost: 0.44 });
    }
  });
  it("sums raw decimal commissions before rounding the lodging total", () => {
    const units = normalizeSavedRooms([{ ...room, cost: 1.45, commission_percent: 30 }, { ...room, cost: 0.05, commission_percent: 10 }]);
    // 0.435 + 0.005 = 0.44, not 0.44 + 0.01 = 0.45.
    expect(accommodationAmounts(units, 1).commission).toBe(0.44);
  });
  it.each([[unit], [room], { unit_label: "Hotel", modalities: [room] }])("preserves saved rate in each legacy room layout", raw => {
    const loaded = normalizeSavedRooms(raw);
    expect(loaded[0].rooms[0].commission_percent).toBe(10);
    expect(accommodationAmounts(loaded, 1).commission).toBe(100);
    expect(normalizeSavedRooms(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);
  });
  it("preserves zero and flags absent historical commission", () => {
    const zero = normalizeSavedRooms([{ ...room, commission_percent: 0 }]);
    expect(accommodationAmounts(zero, 1).commission).toBe(0);
    expect(hasMissingCommission(zero)).toBe(false);
    const missing = normalizeSavedRooms([{ ...room, commission_percent: undefined }]);
    expect(hasMissingCommission(missing)).toBe(true);
    expect(accommodationAmounts(missing, 1).missingCommissions).toBe(1);
  });
  it("uses snapshots in finance even when catalog commission changes", () => {
    const p = { id: "p", total: 100, subtotal: 0, atmos_service: {}, num_people: 1, num_days: 1, proposal_accommodations: [{ is_selected: true, payment_type: "hospedagem", num_nights: 1, rooms: [unit], products: { variables: { comissao: 90 } } }] } as any;
    expect(calcProposalProfit(p, [], []).profit).toBe(100);
    p.proposal_accommodations[0].rooms[0].rooms = [{ ...room, commission_percent: 0 }];
    expect(calcProposalProfit(p, [], []).profit).toBe(0);
  });
  it("rounds commissions once per accommodation across summary, finance and receipt", () => {
    const units = normalizeSavedRooms([{ rooms: [{ ...room, cost: 0.05 }, { ...room, cost: 0.05 }] }]);
    const acc = { unit_configs: units, num_nights: 1, is_selected: true, payment_type: "hospedagem" } as any;
    const receiptAmount = accommodationAmounts(units, 1).commission;
    expect(receiptAmount).toBe(0.01);
    expect(calcAccommodationTotals([acc]).hospedagemCommission).toBe(receiptAmount);
    expect(calcProposalProfit({ id: "p", total: 0, subtotal: 0, atmos_service: {}, num_people: 1, num_days: 1,
      proposal_accommodations: [{ ...acc, rooms: units }] } as any, [], []).profit).toBe(receiptAmount);
  });
  it("preserves zero cost and distinguishes it from absent data", () => {
    expect(recordedCost(0) ?? 100).toBe(0);
    expect(recordedCost(undefined) ?? 100).toBe(100);
    expect(recordedCost(null) ?? 100).toBe(100);
  });
  it("distributes all accommodation cents among 18 paying travelers", () => {
    const allocation = splitGroupTotal(2000, 20, 2);
    expect(allocation.perPerson).toBeCloseTo(111.111111);
    expect(allocation.lowerCount).toBe(16);
    expect(allocation.upperCount).toBe(2);
    expect(allocation.lowerAmount * allocation.lowerCount + allocation.upperAmount * allocation.upperCount).toBeCloseTo(2000);
  });
  it("validates the lodging cost on its own line (decisão #67)", () => {
    const done = { ...room, id: "r1", cost: 100, price: 150, units: 2, capacity: 2, pricing_type: "per_room", validated_at: "2026-12-22T10:00:00Z", validated_by: "u" } as any;
    expect(roomValidated(done)).toBe(true);
    expect(roomValidated(patchRoom(done, { units: 3 }))).toBe(true);
    expect(roomValidated(patchRoom(done, { cost: 110 }))).toBe(false);
    expect(roomFigures(done, 3, "atmos")).toMatchObject({ cost: 600, revenue: 900, profit: 300 });
    expect(roomFigures({ ...done, commission_percent: 10 }, 3, "hospedagem").profit).toBe(60);
    const units = [{ unit_label: "Suíte", total_units: 2, max_capacity: 2, rooms: [done, { ...done, id: "r2", validated_at: null }, { ...done, id: "r3", units: 0, validated_at: null }] }] as any;
    const acc = { product_name: "Pousada", num_nights: 3, is_selected: true, payment_type: "atmos", unit_configs: units } as any;
    expect(pendingRooms([acc])).toEqual([{ direct: false, name: "Pousada · Suíte", type: done.type, cost: 600 }]);
    expect(pendingRooms([{ ...acc, payment_type: "hospedagem" }])[0].direct).toBe(true);
    expect(pendingRooms([{ ...acc, is_selected: false }])).toEqual([]);
    const sent = roomsPayload([{ ...units[0], rooms: [done, { ...done, validation_change: "new" }, { ...done, validation_change: "clear" }] }])[0].rooms as any[];
    expect(sent.map(r => ["cost_validation" in r, r.cost_validation, "validated_at" in r])).toEqual([[false, undefined, false], [true, "new", false], [true, null, false]]);
  });
});
