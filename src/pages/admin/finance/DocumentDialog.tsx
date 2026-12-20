// Documento (decisão #15 itens 2 e 3): envia o arquivo ao arquivo privado e registra os dados da nota,
// ligada a um ou vários lançamentos (uma nota pode cobrir várias parcelas). Também edita um documento existente.
// Etapa 8.3 (§5.7): regime do emitente e crédito CBS/IBS nas notas recebidas; código de classificação nas emitidas.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Paperclip, Plus, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { dateBr, money, parseMoney, type PayableRow } from "./payables";
import {
  ACCEPT, DOC_KINDS, ISSUED_KINDS, docErrorText, fileProblem, removeFinanceFile, uploadFinanceFile,
  CREDIT_STATUS_LABEL, SUPPLIER_REGIME_LABEL, type DocKind, type FinanceDocument, type SupplierRegime,
} from "./documents";

export type LinkDraft = { transaction_id: string; settlement_id?: string | null; description: string; amount?: string | null; due_date?: string | null };
type Option = { id: string; name: string };
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Documento a editar; sem ele, cria um novo (com arquivo). */
  document?: FinanceDocument | null;
  initialLinks?: LinkDraft[];
  defaultKind?: DocKind;
  defaultDirection?: "recebido" | "emitido";
  projects?: Option[];
  onSaved: (doc: FinanceDocument) => void;
};

const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const NONE = "__none";
const toInput = (v: string | null | undefined) => (v == null ? "" : Number(v).toFixed(2).replace(".", ","));
const empty = { kind: "nfse" as DocKind, direction: "recebido" as "recebido" | "emitido", number: "", issue_date: "", issuer_name: "", issuer_document: "",
  amount: "", tax_base: "", cbs: "", ibs: "", project_id: "", notes: "", supplier_regime: "" as "" | SupplierRegime, tax_classification_code: "" };

export default function DocumentDialog({ open, onOpenChange, document: doc, initialLinks, defaultKind, defaultDirection, projects = [], onSaved }: Props) {
  const { toast } = useToast();
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState<File | null>(null);
  const [links, setLinks] = useState<LinkDraft[]>([]);
  const [searchTab, setSearchTab] = useState<"payable" | "receivable">("payable");
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<PayableRow[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFile(null); setSearch(""); setFound([]);
    if (doc) {
      setForm({ kind: doc.kind, direction: doc.direction, number: doc.number ?? "", issue_date: doc.issue_date ?? "", issuer_name: doc.issuer_name ?? "",
        issuer_document: doc.issuer_document ?? "", amount: toInput(doc.amount), tax_base: toInput(doc.tax_base), cbs: toInput(doc.cbs), ibs: toInput(doc.ibs),
        project_id: doc.project_id ?? "", notes: doc.notes ?? "", supplier_regime: doc.supplier_regime ?? "", tax_classification_code: doc.tax_classification_code ?? "" });
      setLinks(doc.links.map(l => ({ transaction_id: l.transaction_id, settlement_id: l.settlement_id, description: l.description, amount: l.amount, due_date: l.due_date })));
      setSearchTab(doc.direction === "emitido" ? "receivable" : "payable");
    } else {
      const direction = defaultDirection ?? "recebido";
      setForm({ ...empty, kind: defaultKind ?? (direction === "emitido" ? "nfse" : "nfse"), direction });
      setLinks(initialLinks ?? []);
      setSearchTab(direction === "emitido" ? "receivable" : "payable");
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || search.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => {
      const q = new URLSearchParams({ tab: searchTab, search: search.trim(), limit: "20" });
      financeApiGet<{ rows: PayableRow[] }>(`/payables?${q}`).then(r => setFound(r.rows ?? [])).catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(t);
  }, [search, searchTab, open]);

  const set = (patch: Partial<typeof empty>) => setForm(f => ({ ...f, ...patch }));
  const kinds = form.direction === "emitido" ? DOC_KINDS.filter(k => ISSUED_KINDS.includes(k.value)) : DOC_KINDS;
  const linkedTotal = links.reduce((s, l) => s + Number(l.amount ?? 0), 0);

  const submit = async () => {
    if (!doc && !file) { toast({ title: "Escolha o arquivo", variant: "destructive" }); return; }
    if (file) { const problem = fileProblem(file); if (problem) { toast({ title: "Arquivo recusado", description: problem, variant: "destructive" }); return; } }
    const money2 = (label: string, raw: string) => {
      if (!raw.trim()) return { ok: true as const, value: null };
      const v = parseMoney(raw);
      if (v === null) { toast({ title: `${label} inválido`, description: "Use um valor como 1.234,56.", variant: "destructive" }); return { ok: false as const }; }
      return { ok: true as const, value: v };
    };
    const amount = money2("Valor", form.amount), base = money2("Base", form.tax_base), cbs = money2("CBS", form.cbs), ibs = money2("IBS", form.ibs);
    if (!amount.ok || !base.ok || !cbs.ok || !ibs.ok) return;
    const digits = form.issuer_document.replace(/\D/g, "");
    if (digits && digits.length !== 11 && digits.length !== 14) { toast({ title: "CPF ou CNPJ inválido", description: "Use 11 ou 14 dígitos.", variant: "destructive" }); return; }
    const fields: Record<string, unknown> = {
      kind: form.kind, direction: form.direction, number: form.number.trim() || null, issue_date: form.issue_date || null,
      issuer_name: form.issuer_name.trim() || null, issuer_document: digits || null, amount: amount.value, tax_base: base.value, cbs: cbs.value, ibs: ibs.value,
      notes: form.notes.trim() || null,
      supplier_regime: form.direction === "recebido" && form.supplier_regime ? form.supplier_regime : null,
      tax_classification_code: form.direction === "emitido" && form.tax_classification_code.trim() ? form.tax_classification_code.trim() : null,
      links: links.map(l => ({ transaction_id: l.transaction_id, ...(l.settlement_id ? { settlement_id: l.settlement_id } : {}) })),
    };
    if (form.project_id) fields.project_id = form.project_id; else if (doc?.project_id) fields.project_id = null;
    setSaving(true);
    let uploaded: string | null = null;
    try {
      let saved: FinanceDocument;
      if (doc) {
        saved = await financeApiPatch<FinanceDocument>(`/documents/${doc.id}`, { expected_version: doc.version, ...fields });
      } else {
        uploaded = await uploadFinanceFile(file!);
        saved = await financeApiCommand<FinanceDocument>("/documents", { storage_path: uploaded, ...fields });
        uploaded = null;
      }
      toast({ title: doc ? "Documento atualizado" : "Documento anexado",
        description: saved.amount_difference ? `Valor da nota difere do pago em ${money(saved.amount_difference)}: ficou uma pendência para conferir com ressalva.` : undefined });
      onOpenChange(false);
      onSaved(saved);
    } catch (e) {
      if (uploaded) await removeFinanceFile(uploaded);
      const code = e instanceof FinanceApiException ? e.code : undefined;
      toast({ title: "Não foi possível salvar o documento", description: docErrorText(code, (e as Error).message), variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-[2rem] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-black uppercase tracking-tight">{doc ? "Editar documento" : "Anexar documento"}</DialogTitle>
          <DialogDescription>
            {doc ? <>Arquivo: {doc.file_name}. O arquivo não muda; para trocar, exclua e anexe de novo.</>
              : <>PDF, XML ou imagem, até 20 MB. O XML é guardado, mas os dados da nota são preenchidos à mão.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!doc && (
            <div className="space-y-1">
              <Label htmlFor="doc-file" className={LABEL}>Arquivo *</Label>
              <Input id="doc-file" type="file" accept={ACCEPT} onChange={e => setFile(e.target.files?.[0] ?? null)} />
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div className="space-y-1"><Label className={LABEL}>Recebido ou emitido</Label>
              <Select value={form.direction} onValueChange={v => set({ direction: v as "recebido" | "emitido", kind: v === "emitido" && !ISSUED_KINDS.includes(form.kind) ? "nfse" : form.kind })}>
                <SelectTrigger aria-label="Recebido ou emitido"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="recebido">Recebido (de fornecedor)</SelectItem><SelectItem value="emitido">Emitido pela ATMOS</SelectItem></SelectContent>
              </Select></div>
            <div className="space-y-1"><Label className={LABEL}>Tipo</Label>
              <Select value={form.kind} onValueChange={v => set({ kind: v as DocKind })}>
                <SelectTrigger aria-label="Tipo do documento"><SelectValue /></SelectTrigger>
                <SelectContent>{kinds.map(k => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="doc-number" className={LABEL}>Número</Label><Input id="doc-number" value={form.number} onChange={e => set({ number: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="doc-date" className={LABEL}>Emissão</Label><Input id="doc-date" type="date" value={form.issue_date} onChange={e => set({ issue_date: e.target.value })} /></div>
            <div className="space-y-1 md:col-span-2"><Label htmlFor="doc-issuer" className={LABEL}>Emitente</Label><Input id="doc-issuer" value={form.issuer_name} onChange={e => set({ issuer_name: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="doc-cnpj" className={LABEL}>CPF/CNPJ do emitente</Label><Input id="doc-cnpj" inputMode="numeric" value={form.issuer_document} onChange={e => set({ issuer_document: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="doc-amount" className={LABEL}>Valor</Label><Input id="doc-amount" inputMode="decimal" className="font-mono" value={form.amount} onChange={e => set({ amount: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="doc-base" className={LABEL}>Base</Label><Input id="doc-base" inputMode="decimal" className="font-mono" value={form.tax_base} onChange={e => set({ tax_base: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label htmlFor="doc-cbs" className={LABEL}>CBS</Label><Input id="doc-cbs" inputMode="decimal" className="font-mono" value={form.cbs} onChange={e => set({ cbs: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="doc-ibs" className={LABEL}>IBS</Label><Input id="doc-ibs" inputMode="decimal" className="font-mono" value={form.ibs} onChange={e => set({ ibs: e.target.value })} /></div>
            </div>
            {form.direction === "recebido" ? (
              <div className="space-y-1 md:col-span-3"><Label className={LABEL}>Regime do emitente</Label>
                <Select value={form.supplier_regime || NONE} onValueChange={v => set({ supplier_regime: v === NONE ? "" : v as SupplierRegime })}>
                  <SelectTrigger aria-label="Regime do emitente"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>O do cadastro do fornecedor{doc?.effective_supplier_regime && !doc.supplier_regime ? ` (${SUPPLIER_REGIME_LABEL[doc.effective_supplier_regime]})` : ""}</SelectItem>
                    {(Object.keys(SUPPLIER_REGIME_LABEL) as SupplierRegime[]).map(k => <SelectItem key={k} value={k}>{SUPPLIER_REGIME_LABEL[k]}</SelectItem>)}
                  </SelectContent>
                </Select>
                {doc?.cbs_ibs_credit && (
                  <p className="text-[11px] text-muted-foreground" data-testid="doc-credit">
                    Crédito CBS/IBS: <strong>{CREDIT_STATUS_LABEL[doc.cbs_ibs_credit.status]}</strong>
                    {doc.cbs_ibs_credit.status === "aproveitavel" ? ` · ${money(doc.cbs_ibs_credit.amount)}` : ""}
                    {doc.cbs_ibs_credit.reason ? ` · ${doc.cbs_ibs_credit.reason}` : ""} (calculado ao salvar)
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1 md:col-span-3"><Label htmlFor="doc-cclass" className={LABEL}>Código de classificação tributária</Label>
                <Input id="doc-cclass" maxLength={20} className="font-mono" value={form.tax_classification_code} onChange={e => set({ tax_classification_code: e.target.value })} placeholder="A verificar com a contabilidade" />
              </div>
            )}
            <div className="space-y-1 md:col-span-3"><Label className={LABEL}>Projeto</Label>
              <Select value={form.project_id || NONE} onValueChange={v => set({ project_id: v === NONE ? "" : v })}>
                <SelectTrigger aria-label="Projeto do documento"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72"><SelectItem value={NONE}>{links.length ? "O do primeiro lançamento" : "Sem projeto"}</SelectItem>
                  {projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select></div>
          </div>

          <div className="space-y-2 rounded-2xl border border-admin-border/60 p-3">
            <div className="flex items-center justify-between">
              <p className={LABEL}>Lançamentos cobertos por este documento</p>
              {links.length > 0 && <p className="text-[11px] text-muted-foreground">{links.length} lançamento(s) · {money(linkedTotal)}</p>}
            </div>
            {links.length === 0 && <p className="text-xs text-muted-foreground">Nenhum. Um documento sem lançamento fica só no arquivo.</p>}
            {links.map(l => (
              <div key={l.transaction_id} className="flex items-center gap-2 text-xs bg-admin-muted/30 rounded-xl px-3 py-2" data-testid={`link-${l.transaction_id}`}>
                <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="flex-1 font-bold">{l.description}{l.settlement_id ? " · desta baixa" : ""}</span>
                {l.due_date && <span className="tabular-nums text-muted-foreground">{dateBr(l.due_date)}</span>}
                {l.amount && <span className="tabular-nums">{money(l.amount)}</span>}
                <Button type="button" size="sm" variant="ghost" className="h-6 w-6 p-0" aria-label={`Tirar ${l.description}`} onClick={() => setLinks(ls => ls.filter(x => x.transaction_id !== l.transaction_id))}><X className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
            <div className="flex gap-2">
              <Select value={searchTab} onValueChange={v => setSearchTab(v as "payable" | "receivable")}>
                <SelectTrigger className="w-36" aria-label="Buscar em"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="payable">A pagar</SelectItem><SelectItem value="receivable">A receber</SelectItem></SelectContent>
              </Select>
              <Input placeholder="Buscar lançamento para incluir (descrição ou contraparte)" aria-label="Buscar lançamento" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            {found.filter(r => !links.some(l => l.transaction_id === r.id)).slice(0, 8).map(r => (
              <button key={r.id} type="button" className="w-full flex items-center gap-2 text-left text-xs rounded-xl px-3 py-2 hover:bg-admin-muted/40"
                onClick={() => { setLinks(ls => [...ls, { transaction_id: r.id, description: r.description, amount: r.amount, due_date: r.due_date }]); setSearch(""); }}>
                <Plus className="h-3.5 w-3.5 text-admin-primary" />
                <span className="flex-1"><strong>{r.description}</strong> · {r.counterparty ?? "—"}</span>
                <span className="tabular-nums text-muted-foreground">{dateBr(r.due_date)}</span>
                <span className="tabular-nums">{money(r.amount)}</span>
              </button>
            ))}
          </div>

          <div className="space-y-1"><Label htmlFor="doc-notes" className={LABEL}>Observação</Label><Textarea id="doc-notes" rows={2} value={form.notes} onChange={e => set({ notes: e.target.value })} /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={saving}>{saving ? "Enviando..." : doc ? "Salvar" : "Anexar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
