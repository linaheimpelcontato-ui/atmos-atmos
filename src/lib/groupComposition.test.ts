import { describe, expect, it } from "vitest";
import { compositionFrom, compositionPayload, missingAudiences, splitByAudience } from "./groupComposition";
import { guideCost, guideSale, paxKey, tariffVehicle, usesGuide4x4 } from "./guideTariffs";

const park = [
  { id: "inteira", name: "Inteira", unit_price: 49, cost_price: 49, audience: "adult" as const },
  { id: "meia", name: "Meia-entrada", unit_price: 24.5, cost_price: 24.5, audience: "child_6_12" as const },
  { id: "isento", name: "Isento", unit_price: 0, cost_price: 0, audience: "senior_60" as const },
];

describe("splitByAudience (§5.14 1.2)", () => {
  it("divide 16 = 12 adultos · 2 crianças 6–12 · 2 com 60+ pelas tarifas", () => {
    const parts = splitByAudience({ adults: 12, children_6_12: 2, seniors_60: 2 }, 16, park);
    expect(parts.map(p => [p.variation?.id, p.qty])).toEqual([["inteira", 12], ["meia", 2], ["isento", 2]]);
    expect(parts.every(p => p.fallback.length === 0)).toBe(true);
  });
  it("grupo sem tarifa marcada fica na de adulto, com alerta", () => {
    const parts = splitByAudience({ adults: 12, children_6_12: 2, seniors_60: 2 }, 16, park.filter(v => v.id !== "meia"));
    expect(parts.map(p => [p.variation?.id, p.qty, p.fallback])).toEqual([["inteira", 14, ["child_6_12"]], ["isento", 2, []]]);
  });
  it("pessoas fora da composição entram na linha de adulto", () => {
    const parts = splitByAudience({ adults: 10, children_6_12: 2, seniors_60: null }, 16, park);
    expect(parts.map(p => [p.variation?.id, p.qty])).toEqual([["inteira", 14], ["meia", 2]]);
  });
  it("sem composição ou sem variação marcada, não divide", () => {
    expect(splitByAudience({ adults: null, children_6_12: null, seniors_60: null }, 16, park)).toEqual([]);
    expect(splitByAudience({ adults: 16, children_6_12: 0, seniors_60: 0 }, 16, park.map(v => ({ ...v, audience: null })))).toEqual([]);
  });
  it("aponta grupos sem tarifa na cachoeira", () => {
    expect(missingAudiences({ adults: 12, children_6_12: 2, seniors_60: 0 }, park.slice(0, 1))).toEqual(["child_6_12"]);
  });
  it("grava null quando nada foi informado", () => {
    expect(compositionPayload(compositionFrom(null))).toBeNull();
    expect(compositionPayload(compositionFrom({ adults: "12", children_6_12: 2 }))).toEqual({ adults: 12, children_6_12: 2, seniors_60: 0 });
  });
});

describe("guideTariffs (§5.14 2.2–2.4)", () => {
  const tariffs = [
    { tier: "complexo" as const, vehicle: "carroTurista" as const, pax: "3plus" as const, price: "300" },
    { tier: "complexo" as const, vehicle: "4x4" as const, pax: "3plus" as const, price: "650" },
    { tier: "complexo" as const, vehicle: "4x4" as const, pax: "1" as const, price: null },
  ];
  const complexo = { variables: { priceTier: "complexo", guidePrices: { carroTurista: { "3plus": 999 } } } };
  it("venda pela faixa: carro/van na coluna carro, os dois 4×4 na coluna 4x4", () => {
    expect(guideSale(tariffs, complexo, "van", 5)).toMatchObject({ price: 300, source: "table" });
    expect(guideSale(tariffs, complexo, "4x4Atmos", 3).price).toBe(650);
    expect(guideSale(tariffs, complexo, "4x4Guia", 3).price).toBe(650);
    expect(guideSale(tariffs, complexo, "4x4Guia", 1)).toMatchObject({ price: 0, source: "missing" });
  });
  it("sem faixa usa o preço antigo da cachoeira", () => {
    expect(guideSale(tariffs, { variables: { guidePrices: { carroTurista: { "2": 450 } } } }, "carroTurista", 2)).toMatchObject({ price: 450, source: "legacy" });
    expect(guideSale(tariffs, { variables: {} }, "carroTurista", 2).source).toBe("missing");
  });
  it("custo: só o 4×4 do guia usa o custo 4×4", () => {
    const row = { price_car_1: 500, price_car_2: 260, price_car_3plus: 180, price_4x4_1: 1200, price_4x4_2: 650, price_4x4_3plus: 420 };
    expect(guideCost(row, "4x4Guia", 4)).toBe(420);
    expect(guideCost(row, "4x4Atmos", 4)).toBe(180);
    expect(guideCost(row, "van", 2)).toBe(260);
    expect([paxKey(1), paxKey(2), paxKey(7), tariffVehicle("van"), usesGuide4x4("4x4Atmos")]).toEqual(["1", "2", "3plus", "carroTurista", false]);
  });
});
