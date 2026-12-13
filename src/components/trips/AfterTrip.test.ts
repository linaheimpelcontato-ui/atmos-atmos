import { describe, expect, it } from "vitest";
import { passportSummary } from "./AfterTrip";
import { readReferralFromUrl } from "./ReferralCapture";

describe("Depois da viagem (decisão #55)", () => {
  it("resume o passaporte em N de total lugares", () => {
    expect(passportSummary([
      { id: "1", name: "A", type: "waterfall", visited_on: "2026-12-01" },
      { id: "2", name: "B", type: "waterfall", visited_on: null },
      { id: "3", name: "C", type: "experience", visited_on: null },
    ])).toBe("1 de 3 lugares");
  });
  it("lê só códigos de indicação válidos do endereço", () => {
    expect(readReferralFromUrl("?indicacao=AB12cd34")).toBe("ab12cd34");
    expect(readReferralFromUrl("?indicacao=<script>")).toBeNull();
    expect(readReferralFromUrl("?outra=1")).toBeNull();
  });
});
