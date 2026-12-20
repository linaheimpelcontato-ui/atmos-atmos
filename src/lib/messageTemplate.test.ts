import { describe, expect, it } from "vitest";
import { fillTemplate } from "./messageTemplate";

describe("fillTemplate", () => {
  const data = { contact: "Ana", company: "Viagens SA", type: "agência" };
  it("preenche os campos dos modelos da tela de Templates", () => {
    expect(fillTemplate("Olá {{nome_contato}}, vi que a {{nome_empresa}} é {{tipo_empresa}}.", data)).toBe("Olá Ana, vi que a Viagens SA é agência.");
  });
  it("aceita os nomes curtos e, sem contato, usa a empresa", () => {
    expect(fillTemplate("Oi {nome}! {{ empresa }}", { company: "Viagens SA" })).toBe("Oi Viagens SA! Viagens SA");
  });
  it("mantém campo desconhecido à vista", () => {
    expect(fillTemplate("{{data}}", data)).toBe("{{data}}");
  });
});
