// Relatórios e gestão (decisão #17, §5.8/§5.9): tipos das respostas do servidor e exportação Excel/PDF.
import * as XLSX from "xlsx";

export type DreMonths = Record<string, string>;
export type DreRow = { account_id: string | null; code: string | null; name: string; dre_group: string | null; total: string; months: DreMonths; percent: string | null };
export type DreSectionKey = "revenue" | "deduction" | "cost" | "expense" | "financial_income" | "unclassified";
export type DreSection = { key: DreSectionKey; label: string; total: string; months: DreMonths; percent: string | null; rows: DreRow[] };
export type DreSubtotal = { key: string; label: string; after: DreSectionKey; total: string; months: DreMonths; percent: string | null };
export type Dre = {
  basis: "competence" | "cash"; from: string; to: string; months: string[]; sections: DreSection[]; subtotals: DreSubtotal[];
  gross_revenue: string; pending_counts: { missing_competence: number; unclassified: number };
};
export type DreDetailRow = {
  movement_id: string; transaction_id: string; date: string; description: string; counterparty: string | null; type: string; value: string;
  account_code: string | null; account_name: string | null; project_name: string | null; status: string;
};

export type CashPeriod = {
  start: string; finish: string; inflow_realized: string; outflow_realized: string; inflow_projected: string; outflow_projected: string;
  overdue_projected: string; opening: string; closing: string;
};
export type CashBank = { bank_account_id: string; name: string; is_active: boolean; opening: string; inflows: string; outflows: string; closing: string };
export type CashProjection = {
  from: string; to: string; granularity: "day" | "week" | "month"; today: string; opening: string; periods: CashPeriod[]; banks: CashBank[];
  unassigned_projected: string;
};

export type ResultBlock = {
  revenue: string; das: string; costs: string; contribution: string; margin_percent: string | null; seller_commission: string; profit: string;
};
export type ResultItem = {
  transaction_id: string; kind: "revenue" | "cost" | "seller" | "outside"; type: string; origin_type: string | null; description: string;
  counterparty: string | null; account_code: string | null; account_name: string | null; planned: string; realized: string; difference: string;
  difference_percent: string | null; status: string; cancelled: boolean; estimate: boolean; due_date: string | null;
};
export type ResultAccount = {
  kind: ResultItem["kind"]; account_id: string | null; account_code: string | null; account_name: string; planned: string; realized: string;
  difference: string; difference_percent: string | null; count: number;
};
export type ChecklistItem = { key: string; label: string; ok: boolean; count: number };
export type ProjectResult = {
  project_id: string; items: ResultItem[]; accounts: ResultAccount[]; planned: ResultBlock; realized: ResultBlock; das_rate: string | null;
  das_allocation: { month: string; project_receipts: string; month_receipts: string; das: string; allocated: string }[];
  seller_commission: { percent: string; base: string; final: string; transaction_id: string | null; current: string; paid: string; settled: boolean; version: number | null };
  outside: { planned: string; realized: string; count: number };
  project: {
    id: string; name: string; kind: "proposal" | "manual"; status: "open" | "closed" | "cancelled"; version: number; segment: string | null;
    start_date: string | null; end_date: string | null; closed_at: string | null; closed_by_name: string | null; closed_margin_percent: string | null;
  };
  checklist: ChecklistItem[]; ready_to_close: boolean;
  events: { event: "close" | "reopen" | "commission"; reason: string | null; created_at: string; created_by_name: string | null }[];
};

export type ManagementPanel = {
  today: string; from: string; to: string; segment: "b2b" | "b2c" | null;
  revenue: { month: string; year: string; period: string; month_start: string; year_start: string };
  closed_projects: { count: number; average_margin_percent: string | null };
  tickets: { segment: string; projects: number; revenue: string; people: number; per_project: string | null; per_person: string | null }[];
  cash: { balance: string; average_expenses: string; months: string | null; expenses_from: string; expenses_to: string };
  pipeline: { count: number; total: string };
  next_30: { receivable: string; payable: string };
  overdue: { receivable: string; receivable_count: number; payable: string; payable_count: number };
};

const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-09" → "set/26". */
export const monthShort = (m: string) => `${MONTHS_SHORT[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
/** Número com 2 casas no formato brasileiro, sem "R$" (tabelas e Excel/PDF). */
export const num = (v: string | number | null | undefined) =>
  v == null || v === "" ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (v: string | number | null | undefined) => (v == null || v === "" ? "—" : `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);

/** Atalhos de período: mês, semestre, ano (do dia de hoje) ou livre. */
export type PeriodPreset = "month" | "semester" | "year" | "custom";
export function presetRange(preset: Exclude<PeriodPreset, "custom">, today = new Date()): { from: string; to: string } {
  const y = today.getFullYear(); const m = today.getMonth();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (preset === "month") return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
  if (preset === "semester") { const s = m < 6 ? 0 : 6; return { from: iso(new Date(y, s, 1)), to: iso(new Date(y, s + 6, 0)) }; }
  return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)) };
}

/** Tabela genérica para exportar: título, linhas de cabeçalho e dados (números já em texto com vírgula). */
export type ExportTable = { title: string; subtitle?: string; head: string[]; rows: (string | number)[][]; /** Colunas de texto (à esquerda); sem isto, só a primeira. */ textColumns?: number[] };

export function exportExcel(filename: string, tables: ExportTable[]) {
  const wb = XLSX.utils.book_new();
  tables.forEach((t, i) => {
    const ws = XLSX.utils.aoa_to_sheet([[t.title], ...(t.subtitle ? [[t.subtitle]] : []), [], t.head, ...t.rows]);
    ws["!cols"] = t.head.map((_, c) => ({ wch: c === 0 ? 36 : 14 }));
    XLSX.utils.book_append_sheet(wb, ws, (t.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || `Aba ${i + 1}`) + (tables.length > 1 ? ` ${i + 1}` : ""));
  });
  XLSX.writeFile(wb, filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`);
}

/** PDF com cabeçalho (título, período) e tabelas; paisagem quando há muitas colunas. */
export async function exportPdf(filename: string, tables: ExportTable[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const wide = tables.some(t => t.head.length > 6);
  const doc = new jsPDF({ orientation: wide ? "landscape" : "portrait", unit: "pt", format: "a4" });
  let y = 40;
  tables.forEach((t, i) => {
    if (i > 0) { doc.addPage(); y = 40; }
    doc.setFontSize(14); doc.text(`ATMOS · ${t.title}`, 40, y);
    if (t.subtitle) { doc.setFontSize(9); doc.text(t.subtitle, 40, y + 16); }
    autoTable(doc, {
      startY: y + (t.subtitle ? 28 : 14), head: [t.head], body: t.rows.map(r => r.map(c => String(c))),
      styles: { fontSize: wide ? 7 : 8, cellPadding: 3 }, headStyles: { fillColor: [33, 52, 72] },
      columnStyles: Object.fromEntries(t.head.map((_, c) => [c, { halign: c === 0 || t.textColumns?.includes(c) ? "left" : "right" }])),
      margin: { left: 40, right: 40 },
    });
  });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(7);
    doc.text(`Gerado em ${new Date().toLocaleString("pt-BR")} · página ${p} de ${pages}`, 40, doc.internal.pageSize.getHeight() - 20);
  }
  doc.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
}

/** Lista da tela em PDF, com as mesmas linhas do Excel: colunas escolhidas, valores em reais e total no fim. */
export function listTable(title: string, subtitle: string, rows: Record<string, unknown>[], columns: string[], money: string[]): ExportTable {
  const brl = (v: unknown) => (v === "" || v == null ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const body = rows.map(r => columns.map(c => (money.includes(c) ? brl(r[c]) : String(r[c] ?? ""))));
  if (rows.length && money.length) body.push(columns.map((c, i) => (i === 0 ? "Total" : money.includes(c) ? brl(rows.reduce((s, r) => s + Number(r[c] || 0), 0)) : "")));
  return { title, subtitle, head: columns, rows: body, textColumns: columns.flatMap((c, i) => (money.includes(c) ? [] : [i])) };
}

/** DRE em tabela para Excel/PDF: seções, contas e subtotais na ordem da tela. */
export function dreTable(d: Dre): ExportTable {
  const head = ["Conta", ...d.months.map(monthShort), "Total", "% RB"];
  const rows: (string | number)[][] = [];
  const line = (label: string, months: DreMonths, total: string, percent: string | null) =>
    rows.push([label, ...d.months.map(m => num(months[m] ?? "0")), num(total), pct(percent)]);
  for (const s of d.sections) {
    line(s.label.toUpperCase(), s.months, s.total, s.percent);
    for (const r of s.rows) line(`   ${r.code ? `${r.code} ` : ""}${r.name}`, r.months, r.total, r.percent);
    for (const sub of d.subtotals.filter(x => x.after === s.key)) line(`= ${sub.label}`, sub.months, sub.total, sub.percent);
  }
  // Subtotal cuja seção não apareceu (ex.: sem classificação vazia) vem no fim.
  for (const sub of d.subtotals.filter(x => !d.sections.some(s => s.key === x.after))) line(`= ${sub.label}`, sub.months, sub.total, sub.percent);
  return {
    title: "DRE gerencial",
    subtitle: `${d.basis === "cash" ? "Caixa" : "Competência"} · ${d.from.split("-").reverse().join("/")} a ${d.to.split("-").reverse().join("/")}`,
    head, rows,
  };
}

/** Mensagem em português para os erros dos relatórios e do fechamento. */
export function reportErrorText(code: string | undefined, fallback: string): string {
  switch (code) {
    case "INVALID_REQUEST": return "Período ou filtro inválido (até 36 meses; no fluxo diário, até 400 dias).";
    case "VERSION_CONFLICT": return "Alguém alterou este projeto enquanto você trabalhava. A tela foi recarregada; tente de novo.";
    case "INVALID_TRANSITION": return "Ação não permitida no estado atual: confira o checklist (ou o projeto já está fechado).";
    case "ADJUSTMENT_REQUIRED": return "A comissão já foi paga com outro valor: estorne o pagamento antes de acertar.";
    case "MODULE_FORBIDDEN": return "Só um sócio pode reabrir o projeto.";
    case "RECORD_FORBIDDEN": return "Você não tem acesso à proposta deste projeto.";
    default: return fallback;
  }
}
