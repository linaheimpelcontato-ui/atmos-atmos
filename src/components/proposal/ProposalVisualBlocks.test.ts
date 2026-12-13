import { describe, expect, it } from "vitest";
import { autoIncludedDetail, nightsLabel, proposalDayTitle, visibleIncludedCards, type IncludedCard } from "./ProposalVisualBlocks";

const items = [
  { category: "Guia ATMOS", item_name: "Henrique" },
  { category: "Guia ATMOS", item_name: "Marília" },
  { category: "Guia ATMOS", item_name: "Henrique" },
  { category: "Cachoeira", item_name: "Vale da Lua", vehicle_type: "4x4Guia" },
  { category: "Lanche de Trilha", item_name: "Paçoca" },
];

describe("Incluso (decisão #46)", () => {
  it("monta o detalhe dos cards automáticos pelos itens, sem repetir", () => {
    expect(autoIncludedDetail("guides", items)).toBe("Henrique · Marília");
    expect(autoIncludedDetail("waterfalls", items)).toBe("Vale da Lua");
    expect(autoIncludedDetail("vehicle4x4", items)).toBe("4×4 do guia");
    expect(autoIncludedDetail("snacks", items)).toBe("Paçoca");
    expect(autoIncludedDetail("insurance", items)).toBeNull();
  });

  it("esconde o card automático sem item e mantém os fixos", () => {
    const cards: IncludedCard[] = [
      { key: "guias", title: "Guias", detail: null, icon: "guias", auto: "guides" },
      { key: "seguro", title: "Seguro", detail: null, icon: "seguro", auto: "insurance" },
      { key: "atend", title: "Atendimento", detail: null, icon: "atend", auto: null },
    ];
    const out = visibleIncludedCards(cards, items);
    expect(out.map(c => c.key)).toEqual(["guias", "atend"]);
    expect(out[0].detail).toBe("Henrique · Marília");
  });
});

describe("proposalDayTitle e nightsLabel (teste em produção, 12/12)", () => {
  const items = [
    { category: "Experiências", item_name: "Yoga e Meditação" },
    { category: "Cachoeira/Ingressos", item_name: "Macacão" },
    { category: "Cachoeira/Ingressos", item_name: "Macacão" },
    { category: "Serviços", item_name: "Transfer" },
  ];
  it("troca o 'Dia N' pelos atrativos do dia", () => {
    expect(proposalDayTitle("Dia 1", items, "Dia 1")).toBe("Yoga e Meditação · Macacão");
    expect(proposalDayTitle("", items, "Dia 1")).toBe("Yoga e Meditação · Macacão");
  });
  it("mantém o título escrito pela ATMOS e o 'Dia N' quando não há atrativo", () => {
    expect(proposalDayTitle("Chegada e cachoeiras", items, "Dia 1")).toBe("Chegada e cachoeiras");
    expect(proposalDayTitle("Dia 2", [{ category: "Serviços", item_name: "Transfer" }], "Dia 2")).toBe("Dia 2");
  });
  it("singular e plural das noites", () => {
    expect(nightsLabel(1)).toBe("1 noite");
    expect(nightsLabel(2)).toBe("2 noites");
    expect(nightsLabel(1, "en")).toBe("1 night");
    expect(nightsLabel(3, "es")).toBe("3 noches");
  });
});
