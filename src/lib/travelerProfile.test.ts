import { describe, expect, it } from "vitest";
import { travelerTags } from "./travelerProfile";

const p = (id: string, type: string, difficulty: string | null, segment: string | null) => ({ id, name: id, type, segment, variables: { difficulty } });

describe("perfil de viajante (decisão #66)", () => {
  const products = [p("a", "waterfall", "Moderado", "sao-jorge"), p("b", "waterfall", "Moderado", "sao-jorge"), p("c", "waterfall", "Fácil", "cavalcante"), p("d", "experience", null, null)];
  const items = [{ id: "c", type: "waterfall" }, { id: "a", type: "waterfall" }, { id: "b", type: "waterfall" }, { id: "d", type: "experience" }];
  it("tipo mais salvo, nível mais comum e região mais frequente", () => expect(travelerTags(items, products)).toEqual(["Águas cristalinas", "Aventura moderada", "São Jorge"]));
  it("sem favoritos não inventa etiqueta", () => expect(travelerTags([], products)).toEqual([]));
  it("favorito fora do catálogo só conta o tipo", () => expect(travelerTags([{ id: "x", type: "experience" }], products)).toEqual(["Experiências"]));
});
