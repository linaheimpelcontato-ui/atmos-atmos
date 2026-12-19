// Resumo da assinatura (§5.1 passo 3, decisão #13): mostra o que o contrato assinado gera
// (a receber, a pagar, comissões), deixa revisar parcelas e datas, confere no servidor
// (preview) e só então confirma. Nada vai para o financeiro antes da confirmação.
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet } from "@/lib/financeApi";
import { toDecimal } from "@/pages/admin/finance/PaymentMethodsTab";

export type DraftOrigin = {
  key: string; type: string; origin_type: string; amount: string; description?: string | null;
  counterparty_name?: string | null; category_key?: string | null; service_date?: string | null;
  supplier_id?: string | null; prospect_id?: string | null; seller_id?: string | null;
  estimate?: boolean; payment_type?: string | null;
};
type DraftInstallment = { number: number; amount: string; due_date: string | null; percent?: string | number | null; label?: string | null; base?: string | null };
type PendingItem = { code: string; origin?: string; installment?: number; amount?: string; description?: string };
export type FinancialDraft = {
  proposal_id: string; proposal_version: number; calculation_version: string | null; segment: string | null;
  contract_status: string | null; contract_signed_on: string | null; trip_start: string | null; trip_end: string | null;
  project: { id: string | null; name: string; status: string | null };
  origins: DraftOrigin[]; conditions: { origin: string; installments: DraftInstallment[] }[];
  pending_items: PendingItem[]; confirmed: boolean;
};
type Preview = { preview_id: string; plan_hash: string; lines: unknown[]; pending_items: PendingItem[]; ready: boolean };

// Linha editável: valor como o usuário digita (vírgula decimal).
type EditInstallment = { amount: string; due_date: string; label: string };

const BLOCKING = new Set(["TOTAL_REVIEW_REQUIRED", "INSTALLMENT_TOTAL_MISMATCH", "CONDITIONS_REQUIRED", "DECISION_REQUIRED"]);
export const PENDING_LABELS: Record<string, string> = {
  PAYER_REQUIRED: "Proposta sem cliente: a conta a receber nasce com \"A verificar\".",
  SUPPLIER_REQUIRED: "Item sem fornecedor: a conta nasce com \"A verificar\" e abre pendência.",
  SELLER_REQUIRED: "Comissão sem vendedor: nasce com \"A verificar\" e abre pendência.",
  DUE_DATE_REQUIRED: "Parcela sem vencimento: não vira conta, fica como pendência até ter data.",
  COMMISSION_REVIEW_REQUIRED: "Comissão a conferir no item ou na hospedagem.",
  INTERNAL_COST_REQUIRES_OBLIGATION_MAPPING: "Custo interno do serviço sem fornecedor: não entra; fica como pendência.",
  TOTAL_REVIEW_REQUIRED: "O total gravado difere do cálculo. Abra e salve a proposta de novo antes de lançar.",
  INSTALLMENT_TOTAL_MISMATCH: "A soma das parcelas não fecha com o valor da conta.",
  CONDITIONS_REQUIRED: "Conta sem condição de pagamento.",
  DECISION_REQUIRED: "Falta uma decisão registrada nas configurações do financeiro.",
};
const ORIGIN_SECTIONS: { title: string; match: (o: DraftOrigin) => boolean }[] = [
  { title: "A receber do cliente", match: o => o.type === "receivable" },
  { title: "A pagar a fornecedores", match: o => o.type === "payable" },
  { title: "Comissões", match: o => o.type === "commission_in" || o.type === "commission_out" },
];

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const showMoney = (s: string | number) => Number(s).toFixed(2).replace(".", ",");
const dateBR = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "—");
const cents = (v: string) => { const d = toDecimal(v, 2); return d == null ? null : Math.round(Number(d) * 100); };

export function initialEdits(draft: FinancialDraft): Record<string, EditInstallment[]> {
  const out: Record<string, EditInstallment[]> = {};
  for (const c of draft.conditions) {
    out[c.origin] = c.installments.map(i => ({ amount: showMoney(i.amount), due_date: i.due_date ?? "", label: i.label ?? "" }));
  }
  return out;
}

/** Monta as condições do preview a partir do que está na tela. Devolve erro em português se algo não fecha. */
export function buildConditions(origins: DraftOrigin[], edits: Record<string, EditInstallment[]>) {
  const conditions: { origin: string; installments: { number: number; amount: string; due_date: string | null }[] }[] = [];
  const problems: Record<string, string> = {};
  for (const o of origins) {
    const rows = edits[o.key] ?? [];
    const amounts = rows.map(r => cents(r.amount));
    if (!rows.length) { problems[o.key] = "Inclua ao menos uma parcela."; continue; }
    if (amounts.some(a => a === null || a === undefined || a <= 0)) { problems[o.key] = "Valor de parcela inválido."; continue; }
    const sum = amounts.reduce((s, a) => s + (a as number), 0);
    const expected = Math.round(Number(o.amount) * 100);
    if (sum !== expected) { problems[o.key] = `As parcelas somam ${brl(sum / 100)}; a conta é ${brl(expected / 100)}.`; continue; }
    conditions.push({
      origin: o.key,
      installments: rows.map((r, i) => ({ number: i + 1, amount: ((amounts[i] as number) / 100).toFixed(2), due_date: r.due_date || null })),
    });
  }
  return { conditions, problems };
}

type Props = {
  proposalId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Chamado depois de confirmar os lançamentos. */
  onConfirmed?: () => void;
};

export default function SignatureReviewDialog({ proposalId, open, onOpenChange, onConfirmed }: Props) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<FinancialDraft | null>(null);
  const [edits, setEdits] = useState<Record<string, EditInstallment[]>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "confirm" | null>(null);

  const load = useCallback(async () => {
    if (!proposalId) return;
    setLoading(true); setLoadError(null); setPreview(null);
    try {
      const d = await financeApiGet<FinancialDraft>(`/proposals/${proposalId}/financial-draft`);
      setDraft(d);
      setEdits(initialEdits(d));
    } catch (e) {
      setLoadError((e as Error).message);
    } finally { setLoading(false); }
  }, [proposalId]);
  useEffect(() => { if (open) load(); else { setDraft(null); setPreview(null); } }, [open, load]);

  const { conditions, problems } = useMemo(() => buildConditions(draft?.origins ?? [], edits), [draft, edits]);
  const hasProblems = Object.keys(problems).length > 0;
  const signed = draft?.contract_status === "signed";

  const change = (key: string, rows: EditInstallment[]) => { setEdits(e => ({ ...e, [key]: rows })); setPreview(null); };

  const runPreview = async () => {
    if (!draft || !proposalId) return;
    setBusy("preview");
    try {
      const p = await financeApiCommand<Preview>(`/proposals/${proposalId}/financial-preview`, { expected_version: draft.proposal_version, conditions });
      setPreview(p);
    } catch (e) {
      toast({ title: "Não foi possível conferir", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(null); }
  };

  const confirm = async () => {
    if (!draft || !preview || !proposalId) return;
    setBusy("confirm");
    try {
      await financeApiCommand(`/proposals/${proposalId}/financial-confirmation`, {
        preview_id: preview.preview_id, plan_hash: preview.plan_hash, expected_version: draft.proposal_version,
      });
      toast({ title: "Lançamentos criados", description: `Projeto "${draft.project.name}": ${preview.lines.length} conta(s) prevista(s).` });
      onConfirmed?.();
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Não foi possível confirmar", description: (e as Error).message, variant: "destructive" });
      setPreview(null);
    } finally { setBusy(null); }
  };

  const originByKey = useMemo(() => new Map((draft?.origins ?? []).map(o => [o.key, o])), [draft]);
  const pendingText = (p: PendingItem) => {
    const o = p.origin ? originByKey.get(p.origin) : undefined;
    const what = o?.description || p.description;
    return `${PENDING_LABELS[p.code] ?? p.code}${what ? ` — ${what}` : ""}${p.installment ? ` (parcela ${p.installment})` : ""}`;
  };
  const pendingList = preview?.pending_items ?? draft?.pending_items ?? [];

  const sectionTotal = (match: (o: DraftOrigin) => boolean) =>
    (draft?.origins ?? []).filter(match).reduce((s, o) => s + Number(o.amount), 0);

  // Viagem próxima: "3 meses antes" pode cair antes da assinatura, e a conta nasceria vencida.
  const beforeSigning = (due: string) => !!due && !!draft?.contract_signed_on && due < draft.contract_signed_on;

  const renderOrigin = (o: DraftOrigin) => {
    const rows = edits[o.key] ?? [];
    const noCounterparty = !o.supplier_id && !o.prospect_id && !o.seller_id;
    return (
      <div key={o.key} className="rounded-xl border border-admin-border/60 p-3 space-y-2" data-testid={`origin-${o.key}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="min-w-0">
            <span className="font-bold text-sm text-admin-primary">{o.description || o.key}</span>
            {o.estimate && <Badge variant="outline" className="ml-2 text-[9px] uppercase bg-amber-50 text-amber-800 border-amber-100">Estimativa</Badge>}
            <span className="block text-[11px] text-muted-foreground">
              {noCounterparty
                ? <span className="font-bold text-amber-700">{o.counterparty_name || "A verificar"}</span>
                : o.counterparty_name || "—"}
              {o.service_date && ` · serviço em ${dateBR(o.service_date)}`}
            </span>
          </div>
          <span className="font-black text-sm">{brl(Number(o.amount))}</span>
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_130px_150px_32px] gap-2 items-center">
            <span className="text-[11px] text-muted-foreground min-w-0">
              <span className="block truncate">{i + 1}ª · {r.label || "Parcela"}</span>
              {beforeSigning(r.due_date) && <span className="block font-bold text-amber-700">Vence antes da assinatura: confira a data.</span>}
            </span>
            <Input aria-label={`Valor da parcela ${i + 1} de ${o.description}`} className="h-8 text-xs text-right font-mono" inputMode="decimal" value={r.amount}
              onChange={e => change(o.key, rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
            <Input aria-label={`Vencimento da parcela ${i + 1} de ${o.description}`} type="date" className={`h-8 text-xs ${r.due_date && !beforeSigning(r.due_date) ? "" : "border-amber-400"}`} value={r.due_date}
              onChange={e => change(o.key, rows.map((x, j) => (j === i ? { ...x, due_date: e.target.value } : x)))} />
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" disabled={rows.length === 1} aria-label={`Remover parcela ${i + 1} de ${o.description}`}
              onClick={() => change(o.key, rows.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="link" className="h-auto p-0 text-[11px]" onClick={() => change(o.key, [...rows, { amount: "", due_date: "", label: "" }])}>
            <Plus className="h-3 w-3 mr-1" /> Parcela
          </Button>
          {problems[o.key] && <span className="text-[11px] font-bold text-destructive" role="alert">{problems[o.key]}</span>}
        </div>
      </div>
    );
  };

  const payableGroups = useMemo(() => {
    const groups = new Map<string, DraftOrigin[]>();
    for (const o of draft?.origins ?? []) {
      if (o.type !== "payable") continue;
      const k = o.counterparty_name || "A verificar";
      groups.set(k, [...(groups.get(k) ?? []), o]);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [draft]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Contrato assinado · resumo para o financeiro</DialogTitle>
          <DialogDescription>
            Revise as contas que o contrato gera. Nada entra no financeiro antes de você confirmar. Mudanças depois da confirmação entram como lançamento novo no mesmo projeto.
          </DialogDescription>
        </DialogHeader>

        {loading && <div className="flex items-center gap-2 py-10 justify-center text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando...</div>}
        {loadError && <p className="text-sm text-destructive" role="alert">{loadError}</p>}

        {draft && !loading && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div><span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Projeto</span><span className="font-bold">{draft.project.name}</span>{!draft.project.id && <span className="block text-[10px] text-muted-foreground">criado ao confirmar</span>}</div>
              <div><span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Assinatura</span><span className="font-bold">{dateBR(draft.contract_signed_on)}</span></div>
              <div><span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Viagem</span><span className="font-bold">{dateBR(draft.trip_start)} a {dateBR(draft.trip_end)}</span></div>
              <div><span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Tipo</span><span className="font-bold">{(draft.segment ?? "—").toUpperCase()}</span></div>
            </div>

            {!signed && <p className="text-sm font-bold text-destructive" role="alert">O contrato desta proposta não está marcado como assinado. Os lançamentos só podem ser confirmados depois da assinatura.</p>}
            {draft.confirmed && <p className="text-xs rounded-xl bg-emerald-50 text-emerald-800 p-3">Os lançamentos desta proposta já foram confirmados. Confirmar de novo só acrescenta o que ainda faltava (por exemplo, parcelas que estavam sem vencimento); nada é duplicado.</p>}
            {draft.calculation_version?.includes("v1") && <p className="text-xs rounded-xl bg-amber-50 text-amber-800 p-3">Proposta calculada pela regra antiga: as contas seguem a regra em que ela foi aprovada.</p>}

            {ORIGIN_SECTIONS.map(section => {
              const list = draft.origins.filter(section.match);
              if (!list.length) return null;
              return (
                <section key={section.title} className="space-y-2">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-xs font-black uppercase tracking-[0.2em] text-admin-primary/70">{section.title}</h3>
                    <span className="text-xs font-black">{brl(sectionTotal(section.match))}</span>
                  </div>
                  {section.title === "A pagar a fornecedores"
                    ? payableGroups.map(([name, items]) => (
                      <div key={name} className="space-y-2">
                        <div className="flex justify-between text-[11px] font-black text-admin-primary/60 pt-1">
                          <span>{name}</span><span>{brl(items.reduce((s, o) => s + Number(o.amount), 0))}</span>
                        </div>
                        {items.map(renderOrigin)}
                      </div>
                    ))
                    : list.map(renderOrigin)}
                </section>
              );
            })}
            {draft.origins.length === 0 && <p className="text-sm text-muted-foreground">Esta proposta não gera contas (total e custos zerados).</p>}

            {pendingList.length > 0 && (
              <section className="space-y-1" data-testid="signature-pending">
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-admin-primary/70">Pendências</h3>
                {pendingList.map((p, i) => (
                  <p key={i} className={`text-xs flex gap-2 ${BLOCKING.has(p.code) ? "text-destructive font-bold" : "text-amber-800"}`}>
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" /> {pendingText(p)}
                  </p>
                ))}
                <p className="text-[11px] text-muted-foreground">Pendências em laranja não impedem a confirmação: viram pendências do projeto. As em vermelho precisam ser resolvidas antes.</p>
              </section>
            )}

            {preview && (
              <p className={`text-sm rounded-xl p-3 flex gap-2 ${preview.ready ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-destructive"}`} data-testid="signature-preview">
                {preview.ready ? <CheckCircle2 className="h-4 w-4 mt-0.5" /> : <AlertTriangle className="h-4 w-4 mt-0.5" />}
                {!preview.ready
                  ? "Há pendências que impedem a confirmação (em vermelho)."
                  : draft.confirmed
                    ? `Conferido: o plano tem ${preview.lines.length} conta(s) prevista(s); as que já foram lançadas não se repetem, só as novas são criadas.`
                    : `Conferido: ${preview.lines.length} conta(s) prevista(s) serão criadas${preview.pending_items.length ? ` e ${preview.pending_items.length} pendência(s) registradas` : ""}.`}
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Fechar sem lançar</Button>
          {!preview?.ready ? (
            <Button onClick={runPreview} disabled={!draft || !signed || hasProblems || busy !== null}>
              {busy === "preview" ? "Conferindo..." : "Conferir lançamentos"}
            </Button>
          ) : (
            <Button onClick={confirm} disabled={busy !== null} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              {busy === "confirm" ? "Confirmando..." : "Confirmar e lançar"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
