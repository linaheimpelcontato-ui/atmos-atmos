import { composeAudiovisual, parseAudiovisual } from "@/lib/audiovisualLine";
import { describe, expect, it } from "vitest";
import {
  applyProductStatus, applyVariationStatus, differingFields, hasNoSupplier, inheritableFields, inheritedValues,
  productStatus, publicVariations, showsVariations, variationStatus, belowMinGroup, sharedTransportError } from "./catalogRules";

describe("regras que bloqueiam (decisão #66)", () => {
  it("transporte compartilhado só no carro do aeroporto", () => {
    const t = (name: string, veiculoPadrao: string, modalidade = "compartilhado") => sharedTransportError({ name, category: "transfer", variables: { modalidade, veiculoPadrao } });
    expect(t("Transfer Aeroporto Carro", "carro_comum")).toBeNull();
    expect(t("Transfer Aeroporto em Van", "van_comum")).toMatch(/carro no aeroporto/);
    expect(t("Transfer Atrativos", "carro_comum")).toMatch(/carro no aeroporto/);
    expect(t("Transfer Atrativos", "van_comum", "privativo")).toBeNull();
    expect(sharedTransportError({ name: "Van", category: "transfer", variables: { modalidade: "privativo", veiculoPadrao: "van_comum" } }, [{ name: "Rota X", fields: { modalidade: "compartilhado" } }])).toMatch(/Rota X/);
  });
  it("opção com pedido mínimo: 8 pessoas bloqueia, 12 libera, sem mínimo sempre vale", () => {
    expect(belowMinGroup({ minGroup: 11 }, 8)).toBe(true);
    expect(belowMinGroup({ minGroup: 11 }, 12)).toBe(false);
    expect(belowMinGroup({}, 1)).toBe(false);
  });
  it("audiovisual: entregáveis e local vão e voltam do texto da linha", () => {
    const text = composeAudiovisual({ deliverables: "20 fotos", place: "Água Fria", notes: "Sair às 8h" });
    expect(text).toBe("Entregáveis: 20 fotos\nLocal: Água Fria\nSair às 8h");
    expect(parseAudiovisual(text)).toEqual({ deliverables: "20 fotos", place: "Água Fria", notes: "Sair às 8h" });
    expect(parseAudiovisual("texto antigo")).toEqual({ deliverables: "", place: "", notes: "texto antigo" });
  });
});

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
