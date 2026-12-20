import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readCatalogWorkbook } from "./excelUtils";
import { buildCatalogSheets, planCatalogImport, PRODUCTS_SHEET, VARIATIONS_SHEET } from "./catalogExcel";
import type { Product } from "@/components/admin/products/shared";

const suppliers = [{ id: "sup-1", name: "Fornecedor Um" }, { id: "sup-2", name: "Fornecedor Dois" }];
const product = (over: Partial<Product> = {}): Product => ({
  id: "p1", name: "Experiência São João", type: "experience", segment: "b2c", description: "texto", unit_price: 100.05, cost_price: 0,
  currency: "BRL", is_active: true, created_at: "", source_id: null, source_type: null, category: null, supplier_id: "sup-1",
  variables: { duracao: "3h", favorites: ["a.jpg"], variations: [{ id: "v1", name: "Manhã", unit_price: 50, cost_price: 30, description: "", is_active: true, media: ["m.jpg"], supplier_id: null, fields: { duracao: "2h" } }] },
  ...over,
});

it("lê um .xlsx real com as duas abas, acentos e centavos", async () => {
  const workbook = XLSX.utils.book_new();
  const sheets = buildCatalogSheets([product()], suppliers);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheets[PRODUCTS_SHEET]), PRODUCTS_SHEET);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheets[VARIATIONS_SHEET]), VARIATIONS_SHEET);
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  const read = await readCatalogWorkbook(new File([bytes], "local-fixture.xlsx"));
  expect(read[PRODUCTS_SHEET][0]).toMatchObject({ ID: "p1", Nome: "Experiência São João", "Valor Venda": 100.05, Status: "Ativo", "Fornecedor ID": "sup-1", Fornecedor: "Fornecedor Um", "campo:duracao": "3h" });
  expect(read[VARIATIONS_SHEET][0]).toMatchObject({ "Produto ID": "p1", "Opção ID": "v1", "Opção": "Manhã", "campo:duracao": "2h" });
});

it("exportar e importar sem mudança não conta nem grava nada; mudar uma opção preserva o resto", () => {
  const p = product();
  const sheets = buildCatalogSheets([p], suppliers);
  const plan = planCatalogImport([p], suppliers, sheets);
  expect(plan).toMatchObject({ creates: [], updates: [], productsCreated: 0, productsUpdated: 0, variationsCreated: 0, variationsUpdated: 0, warnings: [] });

  sheets[VARIATIONS_SHEET][0]["Valor Venda"] = 55;
  const changed = planCatalogImport([p], suppliers, sheets);
  expect(changed).toMatchObject({ productsUpdated: 1, variationsUpdated: 1 });
  const patch = changed.updates[0].patch as any;
  expect(Object.keys(patch)).toEqual(["variables"]);
  expect(patch.variables.variations[0]).toMatchObject({ unit_price: 55, media: ["m.jpg"] });
  expect(patch.variables.favorites).toEqual(["a.jpg"]);
});

it("importa produto e opção novos, troca status e fornecedor pelo nome, e não apaga o que falta", () => {
  let n = 0;
  const plan = planCatalogImport([product()], suppliers, {
    [PRODUCTS_SHEET]: [
      { ID: "p1", Status: "A verificar", Fornecedor: "Fornecedor Dois" },
      { ID: "", Nome: "Novo", Tipo: "service", "Valor Venda": "1.234,50" },
      { ID: "nao-existe", Nome: "X", Tipo: "service" },
    ],
    [VARIATIONS_SHEET]: [
      { "Produto ID": "p1", "Opção ID": "", "Opção": "Tarde", "Valor Venda": 60, Status: "Inativo" },
      { "Produto ID": "p1", "Opção ID": "v1", "Preço de Custo": 35 },
    ],
  }, () => `novo-${++n}`);
  expect(plan.productsCreated).toBe(1);
  expect(plan.productsUpdated).toBe(1);
  expect(plan.variationsCreated).toBe(1);
  expect(plan.variationsUpdated).toBe(1);
  expect(plan.warnings.some(w => w.includes("nao-existe"))).toBe(true);
  expect(plan.creates[0]).toMatchObject({ id: "novo-1", name: "Novo", type: "service", unit_price: 1234.5, is_active: false });
  const patch = plan.updates[0].patch as any;
  expect(patch).toMatchObject({ is_active: false, supplier_id: "sup-2" });
  expect(patch.name).toBeUndefined();
  expect(patch.variables.status).toBe("to_verify");
  expect(patch.variables.duracao).toBe("3h");
  const vars = patch.variables.variations;
  expect(vars).toHaveLength(2);
  expect(vars[0]).toMatchObject({ id: "v1", cost_price: 35, unit_price: 50, media: ["m.jpg"] });
  expect(vars[1]).toMatchObject({ id: "novo-2", name: "Tarde", unit_price: 60, is_active: false });
});
