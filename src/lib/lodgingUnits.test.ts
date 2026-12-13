import { describe, expect, it } from "vitest";
import { bedsLabel, lodgingSummary, missingOccupations, perPersonValue, saleFollowingCost, summaryText } from "./lodgingUnits";
import { stayTotals } from "@/components/proposal/StayUnits";

describe("hospedagem por unidade e ocupação (decisão #57, regra 9)", () => {
  it("ocupações saem da capacidade da unidade", () => {
    expect(missingOccupations(3, []).map(o => o.type)).toEqual(["single", "casal", "triplo"]);
    expect(missingOccupations(3, ["casal"]).map(o => o.type)).toEqual(["single", "triplo"]);
    expect(missingOccupations(8, []).map(o => o.type)).toEqual(["single", "casal", "triplo", "quadruplo"]);
    expect(missingOccupations(0, [])).toEqual([]);
  });
  it("calcula o valor por pessoa a partir da diária da unidade", () => {
    expect(perPersonValue({ capacity: 2, sale_price: 1495.56, pricing_type: "per_room" })).toBe(747.78);
    expect(perPersonValue({ capacity: 3, sale_price: 300, pricing_type: "per_person" })).toBe(300);
  });
  it("venda acompanha o custo enquanto vazia ou igual ao custo anterior", () => {
    expect(saleFollowingCost(0, 0, 500)).toBe(500);
    expect(saleFollowingCost(500, 500, 600)).toBe(600);
    expect(saleFollowingCost(500, 700, 600)).toBe(700);
  });
  it("soma unidades, capacidade, quartos e banheiros e lista as modalidades", () => {
    const s = lodgingSummary([
      { unit_label: "Bangalô Aneci", total_units: 8, max_capacity: 3, rooms_per_unit: 1, bathrooms_per_unit: 1, modalities: [{ type: "single", capacity: 1 }, { type: "casal", capacity: 2 }] },
      { unit_label: "Casa", total_units: 1, max_capacity: 6, rooms_per_unit: 3, bathrooms_per_unit: 2, modalities: [{ type: "casa_inteira", capacity: 6 }] },
    ]);
    expect(s).toEqual({ units: 9, capacity: 30, rooms: 11, bathrooms: 10, modalities: ["Single", "Casal / Duplo", "Casa inteira"] });
    expect(summaryText(s)).toBe("9 un. · 30 pessoas · 11 quartos · 10 banheiros");
    expect(lodgingSummary([{ unit_label: "", total_units: 2, max_capacity: 2, modalities: [] }]).rooms).toBeNull();
    expect(summaryText(lodgingSummary([{ unit_label: "", total_units: 1, max_capacity: 1, rooms_per_unit: 1, bathrooms_per_unit: 1, modalities: [] }]))).toBe("1 un. · 1 pessoa · 1 quarto · 1 banheiro");
  });
  it("descreve as camas", () => {
    expect(bedsLabel({ double: 1, single: 2, splittable: true, extra: false })).toBe("1 casal · 2 solteiro · casal separável");
    expect(bedsLabel(undefined)).toBe("");
  });
  it("total e valor por pessoa da estadia; sem valor quando o detalhamento está desligado", () => {
    const base = { product_id: "p", payment_type: "atmos", nights: 2, unit: "Pousada", modality: "casal", units: 2, beds: null };
    expect(stayTotals([{ ...base, people: 4, value: 2000 }, { ...base, people: 1, value: 500 }])).toEqual({ people: 5, total: 2500, perPerson: 500 });
    expect(stayTotals([{ ...base, people: 4, value: null }]).total).toBeNull();
  });
});
