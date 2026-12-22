import { describe, expect, it } from "vitest";
import { countsVisits, itinerarySlug, markVisit, visitPage } from "./siteVisits";

describe("visitas sem login (decisão #66)", () => {
  it("agrupa as páginas públicas e ignora painel, proposta e perfil", () => {
    expect(["/", "/roteiros", "/roteiros/3d-classico", "/monte-seu-roteiro/cachoeiras", "/monte-seu-roteiro", "/termos"].map(visitPage)).toEqual(["inicio", "roteiros", "roteiro", "cachoeiras", "explorar", "outras"]);
    expect(["/admin/b2c/pipeline", "/proposta/abc", "/perfil", "/c/viagem", "/viagem/x"].map(visitPage)).toEqual([null, null, null, null, null]);
  });
  it("conta a pessoa uma vez por dia e uma vez por página, sem guardar identificador", () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(markVisit("inicio", "2026-12-22", store)).toEqual({ firstToday: true, firstPage: true });
    expect(markVisit("roteiros", "2026-12-22", store)).toEqual({ firstToday: false, firstPage: true });
    expect(markVisit("inicio", "2026-12-22", store)).toEqual({ firstToday: false, firstPage: false });
    expect(markVisit("inicio", "2026-12-23", store)).toEqual({ firstToday: true, firstPage: true });
    expect(JSON.parse([...m.values()][0])).toEqual({ day: "2026-12-23", pages: ["inicio"] });
  });
  it("reconhece a página de um roteiro (decisão #67)", () => expect(["/roteiros/2d-classico", "/roteiros/2d-classico/", "/roteiros", "/"].map(itinerarySlug)).toEqual(["2d-classico", "2d-classico", null, null]));
  it("só conta no site oficial", () => expect(["atmos.tur.br", "www.atmos.tur.br", "localhost", "atmos-git-x.vercel.app"].map(countsVisits)).toEqual([true, true, false, false]));
});
