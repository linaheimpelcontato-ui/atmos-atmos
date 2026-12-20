import { describe, expect, it } from "vitest";
import { whatsappNumber } from "./whatsapp";

describe("whatsappNumber", () => {
  it("acrescenta o 55 no telefone brasileiro sem código do país", () => {
    expect(whatsappNumber("61900000001")).toBe("5561900000001");
    expect(whatsappNumber("(62) 3446-0000")).toBe("556234460000");
  });
  it("mantém o número que já tem código do país e o vazio", () => {
    expect(whatsappNumber("+55 61 90000-0001")).toBe("5561900000001");
    expect(whatsappNumber(null)).toBe("");
  });
});
