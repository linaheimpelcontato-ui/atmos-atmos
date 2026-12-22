import { describe, expect, it } from "vitest";
import { listTable } from "./reports";

describe("lista em PDF (decisão #66)", () => {
  it("mantém as colunas pedidas, formata valores e soma o total", () => {
    const t = listTable("Contas a pagar", "2 contas", [{ Vencimento: "10/12/2026", Previsto: 1000, Extra: "x" }, { Vencimento: "11/12/2026", Previsto: "50.5" }], ["Vencimento", "Previsto"], ["Previsto"]);
    expect(t.head).toEqual(["Vencimento", "Previsto"]);
    expect(t.rows).toEqual([["10/12/2026", "1.000,00"], ["11/12/2026", "50,50"], ["Total", "1.050,50"]]);
    expect(t.textColumns).toEqual([0]);
  });
  it("lista vazia não inventa total", () => expect(listTable("Documentos", "0", [], ["Data", "Valor"], ["Valor"]).rows).toEqual([]));
});
