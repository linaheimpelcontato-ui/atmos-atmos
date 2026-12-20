import { describe, it, expect } from "vitest";
import { buildReadyItineraries, recommendItineraries, itinerariesWithProduct, favoriteProductIds, itineraryCountByProduct, hardestLevel, type CatalogProduct } from "./itineraryRecommend";

const wf = (id: string, name: string, difficulty: string, region = "alto-paraiso"): CatalogProduct => ({ id, name, type: "waterfall", variables: { difficulty, region } });
const itin = (id: string, name: string, duration: number, items: string[][], extra: Record<string, unknown> = {}): CatalogProduct => ({
  id, source_id: `slug-${id}`, name, type: "itinerary",
  variables: { duration, days: items.map((ids, i) => ({ day: i + 1, items: ids.map((p) => ({ catalog_item_id: p })) })), ...extra },
});

const products: CatalogProduct[] = [
  wf("couros", "Couros", "Moderado"), wf("segredo", "Segredo", "difícil", "sao-jorge"), wf("lua", "Vale da Lua", "facil", "sao-jorge"),
  { id: "srv", source_id: "lanche", name: "Lanche", type: "service", variables: {} },
  itin("a", "Três", 3, [["couros"], ["segredo"], ["lua"]]),
  itin("b", "Dois", 2, [["couros"], ["lua", "srv"]], { featured: true, pricing: { atmos4x4: { individual: 900, dupla: 700, trio: 600 } } }),
  itin("c", "Um", 2, [["lua"]], { featured: true, levelOverride: "dificil" }),
];

describe("roteiros prontos (decisão #44)", () => {
  const ready = buildReadyItineraries(products);
  it("calcula nível pelo atrativo mais difícil, aceita ajuste e junta as regiões", () => {
    const a = ready.find((r) => r.productId === "a")!;
    expect(a.level).toBe("dificil");
    expect(a.regions).toEqual(["alto-paraiso", "sao-jorge"]);
    expect(ready.find((r) => r.productId === "b")!.level).toBe("moderado");
    expect(ready.find((r) => r.productId === "c")!.level).toBe("dificil");
    expect(ready.find((r) => r.productId === "b")!.fromPrice).toBe(600);
    expect(ready.find((r) => r.productId === "b")!.slug).toBe("slug-b");
  });
  it("mais favoritos em comum primeiro; empate decide pelo Destaque", () => {
    const r = recommendItineraries(ready, ["couros", "segredo", "lua"]);
    expect(r.map((x) => x.itinerary.productId)).toEqual(["a", "b", "c"]);
    expect(r[0].matches).toHaveLength(3);
    const tie = recommendItineraries(ready, ["lua"]);
    expect(tie.map((x) => x.itinerary.productId)).toEqual(["b", "c", "a"]);
  });
  it("filtra pela duração escolhida e, sem favoritos, mostra os Destaques", () => {
    expect(recommendItineraries(ready, ["couros"], { days: 2 }).map((x) => x.itinerary.productId)).toEqual(["b"]);
    expect(recommendItineraries(ready, []).map((x) => x.itinerary.productId)).toEqual(["b", "c"]);
  });
  it("aceita o source_id dos serviços e conta roteiros por produto", () => {
    expect(favoriteProductIds(["lanche", "couros"], products)).toEqual(["srv", "couros"]);
    const counts = itineraryCountByProduct(ready);
    expect(counts.get("lua")).toBe(3);
    expect(counts.get("srv")).toBe(1);
    expect(itinerariesWithProduct(ready, ["srv"]).map((x) => x.itinerary.productId)).toEqual(["b"]);
  });
});

describe("região pela cachoeira (decisão #44)", () => {
  it("usa o segment da cachoeira quando as variáveis não têm região", () => {
    const [r] = buildReadyItineraries([
      { id: "w", name: "W", type: "waterfall", segment: "cavalcante", variables: { difficulty: "facil" } },
      { id: "i", name: "I", type: "itinerary", variables: { duration: 2, days: [{ items: [{ catalog_item_id: "w" }] }] } },
    ]);
    expect(r.regions).toEqual(["cavalcante"]);
    expect(r.level).toBe("facil");
  });

  it("nível do dia: o mais difícil dos atrativos, sem inventar quando não há nível", () => {
    expect(hardestLevel([undefined, "moderado", "dificil"])).toBe("dificil");
    expect(hardestLevel([undefined, ""])).toBeNull();
  });
});
