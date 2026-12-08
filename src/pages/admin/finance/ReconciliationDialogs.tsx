// Diálogos da conciliação (decisão #16): vincular linha, lançamento pela linha, importar extrato e motivo.
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, Upload } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, FinanceApiException } from "@/lib/financeApi";
import { dateBr, money, parseMoney, type PaymentMethodOption } from "./payables";
import {
  candidateCents, entryKindsFor, lineCents, recErrorText, type Candidate, type EntryKind, type ImportPreview, type ImportStatus, type StatementLine,
} from "./reconciliation";

type Option = { id: string; name: string };
type AccountOption = { id: string; code: string; name: string };
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const NONE = "__none";
const signed = (cents: number) => `${cents < 0 ? "−" : "+"}${money(Math.abs(cents) / 100)}`;
const apiCode = (e: unknown) => (e instanceof FinanceApiException ? e.code : undefined);

/** Escolher as baixas (ou contas a baixar) que a linha do extrato cobre. */
export function MatchDialog({ line, methods, onClose, onDone }: {
  line: StatementLine | null; methods: PaymentMethodOption[]; onClose: () => void; onDone: () => void;
}) {
  const { toast } = useToast();
  const [cands, setCands] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({}); // chave → valor digitado (só contas a baixar)
  const [closeKey, setCloseKey] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const [methodId, setMethodId] = useState(NONE);
  const [installments, setInstallments] = useState("1");
  const [saving, setSaving] = useState(false);
  const keyOf = (c: Candidate) => c.settlement_id ?? `t:${c.transaction_id}`;

  useEffect(() => {
    if (!line) return;
    setPicked({}); setCloseKey({}); setReason(""); setMethodId(NONE); setInstallments("1"); setLoading(true);
    financeApiGet<{ candidates: Candidate[] }>(`/bank-lines/${line.id}/suggestions`)
      .then(r => setCands(r.candidates ?? []))
      .catch(e => toast({ title: "Erro ao carregar sugestões", description: (e as Error).message, variant: "destructive" }))
      .finally(() => setLoading(false));
  }, [line, toast]);

  const chosen = cands.filter(c => keyOf(c) in picked);
  const titles = chosen.filter(c => c.kind === "title");
  const entered = (c: Candidate) => {
    if (c.kind === "settlement") return candidateCents(c);
    const v = parseMoney(picked[keyOf(c)] ?? "");
    return v === null ? NaN : Math.round(Number(v) * 100) * (c.direction === "credit" ? 1 : -1);
  };
  const sum = chosen.reduce((s, c) => s + entered(c), 0);
  const target = line ? lineCents(line) : 0;
  const diff = target - sum;
  const method = methods.find(m => m.id === methodId);
  const needsClose = titles.some(c => { const v = parseMoney(picked[keyOf(c)] ?? ""); return v !== null && Number(v) > Number(c.amount); });
  const anyClose = titles.some(c => closeKey[keyOf(c)] || (() => { const v = parseMoney(picked[keyOf(c)] ?? ""); return v !== null && Number(v) > Number(c.amount); })());

  const toggle = (c: Candidate) => setPicked(p => {
    const k = keyOf(c);
    if (k in p) { const { [k]: _, ...rest } = p; return rest; }
    // Conta a baixar sozinha na linha: o valor proposto é o da linha; senão, o saldo da conta.
    const only = Object.keys(p).length === 0 && c.kind === "title";
    return { ...p, [k]: c.kind === "title" ? (only ? line!.amount : c.amount).replace(".", ",") : "" };
  });

  const submit = async () => {
    if (!line) return;
    if (!chosen.length) return toast({ title: "Escolha ao menos uma baixa ou conta", variant: "destructive" });
    if (chosen.some(c => Number.isNaN(entered(c)))) return toast({ title: "Valor inválido", variant: "destructive" });
    if (anyClose && !reason.trim()) return toast({ title: "Explique a diferença", description: "Quitar com valor diferente do saldo pede um motivo.", variant: "destructive" });
    if (diff !== 0 && !(titles.length === 1 && method)) {
      return toast({ title: "A soma não fecha com a linha", description: `Faltam ${signed(diff)}.`, variant: "destructive" });
    }
    const allocations = chosen.map(c => c.kind === "settlement" ? { settlement_id: c.settlement_id } : {
      transaction_id: c.transaction_id, expected_version: c.title_version, amount: parseMoney(picked[keyOf(c)] ?? ""),
      ...(closeKey[keyOf(c)] || Number(parseMoney(picked[keyOf(c)] ?? "")) > Number(c.amount) ? { close: true, difference_reason: reason.trim() } : {}),
    });
    setSaving(true);
    try {
      await financeApiCommand(`/bank-lines/${line.id}/matches`, {
        expected_version: line.version, allocations,
        ...(titles.length === 1 && method ? { payment_method_id: method.id, ...(Number(installments) > 1 ? { card_installments: Number(installments) } : {}) } : {}),
      });
      toast({ title: "Linha vinculada" });
      onDone();
    } catch (e) {
      toast({ title: "Não foi possível vincular", description: recErrorText(apiCode(e), (e as Error).message), variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={!!line} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Vincular linha do extrato</DialogTitle>
          <DialogDescription>
            {line && <>{dateBr(line.date)} · {line.description || "Sem descrição"} · <strong>{signed(lineCents(line))}</strong></>}
            <br />Marque as baixas que esta linha cobre (pode ser mais de uma). Conta ainda não baixada é baixada pela data e valor da linha.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[45vh] overflow-y-auto space-y-2">
          {loading ? <p className="text-sm text-muted-foreground">Carregando…</p> : cands.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma baixa ou conta em aberto parecida. Use “Criar lançamento” se for tarifa, rendimento, transferência ou Pix não previsto.</p>
          ) : cands.map(c => {
            const k = keyOf(c); const on = k in picked;
            return (
              <div key={k} data-testid={`cand-${k}`} className={`rounded-xl border p-3 text-sm ${on ? "border-admin-primary/40 bg-admin-primary/[0.03]" : "border-admin-border/50"}`}>
                <div className="flex items-start gap-3">
                  <Checkbox checked={on} onCheckedChange={() => toggle(c)} aria-label={`Escolher ${c.description}`} className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-admin-primary">{c.description}</span>
                      <Badge variant="outline" className="text-[10px]">{c.kind === "settlement" ? "Baixa feita" : "A baixar"}</Badge>
                      {c.exact && <Badge variant="outline" className="border-green-200 bg-green-50 text-green-700 text-[10px]">Valor e data</Badge>}
                      {c.name_match && <Badge variant="outline" className="border-blue-100 bg-blue-50 text-blue-700 text-[10px]">Nome no extrato</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{c.counterparty ?? "—"} · {c.kind === "settlement" ? "pago em" : "vence em"} {dateBr(c.candidate_date)}
                      {c.kind === "title" && " · saldo"} <strong className="tabular-nums">{signed(candidateCents(c))}</strong></p>
                  </div>
                </div>
                {on && c.kind === "title" && (
                  <div className="mt-2 ml-7 flex flex-wrap items-center gap-3">
                    <Label className={LABEL} htmlFor={`amt-${k}`}>Valor da baixa</Label>
                    <Input id={`amt-${k}`} value={picked[k]} onChange={e => setPicked(p => ({ ...p, [k]: e.target.value }))} className="h-8 w-32 text-xs" />
                    <label className="flex items-center gap-2 text-xs">
                      <Checkbox checked={!!closeKey[k] || needsClose} disabled={needsClose} onCheckedChange={v => setCloseKey(p => ({ ...p, [k]: !!v }))} />
                      Quitar com diferença (fecha a conta)
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {titles.length === 1 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label className={LABEL}>Forma (opcional)</Label>
              <Select value={methodId} onValueChange={setMethodId}>
                <SelectTrigger className="h-9 text-xs" aria-label="Forma"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Conforme extrato</SelectItem>{methods.filter(m => m.is_active !== false).map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select></div>
            {method && <div className="space-y-1"><Label className={LABEL}>Parcelas no cartão</Label>
              <Input type="number" min={1} max={12} value={installments} onChange={e => setInstallments(e.target.value)} className="h-9 text-xs" /></div>}
            {method && <p className="sm:col-span-2 text-[11px] text-muted-foreground">No recebimento, a taxa da forma é lançada como despesa; se o extrato veio líquido (já sem a taxa), ela entra neste vínculo.</p>}
          </div>
        )}
        {anyClose && <div className="space-y-1"><Label className={LABEL} htmlFor="match-reason">Motivo da diferença *</Label>
          <Textarea id="match-reason" value={reason} onChange={e => setReason(e.target.value)} rows={2} /></div>}
        <div className="flex items-center justify-between rounded-xl bg-admin-muted/40 p-3 text-xs font-bold">
          <span>Linha {line ? signed(target) : ""} · escolhidas {signed(sum || 0)}</span>
          <span data-testid="match-diff" className={diff === 0 ? "text-green-700" : "text-red-700"}>{diff === 0 ? "Fecha com a linha" : `Diferença ${signed(diff)}`}</span>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} disabled={saving || !chosen.length}>{saving ? "Vinculando…" : "Vincular"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Criar o lançamento a partir da linha: rendimento, tarifa, transferência ou outro. */
export function LineEntryDialog({ line, banks, bankId, accounts, projects, suppliers, onClose, onDone }: {
  line: StatementLine | null; banks: Option[]; bankId: string; accounts: AccountOption[]; projects: Option[]; suppliers: Option[];
  onClose: () => void; onDone: () => void;
}) {
  const { toast } = useToast();
  const kinds = useMemo(() => (line ? entryKindsFor(line.direction) : []), [line]);
  const [kind, setKind] = useState<EntryKind>("outro");
  const [target, setTarget] = useState(NONE);
  const [supplier, setSupplier] = useState(NONE);
  const [label, setLabel] = useState("");
  const [account, setAccount] = useState(NONE);
  const [project, setProject] = useState(NONE);
  const [description, setDescription] = useState("");
  const [competence, setCompetence] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!line) return;
    setKind(line.direction === "credit" && /rend/i.test(line.description) ? "rendimento" : line.direction === "debit" && /tarifa/i.test(line.description) ? "tarifa" : "outro");
    setTarget(NONE); setSupplier(NONE); setLabel(""); setAccount(NONE); setProject(NONE); setDescription(""); setCompetence(line.date.slice(0, 7));
  }, [line]);

  const submit = async () => {
    if (!line) return;
    if (kind === "transferencia" && target === NONE) return toast({ title: "Escolha a outra conta", variant: "destructive" });
    if (kind === "outro" && supplier === NONE && !label.trim()) return toast({ title: "Informe a contraparte", description: "Fornecedor do cadastro ou nome.", variant: "destructive" });
    setSaving(true);
    try {
      const r = await financeApiCommand<{ account_missing: boolean }>(`/bank-lines/${line.id}/entries`, {
        expected_version: line.version, kind,
        ...(kind === "transferencia" ? { target_bank_account_id: target } : {}),
        ...(kind === "outro" ? {
          ...(supplier !== NONE ? { supplier_id: supplier } : { counterparty_label: label.trim() }),
          ...(account !== NONE ? { account_id: account } : {}),
        } : {}),
        ...((kind === "outro" || kind === "tarifa") && project !== NONE ? { project_id: project } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(/^\d{4}-\d{2}$/.test(competence) && competence !== line.date.slice(0, 7) ? { competence_date: `${competence}-01` } : {}),
      });
      toast({ title: "Lançamento criado e vinculado", description: r?.account_missing ? "Conta do plano a verificar: escolha em Configurações → Contas por categoria ou na conta." : undefined });
      onDone();
    } catch (e) {
      toast({ title: "Não foi possível criar o lançamento", description: recErrorText(apiCode(e), (e as Error).message), variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={!!line} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Criar lançamento pela linha</DialogTitle>
          <DialogDescription>{line && <>{dateBr(line.date)} · {line.description || "Sem descrição"} · <strong>{signed(lineCents(line))}</strong>. A conta nasce já {line.direction === "credit" ? "recebida" : "paga"} nesta data e vinculada.</>}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label className={LABEL}>Tipo</Label>
            <Select value={kind} onValueChange={v => setKind(v as EntryKind)}>
              <SelectTrigger aria-label="Tipo de lançamento"><SelectValue /></SelectTrigger>
              <SelectContent>{kinds.map(k => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {kind === "rendimento" && "Conta 5.01.001 Rendimento bancário (Receita financeira)."}
              {kind === "tarifa" && "Categoria Tarifas bancárias (conta a verificar com a contabilidade). Não pede nota."}
              {kind === "transferencia" && "Conta 6.01.001 (fora da DRE). Cria também a outra perna, já baixada na outra conta."}
              {kind === "outro" && "Conta a pagar ou receber já baixada. Pede documento como qualquer pagamento."}
            </p>
          </div>
          {kind === "transferencia" && <div className="space-y-1"><Label className={LABEL}>{line?.direction === "debit" ? "Para a conta" : "Da conta"}</Label>
            <Select value={target} onValueChange={setTarget}><SelectTrigger aria-label="Outra conta"><SelectValue placeholder="Escolher" /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Escolher…</SelectItem>{banks.filter(b => b.id !== bankId).map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select></div>}
          {kind === "outro" && <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label className={LABEL}>Fornecedor (cadastro)</Label>
                <Select value={supplier} onValueChange={setSupplier}><SelectTrigger aria-label="Fornecedor"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>— Nenhum —</SelectItem>{suppliers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1"><Label className={LABEL} htmlFor="entry-label">ou nome da contraparte</Label>
                <Input id="entry-label" value={label} disabled={supplier !== NONE} onChange={e => setLabel(e.target.value)} /></div>
            </div>
            <div className="space-y-1"><Label className={LABEL}>Conta do plano</Label>
              <Select value={account} onValueChange={setAccount}><SelectTrigger aria-label="Conta do plano"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>A verificar</SelectItem>{accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
          </>}
          {(kind === "outro" || kind === "tarifa") && <div className="space-y-1"><Label className={LABEL}>Projeto</Label>
            <Select value={project} onValueChange={setProject}><SelectTrigger aria-label="Projeto"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Sem projeto</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>}
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-1"><Label className={LABEL} htmlFor="entry-desc">Descrição (opcional)</Label>
              <Input id="entry-desc" value={description} onChange={e => setDescription(e.target.value)} placeholder="Gerada pelo tipo e pela linha" /></div>
            <div className="space-y-1"><Label className={LABEL} htmlFor="entry-comp">Competência</Label>
              <Input id="entry-comp" type="month" value={competence} onChange={e => setCompetence(e.target.value)} /></div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} disabled={saving}>{saving ? "Criando…" : "Criar e vincular"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Importar extrato OFX/CSV/XLSX: prévia (linhas, rejeitadas, repetidas, mês fechado, saldo final) e confirmação. */
export function ImportDialog({ open, bank, onClose, onDone }: { open: boolean; bank: Option | null; onClose: () => void; onDone: (months: string[]) => void }) {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  useEffect(() => { if (open) { setFile(null); setPreview(null); setAck(false); } }, [open]);

  const read = async () => {
    if (!file || !bank) return;
    if (!/\.(ofx|csv|xlsx)$/i.test(file.name)) return toast({ title: "Use OFX, CSV ou XLSX", variant: "destructive" });
    if (file.size > 10 * 1024 * 1024) return toast({ title: "O arquivo passa de 10 MB", variant: "destructive" });
    setBusy(true);
    try {
      const q = new URLSearchParams({ filename: file.name, bank_account_id: bank.id });
      setPreview(await financeApiCommand<ImportPreview>(`/bank-imports/file-preview?${q}`, file));
    } catch (e) {
      toast({ title: "Não foi possível ler o extrato", description: recErrorText(apiCode(e), (e as Error).message), variant: "destructive" });
    } finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await financeApiCommand(`/bank-imports/${preview.batch_id}/confirm`, preview.overlap_candidates.length ? { acknowledge_overlaps: ack } : {});
      let st: ImportStatus | null = null;
      for (let i = 0; i < 30; i++) {
        st = await financeApiGet<ImportStatus>(`/bank-imports/${preview.batch_id}/status`);
        if (st.state === "confirmed" || st.state === "failed") break;
        if (i === 5 && st.state === "queued") await financeApiCommand(`/bank-imports/${preview.batch_id}/run`, {}).catch(() => undefined);
        await sleep(1000);
      }
      if (st?.state !== "confirmed") throw new FinanceApiException({ message: st?.error_code ? `Falhou: ${st.error_code}` : "A importação ainda não terminou; confira em instantes." });
      toast({ title: "Extrato importado", description: `${st.imported ?? 0} linha(s) nova(s)${st.duplicates ? ` · ${st.duplicates} já existiam` : ""}.` });
      onDone([...new Set(preview.rows.map(r => r.date.slice(0, 7)))].sort());
    } catch (e) {
      toast({ title: "Não foi possível importar", description: recErrorText(apiCode(e), (e as Error).message), variant: "destructive" });
    } finally { setBusy(false); }
  };

  const months = preview ? [...new Set(preview.rows.map(r => r.date.slice(0, 7)))].sort() : [];
  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar extrato</DialogTitle>
          <DialogDescription>Conta: <strong>{bank?.name ?? "—"}</strong>. OFX, CSV ou XLSX, até 10 MB. Linhas repetidas não entram de novo.</DialogDescription>
        </DialogHeader>
        {!preview ? (
          <div className="rounded-2xl border border-dashed border-admin-primary/30 bg-admin-primary/[0.03] p-5 text-center space-y-3">
            <Upload className="mx-auto h-6 w-6 text-admin-primary" />
            <Input type="file" accept=".ofx,.csv,.xlsx" aria-label="Arquivo do extrato" onChange={e => setFile(e.target.files?.[0] ?? null)} className="bg-white text-xs" />
            <p className="text-[11px] text-muted-foreground">CSV/XLSX: colunas de data, descrição e valor (ou crédito/débito).</p>
          </div>
        ) : (
          <div className="space-y-2 text-sm" data-testid="import-preview">
            <p><strong>{preview.rows.length}</strong> linha(s) válida(s){months.length ? ` · ${months.map(m => `${m.slice(5)}/${m.slice(0, 4)}`).join(", ")}` : ""}{preview.already_imported ? " · este arquivo já foi importado" : ""}.</p>
            {preview.rejected.length > 0 && <p className="text-red-700">{preview.rejected.length} linha(s) recusada(s): {preview.rejected.slice(0, 5).map(r => `linha ${r.source_row} (${r.code})`).join(", ")}{preview.rejected.length > 5 ? "…" : ""}</p>}
            {preview.closed_month_rows > 0 && <p className="text-amber-700">{preview.closed_month_rows} linha(s) com data em mês fechado ficam de fora.</p>}
            {preview.ledger_balance !== null && preview.ledger_date && <p>Saldo final do extrato: <strong>{money(preview.ledger_balance)}</strong> em {dateBr(preview.ledger_date)}
              {preview.ledger_date.slice(8) === String(new Date(Date.UTC(Number(preview.ledger_date.slice(0, 4)), Number(preview.ledger_date.slice(5, 7)), 0)).getUTCDate())
                ? " — vira o saldo do banco do mês (se ninguém digitou outro)." : " — não é do último dia do mês; digite o saldo de fechamento no resumo."}</p>}
            {preview.overlap_candidates.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <p className="flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4" />{preview.overlap_candidates.length} linha(s) sem identificador iguais a linhas já importadas.</p>
                <label className="mt-2 flex items-center gap-2"><Checkbox checked={ack} onCheckedChange={v => setAck(!!v)} />Conferi: são movimentos diferentes, importar mesmo assim.</label>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          {!preview
            ? <Button onClick={read} disabled={busy || !file}>{busy ? "Lendo…" : "Ler extrato"}</Button>
            : <Button onClick={confirm} disabled={busy || preview.already_imported || (preview.overlap_candidates.length > 0 && !ack)}>{busy ? "Importando…" : "Importar"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pede um motivo (desfazer vínculo, reabrir mês). */
export function ReasonDialog({ open, title, description, confirmLabel, onClose, onConfirm }: {
  open: boolean; title: string; description: string; confirmLabel: string; onClose: () => void; onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(""); }, [open]);
  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <div className="space-y-1"><Label className={LABEL} htmlFor="reason-text">Motivo *</Label>
          <Textarea id="reason-text" value={reason} onChange={e => setReason(e.target.value)} rows={3} /></div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={busy || !reason.trim()} onClick={async () => { setBusy(true); try { await onConfirm(reason.trim()); } finally { setBusy(false); } }}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
