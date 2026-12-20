// Cancelamento do projeto (§5.9, decisão #18 item 2), total ou parcial, com resumo para confirmar.
// Contas a receber/pagar abertas sem baixa são canceladas (ficam no histórico); o já recebido do cliente
// é destinado, por valor, a reembolso a pagar, multa retida ou crédito para viagem futura; sinal pago a
// fornecedor fica "devolvido" (vira conta a receber do fornecedor) ou "perdido" (continua como custo).
// Multa e crédito são digitados por quem cancela: a política (D09) só existe em linhas gerais.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import { dateBr, isoDateSp, errorText, money, parseMoney, todaySp } from "@/pages/admin/finance/payables";

type DraftTitle = {
  id: string; type: string; description: string; amount: string; due_date: string; status: string;
  paid: string; balance: string; closed: boolean; automatic?: boolean; counterparty: string | null;
};
type Cancellation = {
  id: string; total: boolean; reason: string; received: string; refund: string; penalty: string; credit: string;
  created_at: string; created_by_name: string | null;
};
export type CancelDraft = {
  project: { id: string; name: string; version: number; status: string; prospect_name?: string | null };
  titles: DraftTitle[]; received: string; client_credit_balance: string | null; cancellations: Cancellation[];
};
type SupplierChoice = { outcome: "keep" | "returned" | "lost"; amount: string; due_date: string };

const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const TYPE: Record<string, string> = { receivable: "A receber", payable: "A pagar", commission_in: "Comissão a receber", commission_out: "Comissão a pagar" };
const cents = (v: string | null | undefined) => {
  const p = parseMoney(v ?? "");
  return p === null ? NaN : Math.round(Number(p) * 100);
};

export default function ProjectCancelDialog({ projectId, open, onOpenChange, onDone }: {
  projectId: string; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void;
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<CancelDraft | null>(null);
  const [total, setTotal] = useState(true);
  const [reason, setReason] = useState("");
  const [cancelIds, setCancelIds] = useState<string[]>([]);
  const [refund, setRefund] = useState("");
  const [refundDue, setRefundDue] = useState(todaySp());
  const [penalty, setPenalty] = useState("");
  const [credit, setCredit] = useState("");
  const [suppliers, setSuppliers] = useState<Record<string, SupplierChoice>>({});
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(null); setTotal(true); setReason(""); setCancelIds([]); setRefund(""); setRefundDue(todaySp());
    setPenalty(""); setCredit(""); setSuppliers({}); setReview(false);
    financeApiGet<CancelDraft>(`/projects/${projectId}/cancel-draft`).then(setDraft).catch(e => {
      toast({ title: "Erro ao abrir o cancelamento", description: (e as Error).message, variant: "destructive" });
      onOpenChange(false);
    });
  }, [open, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const titles = draft?.titles ?? [];
  const cancellable = titles.filter(t => Number(t.paid) === 0 && !t.closed && t.status !== "paid");
  const partials = titles.filter(t => Number(t.paid) > 0 && !t.closed && t.status !== "paid");
  const paidSuppliers = titles.filter(t => t.type === "payable" && Number(t.paid) > 0 && !t.automatic); // taxa da maquininha e reembolso à sócia não são sinal
  const receivedC = Math.round(Number(draft?.received ?? 0) * 100);
  const amounts = { refund: refund ? cents(refund) : 0, penalty: penalty ? cents(penalty) : 0, credit: credit ? cents(credit) : 0 };
  const invalidAmount = Object.values(amounts).some(v => Number.isNaN(v) || v < 0);
  const allocated = invalidAmount ? 0 : amounts.refund + amounts.penalty + amounts.credit;
  const remaining = receivedC - allocated;
  const toCancel = total ? cancellable : cancellable.filter(t => cancelIds.includes(t.id));

  const supplierItems = useMemo(() => Object.entries(suppliers).filter(([, c]) => c.outcome !== "keep"), [suppliers]);

  const problem = (): string | null => {
    if (!reason.trim()) return "Informe o motivo do cancelamento.";
    if (invalidAmount) return "Valor inválido. Use um valor como 1.234,56.";
    if (remaining < 0) return `O que foi destinado passa do recebido (${money(receivedC / 100)}).`;
    if (total && remaining !== 0) return `No cancelamento total, destine todo o recebido do cliente (faltam ${money(remaining / 100)}) entre reembolso, multa e crédito.`;
    if (amounts.refund > 0 && !refundDue) return "Informe o vencimento do reembolso.";
    for (const [id, c] of supplierItems) {
      if (c.outcome !== "returned") continue;
      const t = titles.find(x => x.id === id);
      const v = cents(c.amount);
      if (Number.isNaN(v) || v <= 0) return `Informe o valor devolvido por ${t?.counterparty ?? "fornecedor"}.`;
      if (t && v > Math.round(Number(t.paid) * 100)) return `A devolução de ${t.counterparty ?? "fornecedor"} passa do que foi pago (${money(t.paid)}).`;
      if (!c.due_date) return `Informe quando ${t?.counterparty ?? "o fornecedor"} devolve.`;
    }
    if (!total && toCancel.length === 0 && allocated === 0 && supplierItems.length === 0) return "Escolha ao menos uma conta para cancelar ou um valor a destinar.";
    return null;
  };

  const submit = async () => {
    if (!draft) return;
    const body: Record<string, unknown> = { expected_version: draft.project.version, reason: reason.trim(), total };
    if (!total) body.cancel_ids = cancelIds;
    if (amounts.refund > 0) { body.refund_amount = (amounts.refund / 100).toFixed(2); body.refund_due_date = refundDue; }
    if (amounts.penalty > 0) body.penalty_amount = (amounts.penalty / 100).toFixed(2);
    if (amounts.credit > 0) body.credit_amount = (amounts.credit / 100).toFixed(2);
    if (supplierItems.length) {
      body.suppliers = supplierItems.map(([id, c]) => c.outcome === "returned"
        ? { transaction_id: id, outcome: "returned", amount: (cents(c.amount) / 100).toFixed(2), due_date: c.due_date }
        : { transaction_id: id, outcome: "lost" });
    }
    setSaving(true);
    try {
      await financeApiCommand(`/projects/${draft.project.id}/cancel`, body);
      toast({ title: total ? "Projeto cancelado" : "Cancelamento parcial registrado" });
      onOpenChange(false);
      onDone();
    } catch (e) {
      const code = e instanceof FinanceApiException ? e.code : undefined;
      toast({ title: "Não foi possível cancelar", description: errorText(code, (e as Error).message), variant: "destructive" });
      if (code === "VERSION_CONFLICT") { onOpenChange(false); onDone(); }
    } finally { setSaving(false); }
  };

  const setSupplier = (id: string, patch: Partial<SupplierChoice>) =>
    setSuppliers(s => ({ ...s, [id]: { ...(s[id] ?? { outcome: "keep", amount: "", due_date: todaySp() }), ...patch } }));

  const err = draft ? problem() : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto rounded-[2rem]">
        <DialogHeader>
          <DialogTitle className="font-black uppercase tracking-tight">Cancelar projeto</DialogTitle>
          <DialogDescription>{draft ? draft.project.name : "Carregando..."}</DialogDescription>
        </DialogHeader>
        {draft && !review && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label className={LABEL}>Tipo</Label>
                <Select value={total ? "total" : "partial"} onValueChange={v => setTotal(v === "total")}>
                  <SelectTrigger aria-label="Tipo de cancelamento"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="total">Total (o projeto fica Cancelado)</SelectItem>
                    <SelectItem value="partial">Parcial (cancelar só algumas contas)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label className={LABEL}>Recebido do cliente</Label>
                <p className="font-mono font-bold pt-2" data-testid="cancel-received">{money(draft.received)}</p>
              </div>
            </div>
            <div className="space-y-1"><Label htmlFor="cx-reason" className={LABEL}>Motivo</Label>
              <Textarea id="cx-reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ex.: cliente desistiu da viagem" />
            </div>

            <section className="space-y-2">
              <h3 className={LABEL}>Contas em aberto sem baixa {total ? "(todas serão canceladas)" : "(marque as que serão canceladas)"}</h3>
              {cancellable.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma.</p> : cancellable.map(t => (
                <label key={t.id} className="flex items-center gap-2 text-xs">
                  {!total && <Checkbox aria-label={`Cancelar ${t.description}`} checked={cancelIds.includes(t.id)}
                    onCheckedChange={c => setCancelIds(ids => c ? [...ids, t.id] : ids.filter(i => i !== t.id))} />}
                  <span className="flex-1">{TYPE[t.type] ?? t.type} · {t.description} · {t.counterparty ?? "—"} · vence {dateBr(t.due_date)}</span>
                  <span className="font-mono">{money(t.amount)}</span>
                </label>
              ))}
              {total && partials.length > 0 && (
                <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-2">
                  Contas com baixa parcial têm o saldo encerrado (o que já foi pago ou recebido fica): {partials.map(t => `${t.description} (${money(t.paid)} de ${money(t.amount)})`).join("; ")}.
                </p>
              )}
            </section>

            <section className="space-y-2">
              <h3 className={LABEL}>Destino do que o cliente já pagou {total ? "(tem que somar o recebido)" : "(opcional)"}</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="space-y-1"><Label htmlFor="cx-refund" className={LABEL}>Reembolso</Label><Input id="cx-refund" inputMode="decimal" className="font-mono" value={refund} onChange={e => setRefund(e.target.value)} placeholder="0,00" /></div>
                <div className="space-y-1"><Label htmlFor="cx-refund-due" className={LABEL}>Vence em</Label><Input id="cx-refund-due" type="date" value={refundDue} onChange={e => setRefundDue(e.target.value)} disabled={!amounts.refund} /></div>
                <div className="space-y-1"><Label htmlFor="cx-penalty" className={LABEL}>Multa retida</Label><Input id="cx-penalty" inputMode="decimal" className="font-mono" value={penalty} onChange={e => setPenalty(e.target.value)} placeholder="0,00" /></div>
                <div className="space-y-1"><Label htmlFor="cx-credit" className={LABEL}>Crédito p/ viagem futura</Label><Input id="cx-credit" inputMode="decimal" className="font-mono" value={credit} onChange={e => setCredit(e.target.value)} placeholder="0,00" /></div>
              </div>
              <p className={`text-xs ${remaining === 0 ? "text-emerald-700" : "text-amber-700"}`} data-testid="cancel-remaining">
                {invalidAmount ? "Valor inválido." : remaining === 0 ? "Todo o recebido foi destinado." : remaining > 0 ? `Falta destinar ${money(remaining / 100)}.` : `Passou do recebido em ${money(-remaining / 100)}.`}
              </p>
              {draft.client_credit_balance && Number(draft.client_credit_balance) > 0 && (
                <p className="text-xs text-muted-foreground">O cliente já tem {money(draft.client_credit_balance)} de crédito de cancelamentos anteriores.</p>
              )}
            </section>

            {paidSuppliers.length > 0 && (
              <section className="space-y-2">
                <h3 className={LABEL}>Sinais pagos a fornecedores</h3>
                {paidSuppliers.map(t => {
                  const c = suppliers[t.id] ?? { outcome: "keep", amount: "", due_date: todaySp() };
                  return (
                    <div key={t.id} className="grid grid-cols-1 md:grid-cols-[1fr_11rem_8rem_9rem] gap-2 items-center text-xs">
                      <span>{t.counterparty ?? "—"} · {t.description} · pago {money(t.paid)}</span>
                      <Select value={c.outcome} onValueChange={v => setSupplier(t.id, { outcome: v as SupplierChoice["outcome"], amount: v === "returned" && !c.amount ? Number(t.paid).toFixed(2).replace(".", ",") : c.amount })}>
                        <SelectTrigger aria-label={`Sinal de ${t.counterparty ?? t.description}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="keep">Não registrar agora</SelectItem>
                          <SelectItem value="returned">Devolvido</SelectItem>
                          <SelectItem value="lost">Perdido (fica como custo)</SelectItem>
                        </SelectContent>
                      </Select>
                      {c.outcome === "returned" ? <>
                        <Input aria-label="Valor devolvido" inputMode="decimal" className="font-mono" value={c.amount} onChange={e => setSupplier(t.id, { amount: e.target.value })} />
                        <Input aria-label="Data da devolução" type="date" value={c.due_date} onChange={e => setSupplier(t.id, { due_date: e.target.value })} />
                      </> : <span className="md:col-span-2" />}
                    </div>
                  );
                })}
              </section>
            )}

            {draft.cancellations.length > 0 && (
              <section className="space-y-1">
                <h3 className={LABEL}>Cancelamentos anteriores</h3>
                {draft.cancellations.map(c => (
                  <p key={c.id} className="text-xs text-muted-foreground">
                    {dateBr(isoDateSp(c.created_at))} · {c.total ? "Total" : "Parcial"} · {c.reason} · reembolso {money(c.refund)}, multa {money(c.penalty)}, crédito {money(c.credit)}{c.created_by_name ? ` · ${c.created_by_name}` : ""}
                  </p>
                ))}
              </section>
            )}
            {err && <p className="text-xs text-amber-800 flex gap-1"><AlertTriangle className="h-4 w-4 shrink-0" />{err}</p>}
          </div>
        )}

        {draft && review && (
          <div className="space-y-3 text-sm" data-testid="cancel-review">
            <p className="font-bold">Confira antes de confirmar:</p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li>{total ? "Cancelamento total: o projeto fica Cancelado e não recebe lançamento novo." : "Cancelamento parcial: o projeto continua aberto."}</li>
              <li>{toCancel.length} conta(s) cancelada(s){toCancel.length ? `: ${toCancel.map(t => `${t.description} (${money(t.amount)})`).join("; ")}` : ""}.</li>
              {total && partials.length > 0 && <li>{partials.length} conta(s) com baixa parcial terão o saldo encerrado.</li>}
              {amounts.refund > 0 && <li>Reembolso a pagar ao cliente: {money(amounts.refund / 100)}, vence {dateBr(refundDue)}.</li>}
              {amounts.penalty > 0 && <li>Multa retida: {money(amounts.penalty / 100)} (fica registrada no cancelamento).</li>}
              {amounts.credit > 0 && <li>Crédito para viagem futura: {money(amounts.credit / 100)}, no cadastro do cliente.</li>}
              {supplierItems.map(([id, c]) => {
                const t = titles.find(x => x.id === id);
                return <li key={id}>{t?.counterparty ?? "Fornecedor"}: {c.outcome === "returned" ? `devolve ${money(cents(c.amount) / 100)} até ${dateBr(c.due_date)} (conta a receber)` : `sinal de ${money(t?.paid)} perdido (fica como custo)`}.</li>;
              })}
              <li>Motivo: {reason.trim()}</li>
            </ul>
            <p className="text-xs text-muted-foreground">Contas canceladas ficam no histórico e saem dos totais. Não dá para desfazer pela tela.</p>
          </div>
        )}

        <DialogFooter>
          {review
            ? <>
              <Button variant="ghost" onClick={() => setReview(false)} disabled={saving}>Voltar</Button>
              <Button variant="destructive" onClick={submit} disabled={saving}>{saving ? "Cancelando..." : "Confirmar cancelamento"}</Button>
            </>
            : <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Fechar</Button>
              <Button onClick={() => setReview(true)} disabled={!draft || !!err}>Revisar</Button>
            </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
