import { describe, expect, it } from "vitest";
import { contractVars, renderContract } from "./ContractPreviewPanel";
import { validDocument } from "@/components/proposal/ContractorDialog";

const input = {
  segment: "b2c" as const, title: "Chapada em Família", startDate: "2027-01-10", endDate: "2027-01-13", numPeople: 4,
  total: 10000, perPayer: 2500, validUntil: "2026-12-31", days: [{ day: 1, items: ["Almécegas", "Guia"] }],
  lodging: ["Casa Alta (3 noites)"], included: [], notIncluded: "Passagens", installments: [{ label: "Sinal", percent: 30 }],
};

describe("contrato (decisão #61)", () => {
  it("monta o texto com os dados do contratante e da proposta", () => {
    const t = renderContract("{contratante} {tipo_documento} {documento} | {roteiro} {inicio}–{fim} {noites_dias} | {dias} | {parcelas} | {x}",
      contractVars(input, { full_name: "Ana", document_type: "cpf", document: "52998224725", address: "Rua A", email: null, phone: null }));
    expect(t).toContain("Ana CPF 529.982.247-25");
    expect(t).toContain("10/01/2027–13/01/2027 3 noites | 4 dias");
    expect(t).toContain("Dia 1: Almécegas, Guia");
    expect(t).toMatch(/Sinal: 30% \(R\$\s?3\.000,00\)/);
    expect(t).toContain("{x}");
  });
  it("sem contratante, marca o que falta", () => {
    expect(contractVars(input, null).documento).toBe("[A PREENCHER]");
  });
  it("confere CPF e CNPJ pelos dígitos", () => {
    expect(validDocument("cpf", "529.982.247-25")).toBe(true);
    expect(validDocument("cpf", "529.982.247-24")).toBe(false);
    expect(validDocument("cpf", "111.111.111-11")).toBe(false);
    expect(validDocument("cnpj", "11.222.333/0001-81")).toBe(true);
    expect(validDocument("cnpj", "11.222.333/0001-80")).toBe(false);
  });
});
