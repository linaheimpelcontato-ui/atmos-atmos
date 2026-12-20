// Tela única de contas a pagar e receber (decisão #14, §5.5) — tipos, rótulos e cálculos puros.
export type PayablesTab = "payable" | "receivable";
export type DisplayStatus = "previsto" | "a_vencer" | "vencido" | "parcial" | "pago" | "cancelado";

export type PayableRow = {
  id: string; type: string; description: string; amount: string; paid_amount: string | null; balance: string | null;
  difference: string | null; closure_reason: string | null; due_date: string; competence_date: string | null; paid_date: string | null;
  status: string; display_status: DisplayStatus; counterparty: string | null; supplier_id: string | null; prospect_id: string | null;
  project_id: string | null; project_name: string | null; proposal_id: string | null; account_id: string | null;
  account_code: string | null; account_name: string | null; installment_number: number | null; installment_total: number | null;
  origin_type: string | null; invoice_number: string | null; notes: string | null; estimate: boolean; values_confirmed: boolean;
  finance_managed: boolean; version: number;
  // Etapa 5 (decisão #15): status documental efetivo ("pendente" é calculado), documentos, pendências e conta de terceiro.
  document_status: string | null; document_status_label: string | null; document_concludes: boolean; document_note: string | null;
  documents_count: number; open_pendencies: number; third_party: boolean;
};

export type Bucket = { count: number; amount: string };
export type TabSummary = { overdue: Bucket; due_3: Bucket; due_7: Bucket; due_30: Bucket; until_month_end: string };
export type PayablesSummary = {
  payable: TabSummary; receivable: TabSummary; today: string; month_end: string;
  banks: { bank_account_id: string; name: string; balance: string }[]; cash_balance: string; expected_month_end_balance: string; notes: string;
};

export type PaymentMethodOption = {
  id: string; name: string; fee_percent: string | null; fee_fixed: string | null; installment_fees: Record<string, string>; is_active: boolean;
};

export function statusLabel(s: DisplayStatus, tab: PayablesTab): string {
  const done = tab === "payable" ? "Pago" : "Recebido";
  return { previsto: "Previsto", a_vencer: "A vencer", vencido: "Vencido", parcial: `${done} parcial`, pago: done, cancelado: "Cancelado" }[s];
}

export const STATUS_STYLE: Record<DisplayStatus, string> = {
  previsto: "bg-slate-50 text-slate-600 border-slate-200",
  a_vencer: "bg-blue-50 text-blue-700 border-blue-100",
  vencido: "bg-red-50 text-red-700 border-red-100",
  parcial: "bg-amber-50 text-amber-700 border-amber-200",
  pago: "bg-green-50 text-green-700 border-green-100",
  cancelado: "bg-muted text-muted-foreground border-transparent",
};

/** Taxa da forma (igual ao servidor): à vista = taxa base; Nx = taxa daquela linha; + taxa fixa. null = a verificar. */
export function methodFee(m: PaymentMethodOption | undefined, amount: number, installments: number): number | null {
  if (!m) return null;
  const pct = installments <= 1 ? m.fee_percent : m.installment_fees?.[String(installments)] ?? null;
  if (pct === null || pct === undefined || pct === "") return null;
  return Math.round((amount * Number(pct) / 100 + Number(m.fee_fixed ?? 0)) * 100) / 100;
}

/** "1.234,56" | "1234.56" → "1234.56"; inválido → null. */
export function parseMoney(raw: string): string | null {
  const v = raw.trim().replace(/\s/g, "").replace(/^R\$/, "");
  if (!v) return null;
  const n = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(n)) return null;
  return Number(n).toFixed(2);
}

export const money = (v: string | number | null | undefined) =>
  Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dateBr = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
export const monthBr = (d: string | null | undefined) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
export const todaySp = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
/** Data (AAAA-MM-DD) de um instante, no fuso de Brasília. */
/** Dia (AAAA-MM-DD) em Brasília de um horário gravado em UTC; data sem hora fica como está. */
export const isoDateSp = (ts: string) => ts.length === 10 ? ts : new Date(ts).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export type Filters = {
  status: string; window: string; project_id: string; counterparty_id: string; account_id: string; competence: string; search: string;
  /** Chave do status documental, ou "sem" (sem status). */
  document_status: string;
};
export const emptyFilters: Filters = { status: "abertas", window: "", project_id: "", counterparty_id: "", account_id: "", competence: "", search: "", document_status: "" };

/** Monta a consulta de GET /payables (só os filtros preenchidos). */
export function payablesQuery(tab: PayablesTab, f: Filters): string {
  const q = new URLSearchParams({ tab });
  if (f.status && f.status !== "todas") q.set("status", f.status);
  if (f.window) q.set("window", f.window);
  if (f.project_id) q.set("project_id", f.project_id);
  if (f.counterparty_id) q.set(tab === "payable" ? "supplier_id" : "prospect_id", f.counterparty_id);
  if (f.account_id) q.set("account_id", f.account_id);
  if (/^\d{4}-\d{2}$/.test(f.competence)) {
    const [y, m] = f.competence.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    q.set("competence_from", `${f.competence}-01`);
    q.set("competence_to", `${f.competence}-${String(last).padStart(2, "0")}`);
  }
  if (f.document_status) q.set("document_status", f.document_status);
  if (f.search.trim()) q.set("search", f.search.trim());
  return `/payables?${q.toString()}`;
}

/** Conta que aceita ação: gerida pelo financeiro e não cancelada. */
export const isOpen = (r: PayableRow) => r.finance_managed && r.display_status !== "pago" && r.display_status !== "cancelado";
export const canCancel = (r: PayableRow) => isOpen(r) && Number(r.paid_amount ?? 0) === 0;
export const isDasEstimate = (r: PayableRow) => r.origin_type === "das" && r.estimate && isOpen(r) && Number(r.paid_amount ?? 0) === 0;

/** Mensagem em português para os códigos de erro da finance-api nas ações desta tela. */
export function errorText(code: string | undefined, fallback: string): string {
  switch (code) {
    case "VERSION_CONFLICT": return "Alguém alterou esta conta enquanto você editava. A lista foi recarregada; tente de novo.";
    case "LEGACY_REVIEW_REQUIRED": return "Lançamento antigo: precisa ser revisado antes de receber baixa.";
    case "ADJUSTMENT_REQUIRED": return "A conta já tem baixa ou conciliação; desfaça antes de continuar.";
    case "INVALID_TRANSITION": return "A conta não está mais em aberto.";
    case "DECISION_REQUIRED": return "Ação ainda não liberada nas regras do financeiro.";
    default: return fallback;
  }
}
