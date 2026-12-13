import { describe, expect, it } from "vitest";
import { favoriteInProposal, proposalRefs } from "./ClientFavorites";

describe("favoritos do cliente na proposta (decisão #56)", () => {
  it("marca na proposta por id, origem ou nome (sem acento e caixa)", () => {
    const refs = proposalRefs([{ id: "p1", source_id: "santa-barbara", name: "Cachoeira Santa Bárbara" }], ["Passeio a Cavalo"]);
    const fav = (item_id: string, item_name: string) => ({ item_id, item_type: "waterfall", item_name, created_at: "" });
    expect(favoriteInProposal(fav("santa-barbara", "x"), refs)).toBe(true);
    expect(favoriteInProposal(fav("p1", "x"), refs)).toBe(true);
    expect(favoriteInProposal(fav("z", "passeio a cavalo"), refs)).toBe(true);
    expect(favoriteInProposal(fav("z", "Almécegas"), refs)).toBe(false);
  });
});
