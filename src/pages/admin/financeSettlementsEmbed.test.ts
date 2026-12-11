import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// finance_settlements tem três ligações com financial_transactions (conta, taxa e reembolso).
// Sem dizer qual, o PostgREST recusa a consulta ("more than one relationship") e a tela não carrega.
describe("consultas de baixas pelas telas", () => {
  it("indicam a ligação da própria conta ao trazer finance_settlements", () => {
    const dir = join(process.cwd(), "src/pages/admin");
    const ambiguous = readdirSync(dir)
      .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
      .filter((f) => /finance_settlements\(/.test(readFileSync(join(dir, f), "utf8")));
    expect(ambiguous).toEqual([]);
  });
});
