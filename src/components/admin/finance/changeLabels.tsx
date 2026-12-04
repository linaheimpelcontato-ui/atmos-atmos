// Rótulos e lista de mudanças do registro de alterações do financeiro (decisão #18).
export interface FinanceChange {
  id: number; table: string; row_id: string; transaction_id: string | null; op: "insert" | "update" | "delete";
  actor_id: string | null; actor_name: string | null; action: string | null; reason: string | null;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string;
}

const ACTIONS: Record<string, string> = {
  "transaction.create": "Lançamento criado", "transaction.patch": "Lançamento editado", "transaction.adjust": "Valor ajustado",
  "transaction.batch_patch": "Edição em lote", "transaction.confirm_values": "Valores conferidos", "transaction.document_status": "Status documental",
  "settlement.create": "Baixa", "settlement.batch": "Baixa em lote", "settlement.correct": "Estorno/correção da baixa",
  "plan.confirm": "Lançado pela assinatura", "plan.preview": "Prévia da assinatura", "das.confirm": "Valor real do DAS",
  "recurring.save": "Custo fixo", "recurring.sync": "Custo fixo (automático)", "bank.match": "Vínculo no extrato", "bank.match_batch": "Vínculos em lote",
  "bank.line.create": "Lançamento pela linha do extrato", "bank.undo": "Vínculo desfeito", "project.close": "Projeto fechado", "project.reopen": "Projeto reaberto",
  "project.commission": "Comissão acertada", "document.save": "Documento", "document.delete": "Documento excluído", "team.role.save": "Perfil de acesso",
  "chart.save": "Plano de contas", "chart.delete": "Conta excluída", "bank.account.save": "Conta bancária", "payment_method.save": "Forma de pagamento",
  "pendency.save": "Pendência", "pendency.resolve": "Pendência resolvida", "proposal.save": "Proposta salva", "export.create": "Exportação",
};
export const actionLabel = (a: string | null) => (a ? ACTIONS[a] ?? a : "Sistema");

const FIELDS: Record<string, string> = {
  description: "Descrição", amount: "Valor", due_date: "Vencimento", competence_date: "Competência", status: "Situação", account_id: "Conta do plano",
  supplier_id: "Fornecedor", prospect_id: "Cliente", project_id: "Projeto", notes: "Observação", invoice_number: "Nota", paid_date: "Data da baixa",
  bank_account_id: "Conta bancária", payment_method: "Forma", document_status: "Status documental", document_note: "Obs. documental",
  counterparty_label: "Contraparte", cancelled_at: "Cancelado em", closed_at: "Quitado em", closure_reason: "Motivo da diferença",
  values_confirmed_at: "Valores conferidos em", effective_date: "Data", kind: "Tipo", reference: "Referência", reason: "Motivo", type: "Tipo",
};
const HIDE = new Set(["id", "transaction_id", "source_key", "origin_id", "finance_managed", "finance_scope", "values_confirmed_by", "closed_by",
  "document_checked_by", "created_by", "reverses_id", "fee_transaction_id", "refund_transaction_id", "branch_id", "seller_id", "origin_type",
  "installment_number", "installment_total", "is_recurring", "recurrence_day", "partner_id", "payment_method_id", "card_installments", "proposal_id"]);
export const whenBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const VALUES: Record<string, string> = {
  payable: "A pagar", receivable: "A receber", pending: "Em aberto", paid: "Pago", received: "Recebido", partial: "Parcial",
  cancelled: "Cancelado", canceled: "Cancelado", overdue: "Vencido", settlement: "Baixa", reversal: "Estorno",
};
const MONEY = new Set(["amount"]);
const show = (v: unknown, k = "") => {
  if (v == null || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  const s = String(v);
  if (MONEY.has(k) && !Number.isNaN(Number(s))) return Number(s).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split("-").reverse().join("/");
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return whenBr(s);
  return VALUES[s] ?? s;
};

export function ChangeList({ changes }: { changes: FinanceChange[] }) {
  if (!changes.length) return null;
  return (
    <ul className="space-y-3">
      {changes.map(c => {
        const keys = Object.keys(c.op === "update" ? c.after ?? {} : c.op === "insert" ? c.after ?? {} : c.before ?? {}).filter(k => !HIDE.has(k));
        const what = c.table === "finance_settlements" ? (c.op === "insert" ? "Baixa registrada" : "Baixa alterada") : c.op === "insert" ? "Criado" : c.op === "delete" ? "Excluído" : "Alterado";
        return (
          <li key={c.id} className="rounded-xl border border-admin-border/60 p-3 text-xs">
            <p><strong>{whenBr(c.created_at)}</strong> · {c.actor_name ?? "sistema"} · {actionLabel(c.action)} · {what}</p>
            {c.reason && <p className="text-muted-foreground">Motivo: {c.reason}</p>}
            {keys.length > 0 && (
              <table className="mt-1 w-full"><tbody>{keys.map(k => (
                <tr key={k}><td className="w-40 pr-2 text-muted-foreground">{FIELDS[k] ?? k}</td>
                  <td className="tabular-nums">{c.op === "update" ? <>{show(c.before?.[k], k)} → <strong>{show(c.after?.[k], k)}</strong></> : show((c.after ?? c.before)?.[k], k)}</td></tr>
              ))}</tbody></table>
            )}
          </li>
        );
      })}
    </ul>
  );
}
