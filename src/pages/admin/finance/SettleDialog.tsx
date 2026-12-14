// Baixa pelo valor real (decisão #14 item 3): parcial ou quitar com diferença (motivo obrigatório),
// conta bancária ou "pago pela sócia" (só a pagar), forma do cadastro com taxa no recebimento, e baixa em lote.
// Etapa 5.2 (decisão #15): alerta de conta de terceiro e comprovante/nota anexado à própria baixa.
// Etapa 8.2 (decisão #18): recebimento com o crédito do cliente (saldo de cancelamento), sem banco.
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import { AlertTriangle } from "lucide-react";
import { ACCEPT, docErrorText, fileProblem, removeFinanceFile, uploadFinanceFile, type DocKind } from "./documents";
import { dateBr, errorText, methodFee, money, parseMoney, todaySp, type PayableRow, type PayablesTab, type PaymentMethodOption } from "./payables";

type Option = { id: string; name: string };
type Props = {
  tab: PayablesTab;
  rows: PayableRow[]; // 1 = baixa individual; mais = lote
  banks: Option[];
  partners: Option[];
  methods: PaymentMethodOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
};
type SettleResult = { settlement_id?: string; fee_status?: string; fee_amount?: string | null; refund_transaction_id?: string | null; difference?: string | null };

const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const OTHER = "__other";

export default function SettleDialog({ tab, rows, banks, partners, methods, open, onOpenChange, onDone }: Props) {
  const { toast } = useToast();
  const single = rows.length === 1 ? rows[0] : null;
  const balance = single ? Number(single.balance ?? single.amount) : 0;
  const incoming = tab === "receivable";
  const [date, setDate] = useState(todaySp());
  const [amount, setAmount] = useState("");
  const [payer, setPayer] = useState(""); // "bank:<id>" | "partner:<id>" | "credit"
  const [creditBalance, setCreditBalance] = useState(0);
  const [methodId, setMethodId] = useState("");
  const [methodText, setMethodText] = useState("");
  const [installments, setInstallments] = useState("1");
  const [fee, setFee] = useState("");
  // Decisão #62 (F9): o cliente pagou a taxa como acréscimo na maquininha → não vira despesa da ATMOS.
  const [clientPaidFee, setClientPaidFee] = useState(false);
  const [feeTouched, setFeeTouched] = useState(false);
  const [mode, setMode] = useState<"partial" | "close">("partial");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileKind, setFileKind] = useState<DocKind>("comprovante");

  useEffect(() => {
    if (!open) return;
    setDate(todaySp()); setAmount(single ? balance.toFixed(2).replace(".", ",") : ""); setPayer(banks.length === 1 ? `bank:${banks[0].id}` : "");
    setMethodId(""); setMethodText(""); setInstallments("1"); setFee(""); setFeeTouched(false); setMode("partial"); setReason(""); setReference("");
    setFile(null); setFileKind("comprovante"); setCreditBalance(0);
    // Saldo de crédito do cliente (cancelamento com crédito para viagem futura).
    if (single && incoming && single.type === "receivable" && single.prospect_id) {
      financeApiGet<{ balance: string }>(`/client-credits?prospect_id=${single.prospect_id}`)
        .then(r => setCreditBalance(Number(r?.balance ?? 0)))
        .catch(() => setCreditBalance(0));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const method = methods.find(m => m.id === methodId);
  const parsed = single ? parseMoney(amount) : null;
  const value = parsed === null ? NaN : Number(parsed);
  const diff = single && !Number.isNaN(value) ? Math.round((value - balance) * 100) / 100 : 0;
  const mustClose = diff > 0;
  const closing = single && diff !== 0 && (mustClose || mode === "close");
  const isPartner = payer.startsWith("partner:");
  const isCredit = payer === "credit";
  const showFee = incoming && !!method && !isPartner && !isCredit;
  const instOptions = useMemo(() => ["1", ...Object.keys(method?.installment_fees ?? {}).sort((a, b) => Number(a) - Number(b))], [method]);
  const suggestedFee = showFee ? methodFee(method, single ? (Number.isNaN(value) ? 0 : value) : 0, Number(installments)) : null;

  useEffect(() => {
    if (!feeTouched) setFee(suggestedFee === null ? "" : suggestedFee.toFixed(2).replace(".", ","));
  }, [suggestedFee, feeTouched]);

  const batchTotal = rows.reduce((s, r) => s + Number(r.balance ?? r.amount), 0);
  const thirdParty = !incoming ? rows.filter(r => r.third_party) : [];
  const fileKinds: { value: DocKind; label: string }[] = incoming
    ? [{ value: "comprovante", label: "Comprovante do recebimento" }, { value: "nfse", label: "NFS-e emitida pela ATMOS" }]
    : [{ value: "comprovante", label: "Comprovante do pagamento" }, { value: "nfse", label: "NFS-e" }, { value: "nfe", label: "NF-e" },
      { value: "nfce", label: "NFC-e" }, { value: "recibo", label: "Recibo" }];

  /** Anexa o arquivo à baixa recém-feita. A baixa já valeu: se o anexo falhar, só avisa. */
  const attach = async (transactionId: string, settlementId: string | undefined): Promise<string | null> => {
    if (!file) return null;
    let path: string | null = null;
    try {
      path = await uploadFinanceFile(file);
      await financeApiCommand("/documents", {
        storage_path: path, kind: fileKind, direction: incoming && fileKind !== "comprovante" ? "emitido" : "recebido",
        links: [{ transaction_id: transactionId, ...(settlementId ? { settlement_id: settlementId } : {}) }],
      });
      return "Arquivo anexado à baixa.";
    } catch (e) {
      if (path) await removeFinanceFile(path);
      const code = e instanceof FinanceApiException ? e.code : undefined;
      toast({ title: "Baixa feita, mas o arquivo não foi anexado", description: `${docErrorText(code, (e as Error).message)} Anexe pela coluna Documento.`, variant: "destructive" });
      return null;
    }
  };

  const submit = async () => {
    if (!payer) { toast({ title: isPartner || !incoming ? "Escolha a conta bancária ou a sócia" : "Escolha a conta bancária", variant: "destructive" }); return; }
    if (!methodId && !methodText.trim() && !isPartner && !isCredit) { toast({ title: "Informe a forma de pagamento", variant: "destructive" }); return; }
    if (single && (parsed === null || value <= 0)) { toast({ title: "Valor inválido", description: "Use um valor como 1.234,56.", variant: "destructive" }); return; }
    if (isCredit && value > creditBalance) { toast({ title: "Crédito insuficiente", description: `O cliente tem ${money(creditBalance)} de crédito.`, variant: "destructive" }); return; }
    if (closing && !reason.trim()) { toast({ title: "Explique a diferença", description: "Quitar com valor diferente do previsto pede o motivo.", variant: "destructive" }); return; }
    const feeValue = showFee && clientPaidFee ? 0 : showFee && feeTouched ? parseMoney(fee || "0") : undefined;
    if (feeValue === null) { toast({ title: "Taxa inválida", variant: "destructive" }); return; }
    if (file) { const problem = fileProblem(file); if (problem) { toast({ title: "Arquivo recusado", description: problem, variant: "destructive" }); return; } }
    const common: Record<string, unknown> = { effective_date: date };
    if (isCredit) common.client_credit = true;
    else if (isPartner) common.partner_id = payer.slice(8); else common.bank_account_id = payer.slice(5);
    if (!isCredit) {
      if (methodId && methodId !== OTHER) common.payment_method_id = methodId;
      if (methodText.trim()) common.payment_method = methodText.trim();
      if (method && Number(installments) > 1) common.card_installments = Number(installments);
    }
    if (reference.trim()) common.reference = reference.trim();
    setSaving(true);
    try {
      if (single) {
        const body: Record<string, unknown> = { ...common, expected_version: single.version, amount: parsed };
        if (closing) { body.close = true; body.difference_reason = reason.trim(); }
        if (feeValue !== undefined) body.fee_amount = feeValue;
        const res = await financeApiCommand<SettleResult>(`/transactions/${single.id}/settlements`, body);
        const notes: string[] = [];
        if (res?.fee_status === "lancada") notes.push(`Taxa de ${money(res.fee_amount)} lançada como despesa.`);
        if (res?.fee_status === "a_verificar") notes.push("Taxa a verificar: ficou uma pendência para preencher a taxa da forma.");
        if (res?.refund_transaction_id) notes.push("Reembolso à sócia criado em Contas a pagar.");
        if (res?.difference) notes.push(`Diferença registrada: ${money(res.difference)}.`);
        const attached = await attach(single.id, res?.settlement_id);
        if (attached) notes.push(attached);
        toast({ title: incoming ? "Recebimento registrado" : "Pagamento registrado", description: notes.join(" ") || undefined });
      } else {
        await financeApiCommand("/settlements/batch", {
          ...common, items: rows.map(r => ({ transaction_id: r.id, expected_version: r.version })),
        });
        toast({ title: `${rows.length} contas baixadas`, description: `Total ${money(batchTotal)}.` });
      }
      onOpenChange(false);
      onDone();
    } catch (e) {
      const code = e instanceof FinanceApiException ? e.code : undefined;
      toast({ title: "Não foi possível dar baixa", description: errorText(code, (e as Error).message), variant: "destructive" });
      if (code === "VERSION_CONFLICT") { onOpenChange(false); onDone(); }
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-[2rem]">
        <DialogHeader>
          <DialogTitle className="font-black uppercase tracking-tight">{single ? (incoming ? "Registrar recebimento" : "Registrar pagamento") : `Baixa em lote · ${rows.length} contas`}</DialogTitle>
          <DialogDescription>
            {single
              ? <>{single.description} · {single.counterparty ?? "—"} · vence {dateBr(single.due_date)} · em aberto <strong>{money(balance)}</strong></>
              : <>Cada conta é baixada pelo saldo em aberto, na mesma data, conta e forma. Total <strong>{money(batchTotal)}</strong>. Se uma falhar, nenhuma é baixada.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {thirdParty.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex gap-2" role="alert" data-testid="third-party-alert">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span><strong>Conta de terceiro.</strong> O titular da conta bancária não é o próprio fornecedor{single ? "" : ` (${thirdParty.map(r => r.counterparty ?? r.description).join(", ")})`}. Confira antes de pagar; a baixa gera uma pendência para registrar a justificativa.</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="st-date" className={LABEL}>Data</Label><Input id="st-date" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
            {single && <div className="space-y-1"><Label htmlFor="st-amount" className={LABEL}>Valor {incoming ? "recebido" : "pago"}</Label><Input id="st-amount" inputMode="decimal" className="font-mono" value={amount} onChange={e => setAmount(e.target.value)} /></div>}
          </div>
          <div className="space-y-1"><Label className={LABEL}>{incoming ? "Conta que recebeu" : "Quem pagou"}</Label>
            <Select value={payer} onValueChange={setPayer}>
              <SelectTrigger aria-label={incoming ? "Conta que recebeu" : "Quem pagou"}><SelectValue placeholder="Escolher" /></SelectTrigger>
              <SelectContent>
                {banks.map(b => <SelectItem key={b.id} value={`bank:${b.id}`}>{b.name}</SelectItem>)}
                {!incoming && partners.map(p => <SelectItem key={p.id} value={`partner:${p.id}`}>Pago pela sócia: {p.name}</SelectItem>)}
                {single && incoming && creditBalance > 0 && <SelectItem value="credit">Crédito do cliente (saldo {money(creditBalance)})</SelectItem>}
              </SelectContent>
            </Select>
            {isCredit && <p className="text-[11px] text-amber-700">Sem entrada no banco: usa o crédito que o cliente tem de um cancelamento. Saldo {money(creditBalance)}.</p>}
            {isPartner && <p className="text-[11px] text-amber-700">Sem saída no banco: cria um reembolso a pagar para a sócia (conta 6.04, fora da DRE).</p>}
          </div>
          {!isPartner && !isCredit && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label className={LABEL}>Forma</Label>
                <Select value={methodId} onValueChange={v => { setMethodId(v); setInstallments("1"); setFeeTouched(false); if (v !== OTHER) setMethodText(""); }}>
                  <SelectTrigger aria-label="Forma"><SelectValue placeholder="Escolher" /></SelectTrigger>
                  <SelectContent>
                    {methods.filter(m => m.is_active).map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                    <SelectItem value={OTHER}>Outra (escrever)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {methodId === OTHER ? (
                <div className="space-y-1"><Label htmlFor="st-method" className={LABEL}>Qual forma</Label><Input id="st-method" placeholder="Ex.: Pix" value={methodText} onChange={e => setMethodText(e.target.value)} /></div>
              ) : method && instOptions.length > 1 ? (
                <div className="space-y-1"><Label className={LABEL}>Parcelas no cartão</Label>
                  <Select value={installments} onValueChange={v => { setInstallments(v); setFeeTouched(false); }}>
                    <SelectTrigger aria-label="Parcelas no cartão"><SelectValue /></SelectTrigger>
                    <SelectContent>{instOptions.map(n => <SelectItem key={n} value={n}>{n === "1" ? "À vista" : `${n}x`}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
          )}
          {showFee && (
            <div className="space-y-1">
              <Label htmlFor="st-fee" className={LABEL}>Taxa da forma (vira despesa)</Label>
              <Input id="st-fee" inputMode="decimal" className="font-mono" placeholder="A verificar" disabled={clientPaidFee} value={clientPaidFee ? "0,00" : fee} onChange={e => { setFee(e.target.value); setFeeTouched(true); }} />
              <label className="flex items-center gap-2 text-[11px]">
                <input type="checkbox" checked={clientPaidFee} onChange={e => setClientPaidFee(e.target.checked)} />
                O cliente pagou a taxa (acréscimo na maquininha): não lançar como despesa
              </label>
              <p className="text-[11px] text-muted-foreground">
                {suggestedFee === null && !feeTouched ? "Taxa em branco no cadastro para este nº de parcelas: fica uma pendência. Preencha aqui se souber." : "Calculada pela forma de pagamento; pode corrigir antes de confirmar."}
              </p>
            </div>
          )}
          {single && diff !== 0 && !Number.isNaN(value) && (
            <div className="rounded-2xl bg-amber-50 p-3 space-y-2 text-xs">
              <p className="font-bold text-amber-800">Valor {diff > 0 ? "maior" : "menor"} que o saldo em aberto ({diff > 0 ? "+" : ""}{money(diff)}).</p>
              {!mustClose && (
                <div className="flex gap-4">
                  <label className="flex items-center gap-1"><input type="radio" name="st-mode" checked={mode === "partial"} onChange={() => setMode("partial")} /> Parcial: fica saldo de {money(balance - value)}</label>
                  <label className="flex items-center gap-1"><input type="radio" name="st-mode" checked={mode === "close"} onChange={() => setMode("close")} /> Quitar com diferença</label>
                </div>
              )}
              {closing && (
                <div className="space-y-1">
                  <Label htmlFor="st-reason" className={LABEL}>Motivo da diferença *</Label>
                  <Textarea id="st-reason" rows={2} placeholder="Ex.: diária extra, desconto negociado" value={reason} onChange={e => setReason(e.target.value)} />
                </div>
              )}
            </div>
          )}
          <div className="space-y-1"><Label htmlFor="st-ref" className={LABEL}>Referência / comprovante</Label><Input id="st-ref" placeholder="Opcional" value={reference} onChange={e => setReference(e.target.value)} /></div>
          {single && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label htmlFor="st-file" className={LABEL}>Anexar arquivo (opcional)</Label>
                <Input id="st-file" type="file" accept={ACCEPT} onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
              <div className="space-y-1"><Label className={LABEL}>O que é</Label>
                <Select value={fileKind} onValueChange={v => setFileKind(v as DocKind)}>
                  <SelectTrigger aria-label="Tipo do arquivo"><SelectValue /></SelectTrigger>
                  <SelectContent>{fileKinds.map(k => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
                </Select></div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={saving}>{saving ? "Salvando..." : single ? "Confirmar baixa" : `Baixar ${rows.length} contas`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
