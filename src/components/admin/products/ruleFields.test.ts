import { describe, expect, it } from "vitest";
import { getDialogFields } from "./shared";

// Decisão #31: regras de cadastro da planilha Base de Dados aparecem no formulário do produto.
describe("campos das regras de cadastro", () => {
  const keys = (type: string, category?: string) => getDialogFields(type, category).map((f) => f.key);

  it("todo produto tem comissão do fornecedor e preço sob consulta", () => {
    for (const [type, category] of [["waterfall"], ["experience"], ["accommodation"], ["service", "lanche"], ["service", "extra"]] as [string, string?][]) {
      expect(keys(type, category)).toEqual(expect.arrayContaining(["recebeComissao", "priceOnRequest"]));
    }
  });

  it("cada categoria ganha os campos próprios", () => {
    expect(keys("experience")).toEqual(expect.arrayContaining(["modalidade", "exigeGuiaAtmos"]));
    expect(keys("service", "transfer")).toEqual(expect.arrayContaining(["modalidade", "veiculoPadrao"]));
    expect(keys("service", "lanche")).toEqual(expect.arrayContaining(["vegetariano", "vegano", "semGluten", "semLactose", "entregaRetirada", "prazoMinimoPedido", "pontoColeta"]));
    expect(keys("service", "drone")).toEqual(expect.arrayContaining(["horasCobertura", "equipamentos", "prazoEntrega"]));
    expect(keys("waterfall")).not.toContain("modalidade");
  });
});
