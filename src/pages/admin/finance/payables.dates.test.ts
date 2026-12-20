import { describe, it, expect } from "vitest";
import { isoDateSp } from "./payables";

describe("isoDateSp", () => {
  it("à noite continua no dia de Brasília e data sem hora não muda", () => {
    expect(isoDateSp("2026-12-20T01:11:00+00:00")).toBe("2026-12-19");
    expect(isoDateSp("2026-12-19")).toBe("2026-12-19");
  });
});
