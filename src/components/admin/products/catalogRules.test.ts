import { describe, expect, it } from "vitest";
import {
  applyProductStatus, applyVariationStatus, differingFields, hasNoSupplier, inheritableFields, inheritedValues,
  productStatus, publicVariations, showsVariations, variationStatus,
} from "./catalogRules";

describe("regras de cadastro, parte B (decisão #51)", () => {
  it("status do produto: ativo, inativo e a verificar (regra 25)", () => {
    expect(productStatus({ is_active: true })).toBe("active");
    expect(productStatus({ is_active: false })).toBe("inactive");
    expect(productStatus({ is_active: false, variables: { status: "to_verify" } })).toBe("to_verify");
    expect(productStatus({ is_active: false, variables: { to_verify: ["custo"] } })).toBe("to_verify");
    const set = applyProductStatus({ to_verify: ["custo"], x: 1 }, "active");
    expect(set).toEqual({ is_active: true, variables: { x: 1 } });
    expect(applyProductStatus({}, "to_verify")).toEqual({ is_active: false, variables: { status: "to_verify" } });
  });

  it("status da opção e opções visíveis no site", () => {
    const v = applyVariationStatus({ id: "a", is_active: true }, "to_verify");
    expect(variationStatus(v)).toBe("to_verify");
    expect(variationStatus({ is_active: false })).toBe("inactive");
    expect(publicVariations([{ id: "1", is_active: true }, { id: "2", is_active: false }, { id: "3" }]).map(x => x.id)).toEqual(["1", "3"]);
  });

  it("produto sem fornecedor (regra 2)", () => {
    expect(hasNoSupplier({})).toBe(true);
    expect(hasNoSupplier({ supplier_id: "s1" })).toBe(false);
    expect(hasNoSupplier({ variables: { supplier_atmos: true } })).toBe(false);
    expect(hasNoSupplier({ variables: { variations: [{ supplier_id: "s1" }, { supplier_id: null, is_active: false }] } })).toBe(false);
    expect(hasNoSupplier({ variables: { variations: [{ supplier_id: "s1" }, { supplier_id: null }] } })).toBe(true);
  });

  it("herança: a opção copia os campos da categoria, sem contato nem comissão (regra 3)", () => {
    const keys = inheritableFields("experience").map(f => f.key);
    expect(keys).toContain("duracao");
    expect(keys).toContain("maxPessoas");
    expect(keys).not.toContain("telefone");
    expect(keys).not.toContain("comissao");
    const product = { type: "experience", variables: { duracao: "3h", maxPessoas: 8, telefone: "x", comissao: 10 } };
    expect(inheritedValues(product)).toEqual({ duracao: "3h", maxPessoas: 8 });
    expect(differingFields(product, { duracao: "4h", maxPessoas: 8 })).toEqual(["duracao"]);
  });

  it("Tem variações? (regra 28)", () => {
    expect(showsVariations({})).toBe(true);
    expect(showsVariations({ variables: { hasVariations: "nao" } })).toBe(false);
    expect(showsVariations({ variables: { hasVariations: "sim" } })).toBe(true);
  });
});
