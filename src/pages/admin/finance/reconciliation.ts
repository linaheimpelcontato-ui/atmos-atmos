// Conciliação (decisão #16, §5.8/§5.13) — tipos, rótulos e cálculos da tela.
export type Situation = "conferido" | "diferenca" | "sem_saldo" | "fechado" | "antes_abertura";

export type MonthSummary = {
  bank_account_id: string; bank_account_name: string; month: string;
  opening: string; inflows: string; outflows: string; income: string; calculated: string;
  bank_balance: string | null; balance_source: "ofx" | "manual" | null; difference: string | null; situation: Situation;
  statement_lines: number; unmatched_lines: number; legacy_lines: number; unmatched_settlements: number;
  initial_balance_date: string | null; closed_at: string | null; closed_by_name: string | null; version: number;
};

export type LineMatch = {
  match_id: string; transaction_id: string; settlement_id: string | null; amount: string; description: string; type: string;
  counterparty: string | null; effective_date: string | null; payment_method: string | null;
};

export type Candidate = {
  kind: "settlement" | "title"; transaction_id: string; settlement_id: string | null; title_version: number; description: string;
  counterparty: string | null; type: string; direction: "credit" | "debit"; amount: string; candidate_date: string;
  date_diff: number; exact: boolean; name_match: boolean; score: number;
};

export type Suggestion = Omit<Candidate, "candidate_date"> & { date: string };

export type StatementLine = {
  id: string; date: string; description: string; amount: string; direction: "credit" | "debit"; external_id: string | null; version: number;
  legacy: boolean; source_name: string | null; matched: boolean; matches: LineMatch[]; suggestion: Suggestion | null;
  exact_count: number; unique_exact: boolean;
};

export type UnmatchedSettlement = {
  settlement_id: string; transaction_id: string; description: string; type: string; counterparty: string | null; amount: string;
  effective_date: string; payment_method: string | null; direction: "credit" | "debit";
};

export type MonthEvent = { event: "balance" | "close" | "reopen"; reason: string | null; created_at: string; created_by_name: string | null; bank_balance: string | null };

export type Statement = { summary: MonthSummary; lines: StatementLine[]; unmatched_settlements: UnmatchedSettlement[]; events: MonthEvent[] };

export type ImportPreview = {
  batch_id: string; rows: { source_row: number; date: string; amount: string; direction: string; description: string }[];
  rejected: { source_row: number; code: string }[]; overlap_candidates: unknown[]; already_imported: boolean;
  ledger_balance: string | null; ledger_date: string | null; closed_month_rows: number;
};
export type ImportStatus = {
  batch_id: string; state: "preview" | "queued" | "confirmed" | "failed"; accepted: number; rejected: number;
  imported: number | null; duplicates: number | null; error_code: string | null;
};

export const SITUATIONS: Record<Situation, { label: string; style: string }> = {
  conferido: { label: "Conferido", style: "bg-green-50 text-green-700 border-green-100" },
  diferenca: { label: "Diferença", style: "bg-red-50 text-red-700 border-red-100" },
  sem_saldo: { label: "Sem saldo do banco", style: "bg-amber-50 text-amber-700 border-amber-200" },
  fechado: { label: "Fechado", style: "bg-blue-50 text-blue-700 border-blue-100" },
  antes_abertura: { label: "Antes do saldo de abertura", style: "bg-muted text-muted-foreground border-transparent" },
};

export const ENTRY_KINDS = [
  { value: "rendimento", label: "Rendimento", direction: "credit" },
  { value: "tarifa", label: "Tarifa bancária", direction: "debit" },
  { value: "transferencia", label: "Transferência entre contas", direction: "any" },
  { value: "outro", label: "Outro (Pix não previsto etc.)", direction: "any" },
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number]["value"];
export const entryKindsFor = (direction: "credit" | "debit") => ENTRY_KINDS.filter(k => k.direction === "any" || k.direction === direction);

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** "2026-09-01" | "2026-09" → "setembro de 2026". */
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
/** Mês atual (AAAA-MM) no fuso de Brasília. */
export const currentMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);

/** Valor com sinal para o servidor: "-1.234,56" | "1234.56" → "-1234.56"; vazio → null; inválido → undefined. */
export function parseSignedMoney(raw: string): string | null | undefined {
  const v = raw.trim().replace(/\s/g, "").replace(/^R\$/, "").replace(/^−/, "-");
  if (!v) return null;
  const negative = v.startsWith("-");
  const body = v.replace(/^[+-]/, "");
  const n = body.includes(",") ? body.replace(/\./g, "").replace(",", ".") : body;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(n)) return undefined;
  const fixed = Number(n).toFixed(2);
  return negative && Number(n) !== 0 ? `-${fixed}` : fixed;
}

/** Valor da linha com sinal (entrada +, saída −), em centavos. */
export const lineCents = (l: Pick<StatementLine, "amount" | "direction">) => Math.round(Number(l.amount) * 100) * (l.direction === "credit" ? 1 : -1);
/** Valor de um candidato com sinal (conta a receber +, a pagar −), em centavos. */
export const candidateCents = (c: Pick<Candidate, "amount" | "direction">) => Math.round(Number(c.amount) * 100) * (c.direction === "credit" ? 1 : -1);

/** Vínculo a enviar para a sugestão da linha (baixa existente ou "baixar e vincular"). */
export function suggestionAllocation(s: Suggestion | Candidate): Record<string, unknown> {
  return s.settlement_id ? { settlement_id: s.settlement_id } : { transaction_id: s.transaction_id, expected_version: s.title_version };
}

/** Mensagem em português para os erros da conciliação. */
export function recErrorText(code: string | undefined, fallback: string): string {
  switch (code) {
    case "VERSION_CONFLICT": return "Alguém alterou esta linha ou este mês enquanto você trabalhava. A tela foi recarregada; tente de novo.";
    case "INVALID_TRANSITION": return "Mês fechado ou linha já vinculada: nada foi alterado.";
    case "ADJUSTMENT_REQUIRED": return "A diferença entre o saldo do banco e o calculado precisa ser zero para fechar o mês.";
    case "FINANCIAL_DATA_REQUIRED": return "Faltam dados: informe o saldo do banco (ou a contraparte do lançamento).";
    case "MODULE_FORBIDDEN": return "Só um sócio pode reabrir o mês.";
    case "OVERLAP_REVIEW_REQUIRED": return "Este extrato pode repetir linhas de outro já importado. Confira e confirme de novo.";
    case "IDEMPOTENCY_CONFLICT": return "Este arquivo já foi importado nesta conta com outro conteúdo.";
    case "UNSUPPORTED_FILE": return "Formato não aceito. Use OFX, CSV ou XLSX (um extrato por arquivo).";
    case "INVALID_REQUEST": return "A soma das baixas escolhidas não fecha com a linha, ou algum dado está inválido.";
    case "LEGACY_REVIEW_REQUIRED": return "Lançamento antigo: precisa ser revisado antes de ser vinculado.";
    default: return fallback;
  }
}
