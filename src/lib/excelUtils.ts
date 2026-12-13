import * as XLSX from 'xlsx';
import { type Product } from '@/components/admin/products/shared';
import { buildCatalogSheets, PRODUCTS_SHEET, VARIATIONS_SHEET } from '@/lib/catalogExcel';

type Supplier = { id: string; name: string };

/**
 * Exporta o catálogo completo (regra 22): abas Produtos e Variações, com IDs, status, fornecedor e campos da categoria.
 */
export function exportProductsToExcel(products: Product[], suppliers: Supplier[] = [], filename = 'produtos-atmos.xlsx') {
  const sheets = buildCatalogSheets(products, suppliers);
  const workbook = XLSX.utils.book_new();
  for (const name of [PRODUCTS_SHEET, VARIATIONS_SHEET]) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheets[name]), name);
  }
  XLSX.writeFile(workbook, filename);
}

/**
 * Lê as abas Produtos e Variações do arquivo. Só lê: o que gravar é decidido em planCatalogImport e confirmado na tela.
 */
export async function readCatalogWorkbook(file: File): Promise<Record<string, Record<string, unknown>[]>> {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo.'));
    reader.readAsArrayBuffer(file);
  });
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  } catch {
    throw new Error('Erro ao processar arquivo Excel. Verifique o formato.');
  }
  const out: Record<string, Record<string, unknown>[]> = {};
  // Arquivo antigo (uma aba só) é lido como a aba Produtos.
  const productsSheet = workbook.Sheets[PRODUCTS_SHEET] ?? workbook.Sheets[workbook.SheetNames[0]];
  out[PRODUCTS_SHEET] = productsSheet ? (XLSX.utils.sheet_to_json(productsSheet, { defval: '' }) as Record<string, unknown>[]) : [];
  const variationsSheet = workbook.Sheets[VARIATIONS_SHEET];
  out[VARIATIONS_SHEET] = variationsSheet ? (XLSX.utils.sheet_to_json(variationsSheet, { defval: '' }) as Record<string, unknown>[]) : [];
  return out;
}
