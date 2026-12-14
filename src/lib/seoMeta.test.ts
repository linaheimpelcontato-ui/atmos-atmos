import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyMeta, applyNoIndex, isPrivatePath, itineraryKey, itineraryMeta, staticMeta } from "./seoMeta";

const html = readFileSync("index.html", "utf8");

describe("SEO no HTML (decisão #62)", () => {
  it("troca título, descrição, canônica e prévia de link", () => {
    const out = applyMeta(html, staticMeta("/grupos-e-imersoes/")!);
    expect(out).toContain("<title>DMC na Chapada dos Veadeiros | Grupos, Empresas e Imersões | ATMOS</title>");
    expect(out).toContain('rel="canonical" href="https://atmos.tur.br/grupos-e-imersoes"');
    expect(out).toContain('property="og:title" content="DMC na Chapada');
    expect(out).toContain('property="twitter:url" content="https://atmos.tur.br/grupos-e-imersoes"');
    expect(out.match(/name="description"/g)).toHaveLength(1);
  });
  it("atalhos usam a página real", () => {
    expect(staticMeta("/cachoeiras")?.path).toBe("/monte-seu-roteiro/cachoeiras");
  });
  it("roteiro pelo apelido ou id, com aspas escapadas", () => {
    expect(itineraryKey("/roteiros/2d-classico")).toBe("2d-classico");
    expect(itineraryKey("/roteiros")).toBeNull();
    const m = itineraryMeta("2d-classico", [{ id: "x", source_id: "2d-classico", type: "itinerary", name: 'Roteiro "Jurássico"', description: null }]);
    expect(m?.title).toBe('Roteiro "Jurássico" | ATMOS');
    expect(applyMeta(html, m!)).toContain("<title>Roteiro &quot;Jurássico&quot; | ATMOS</title>");
    expect(itineraryMeta("nada", [])).toBeNull();
  });
  it("páginas logadas e a proposta não são indexadas", () => {
    for (const p of ["/proposta/abc", "/perfil", "/admin/financeiro", "/guia", "/viagem/x", "/wishlist"]) expect(isPrivatePath(p)).toBe(true);
    expect(isPrivatePath("/roteiros")).toBe(false);
    expect(staticMeta("/proposta/abc")).toBeNull();
    expect(applyNoIndex(html)).toContain('<meta name="robots" content="noindex" />');
  });
});
